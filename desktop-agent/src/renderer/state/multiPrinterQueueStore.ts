import {
  DiscoveredPrinter,
  JobPrintStatus,
  PrintJobItem,
  PrinterQueueItem,
  PrinterQueueState
} from '../types/agent';
import { isVirtualPrinter } from '../utils/printerFilter';

export type PrinterVisualStatus =
  | 'READY'
  | 'PRINTING'
  | 'DOWNLOADING'
  | 'OFFLINE'
  | 'PAUSED'
  | 'ERROR'
  | 'UNKNOWN';

export interface PrinterQueueViewModel {
  printerId: string;
  printerName: string;
  displayName: string;
  physicalDeviceId: string;
  isOnline: boolean;
  isQueuePaused: boolean;
  status: PrinterVisualStatus;
  capabilities: {
    paperSizes: string[];
    supportsColor: boolean | null;
    supportsDuplex: boolean | null;
  };
  activeJob?: PrintJobItem;
  waitingJobs: PrinterQueueItem[];
  failedJobs: PrintJobItem[];
  completedJobs: PrintJobItem[];
  completedCount: number;
  failedCount: number;
  lastCompletedJob?: PrintJobItem;
  recentlyCompletedJob?: {
    job: PrintJobItem;
    completedAt: number;
  };
  updatedAt: string;
}

export interface MultiPrinterQueueStoreState {
  printersById: Record<string, PrinterQueueViewModel>;
  printerOrder: string[];
  jobsById: Record<string, PrintJobItem>;
  knownJobIds: Record<string, true>;
  newlyArrivedJobIds: Record<string, number>;
  recentlyCompletedByPrinter: Record<string, { job: PrintJobItem; completedAt: number }>;
  lastSnapshotVersion: number;
  hasHydrated: boolean;
}

export type QueueRealtimeEvent =
  | { type: 'printer_connected'; printer: DiscoveredPrinter }
  | { type: 'printer_disconnected'; printerName: string }
  | { type: 'job_received'; job: PrintJobItem }
  | { type: 'job_queued'; job: PrintJobItem }
  | { type: 'job_started'; job: PrintJobItem }
  | { type: 'job_status_changed'; job: PrintJobItem }
  | { type: 'job_completed'; job: PrintJobItem }
  | { type: 'job_failed'; job: PrintJobItem }
  | { type: 'job_cancelled'; job: PrintJobItem };

const STATUS_STAGE_RANK: Record<JobPrintStatus, number> = {
  QUEUED: 10,
  ASSIGNED: 12,
  PAUSED: 12,
  DOWNLOADING: 20,
  PRINTING: 30,
  SUBMITTED_TO_SPOOLER: 35,
  AWAITING_RECONCILIATION: 38,
  MANUAL_ATTENTION: 45,
  REQUIRES_ATTENTION: 45,
  FAILED: 50,
  CANCELLED: 50,
  COMPLETED: 60
};

export const ACTIVE_JOB_STATUSES = new Set<JobPrintStatus>([
  'DOWNLOADING',
  'PRINTING',
  'SUBMITTED_TO_SPOOLER'
]);

export const WAITING_JOB_STATUSES = new Set<JobPrintStatus>([
  'QUEUED',
  'ASSIGNED',
  'PAUSED'
]);

export const FAILED_JOB_STATUSES = new Set<JobPrintStatus>([
  'FAILED',
  'CANCELLED',
  'MANUAL_ATTENTION',
  'REQUIRES_ATTENTION',
  'AWAITING_RECONCILIATION'
]);

export const NEW_JOB_HIGHLIGHT_MS = 3200;
export const COMPLETION_BADGE_MS = 2800;

export function createInitialQueueStoreState(): MultiPrinterQueueStoreState {
  return {
    printersById: {},
    printerOrder: [],
    jobsById: {},
    knownJobIds: {},
    newlyArrivedJobIds: {},
    recentlyCompletedByPrinter: {},
    lastSnapshotVersion: 0,
    hasHydrated: false
  };
}

