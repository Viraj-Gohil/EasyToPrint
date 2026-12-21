/**
 * EasyToPrint — Privacy-First Document Retention & 5-Minute Cleanup Engine
 *
 * Guarantees:
 * - Hard maximum 24-hour retention from original upload timestamp.
 * - Immediate document deletion upon confirmed print job completion (COMPLETED / PRINTED).
 * - Abandoned unpaid uploads deleted after 30 minutes of inactivity.
 * - Paid but unprinted expired jobs (>24h) preserve payment records and are marked
 *   AWAITING_RECONCILIATION / reconciliation_needed = true (never silently lost).
 * - Scrubs sensitive customer filenames & objectPath references upon deletion while
 *   preserving payment, invoice, and non-sensitive print job records.
 * - Strictly isolated from database backup buckets (`assertBackupBucketIsolation`).
 */

import crypto from 'node:crypto';
import cron, { type ScheduledTask } from 'node-cron';
import type { PoolClient } from 'pg';
import { getStorageProvider, type StorageProvider } from './supabaseStorage';
import type { QueryablePool } from './midnightCleanupJob';
import { logger, deepRedact } from '../utils/security';

export const HARD_MAX_DOCUMENT_RETENTION_HOURS = 24;
export const HARD_MAX_DOCUMENT_RETENTION_MS = HARD_MAX_DOCUMENT_RETENTION_HOURS * 60 * 60 * 1000;
export const ABANDONED_UNPAID_UPLOAD_MINUTES = 30;
export const ABANDONED_UNPAID_UPLOAD_MS = ABANDONED_UNPAID_UPLOAD_MINUTES * 60 * 1000;
export const PRIVACY_CLEANUP_CRON_EXPRESSION = '*/5 * * * *';
export const PRIVACY_CLEANUP_ADVISORY_LOCK_KEY = 884210100;

let inProcessPrivacyCleanupRunning = false;
let singletonPrivacyCronTask: ScheduledTask | null = null;

/**
 * Ensures document cleanup routines can NEVER target a database backup bucket.
 */
export function assertBackupBucketIsolation(bucketName: string): void {
  const normalized = String(bucketName || '').trim().toLowerCase();
  const configuredBackupBucket = (process.env.DB_BACKUP_BUCKET || 'easytoprint-db-backups').trim().toLowerCase();
  if (
    !normalized ||
    normalized === configuredBackupBucket ||
    normalized.includes('backup')
  ) {
    throw new Error(`Security Guard: Refusing document cleanup on isolated backup/invalid bucket "${bucketName}".`);
  }
}

/**
 * Returns true when a document or print job has exceeded the hard 24-hour retention window
 * or its explicit `retention_expires_at` timestamp.
 */
export function isJobDocumentExpired(
  createdAt: string | Date | null | undefined,
  retentionExpiresAt?: string | Date | null,
  nowMs: number = Date.now()
): boolean {
  if (retentionExpiresAt) {
    const expMs = new Date(retentionExpiresAt).getTime();
    if (Number.isFinite(expMs) && expMs <= nowMs) {
      return true;
    }
  }
  if (createdAt) {
    const createdMs = new Date(createdAt).getTime();
    if (Number.isFinite(createdMs) && nowMs - createdMs > HARD_MAX_DOCUMENT_RETENTION_MS) {
      return true;
    }
  }
  return false;
}

