import fs from 'fs';
import path from 'path';
import { JobPrintStatus } from '../../renderer/types/agent.js';
import { ApiClient } from '../api/ApiClient.js';
import { logger } from '../logger/AgentLogger.js';
import { getUserDataDir } from './AppPaths.js';

export type OutboxEventType =
  | 'document_download_started'
  | 'document_download_completed'
  | 'printer_queue_started'
  | 'print_submission_started'
  | 'spooler_submission_accepted'
  | 'spooler_job_id_received'
  | 'spooler_job_completed'
  | 'backend_status_sync_failed'
  | 'reconciliation_completed'
  | 'status_sync';

export interface OutboxItem {
  id: string;
  jobId: string;
  eventType: OutboxEventType;
  status:
    | JobPrintStatus
    | 'QUEUED'
    | 'DOWNLOADING'
    | 'PRINTING'
    | 'SUBMITTED_TO_SPOOLER'
    | 'COMPLETED'
    | 'FAILED'
    | 'REQUIRES_ATTENTION'
    | 'AWAITING_RECONCILIATION';
  spoolerJobId?: string | number;
  printerName?: string;
  errorMessage?: string;
  retrySafe?: boolean;
  pagesPrinted?: number;
  metadata?: Record<string, any>;
  createdAt: string;
  createdSeq?: number;
  nextAttemptAt: number;
  attemptCount: number;
}

export interface UnresolvedOutboxItem extends OutboxItem {
  preservedAt: string;
  httpStatus?: number;
  failureReason: string;
  resolutionState: 'UNRESOLVED_RECONCILIATION';
}

const CRITICAL_OUTBOX_STATUSES = new Set<string>([
  'COMPLETED',
  'AWAITING_RECONCILIATION',
  'SUBMITTED_TO_SPOOLER',
  'REQUIRES_ATTENTION',
  'MANUAL_ATTENTION',
  'FAILED'
]);

const INTERMEDIATE_PROGRESS_STATUSES = new Set<string>([
  'QUEUED',
  'ASSIGNED',
  'DOWNLOADING',
  'PRINTING'
]);

export function isCriticalOutboxStatus(status: string): boolean {
  return CRITICAL_OUTBOX_STATUSES.has(status);
}

export class OutboxManager {
  private static instance: OutboxManager;
  private filePath: string;
  private unresolvedFilePath: string;
  private items: Map<string, OutboxItem> = new Map();
  private unresolvedItems: Map<string, UnresolvedOutboxItem> = new Map();
  private apiClient: ApiClient | null = null;
  private activeFlushPromise: Promise<void> | null = null;
  private networkAvailable = true;
  private timer: NodeJS.Timeout | null = null;
  private nextSeq = 1;

  private constructor() {
    const basePath = getUserDataDir();
    this.filePath = path.join(basePath, 'status_outbox.json');
    this.unresolvedFilePath = path.join(basePath, 'status_outbox_unresolved.json');
    this.loadFromDisk();
  }

  public static getInstance(): OutboxManager {
    if (!OutboxManager.instance) {
      OutboxManager.instance = new OutboxManager();
    }
    return OutboxManager.instance;
  }

  public setApiClient(client: ApiClient): void {
    this.apiClient = client;
    this.startWorker();
  }

  public setNetworkAvailable(available: boolean): void {
    const wasOffline = !this.networkAvailable;
    this.networkAvailable = available;
    if (available && wasOffline && this.items.size > 0) {
      // Reset backoff timestamps so queued updates synchronize promptly upon reconnection
      const now = Date.now();
      for (const item of this.items.values()) {
        item.nextAttemptAt = Math.min(item.nextAttemptAt, now);
      }
      this.saveToDisk();
      void this.flush();
    }
  }