function parseTimestamp(iso?: string): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Determines whether an incoming job update should replace the existing job record.
 * Protects UI against duplicate, stale, or out-of-order real-time events while still
 * allowing legitimate state transitions such as pause/resume and explicit safe retry.
 */
export function isNewerJobState(
  existing: PrintJobItem | undefined,
  incoming: PrintJobItem
): boolean {
  if (!existing) return true;

  const existingTime = parseTimestamp(existing.updatedAt || existing.createdAt);
  const incomingTime = parseTimestamp(incoming.updatedAt || incoming.createdAt);

  const existingRetry = existing.retryCount ?? 0;
  const incomingRetry = incoming.retryCount ?? 0;

  // Exact duplicate event check (same status, retry, timestamp, progress, printer, error)
  if (
    existing.printStatus === incoming.printStatus &&
    existingRetry === incomingRetry &&
    existingTime === incomingTime &&
    existing.printerName === incoming.printerName &&
    existing.downloadProgress === incoming.downloadProgress &&
    existing.printProgress === incoming.printProgress &&
    existing.spoolerJobId === incoming.spoolerJobId &&
    existing.errorMessage === incoming.errorMessage &&
    existing.retrySafe === incoming.retrySafe
  ) {
    return false;
  }

  // An explicit safe retry increments retryCount or moves a failed job back to QUEUED/ASSIGNED
  // with a strictly newer timestamp.
  if (incomingRetry > existingRetry) {
    return true;
  }
  if (
    FAILED_JOB_STATUSES.has(existing.printStatus) &&
    WAITING_JOB_STATUSES.has(incoming.printStatus) &&
    incomingTime > existingTime
  ) {
    return true;
  }

  // Pause <-> Resume transition on waiting jobs
  if (
    WAITING_JOB_STATUSES.has(existing.printStatus) &&
    WAITING_JOB_STATUSES.has(incoming.printStatus)
  ) {
    return incomingTime >= existingTime;
  }

  // Reject strictly older timestamps unless stage rank genuinely advanced without a clock bump
  if (incomingTime > 0 && existingTime > 0 && incomingTime < existingTime) {
    return false;
  }

  const existingRank = STATUS_STAGE_RANK[existing.printStatus] ?? 0;
  const incomingRank = STATUS_STAGE_RANK[incoming.printStatus] ?? 0;

  // Never regress a COMPLETED job back to an earlier stage
  if (existing.printStatus === 'COMPLETED' && incoming.printStatus !== 'COMPLETED') {
    return false;
  }

  // Never regress a PRINTING/SUBMITTED job back to QUEUED unless it's a newer retry or offline re-queue
  if (incomingRank < existingRank) {
    // Allow main process re-queueing an active job when a printer disconnects ONLY if timestamp is strictly newer
    if (
      ACTIVE_JOB_STATUSES.has(existing.printStatus) &&
      WAITING_JOB_STATUSES.has(incoming.printStatus) &&
      incomingTime > existingTime
    ) {
      return true;
    }
    return false;
  }

  return true;
}

function sortWaitingJobsFifo(items: PrinterQueueItem[]): PrinterQueueItem[] {
  const deduped = new Map<string, PrinterQueueItem>();
  for (const item of items) {
    if (!item?.job?.id) continue;
    const prev = deduped.get(item.job.id);
    if (!prev || isNewerJobState(prev.job, item.job)) {
      deduped.set(item.job.id, item);
    }
  }

  const sorted = Array.from(deduped.values()).sort((a, b) => {
    const aCreated = parseTimestamp(a.job.createdAt);
    const bCreated = parseTimestamp(b.job.createdAt);
    if (aCreated !== bCreated) return aCreated - bCreated;
    if (a.queuePosition !== b.queuePosition) return a.queuePosition - b.queuePosition;
    return a.job.id.localeCompare(b.job.id);
  });

  return sorted.map((item, idx) => ({
    queuePosition: idx + 1,
    job: item.job
  }));
}