async function deleteObjectsWithRetry(
  storageProvider: StorageProvider,
  bucket: string,
  objectPaths: string[]
): Promise<{
  removedPaths: string[];
  failedItems: Array<{ objectPath: string; reason: string }>;
}> {
  const cleanPaths = Array.from(new Set(objectPaths.map((p) => String(p || '').replace(/^\/+/, '')).filter(Boolean)));
  if (cleanPaths.length === 0) {
    return { removedPaths: [], failedItems: [] };
  }

  assertBackupBucketIsolation(bucket);

  if (typeof storageProvider.removeFromBucket !== 'function') {
    await storageProvider.delete(cleanPaths);
    return { removedPaths: cleanPaths, failedItems: [] };
  }

  const removedPaths: string[] = [];
  let pending = [...cleanPaths];
  let lastFailed: Array<{ objectPath: string; reason: string }> = [];

  for (let attempt = 1; attempt <= 3 && pending.length > 0; attempt++) {
    lastFailed = [];
    try {
      const res = await storageProvider.removeFromBucket(bucket, pending);
      removedPaths.push(...(res.deletedPaths || []), ...(res.alreadyMissingPaths || []));
      lastFailed = res.failedItems || [];
    } catch (err: any) {
      lastFailed = pending.map((objectPath) => ({
        objectPath,
        reason: err?.message || 'Storage batch delete failed'
      }));
    }

    if (lastFailed.length === 0) {
      pending = [];
      break;
    }
    pending = lastFailed.map((f) => f.objectPath);
    if (attempt < 3) {
      await new Promise((resolve) => setTimeout(resolve, attempt * 200));
    }
  }

  return { removedPaths, failedItems: lastFailed };
}

function isUndefinedTableOrColumn(err: any): boolean {
  const code = String(err?.code || '');
  return code === '42P01' || code === '42703';
}

/**
 * Marks confirmed deleted object paths as DELETED in PostgreSQL and scrubs sensitive
 * customer filenames/objectPaths while preserving payment, invoice, and job metadata.
 */
async function markDocumentsDeletedAndScrubMetadata(
  pool: QueryablePool | null,
  confirmedPaths: string[],
  jobIdsToScrub: string[] = []
): Promise<void> {
  if (!pool) return;

  if (confirmedPaths.length > 0) {
    try {
      await pool.query(
        `UPDATE public.uploaded_files
         SET upload_state = 'DELETED',
             original_filename = '[REDACTED_DELETED]',
             deleted_at = COALESCE(deleted_at, NOW())
         WHERE object_path = ANY($1::text[])
           AND upload_state != 'DELETED'`,
        [confirmedPaths]
      );
    } catch (err: any) {
      if (err?.code === '42703') {
        await pool
          .query(
            `UPDATE public.uploaded_files
             SET upload_state = 'DELETED',
                 original_filename = '[REDACTED_DELETED]'
             WHERE object_path = ANY($1::text[])
               AND upload_state != 'DELETED'`,
            [confirmedPaths]
          )
          .catch(() => {});
      } else if (!isUndefinedTableOrColumn(err)) {
        logger.warn('Privacy cleanup failed to scrub uploaded_files metadata', { error: deepRedact(err) });
      }
    }

    try {
      await pool.query(
        `UPDATE public.staged_checkout_files
         SET upload_status = 'DELETED',
             storage_verified = false,
             original_name = '[REDACTED_DELETED]',
             file_data = NULL,
             deleted_at = COALESCE(deleted_at, NOW()),
             updated_at = NOW()
         WHERE object_path = ANY($1::text[])
           AND upload_status != 'DELETED'`,
        [confirmedPaths]
      );
    } catch (err: any) {
      if (err?.code === '42703') {
        await pool
          .query(
            `UPDATE public.staged_checkout_files
             SET upload_status = 'DELETED',
                 storage_verified = false,
                 original_name = '[REDACTED_DELETED]',
                 updated_at = NOW()
             WHERE object_path = ANY($1::text[])
               AND upload_status != 'DELETED'`,
            [confirmedPaths]
          )
          .catch(() => {});
      } else if (!isUndefinedTableOrColumn(err)) {
        logger.warn('Privacy cleanup failed to scrub staged_checkout_files metadata', { error: deepRedact(err) });
      }
    }
  }

  for (const jobId of Array.from(new Set(jobIdsToScrub.filter(Boolean)))) {
    try {
      const res = await pool.query(
        `SELECT job_data FROM public.print_agent_jobs WHERE job_id = $1 LIMIT 1`,
        [jobId]
      );
      const row = res.rows?.[0];
      if (!row) continue;
      const jobData = typeof row.job_data === 'string' ? JSON.parse(row.job_data) : (row.job_data || {});
      if (Array.isArray(jobData.files)) {
        jobData.files = jobData.files.map((f: any) => ({
          ...f,
          fileName: 'Document (Deleted)',
          objectPath: ''
        }));
      }
      jobData.documentDeletedAt = jobData.documentDeletedAt || new Date().toISOString();
      await pool.query(
        `UPDATE public.print_agent_jobs SET job_data = $2::jsonb WHERE job_id = $1`,
        [jobId, JSON.stringify(jobData)]
      );
      await pool
        .query(
          `INSERT INTO public.print_job_events
             (job_id, actor_type, actor_id, from_status, to_status, event_code, metadata)
           VALUES ($1::uuid, 'SYSTEM', 'privacy-cleanup', 'ACTIVE', 'DELETED', 'DOCUMENT_PRIVACY_DELETED', $2::jsonb)`,
          [jobId, JSON.stringify({ deletedAt: jobData.documentDeletedAt, scrubbed: true })]
        )
        .catch(() => {});
    } catch (err: any) {
      if (!isUndefinedTableOrColumn(err)) {
        logger.warn('Privacy cleanup failed to scrub print_agent_jobs file references', {
          jobId,
          error: deepRedact(err)
        });
      }
    }
  }
}

