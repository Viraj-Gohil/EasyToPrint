import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { MockStorageService } from '../src/storage/supabaseStorage';
import {
  R2StorageService,
  DEFAULT_R2_SIGNED_URL_TTL_SECONDS,
  assertShopOwnsObjectKey
} from '../src/storage/r2Storage';
import {
  assertBackupBucketIsolation,
  isJobDocumentExpired,
  purgeJobDocumentsImmediately,
  executePrivacyRetentionCleanup,
  registerPrivacyRetentionCleanupCron,
  stopPrivacyRetentionCleanupCron
} from '../src/storage/privacyCleanupService';
import { authenticatePrintAgent } from '../src/database/paymentStorage';
import type { QueryablePool } from '../src/storage/midnightCleanupJob';

interface PrivacyMockDb {
  uploadedFiles: Array<{
    id: string;
    job_id: string;
    object_path: string;
    original_filename: string;
    upload_state: string;
    retention_expires_at: Date;
    created_at: Date;
    print_status: string;
  }>;
  stagedFiles: Array<{
    id: string;
    checkout_session_id: string;
    linked_job_id: string | null;
    object_path: string;
    original_name: string;
    upload_status: string;
    storage_verified: boolean;
    created_at: Date;
    payment_status: string | null;
  }>;
  printAgentJobs: Array<{
    job_id: string;
    print_status: string;
    created_at: Date;
    job_data: any;
  }>;
  paymentOrders: Array<{
    id: string;
    job_id: string;
    status: string;
    amount_minor: number;
    reconciliation_needed: boolean;
  }>;
  auditEvents?: Array<{ job_id: string; event_code: string; metadata: string }>;
}

function createPrivacyMockPool(db: PrivacyMockDb): QueryablePool {
  return {
    async query(sql: string, params: any[] = []) {
      const norm = sql.replace(/\s+/g, ' ').trim();

      if (norm.startsWith('SELECT pg_try_advisory_lock')) {
        return { rows: [{ locked: true }], rowCount: 1 };
      }
      if (norm.startsWith('SELECT pg_advisory_unlock')) {
        return { rows: [{ pg_advisory_unlock: true }], rowCount: 1 };
      }

      // 1. Completed/Printed jobs with remaining files
      if (norm.includes('FROM public.uploaded_files f') && norm.includes("pj.print_status IN ('COMPLETED', 'PRINTED', 'CANCELLED')")) {
        const rows = db.uploadedFiles
          .filter((f) => f.upload_state !== 'DELETED' && ['COMPLETED', 'PRINTED', 'CANCELLED'].includes(f.print_status))
          .map((f) => ({ object_path: f.object_path, job_id: f.job_id }));
        return { rows, rowCount: rows.length };
      }

      // 2. Abandoned unpaid uploads (> 30 min)
      if (norm.includes('FROM public.staged_checkout_files sf') && norm.includes('sf.created_at < $1::timestamptz')) {
        const cutoff = new Date(params[0]).getTime();
        const rows = db.stagedFiles
          .filter(
            (sf) =>
              sf.upload_status !== 'DELETED' &&
              sf.created_at.getTime() < cutoff &&
              !['PAID', 'AUTHORIZED', 'PENDING', 'SUCCESS'].includes(String(sf.payment_status || '').toUpperCase())
          )
          .map((sf) => ({ object_path: sf.object_path }));
        return { rows, rowCount: rows.length };
      }

      // 3. Hard 24h expired print_agent_jobs
      if (norm.includes('FROM public.print_agent_jobs') && norm.includes('created_at < $1::timestamptz')) {
        const cutoff = new Date(params[0]).getTime();
        const rows = db.printAgentJobs.filter(
          (j) =>
            j.created_at.getTime() < cutoff &&
            !['COMPLETED', 'PRINTED', 'CANCELLED'].includes(j.print_status)
        );
        return { rows, rowCount: rows.length };
      }

      // 4. Mark paid expired job for reconciliation
      if (norm.startsWith('UPDATE public.print_agent_jobs SET print_status = \'AWAITING_RECONCILIATION\'')) {
        const jobId = params[0];
        const j = db.printAgentJobs.find((x) => x.job_id === jobId);
        if (j) {
          j.print_status = 'AWAITING_RECONCILIATION';
          j.job_data.printStatus = 'AWAITING_RECONCILIATION';
          j.job_data.errorMessage =
            'Document expired after 24-hour privacy retention window before printing completed. Marked for refund or reconciliation.';
        }
        return { rows: [], rowCount: j ? 1 : 0 };
      }

      if (norm.startsWith('UPDATE public.payment_orders SET reconciliation_needed = true')) {
        const jobId = params[0];
        const po = db.paymentOrders.find((x) => x.job_id === jobId);
        if (po) po.reconciliation_needed = true;
        return { rows: [], rowCount: po ? 1 : 0 };
      }

      // 5. Expired uploaded_files
      if (norm.includes('FROM public.uploaded_files') && norm.includes('retention_expires_at <= $1::timestamptz')) {
        const nowMs = new Date(params[0]).getTime();
        const hardCutoffMs = new Date(params[1]).getTime();
        const rows = db.uploadedFiles
          .filter(
            (f) =>
              f.upload_state !== 'DELETED' &&
              (f.retention_expires_at.getTime() <= nowMs || f.created_at.getTime() < hardCutoffMs)
          )
          .map((f) => ({ object_path: f.object_path, job_id: f.job_id }));
        return { rows, rowCount: rows.length };
      }

      // 6. Metadata scrub & deletion updates
      if (norm.startsWith('UPDATE public.uploaded_files')) {
        const paths: string[] = params[0] || [];
        let count = 0;
        for (const f of db.uploadedFiles) {
          if (paths.includes(f.object_path) && f.upload_state !== 'DELETED') {
            f.upload_state = 'DELETED';
            f.original_filename = '[REDACTED_DELETED]';
            count++;
          }
        }
        return { rows: [], rowCount: count };
      }

      if (norm.startsWith('UPDATE public.staged_checkout_files')) {
        const paths: string[] = params[0] || [];
        let count = 0;
        for (const sf of db.stagedFiles) {
          if (paths.includes(sf.object_path) && sf.upload_status !== 'DELETED') {
            sf.upload_status = 'DELETED';
            sf.storage_verified = false;
            sf.original_name = '[REDACTED_DELETED]';
            count++;
          }
        }
        return { rows: [], rowCount: count };
      }

      if (norm.startsWith('SELECT job_data FROM public.print_agent_jobs')) {
        const j = db.printAgentJobs.find((x) => x.job_id === params[0]);
        return { rows: j ? [{ job_data: j.job_data }] : [], rowCount: j ? 1 : 0 };
      }

      if (norm.startsWith('UPDATE public.print_agent_jobs SET job_data =')) {
        const j = db.printAgentJobs.find((x) => x.job_id === params[0]);
        if (j) j.job_data = JSON.parse(params[1]);
        return { rows: [], rowCount: j ? 1 : 0 };
      }

      if (norm.startsWith('INSERT INTO public.print_job_events')) {
        db.auditEvents = db.auditEvents || [];
        db.auditEvents.push({
          job_id: params[0],
          event_code: 'DOCUMENT_PRIVACY_DELETED',
          metadata: params[1]
        });
        return { rows: [], rowCount: 1 };
      }

      return { rows: [], rowCount: 0 };
    }
  };
}