function sortRecentJobsDesc(jobs: PrintJobItem[], maxItems = 20): PrintJobItem[] {
  const deduped = new Map<string, PrintJobItem>();
  for (const job of jobs) {
    if (!job?.id) continue;
    const prev = deduped.get(job.id);
    if (!prev || isNewerJobState(prev, job)) {
      deduped.set(job.id, job);
    }
  }
  return Array.from(deduped.values())
    .sort((a, b) => {
      const aTime = parseTimestamp(a.updatedAt || a.createdAt);
      const bTime = parseTimestamp(b.updatedAt || b.createdAt);
      if (aTime !== bTime) return bTime - aTime;
      return b.id.localeCompare(a.id);
    })
    .slice(0, maxItems);
}

function derivePrinterVisualStatus(
  isOnline: boolean,
  isQueuePaused: boolean,
  rawStatus: string | undefined,
  activeJob: PrintJobItem | undefined
): PrinterVisualStatus {
  if (!isOnline || rawStatus === 'OFFLINE') return 'OFFLINE';
  if (rawStatus === 'ERROR') return 'ERROR';
  if (isQueuePaused || rawStatus === 'PAUSED') return 'PAUSED';
  if (activeJob) {
    if (activeJob.printStatus === 'DOWNLOADING') return 'DOWNLOADING';
    return 'PRINTING';
  }
  if (rawStatus === 'UNKNOWN') return 'UNKNOWN';
  return 'READY';
}

function isSameJobVisual(a?: PrintJobItem, b?: PrintJobItem): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.id === b.id &&
    a.printStatus === b.printStatus &&
    a.updatedAt === b.updatedAt &&
    a.downloadProgress === b.downloadProgress &&
    a.printProgress === b.printProgress &&
    a.spoolerJobId === b.spoolerJobId &&
    a.errorMessage === b.errorMessage &&
    a.retryCount === b.retryCount &&
    a.retrySafe === b.retrySafe
  );
}

function isSamePrinterViewModel(a: PrinterQueueViewModel | undefined, b: PrinterQueueViewModel): boolean {
  if (!a) return false;
  if (
    a.printerId !== b.printerId ||
    a.displayName !== b.displayName ||
    a.isOnline !== b.isOnline ||
    a.isQueuePaused !== b.isQueuePaused ||
    a.status !== b.status ||
    a.completedCount !== b.completedCount ||
    a.failedCount !== b.failedCount ||
    !isSameJobVisual(a.activeJob, b.activeJob) ||
    !isSameJobVisual(a.lastCompletedJob, b.lastCompletedJob) ||
    a.recentlyCompletedJob?.job.id !== b.recentlyCompletedJob?.job.id ||
    a.recentlyCompletedJob?.completedAt !== b.recentlyCompletedJob?.completedAt ||
    a.waitingJobs.length !== b.waitingJobs.length ||
    a.failedJobs.length !== b.failedJobs.length ||
    a.completedJobs.length !== b.completedJobs.length
  ) {
    return false;
  }

  for (let i = 0; i < a.waitingJobs.length; i++) {
    if (
      a.waitingJobs[i].queuePosition !== b.waitingJobs[i].queuePosition ||
      !isSameJobVisual(a.waitingJobs[i].job, b.waitingJobs[i].job)
    ) {
      return false;
    }
  }
  for (let i = 0; i < a.failedJobs.length; i++) {
    if (!isSameJobVisual(a.failedJobs[i], b.failedJobs[i])) return false;
  }
  for (let i = 0; i < a.completedJobs.length; i++) {
    if (!isSameJobVisual(a.completedJobs[i], b.completedJobs[i])) return false;
  }
  return true;
}

/**
 * Reconciles an authoritative queue snapshot from the Electron main process (on startup,
 * IPC push, reconnect, or agent restart) into the normalized renderer store.
 * Preserves structural sharing for unchanged printers so untouched React.memo printer containers
 * do not re-render.
 */