/**
 * Immediately purges all documents associated with a confirmed COMPLETED / PRINTED job.
 */
export async function purgeJobDocumentsImmediately(options: {
  jobId: string;
  objectPaths: string[];
  pool?: QueryablePool | null;
  storageProvider?: StorageProvider;
  bucket?: string;
}): Promise<{ deletedCount: number; failedCount: number }> {
  const storage = options.storageProvider || getStorageProvider();
  const bucket = (options.bucket || storage.getPrimaryBucket?.() || 'easytoprint-files').trim();
  const cleanPaths = Array.from(new Set(options.objectPaths.map((p) => String(p || '').replace(/^\/+/, '')).filter(Boolean)));

  if (cleanPaths.length === 0 || !storage.isConfigured()) {
    await markDocumentsDeletedAndScrubMetadata(options.pool ?? null, [], [options.jobId]);
    return { deletedCount: 0, failedCount: 0 };
  }

  const { removedPaths, failedItems } = await deleteObjectsWithRetry(storage, bucket, cleanPaths);
  await markDocumentsDeletedAndScrubMetadata(options.pool ?? null, removedPaths, [options.jobId]);

  if (failedItems.length > 0) {
    logger.warn('Immediate post-print document deletion had partial failures (will retry in 5-min worker)', {
      jobId: options.jobId,
      failedCount: failedItems.length
    });
  } else {
    logger.info('Immediately purged printed job documents upon completion', {
      jobId: options.jobId,
      deletedCount: removedPaths.length
    });
  }

  return { deletedCount: removedPaths.length, failedCount: failedItems.length };
}

export interface PrivacyCleanupExecutionResult {
  runId: string;
  status: 'COMPLETED' | 'COMPLETED_WITH_ERRORS' | 'SKIPPED_OVERLAP' | 'SKIPPED_UNCONFIGURED' | 'FAILED';
  purgedCompletedCount: number;
  purgedAbandonedUnpaidCount: number;
  expiredPaidReconciledCount: number;
  totalDeleted: number;
  totalFailed: number;
  failureReasons: Array<{ objectPath: string; reason: string }>;
  error?: string;
}

/**
 * 5-minute idempotent privacy retention cleanup worker:
 * 1. Purges any remaining files for COMPLETED / PRINTED jobs.
 * 2. Purges abandoned unpaid uploads older than 30 minutes.
 * 3. Enforces the hard 24-hour maximum retention, preserving payment records and marking
 *    paid-but-unprinted expired jobs for refund/reconciliation.
 */