  private loadFromDisk(): void {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const list = JSON.parse(raw);
        if (Array.isArray(list)) {
          this.items.clear();
          let maxSeq = 0;
          for (const item of list) {
            const seq = typeof item.createdSeq === 'number' ? item.createdSeq : ++maxSeq;
            maxSeq = Math.max(maxSeq, seq);
            this.items.set(item.id, { ...item, createdSeq: seq });
          }
          this.nextSeq = maxSeq + 1;
          logger.info('STORAGE', `Loaded ${this.items.size} pending status outbox items from disk.`);
        }
      }
    } catch (err: any) {
      logger.error('STORAGE', `Failed to load outbox from ${this.filePath}: ${err?.message || err}`);
    }

    try {
      if (fs.existsSync(this.unresolvedFilePath)) {
        const raw = fs.readFileSync(this.unresolvedFilePath, 'utf8');
        const list = JSON.parse(raw);
        if (Array.isArray(list)) {
          this.unresolvedItems.clear();
          for (const item of list) {
            if (item && item.id) {
              this.unresolvedItems.set(item.id, item);
            }
          }
          if (this.unresolvedItems.size > 0) {
            logger.warn(
              'STORAGE',
              `Loaded ${this.unresolvedItems.size} unresolved critical outbox reconciliation event(s) from disk.`
            );
          }
        }
      }
    } catch (err: any) {
      logger.error('STORAGE', `Failed to load unresolved outbox items: ${err?.message || err}`);
    }
  }

  private saveToDisk(): void {
    try {
      const list = Array.from(this.items.values());
      const tempPath = `${this.filePath}.tmp`;
      fs.writeFileSync(tempPath, JSON.stringify(list, null, 2), 'utf8');
      fs.renameSync(tempPath, this.filePath);
    } catch (err: any) {
      logger.error('STORAGE', `Failed to save outbox to ${this.filePath}: ${err?.message || err}`);
    }
  }

  private saveUnresolvedToDisk(): void {
    try {
      const list = Array.from(this.unresolvedItems.values());
      const tempPath = `${this.unresolvedFilePath}.tmp`;
      fs.writeFileSync(tempPath, JSON.stringify(list, null, 2), 'utf8');
      fs.renameSync(tempPath, this.unresolvedFilePath);
    } catch (err: any) {
      logger.error('STORAGE', `Failed to save unresolved outbox items: ${err?.message || err}`);
    }
  }

  /**
   * Enqueue a durable status update event for backend synchronization.
   */
  public enqueue(item: Omit<OutboxItem, 'id' | 'createdAt' | 'createdSeq' | 'nextAttemptAt' | 'attemptCount'>): OutboxItem {
    const seq = this.nextSeq++;
    const fullItem: OutboxItem = {
      ...item,
      id: `${item.jobId}_${item.status}_${Date.now()}_${seq}`,
      createdAt: new Date().toISOString(),
      createdSeq: seq,
      nextAttemptAt: Date.now(), // eligible immediately
      attemptCount: 0
    };

    this.items.set(fullItem.id, fullItem);
    this.saveToDisk();

    logger.info('NETWORK', `[Outbox] Enqueued durable status update for job ${fullItem.jobId}: status=${fullItem.status}, event=${fullItem.eventType}`);

    // Trigger immediate flush attempt if client available and online
    if (this.networkAvailable) {
      void this.flush();
    }

    return fullItem;
  }

  public startWorker(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
    // Check outbox every 3 seconds
    this.timer = setInterval(() => {
      if (this.networkAvailable) {
        void this.flush();
      }
    }, 3000);
    if (this.timer.unref) {
      this.timer.unref();
    }
  }

  public stopWorker(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public getPendingCount(): number {
    return this.items.size;
  }

  public hasPendingJobSync(jobId: string): boolean {
    for (const item of this.items.values()) {
      if (item.jobId === jobId) return true;
    }
    return false;
  }

  public getUnresolvedCount(): number {
    return this.unresolvedItems.size;
  }

  public getUnresolvedItems(): UnresolvedOutboxItem[] {
    return Array.from(this.unresolvedItems.values());
  }

  public hasUnresolvedJobSync(jobId: string): boolean {
    for (const item of this.unresolvedItems.values()) {
      if (item.jobId === jobId) return true;
    }
    return false;
  }

  public clearUnresolvedItem(id: string): boolean {
    const removed = this.unresolvedItems.delete(id);
    if (removed) {
      this.saveUnresolvedToDisk();
    }
    return removed;
  }

  private preserveUnresolvedCriticalEvent(item: OutboxItem, reason: string, httpStatus?: number): void {
    const unresolved: UnresolvedOutboxItem = {
      ...item,
      preservedAt: new Date().toISOString(),
      httpStatus,
      failureReason: reason,
      resolutionState: 'UNRESOLVED_RECONCILIATION'
    };
    this.unresolvedItems.set(unresolved.id, unresolved);
    this.saveUnresolvedToDisk();
    this.items.delete(item.id);
    this.saveToDisk();

    logger.error(
      'NETWORK',
      `[Outbox] CRITICAL event for job ${item.jobId} (${item.status}) could not be auto-synced (${httpStatus ? `HTTP ${httpStatus}` : 'retries exhausted'}): ${reason}. Preserved in unresolved reconciliation ledger for operator verification.`
    );
  }

  /**
   * Flushes eligible pending items to backend in strict per-job FIFO sequence so
   * later terminal updates (e.g. COMPLETED) never leapfrog earlier DOWNLOADING/PRINTING updates.
   */
  public async flush(): Promise<void> {
    if (this.activeFlushPromise) {
      return this.activeFlushPromise;
    }
    if (!this.networkAvailable || !this.apiClient || this.items.size === 0) {
      return;
    }

    const flushPromise = this.executeFlush().finally(() => {
      if (this.activeFlushPromise === flushPromise) {
        this.activeFlushPromise = null;
      }
    });
    this.activeFlushPromise = flushPromise;
    return flushPromise;
  }

  private async executeFlush(): Promise<void> {
    if (!this.networkAvailable || !this.apiClient || this.items.size === 0) {
      return;
    }

    const now = Date.now();
    const orderedItems = Array.from(this.items.values()).sort((a, b) => {
      const seqDiff = (a.createdSeq || 0) - (b.createdSeq || 0);
      if (seqDiff !== 0) return seqDiff;
      return Date.parse(a.createdAt) - Date.parse(b.createdAt);
    });

    const blockedJobIds = new Set<string>();

    for (const item of orderedItems) {
      if (blockedJobIds.has(item.jobId)) {
        continue;
      }
      if (item.nextAttemptAt > now) {
        // Strict per-job FIFO: do not dispatch later status updates while an earlier update is in backoff
        blockedJobIds.add(item.jobId);
        continue;
      }

      try {
        const res = await this.apiClient.updateJobStatus(
          item.jobId,
          item.status as any,
          item.errorMessage,
          item.printerName,
          item.retrySafe,
          item.pagesPrinted,
          item.spoolerJobId
        );

        if (res.success) {
          logger.info('NETWORK', `[Outbox] Successfully synchronized status ${item.status} for job ${item.jobId} to backend (attempts: ${item.attemptCount + 1}).`);
          this.items.delete(item.id);
          this.saveToDisk();
        } else if (res.httpStatus && [400, 404, 409].includes(res.httpStatus)) {
          if (isCriticalOutboxStatus(item.status)) {
            // NEVER drop terminal or reconciliation updates for paid jobs; preserve for reconciliation
            this.preserveUnresolvedCriticalEvent(
              item,
              res.error || `Rejected with HTTP ${res.httpStatus}`,
              res.httpStatus
            );
          } else if (res.httpStatus === 409 && INTERMEDIATE_PROGRESS_STATUSES.has(item.status)) {
            // Intermediate progress update superseded by newer backend state — safe to unblock later events
            logger.warn(
              'NETWORK',
              `[Outbox] Dropping superseded intermediate progress update (${item.status}) for job ${item.jobId} (HTTP 409): ${res.error || 'Server state already advanced'}`
            );
            this.items.delete(item.id);
            this.saveToDisk();
          } else {
            this.preserveUnresolvedCriticalEvent(
              item,
              res.error || `Rejected with HTTP ${res.httpStatus}`,
              res.httpStatus
            );
          }
        } else {
          this.handleSyncFailure(item, res.error || 'Server rejected status update');
          blockedJobIds.add(item.jobId);
        }
      } catch (err: any) {
        const errMsg = err?.message || String(err);
        this.handleSyncFailure(item, errMsg);
        blockedJobIds.add(item.jobId);
      }
    }
  }

  private handleSyncFailure(item: OutboxItem, reason: string): void {
    item.attemptCount++;
    if (item.attemptCount >= 240) {
      if (isCriticalOutboxStatus(item.status)) {
        this.preserveUnresolvedCriticalEvent(
          item,
          `Exhausted ${item.attemptCount} sync attempts: ${reason}`
        );
      } else {
        logger.warn(
          'NETWORK',
          `[Outbox] Expiring intermediate progress update for job ${item.jobId} (${item.status}) after ${item.attemptCount} attempts: ${reason}`
        );
        this.items.delete(item.id);
        this.saveToDisk();
      }
      return;
    }
    // Exponential backoff: 1s, 2s, 4s, 8s, 16s, bounded at 30s
    const delayMs = Math.min(30000, 1000 * Math.pow(2, Math.min(item.attemptCount, 5)));
    item.nextAttemptAt = Date.now() + delayMs;
    this.saveToDisk();

    logger.warn('NETWORK', `[Outbox] Local print status preserved; backend sync failed for job ${item.jobId} (attempt ${item.attemptCount}): ${reason}. Next retry in ${Math.round(delayMs / 1000)}s.`);
  }
}

export const outboxManager = OutboxManager.getInstance();