export function reconcileQueueSnapshot(
  prevState: MultiPrinterQueueStoreState,
  rawQueues: PrinterQueueState[],
  rawPrinters: DiscoveredPrinter[] = [],
  rawAllJobs: PrintJobItem[] = [],
  now: number = Date.now()
): MultiPrinterQueueStoreState {
  // Check snapshot version to ignore stale out-of-order snapshots
  const incomingVersion = rawQueues.reduce(
    (max, q) => Math.max(max, q.snapshotVersion ?? 0),
    0
  );
  if (
    incomingVersion > 0 &&
    prevState.lastSnapshotVersion > 0 &&
    incomingVersion < prevState.lastSnapshotVersion
  ) {
    return prevState;
  }

  const physicalQueues = (rawQueues || []).filter((q) => !isVirtualPrinter(q.printerName));
  const physicalPrinters = (rawPrinters || []).filter((p) => !isVirtualPrinter(p));

  const printerInfoByName = new Map<string, DiscoveredPrinter>();
  for (const p of physicalPrinters) {
    printerInfoByName.set(p.name, p);
  }

  // Merge all known jobs from snapshot + rawAllJobs (authoritative snapshot wins for existing IDs if newer)
  const nextJobsById: Record<string, PrintJobItem> = { ...prevState.jobsById };
  const mergeJob = (job: PrintJobItem | undefined) => {
    if (!job?.id) return;
    const existing = nextJobsById[job.id];
    if (!existing || isNewerJobState(existing, job)) {
      nextJobsById[job.id] = job;
    }
  };

  for (const job of rawAllJobs || []) {
    mergeJob(job);
  }
  for (const q of physicalQueues) {
    mergeJob(q.currentJob);
    for (const item of q.waitingQueue || []) mergeJob(item.job);
    for (const job of q.completedJobs || []) mergeJob(job);
    for (const job of q.failedJobs || []) mergeJob(job);
    mergeJob(q.lastCompletedJob);
  }

  // Build candidate printer list (from authoritative queues; fallback to discovered physical printers if queues haven't arrived yet)
  const queueByName = new Map<string, PrinterQueueState>();
  for (const q of physicalQueues) {
    queueByName.set(q.printerName, q);
  }

  const orderedNames: string[] = [];
  const seenNames = new Set<string>();
  for (const q of physicalQueues) {
    if (!seenNames.has(q.printerName)) {
      seenNames.add(q.printerName);
      orderedNames.push(q.printerName);
    }
  }
  // If no queue snapshots yet, fall back to discovered physical printers so connected printers are still visible
  if (orderedNames.length === 0) {
    for (const p of physicalPrinters) {
      if (!seenNames.has(p.name)) {
        seenNames.add(p.name);
        orderedNames.push(p.name);
      }
    }
  }

  const nextKnownJobIds: Record<string, true> = { ...prevState.knownJobIds };
  const nextNewlyArrived: Record<string, number> = {};
  for (const [jobId, ts] of Object.entries(prevState.newlyArrivedJobIds)) {
    if (now - ts < NEW_JOB_HIGHLIGHT_MS) {
      nextNewlyArrived[jobId] = ts;
    }
  }

  const nextRecentlyCompleted: Record<string, { job: PrintJobItem; completedAt: number }> = {};
  for (const [printerId, entry] of Object.entries(prevState.recentlyCompletedByPrinter)) {
    if (now - entry.completedAt < COMPLETION_BADGE_MS) {
      nextRecentlyCompleted[printerId] = entry;
    }
  }

  const nextPrintersById: Record<string, PrinterQueueViewModel> = {};

  for (const printerName of orderedNames) {
    const q = queueByName.get(printerName);
    const discovered = printerInfoByName.get(printerName);
    const prevPrinter = prevState.printersById[printerName];

    const isOnline = q ? q.isOnline : discovered ? discovered.isOnline : true;
    const isQueuePaused = q ? q.isQueuePaused : false;

    // Collect waiting jobs strictly for this printer
    let rawWaiting: PrinterQueueItem[] = [];
    if (q) {
      rawWaiting = (q.waitingQueue || []).map((item) => ({
        queuePosition: item.queuePosition,
        job: nextJobsById[item.job.id] || item.job
      }));
    } else {
      const printerWaiting = (rawAllJobs || []).filter(
        (j) => j.printerName === printerName && WAITING_JOB_STATUSES.has(j.printStatus)
      );
      rawWaiting = printerWaiting.map((job, idx) => ({
        queuePosition: idx + 1,
        job: nextJobsById[job.id] || job
      }));
    }

    // Active job: offline printer must immediately stop showing active printing visual
    let activeJob: PrintJobItem | undefined = undefined;
    if (isOnline) {
      const candidateActive = q
        ? q.currentJob
          ? nextJobsById[q.currentJob.id] || q.currentJob
          : undefined
        : (rawAllJobs || []).find(
            (j) => j.printerName === printerName && ACTIVE_JOB_STATUSES.has(j.printStatus)
          );
      if (candidateActive && ACTIVE_JOB_STATUSES.has(candidateActive.printStatus)) {
        activeJob = candidateActive;
      }
    }

    // Ensure activeJob is never duplicated inside waitingJobs
    const waitingJobs = sortWaitingJobsFifo(
      rawWaiting.filter((item) => item.job.id !== activeJob?.id && WAITING_JOB_STATUSES.has(item.job.printStatus))
    );

    // Completed & failed jobs for this printer
    const completedSource: PrintJobItem[] = q?.completedJobs
      ? q.completedJobs.map((j) => nextJobsById[j.id] || j)
      : (rawAllJobs || []).filter((j) => j.printerName === printerName && j.printStatus === 'COMPLETED');
    const completedJobs = sortRecentJobsDesc(completedSource, 20);

    const failedSource: PrintJobItem[] = q?.failedJobs
      ? q.failedJobs.map((j) => nextJobsById[j.id] || j)
      : (rawAllJobs || []).filter((j) => j.printerName === printerName && FAILED_JOB_STATUSES.has(j.printStatus));
    const failedJobs = sortRecentJobsDesc(failedSource, 20);

    const lastCompletedJob = q?.lastCompletedJob
      ? nextJobsById[q.lastCompletedJob.id] || q.lastCompletedJob
      : completedJobs[0];

    // Detect newly arrived waiting jobs (after initial hydration) for subtle bottom insertion highlight
    for (const item of waitingJobs) {
      if (prevState.hasHydrated && !prevState.knownJobIds[item.job.id]) {
        nextNewlyArrived[item.job.id] = now;
      }
      nextKnownJobIds[item.job.id] = true;
    }
    if (activeJob) {
      nextKnownJobIds[activeJob.id] = true;
    }
    for (const cJob of completedJobs) nextKnownJobIds[cJob.id] = true;
    for (const fJob of failedJobs) nextKnownJobIds[fJob.id] = true;

    // Detect an active job transitioning to COMPLETED so we can trigger the brief completion indicator
    if (prevPrinter?.activeJob) {
      const prevActiveId = prevPrinter.activeJob.id;
      const latestRecord = nextJobsById[prevActiveId];
      if (
        latestRecord?.printStatus === 'COMPLETED' &&
        activeJob?.id !== prevActiveId
      ) {
        nextRecentlyCompleted[printerName] = {
          job: latestRecord,
          completedAt: now
        };
      }
    }

    const status = derivePrinterVisualStatus(isOnline, isQueuePaused, q?.status || discovered?.status, activeJob);

    const candidateViewModel: PrinterQueueViewModel = {
      printerId: printerName,
      printerName,
      displayName: q?.displayName || discovered?.displayName || printerName,
      physicalDeviceId: q?.physicalDeviceId || discovered?.portName || printerName,
      isOnline,
      isQueuePaused,
      status,
      capabilities: q?.capabilities || discovered?.capabilities || {
        paperSizes: ['A4'],
        supportsColor: false,
        supportsDuplex: false
      },
      activeJob,
      waitingJobs,
      failedJobs,
      completedJobs,
      completedCount: q?.completedCount ?? completedJobs.length,
      failedCount: q?.failedCount ?? failedJobs.length,
      lastCompletedJob,
      recentlyCompletedJob: nextRecentlyCompleted[printerName],
      updatedAt: q?.updatedAt || new Date(now).toISOString()
    };

    // Structural sharing: preserve exact reference if nothing visually changed for this printer
    nextPrintersById[printerName] = isSamePrinterViewModel(prevPrinter, candidateViewModel)
      ? prevPrinter!
      : candidateViewModel;
  }

  return {
    printersById: nextPrintersById,
    printerOrder: orderedNames,
    jobsById: nextJobsById,
    knownJobIds: nextKnownJobIds,
    newlyArrivedJobIds: nextNewlyArrived,
    recentlyCompletedByPrinter: nextRecentlyCompleted,
    lastSnapshotVersion: Math.max(prevState.lastSnapshotVersion, incomingVersion),
    hasHydrated: true
  };
}