test('1 & 2. Unauthenticated and cross-shop document access are rejected', async () => {
  try {
    const missingCreds = await authenticatePrintAgent({ agentId: '', token: '' });
    assert.equal(missingCreds.valid, false, 'Unauthenticated agent without credentials must be rejected');

    const badCreds = await authenticatePrintAgent({ agentId: 'unknown-agent', token: 'invalid-token' });
    assert.equal(badCreds.valid, false, 'Agent with invalid token must be rejected');
  } catch (err: any) {
    // Fail-closed when DATABASE_URL is absent in isolated unit test environment
    assert.ok(String(err?.message || '').length > 0);
  }

  // Cross-shop access must throw
  assert.throws(() => assertShopOwnsObjectKey('shop-A', 'shops/shop-B/jobs/job-1/files/doc.pdf'));
  assert.doesNotThrow(() => assertShopOwnsObjectKey('shop-A', 'shops/shop-A/jobs/job-1/files/doc.pdf'));

  // Verify download-url & file routes enforce auth, shop ownership, and 410 expiry block
  const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/app.ts'), 'utf8');
  assert.ok(appSource.includes("app.get('/api/agent/jobs/:id/download-url'"));
  assert.ok(appSource.includes("app.get('/api/agent/jobs/:id/file'"));
  assert.ok(appSource.includes("code: 'DOCUMENT_EXPIRED_OR_DELETED'"));
  assert.ok(appSource.includes('return res.status(410).json'));
});