export async function executePrivacyRetentionCleanup(options: {
  pool: QueryablePool | null;
  storageProvider?: StorageProvider;
  batchSize?: number;
  now?: Date;
} = { pool: null }): Promise<PrivacyCleanupExecutionResult> {
  const runId = crypto.randomUUID();
  const makeResult = (patch: Partial<PrivacyCleanupExecutionResult>): PrivacyCleanupExecutionResult => ({
    runId,
    status: 'COMPLETED',
    purgedCompletedCount: 0,
    purgedAbandonedUnpaidCount: 0,
    expiredPaidReconciledCount: 0,
    totalDeleted: 0,
    totalFailed: 0,
    failureReasons: [],
    ...patch
  });

  if (inProcessPrivacyCleanupRunning) {
    return makeResult({ status: 'SKIPPED_OVERLAP', error: 'Privacy retention cleanup already running.' });
  }

  const pool = options.pool;
  if (!pool) {
    return makeResult({ status: 'FAILED', error: 'Database pool unavailable (fail-closed).' });
  }

  const storage = options.storageProvider || getStorageProvider();
  if (!storage.isConfigured()) {
    return makeResult({ status: 'SKIPPED_UNCONFIGURED', error: 'Storage provider credentials not configured.' });
  }

  const bucket = (storage.getPrimaryBucket?.() || 'easytoprint-files').trim();
  assertBackupBucketIsolation(bucket);

  inProcessPrivacyCleanupRunning = true;
  let advisoryClient: PoolClient | null = null;
  let acquiredLock = false;

  try {
    if (typeof pool.connect === 'function') {
      advisoryClient = await pool.connect();
      const lockRes = await advisoryClient.query('SELECT pg_try_advisory_lock($1) AS locked', [
        PRIVACY_CLEANUP_ADVISORY_LOCK_KEY
      ]);
      acquiredLock = Boolean(lockRes.rows?.[0]?.locked);
    } else {
      const lockRes = await pool.query('SELECT pg_try_advisory_lock($1) AS locked', [
        PRIVACY_CLEANUP_ADVISORY_LOCK_KEY
      ]);
      acquiredLock = lockRes.rows?.[0]?.locked !== false;
    }

    if (!acquiredLock) {
      return makeResult({ status: 'SKIPPED_OVERLAP', error: 'Advisory lock held by another worker.' });
    }

    const batchSize = Math.max(1, Math.min(500, Math.floor(options.batchSize || 100)));
    const now = options.now || new Date();
    const nowIso = now.toISOString();
    const abandonedCutoffIso = new Date(now.getTime() - ABANDONED_UNPAID_UPLOAD_MS).toISOString();
    const hardRetentionCutoffIso = new Date(now.getTime() - HARD_MAX_DOCUMENT_RETENTION_MS).toISOString();

    let purgedCompletedCount = 0;
    let purgedAbandonedUnpaidCount = 0;
    let expiredPaidReconciledCount = 0;
    let totalDeleted = 0;
    let totalFailed = 0;
    const failureReasons: Array<{ objectPath: string; reason: string }> = [];

    // 1. Completed/Printed jobs with remaining files
    const completedPaths: string[] = [];
    const completedJobIds: string[] = [];
    try {
      const res = await pool.query(
        `SELECT f.object_path, f.job_id::text AS job_id
         FROM public.uploaded_files f
         JOIN public.print_jobs pj ON pj.id = f.job_id
         WHERE f.upload_state != 'DELETED'
           AND pj.print_status IN ('COMPLETED', 'PRINTED', 'CANCELLED')
         LIMIT $1`,
        [batchSize]
      );
      for (const row of res.rows || []) {
        if (row.object_path) completedPaths.push(String(row.object_path));
        if (row.job_id) completedJobIds.push(String(row.job_id));
      }
    } catch (err: any) {
      if (!isUndefinedTableOrColumn(err)) throw err;
    }

    if (completedPaths.length > 0) {
      const del = await deleteObjectsWithRetry(storage, bucket, completedPaths);
      await markDocumentsDeletedAndScrubMetadata(pool, del.removedPaths, completedJobIds);
      purgedCompletedCount += del.removedPaths.length;
      totalDeleted += del.removedPaths.length;
      totalFailed += del.failedItems.length;
      failureReasons.push(...del.failedItems);
    }

    // 2. Abandoned unpaid uploads (> 30 minutes inactivity)
    const abandonedPaths: string[] = [];
    try {
      const res = await pool.query(
        `SELECT sf.object_path
         FROM public.staged_checkout_files sf
         LEFT JOIN public.print_agent_jobs paj
           ON (paj.job_id = sf.linked_job_id OR paj.checkout_session_id = sf.checkout_session_id)
         LEFT JOIN public.payment_orders po
           ON (po.checkout_session_id IS NOT NULL AND po.checkout_session_id = sf.checkout_session_id)
         WHERE sf.upload_status != 'DELETED'
           AND sf.created_at < $1::timestamptz
           AND COALESCE(po.status, '') NOT IN ('PAID', 'AUTHORIZED', 'PENDING')
           AND COALESCE(paj.job_data->>'paymentStatus', '') NOT IN ('SUCCESS', 'PAID', 'AUTHORIZED', 'PENDING')
         LIMIT $2`,
        [abandonedCutoffIso, batchSize]
      );
      for (const row of res.rows || []) {
        if (row.object_path) abandonedPaths.push(String(row.object_path));
      }
    } catch (err: any) {
      if (!isUndefinedTableOrColumn(err)) throw err;
    }

    if (abandonedPaths.length > 0) {
      const del = await deleteObjectsWithRetry(storage, bucket, abandonedPaths);
      await markDocumentsDeletedAndScrubMetadata(pool, del.removedPaths);
      purgedAbandonedUnpaidCount += del.removedPaths.length;
      totalDeleted += del.removedPaths.length;
      totalFailed += del.failedItems.length;
      failureReasons.push(...del.failedItems);
    }

    // 3. Hard 24-hour expiration: reconcile paid-but-unprinted jobs & delete expired documents
    const expiredPaths: string[] = [];
    const expiredJobIds: string[] = [];
    try {
      const res = await pool.query(
        `SELECT job_id, print_status, job_data, created_at
         FROM public.print_agent_jobs
         WHERE created_at < $1::timestamptz
           AND print_status NOT IN ('COMPLETED', 'PRINTED', 'CANCELLED')
         LIMIT $2`,
        [hardRetentionCutoffIso, batchSize]
      );
      for (const row of res.rows || []) {
        const jobId = String(row.job_id || '');
        const jobData = typeof row.job_data === 'string' ? JSON.parse(row.job_data) : (row.job_data || {});
        if (jobData.documentDeletedAt) continue;

        const isPaid = String(jobData?.paymentStatus || '').toUpperCase() === 'SUCCESS';
        if (isPaid && row.print_status !== 'AWAITING_RECONCILIATION') {
          await pool
            .query(
              `UPDATE public.print_agent_jobs
               SET print_status = 'AWAITING_RECONCILIATION',
                   updated_at = $2::timestamptz,
                   job_data = jsonb_set(
                     jsonb_set(COALESCE(job_data, '{}'::jsonb), '{printStatus}', '"AWAITING_RECONCILIATION"'::jsonb),
                     '{errorMessage}',
                     '"Document expired after 24-hour privacy retention window before printing completed. Marked for refund or reconciliation."'::jsonb
                   )
               WHERE job_id = $1`,
              [jobId, nowIso]
            )
            .catch(() => {});

          await pool
            .query(
              `UPDATE public.payment_orders
               SET reconciliation_needed = true, updated_at = NOW()
               WHERE job_id::text = $1`,
              [jobId]
            )
            .catch(() => {});

          expiredPaidReconciledCount += 1;
        }

        if (Array.isArray(jobData.files)) {
          for (const f of jobData.files) {
            if (f?.objectPath) expiredPaths.push(String(f.objectPath));
          }
        }
        if (jobId) expiredJobIds.push(jobId);
      }
    } catch (err: any) {
      if (!isUndefinedTableOrColumn(err)) throw err;
    }

    // Also sweep any uploaded_files past retention_expires_at or 24h
    try {
      const res = await pool.query(
        `SELECT object_path, job_id::text AS job_id
         FROM public.uploaded_files
         WHERE upload_state != 'DELETED'
           AND (retention_expires_at <= $1::timestamptz OR created_at < $2::timestamptz)
         LIMIT $3`,
        [nowIso, hardRetentionCutoffIso, batchSize]
      );
      for (const row of res.rows || []) {
        if (row.object_path) expiredPaths.push(String(row.object_path));
        if (row.job_id) expiredJobIds.push(String(row.job_id));
      }
    } catch (err: any) {
      if (!isUndefinedTableOrColumn(err)) throw err;
    }

    const alreadyFailedSet = new Set(failureReasons.map((f) => f.objectPath));
    const dedupedExpiredPaths = expiredPaths.filter((p) => !alreadyFailedSet.has(p.replace(/^\/+/, '')));
    if (dedupedExpiredPaths.length > 0 || expiredJobIds.length > 0) {
      const del = await deleteObjectsWithRetry(storage, bucket, dedupedExpiredPaths);
      await markDocumentsDeletedAndScrubMetadata(pool, del.removedPaths, expiredJobIds);
      totalDeleted += del.removedPaths.length;
      totalFailed += del.failedItems.length;
      failureReasons.push(...del.failedItems);
    }

    const status = totalFailed > 0 ? 'COMPLETED_WITH_ERRORS' : 'COMPLETED';
    if (totalDeleted > 0 || totalFailed > 0 || expiredPaidReconciledCount > 0) {
      logger.info('5-minute privacy document retention cleanup finished', {
        runId,
        status,
        purgedCompletedCount,
        purgedAbandonedUnpaidCount,
        expiredPaidReconciledCount,
        totalDeleted,
        totalFailed
      });
    }

    return makeResult({
      status,
      purgedCompletedCount,
      purgedAbandonedUnpaidCount,
      expiredPaidReconciledCount,
      totalDeleted,
      totalFailed,
      failureReasons
    });
  } catch (err: any) {
    logger.error('Privacy retention cleanup failed', { runId, error: deepRedact(err) });
    return makeResult({ status: 'FAILED', error: err?.message || 'Privacy cleanup failed' });
  } finally {
    if (acquiredLock) {
      try {
        if (advisoryClient) {
          await advisoryClient.query('SELECT pg_advisory_unlock($1)', [PRIVACY_CLEANUP_ADVISORY_LOCK_KEY]);
        } else {
          await pool.query('SELECT pg_advisory_unlock($1)', [PRIVACY_CLEANUP_ADVISORY_LOCK_KEY]);
        }
      } catch {}
    }
    if (advisoryClient) {
      advisoryClient.release();
      advisoryClient = null;
    }
    inProcessPrivacyCleanupRunning = false;
  }
}