/**
 * Applies an incremental real-time event cleanly and idempotently.
 * ONLY updates the single affected printer's view model reference so untouched
 * printer containers never re-render.
 */
export function applyRealtimeEvent(
  prevState: MultiPrinterQueueStoreState,
  event: QueueRealtimeEvent,
  now: number = Date.now()
): MultiPrinterQueueStoreState {
  if (event.type === 'printer_connected') {
    const printer = event.printer;
    if (isVirtualPrinter(printer)) return prevState;

    const existing = prevState.printersById[printer.name];
    const nextOrder = prevState.printerOrder.includes(printer.name)
      ? prevState.printerOrder
      : [...prevState.printerOrder, printer.name];

    const updatedPrinter: PrinterQueueViewModel = existing
      ? {
          ...existing,
          displayName: printer.displayName || existing.displayName,
          isOnline: printer.isOnline,
          status: derivePrinterVisualStatus(
            printer.isOnline,
            existing.isQueuePaused,
            printer.status,
            printer.isOnline ? existing.activeJob : undefined
          ),
          activeJob: printer.isOnline ? existing.activeJob : undefined,
          capabilities: printer.capabilities || existing.capabilities,
          updatedAt: new Date(now).toISOString()
        }
      : {
          printerId: printer.name,
          printerName: printer.name,
          displayName: printer.displayName || printer.name,
          physicalDeviceId: printer.portName || printer.name,
          isOnline: printer.isOnline,
          isQueuePaused: false,
          status: derivePrinterVisualStatus(printer.isOnline, false, printer.status, undefined),
          capabilities: printer.capabilities || {
            paperSizes: ['A4'],
            supportsColor: false,
            supportsDuplex: false
          },
          activeJob: undefined,
          waitingJobs: [],
          failedJobs: [],
          completedJobs: [],
          completedCount: 0,
          failedCount: 0,
          updatedAt: new Date(now).toISOString()
        };

    if (existing && isSamePrinterViewModel(existing, updatedPrinter)) {
      return prevState;
    }

    return {
      ...prevState,
      printerOrder: nextOrder,
      printersById: {
        ...prevState.printersById,
        [printer.name]: updatedPrinter
      },
      hasHydrated: true
    };
  }

  if (event.type === 'printer_disconnected') {
    const existing = prevState.printersById[event.printerName];
    if (!existing) return prevState;
    if (!existing.isOnline && !existing.activeJob && existing.status === 'OFFLINE') {
      return prevState;
    }

    // Immediately stop active printing visual while preserving waitingJobs
    const updatedPrinter: PrinterQueueViewModel = {
      ...existing,
      isOnline: false,
      status: 'OFFLINE',
      activeJob: undefined,
      updatedAt: new Date(now).toISOString()
    };

    return {
      ...prevState,
      printersById: {
        ...prevState.printersById,
        [event.printerName]: updatedPrinter
      }
    };
  }

  // Job events
  const incomingJob = event.job;
  if (!incomingJob?.id) return prevState;

  const existingJob = prevState.jobsById[incomingJob.id];
  if (!isNewerJobState(existingJob, incomingJob)) {
    return prevState;
  }

  const targetPrinterName = incomingJob.printerName || existingJob?.printerName;
  if (!targetPrinterName || isVirtualPrinter(targetPrinterName)) {
    return {
      ...prevState,
      jobsById: {
        ...prevState.jobsById,
        [incomingJob.id]: incomingJob
      },
      knownJobIds: {
        ...prevState.knownJobIds,
        [incomingJob.id]: true
      }
    };
  }

  const existingPrinter = prevState.printersById[targetPrinterName];
  if (!existingPrinter) {
    return {
      ...prevState,
      jobsById: {
        ...prevState.jobsById,
        [incomingJob.id]: incomingJob
      },
      knownJobIds: {
        ...prevState.knownJobIds,
        [incomingJob.id]: true
      }
    };
  }

  const nextJobsById = {
    ...prevState.jobsById,
    [incomingJob.id]: incomingJob
  };
  const nextKnownJobIds = {
    ...prevState.knownJobIds,
    [incomingJob.id]: true as const
  };
  const nextNewlyArrived = { ...prevState.newlyArrivedJobIds };
  const nextRecentlyCompleted = { ...prevState.recentlyCompletedByPrinter };

  let nextActiveJob = existingPrinter.activeJob;
  let nextWaiting = existingPrinter.waitingJobs.filter((item) => item.job.id !== incomingJob.id);
  let nextCompleted = existingPrinter.completedJobs.filter((j) => j.id !== incomingJob.id);
  let nextFailed = existingPrinter.failedJobs.filter((j) => j.id !== incomingJob.id);
  let nextCompletedCount = existingPrinter.completedCount;
  let nextFailedCount = existingPrinter.failedCount;
  let nextLastCompleted = existingPrinter.lastCompletedJob;

  if (WAITING_JOB_STATUSES.has(incomingJob.printStatus)) {
    if (nextActiveJob?.id === incomingJob.id) {
      nextActiveJob = undefined;
    }
    nextWaiting = sortWaitingJobsFifo([
      ...nextWaiting,
      { queuePosition: nextWaiting.length + 1, job: incomingJob }
    ]);
    if (prevState.hasHydrated && !prevState.knownJobIds[incomingJob.id]) {
      nextNewlyArrived[incomingJob.id] = now;
    }
    // If retrying a previously failed job, decrement failed count safely
    if (existingJob && FAILED_JOB_STATUSES.has(existingJob.printStatus)) {
      nextFailedCount = Math.max(0, nextFailedCount - 1);
    }
  } else if (ACTIVE_JOB_STATUSES.has(incomingJob.printStatus)) {
    if (existingPrinter.isOnline) {
      nextActiveJob = incomingJob;
    }
  } else if (incomingJob.printStatus === 'COMPLETED') {
    if (nextActiveJob?.id === incomingJob.id) {
      nextActiveJob = undefined;
    }
    if (existingJob?.printStatus !== 'COMPLETED') {
      nextCompletedCount += 1;
    }
    nextCompleted = sortRecentJobsDesc([incomingJob, ...nextCompleted], 20);
    nextLastCompleted = incomingJob;
    nextRecentlyCompleted[targetPrinterName] = {
      job: incomingJob,
      completedAt: now
    };
  } else if (FAILED_JOB_STATUSES.has(incomingJob.printStatus)) {
    if (nextActiveJob?.id === incomingJob.id) {
      nextActiveJob = undefined;
    }
    if (!existingJob || !FAILED_JOB_STATUSES.has(existingJob.printStatus)) {
      nextFailedCount += 1;
    }
    nextFailed = sortRecentJobsDesc([incomingJob, ...nextFailed], 20);
  }

  const nextWaitingNormalized = sortWaitingJobsFifo(nextWaiting);

  const nextStatus = derivePrinterVisualStatus(
    existingPrinter.isOnline,
    existingPrinter.isQueuePaused,
    existingPrinter.isOnline ? undefined : 'OFFLINE',
    nextActiveJob
  );

  const updatedPrinter: PrinterQueueViewModel = {
    ...existingPrinter,
    activeJob: nextActiveJob,
    waitingJobs: nextWaitingNormalized,
    completedJobs: nextCompleted,
    failedJobs: nextFailed,
    completedCount: nextCompletedCount,
    failedCount: nextFailedCount,
    lastCompletedJob: nextLastCompleted,
    recentlyCompletedJob: nextRecentlyCompleted[targetPrinterName],
    status: nextStatus,
    updatedAt: incomingJob.updatedAt || new Date(now).toISOString()
  };

  // If the job switched printers, also remove it from the previous printer
  const nextPrintersById: Record<string, PrinterQueueViewModel> = {
    ...prevState.printersById,
    [targetPrinterName]: updatedPrinter
  };

  if (existingJob?.printerName && existingJob.printerName !== targetPrinterName) {
    const oldPrinter = prevState.printersById[existingJob.printerName];
    if (oldPrinter) {
      const cleanedActive = oldPrinter.activeJob?.id === incomingJob.id ? undefined : oldPrinter.activeJob;
      const cleanedWaiting = sortWaitingJobsFifo(
        oldPrinter.waitingJobs.filter((item) => item.job.id !== incomingJob.id)
      );
      nextPrintersById[existingJob.printerName] = {
        ...oldPrinter,
        activeJob: cleanedActive,
        waitingJobs: cleanedWaiting,
        status: derivePrinterVisualStatus(
          oldPrinter.isOnline,
          oldPrinter.isQueuePaused,
          oldPrinter.isOnline ? undefined : 'OFFLINE',
          cleanedActive
        )
      };
    }
  }

  return {
    ...prevState,
    printersById: nextPrintersById,
    jobsById: nextJobsById,
    knownJobIds: nextKnownJobIds,
    newlyArrivedJobIds: nextNewlyArrived,
    recentlyCompletedByPrinter: nextRecentlyCompleted
  };
}