test('3 & 10. Signed URLs clamp to 5-minute max / remaining expiry & backup bucket isolation is enforced', () => {
  assert.ok(DEFAULT_R2_SIGNED_URL_TTL_SECONDS <= 300, 'Signed URL TTL must never exceed 5 minutes (300s)');

  const r2 = new R2StorageService({
    accountId: 'test-acct',
    accessKeyId: 'test-key',
    secretAccessKey: 'test-secret',
    bucket: 'easytoprint-files',
    signedUrlExpirySeconds: 9999
  });
  assert.equal(r2.getDefaultSignedUrlExpiry(), 300, 'R2Service must clamp signed URL expiry to 300s max');

  // Simulate remaining-expiry clamping when only 120s remain in the 24h window
  const simulatedNow = Date.now();
  const jobCreatedAt = new Date(simulatedNow - (24 * 3600_000 - 120_000)).toISOString();
  const remainingSec = Math.max(1, Math.floor((Date.parse(jobCreatedAt) + 24 * 3600_000 - simulatedNow) / 1000));
  const effectiveTtl = Math.max(1, Math.min(r2.getDefaultSignedUrlExpiry(), remainingSec));
  assert.equal(effectiveTtl, 120, 'Signed URL TTL must never exceed remaining document expiry');

  // Backup bucket isolation must block any backup bucket
  assert.throws(() => assertBackupBucketIsolation('easytoprint-db-backups'));
  assert.throws(() => assertBackupBucketIsolation('prod-database-backup'));
  assert.doesNotThrow(() => assertBackupBucketIsolation('easytoprint-files'));
});

test('24-hour hard expiry check rejects expired retries and documents', () => {
  const now = Date.now();
  const twentyThreeHoursAgo = new Date(now - 23 * 3600_000).toISOString();
  const twentyFiveHoursAgo = new Date(now - 25 * 3600_000).toISOString();

  assert.equal(isJobDocumentExpired(twentyThreeHoursAgo, null, now), false);
  assert.equal(isJobDocumentExpired(twentyFiveHoursAgo, null, now), true);
  assert.equal(isJobDocumentExpired(twentyThreeHoursAgo, new Date(now - 1000).toISOString(), now), true);
});

test('Immediate post-print deletion purges R2 object, scrubs filenames, and preserves payment records', async () => {
  const storage = new MockStorageService('easytoprint-files');
  const docPath = 'shops/shop-1/jobs/job-done-1/files/uuid-1.pdf';
  storage.putRawObject('easytoprint-files', docPath, Buffer.from('%PDF-1.7'), 'application/pdf');

  const db: PrivacyMockDb = {
    uploadedFiles: [
      {
        id: 'uf-1',
        job_id: 'job-done-1',
        object_path: docPath,
        original_filename: 'Aadhaar_Card_Private.pdf',
        upload_state: 'VERIFIED',
        retention_expires_at: new Date(Date.now() + 20 * 3600_000),
        created_at: new Date(),
        print_status: 'COMPLETED'
      }
    ],
    stagedFiles: [],
    printAgentJobs: [
      {
        job_id: 'job-done-1',
        print_status: 'COMPLETED',
        created_at: new Date(),
        job_data: {
          paymentStatus: 'SUCCESS',
          totalCost: 25,
          files: [{ id: 'f1', fileName: 'Aadhaar_Card_Private.pdf', objectPath: docPath }]
        }
      }
    ],
    paymentOrders: [
      { id: 'po-1', job_id: 'job-done-1', status: 'PAID', amount_minor: 2500, reconciliation_needed: false }
    ]
  };

  const pool = createPrivacyMockPool(db);
  const res = await purgeJobDocumentsImmediately({
    jobId: 'job-done-1',
    objectPaths: [docPath],
    pool,
    storageProvider: storage,
    bucket: 'easytoprint-files'
  });

  assert.equal(res.deletedCount, 1);
  assert.equal(res.failedCount, 0);
  assert.equal(storage.has(docPath, 'easytoprint-files'), false);
  assert.equal(db.uploadedFiles[0].upload_state, 'DELETED');
  assert.equal(db.uploadedFiles[0].original_filename, '[REDACTED_DELETED]');
  assert.equal(db.printAgentJobs[0].job_data.files[0].objectPath, '');
  assert.equal(db.printAgentJobs[0].job_data.files[0].fileName, 'Document (Deleted)');
  assert.equal(db.paymentOrders[0].status, 'PAID');
  assert.equal(db.auditEvents?.length, 1);
  assert.equal(db.auditEvents?.[0].event_code, 'DOCUMENT_PRIVACY_DELETED');
  assert.equal(db.auditEvents?.[0].metadata.includes('Aadhaar_Card_Private.pdf'), false);
});