export function registerPrivacyRetentionCleanupCron(options: {
  getPool: () => QueryablePool | null;
  getStorage?: () => StorageProvider;
}): { registered: boolean; cronExpression: string } {
  if (singletonPrivacyCronTask) {
    return { registered: true, cronExpression: PRIVACY_CLEANUP_CRON_EXPRESSION };
  }

  singletonPrivacyCronTask = cron.schedule(PRIVACY_CLEANUP_CRON_EXPRESSION, async () => {
    await executePrivacyRetentionCleanup({
      pool: options.getPool(),
      storageProvider: options.getStorage ? options.getStorage() : getStorageProvider()
    });
  });

  logger.info('Registered 5-minute privacy document retention cleanup cron', {
    cronExpression: PRIVACY_CLEANUP_CRON_EXPRESSION,
    hardMaxRetentionHours: HARD_MAX_DOCUMENT_RETENTION_HOURS,
    abandonedUnpaidMinutes: ABANDONED_UNPAID_UPLOAD_MINUTES
  });

  return { registered: true, cronExpression: PRIVACY_CLEANUP_CRON_EXPRESSION };
}

export function stopPrivacyRetentionCleanupCron(): void {
  if (singletonPrivacyCronTask) {
    singletonPrivacyCronTask.stop();
    singletonPrivacyCronTask.destroy?.();
    singletonPrivacyCronTask = null;
  }
}