/**
 * Purges expired transient visual flags (new-job highlight, brief completion badge)
 * without touching authoritative job or printer state.
 */
export function expireVisualHighlights(
  prevState: MultiPrinterQueueStoreState,
  now: number = Date.now()
): MultiPrinterQueueStoreState {
  let changed = false;

  const nextNewlyArrived: Record<string, number> = {};
  for (const [jobId, ts] of Object.entries(prevState.newlyArrivedJobIds)) {
    if (now - ts < NEW_JOB_HIGHLIGHT_MS) {
      nextNewlyArrived[jobId] = ts;
    } else {
      changed = true;
    }
  }

  const nextRecentlyCompleted: Record<string, { job: PrintJobItem; completedAt: number }> = {};
  let nextPrintersById = prevState.printersById;
  for (const [printerId, entry] of Object.entries(prevState.recentlyCompletedByPrinter)) {
    if (now - entry.completedAt < COMPLETION_BADGE_MS) {
      nextRecentlyCompleted[printerId] = entry;
    } else {
      changed = true;
      const printer = nextPrintersById[printerId];
      if (printer?.recentlyCompletedJob) {
        if (nextPrintersById === prevState.printersById) {
          nextPrintersById = { ...prevState.printersById };
        }
        nextPrintersById[printerId] = {
          ...printer,
          recentlyCompletedJob: undefined
        };
      }
    }
  }

  if (!changed) return prevState;

  return {
    ...prevState,
    printersById: nextPrintersById,
    newlyArrivedJobIds: nextNewlyArrived,
    recentlyCompletedByPrinter: nextRecentlyCompleted
  };
}

/**
 * Maps a raw PrintJobItem update from Electron IPC into a semantic QueueRealtimeEvent.
 */
export function mapJobUpdateToRealtimeEvent(job: PrintJobItem): QueueRealtimeEvent {
  if (job.printStatus === 'COMPLETED') {
    return { type: 'job_completed', job };
  }
  if (job.printStatus === 'CANCELLED') {
    return { type: 'job_cancelled', job };
  }
  if (FAILED_JOB_STATUSES.has(job.printStatus)) {
    return { type: 'job_failed', job };
  }
  if (ACTIVE_JOB_STATUSES.has(job.printStatus)) {
    return { type: 'job_started', job };
  }
  if (WAITING_JOB_STATUSES.has(job.printStatus)) {
    return { type: 'job_queued', job };
  }
  return { type: 'job_status_changed', job };
}