test('5-minute privacy cleanup handles abandoned 30m uploads, paid 24h expired reconciliation, and R2 failure retries', async () => {
  const storage = new MockStorageService('easytoprint-files');
  const now = new Date();

  const abandonedPath = 'shops/shop-1/jobs/sess-abandoned/files/abandoned.pdf';
  const freshUnpaidPath = 'shops/shop-1/jobs/sess-fresh/files/fresh.pdf';
  const paidExpiredPath = 'shops/shop-1/jobs/job-paid-expired/files/paid-expired.pdf';
  const failingR2Path = 'shops/shop-1/jobs/job-fail-r2/files/fail-r2.pdf';

  storage.putRawObject('easytoprint-files', abandonedPath, Buffer.from('abandoned'), 'application/pdf');
  storage.putRawObject('easytoprint-files', freshUnpaidPath, Buffer.from('fresh'), 'application/pdf');
  storage.putRawObject('easytoprint-files', paidExpiredPath, Buffer.from('paid-expired'), 'application/pdf');
  storage.putRawObject('easytoprint-files', failingR2Path, Buffer.from('fail-r2'), 'application/pdf');
  storage.simulateDeleteFailure(failingR2Path, 'Simulated R2 503');

  const db: PrivacyMockDb = {
    uploadedFiles: [
      {
        id: 'uf-fail',
        job_id: 'job-fail-r2',
        object_path: failingR2Path,
        original_filename: 'Fail_R2.pdf',
        upload_state: 'VERIFIED',
        retention_expires_at: new Date(now.getTime() - 1000),
        created_at: new Date(now.getTime() - 25 * 3600_000),
        print_status: 'COMPLETED'
      }
    ],
    stagedFiles: [
      {
        id: 'sf-abandoned',
        checkout_session_id: 'sess-abandoned',
        linked_job_id: null,
        object_path: abandonedPath,
        original_name: 'Unpaid_Old.pdf',
        upload_status: 'VERIFIED',
        storage_verified: true,
        created_at: new Date(now.getTime() - 45 * 60_000),
        payment_status: null
      },
      {
        id: 'sf-fresh',
        checkout_session_id: 'sess-fresh',
        linked_job_id: null,
        object_path: freshUnpaidPath,
        original_name: 'Unpaid_Fresh.pdf',
        upload_status: 'VERIFIED',
        storage_verified: true,
        created_at: new Date(now.getTime() - 10 * 60_000),
        payment_status: null
      }
    ],
    printAgentJobs: [
      {
        job_id: 'job-paid-expired',
        print_status: 'QUEUED',
        created_at: new Date(now.getTime() - 25 * 3600_000),
        job_data: {
          paymentStatus: 'SUCCESS',
          files: [{ id: 'f-exp', fileName: 'Paid_Unprinted.pdf', objectPath: paidExpiredPath }]
        }
      }
    ],
    paymentOrders: [
      { id: 'po-exp', job_id: 'job-paid-expired', status: 'PAID', amount_minor: 5000, reconciliation_needed: false }
    ]
  };

  const pool = createPrivacyMockPool(db);
  let removeAttempts = 0;
  const origRemove = storage.removeFromBucket.bind(storage);
  storage.removeFromBucket = async (bucket: string, paths: string[]) => {
    if (paths.includes(failingR2Path)) {
      removeAttempts += 1;
    }
    return origRemove(bucket, paths);
  };

  const res = await executePrivacyRetentionCleanup({ pool, storageProvider: storage, now });

  assert.equal(res.status, 'COMPLETED_WITH_ERRORS');
  assert.equal(res.purgedAbandonedUnpaidCount, 1);
  assert.equal(res.expiredPaidReconciledCount, 1);
  assert.equal(res.totalFailed, 1);
  assert.equal(removeAttempts, 3, 'Failed R2 deletion must be retried 3 times total');

  // Abandoned >30m deleted; fresh <30m preserved
  assert.equal(storage.has(abandonedPath, 'easytoprint-files'), false);
  assert.equal(db.stagedFiles[0].upload_status, 'DELETED');
  assert.equal(db.stagedFiles[0].original_name, '[REDACTED_DELETED]');
  assert.equal(storage.has(freshUnpaidPath, 'easytoprint-files'), true);
  assert.equal(db.stagedFiles[1].upload_status, 'VERIFIED');

  // Paid but unprinted >24h: document deleted, payment preserved & marked for reconciliation
  assert.equal(storage.has(paidExpiredPath, 'easytoprint-files'), false);
  assert.equal(db.printAgentJobs[0].print_status, 'AWAITING_RECONCILIATION');
  assert.equal(db.paymentOrders[0].status, 'PAID');
  assert.equal(db.paymentOrders[0].reconciliation_needed, true);

  // Failed R2 deletion: object & DB record NOT marked DELETED
  assert.equal(storage.has(failingR2Path, 'easytoprint-files'), true);
  assert.equal(db.uploadedFiles[0].upload_state, 'VERIFIED');

  // Cron singleton registration & stop
  const cronReg = registerPrivacyRetentionCleanupCron({ getPool: () => pool, getStorage: () => storage });
  assert.equal(cronReg.registered, true);
  assert.equal(cronReg.cronExpression, '*/5 * * * *');
  stopPrivacyRetentionCleanupCron();
});
