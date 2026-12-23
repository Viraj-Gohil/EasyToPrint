/**
 * JobQueueManager: Per-printer FIFO queues for physical Windows printers.
 * Runtime queue reconciles with authoritative Supabase PostgreSQL backend state on startup.
 */
import fs from 'fs';
import { PrintJobItem, PrinterQueueState, PrinterQueueItem, PlanEntitlements, DiscoveredPrinter } from '../../renderer/types/agent.js';
import { ApiClient } from '../api/ApiClient.js';
import { WindowsPrinterManager } from '../printer/WindowsPrinterManager.js';
import { PrintSettingsAdapter } from '../printer/PrintSettingsAdapter.js';
import { localVault } from '../storage/LocalDataVault.js';
import { outboxManager } from '../storage/OutboxManager.js';
import { logger } from '../logger/AgentLogger.js';

export class JobQueueManager {
  private apiClient: ApiClient;
  private printerManager: WindowsPrinterManager;
  private activeJobs = new Map<string, PrintJobItem>(); // jobId -> job
  private printerProcessing = new Map<string, boolean>(); // printerName -> isProcessing
  private printerPaused = new Map<string, boolean>(); // printerName -> isPaused
  private physicalDeviceProcessing = new Map<string, string>(); // physicalDeviceId -> jobId
  private inFlightJobIds = new Set<string>();
  private onJobUpdateListener?: (job: PrintJobItem) => void;
  private onQueueStateChangeListener?: (queues: PrinterQueueState[]) => void;
  private activeDownloadsCount = 0;
  private maxConcurrentDownloads = 3;
  private entitlements: PlanEntitlements | null = null;
  private snapshotVersion = 0;

  constructor(apiClient: ApiClient, printerManager: WindowsPrinterManager) {
    this.apiClient = apiClient;
    this.printerManager = printerManager;
    outboxManager.setApiClient(apiClient);
  }

  public setOnJobUpdateListener(listener: (job: PrintJobItem) => void): void {
    this.onJobUpdateListener = listener;
  }

  public setOnQueueStateChangeListener(listener: (queues: PrinterQueueState[]) => void): void {
    this.onQueueStateChangeListener = listener;
  }

  public setEntitlements(entitlements: PlanEntitlements): void {
    this.entitlements = entitlements;
    this.notifyQueueStateChanged();
  }

  public getEntitlements(): PlanEntitlements | null {
    return this.entitlements;
  }

  public getPhysicalDeviceId(printerName: string): string {
    const cached = this.printerManager.getCachedPrinters().find((p) => p.name === printerName);
    if (cached) {
      const port = (cached.portName || '').trim().toUpperCase();
      const driver = (cached.driverName || '').trim().toUpperCase();
      if (port && port !== 'PORTPROMPT:' && port !== 'NUL:') {
        return `HW:${driver}:${port}`;
      }
    }
    return `PRN:${printerName.trim().toUpperCase()}`;
  }

  public reloadPendingJobs(): void {
    const allStored = localVault.getAllJobs();
    for (const job of allStored) {
      if (['QUEUED', 'ASSIGNED', 'DOWNLOADING', 'PRINTING', 'PAUSED'].includes(job.printStatus)) {
        if (job.printStatus === 'DOWNLOADING' || job.printStatus === 'PRINTING') {
          // If spooling was not confirmed, reset to QUEUED for safe retry
          if (!job.spoolSubmittedAt) {
            job.printStatus = 'QUEUED';
          } else {
            job.printStatus = 'AWAITING_RECONCILIATION';
            job.errorMessage = 'Agent restarted after spool submission; physical verification required.';
          }
        }
        this.activeJobs.set(job.id, job);
      }
    }
    this.notifyQueueStateChanged();
    void this.dispatchQueue();
  }

  public markManualAttention(job: PrintJobItem, message: string): void {
    job.printStatus = 'MANUAL_ATTENTION';
    job.retrySafe = false;
    job.errorMessage = message;
    job.updatedAt = new Date().toISOString();
    this.notify(job);
  }

  public isProcessingJob(): boolean {
    return Array.from(this.printerProcessing.values()).some((v) => v) || this.activeJobs.size > 0;
  }

  /**
   * P1-13: Returns true while any printer is actively downloading, spooling, or printing a job,
   * allowing the auto-updater to defer restarts without interrupting physical paper output.
   */
  public hasActivePrintJobs(): boolean {
    if (Array.from(this.printerProcessing.values()).some((v) => v)) {
      return true;
    }
    if (this.physicalDeviceProcessing.size > 0) {
      return true;
    }
    for (const job of this.activeJobs.values()) {
      if (
        job.printStatus === 'DOWNLOADING' ||
        job.printStatus === 'PRINTING' ||
        job.printStatus === 'SUBMITTED_TO_SPOOLER'
      ) {
        return true;
      }
    }
    return false;
  }

  public pausePrinterQueue(printerName: string): boolean {
    const name = printerName.trim();
    this.printerPaused.set(name, true);
    logger.info('QUEUE', `Printer queue "${name}" was PAUSED by shop operator.`);
    
    // Mark waiting jobs for this printer as PAUSED
    for (const job of this.activeJobs.values()) {
      if (job.printerName === name && (job.printStatus === 'QUEUED' || job.printStatus === 'ASSIGNED')) {
        job.printStatus = 'PAUSED';
        job.updatedAt = new Date().toISOString();
        localVault.saveJob(job);
      }
    }
    this.notifyQueueStateChanged();
    return true;
  }

  public resumePrinterQueue(printerName: string): boolean {
    const name = printerName.trim();
    this.printerPaused.set(name, false);
    logger.info('QUEUE', `Printer queue "${name}" was RESUMED.`);
    
    // Reset PAUSED jobs for this printer back to QUEUED
    for (const job of this.activeJobs.values()) {
      if (job.printerName === name && job.printStatus === 'PAUSED') {
        job.printStatus = 'QUEUED';
        job.updatedAt = new Date().toISOString();
        localVault.saveJob(job);
      }
    }
    this.notifyQueueStateChanged();
    void this.dispatchQueue();
    return true;
  }

  public isPrinterQueuePaused(printerName: string): boolean {
    return Boolean(this.printerPaused.get(printerName.trim()));
  }

  public getEffectiveFeatures(): {
    canAutoPrint: boolean;
    canMultipleQueues: boolean;
    canSmartPrinterSelection: boolean;
    canLoadBalancing: boolean;
    canQueueOptimization: boolean;
    canFailureMonitoring: boolean;
  } {
    const ent = this.entitlements || localVault.getEntitlements();
    const f: any = ent?.features || {};
    const plan = (ent?.plan || 'starter').toLowerCase();
    const isOperational = ent ? (ent.status === 'active' || (ent.status as string) === 'trial' || ent.status === 'trialing') : true;

    return {
      canAutoPrint: isOperational && (f.canAutoPrint ?? f.automaticPrinting ?? true),
      canMultipleQueues: f.canMultipleQueues ?? f.multipleQueues ?? (plan !== 'starter'),
      canSmartPrinterSelection: f.canSmartPrinterSelection ?? f.smartPrinterSelection ?? (plan !== 'starter'),
      canLoadBalancing: f.canLoadBalancing ?? f.loadBalancing ?? (plan === 'business'),
      canQueueOptimization: f.canQueueOptimization ?? f.queueOptimization ?? (plan === 'business'),
      canFailureMonitoring: f.canFailureMonitoring ?? f.printerFailureMonitoring ?? (plan === 'business')
    };
  }

  public getPrinterQueues(): PrinterQueueState[] {
    const config = localVault.getConfig();
    const registeredNames = (config.registeredPrinterNames || []).filter(
      (name) => !PrintSettingsAdapter.isVirtualPrinter(name)
    );
    const discoveredPrinters = this.printerManager
      .getCachedPrinters()
      .filter((p) => !PrintSettingsAdapter.isVirtualPrinter(p.name, p.driverName, p.portName));
    const allStoredJobs = localVault.getAllJobs();
    const features = this.getEffectiveFeatures();
    const canMultipleQueues = features.canMultipleQueues;

    // Prefer registered physical printers when present, otherwise show all discovered physical printers
    const activeRegistered = discoveredPrinters.filter((p) => registeredNames.includes(p.name));
    let targetPrinters = activeRegistered.length > 0 ? activeRegistered : discoveredPrinters;

    // STARTER TIER: Multiple printer queues blocked (only 1 active printer queue permitted)
    if (!canMultipleQueues && targetPrinters.length > 1) {
      const validSelected =
        config.selectedPrinterName &&
        !PrintSettingsAdapter.isVirtualPrinter(config.selectedPrinterName) &&
        targetPrinters.find((p) => p.name === config.selectedPrinterName);
      const primaryPrinter =
        validSelected ||
        targetPrinters.find((p) => p.isOnline && p.isDefault) ||
        targetPrinters.find((p) => p.isOnline) ||
        targetPrinters[0];
      if (primaryPrinter) {
        targetPrinters = [primaryPrinter];
      }
    }

    return targetPrinters.map((printer) => {
      const isPaused = Boolean(this.printerPaused.get(printer.name));
      const physicalDeviceId = this.getPhysicalDeviceId(printer.name);
      
      const printerJobs = Array.from(this.activeJobs.values()).filter(j => j.printerName === printer.name);
      
      const currentJob = printerJobs.find(j => 
        j.printStatus === 'PRINTING' || j.printStatus === 'DOWNLOADING' || j.printStatus === 'SUBMITTED_TO_SPOOLER'
      );

      const waitingJobsList = printerJobs
        .filter(j => j.printStatus === 'QUEUED' || j.printStatus === 'ASSIGNED' || j.printStatus === 'PAUSED')
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

      const waitingQueue: PrinterQueueItem[] = waitingJobsList.map((job, idx) => ({
        queuePosition: idx + 1,
        job
      }));

      const printerCompletedJobs = allStoredJobs
        .filter((j) => j.printerName === printer.name && j.printStatus === 'COMPLETED')
        .sort((a, b) => (Date.parse(b.updatedAt || b.createdAt) || 0) - (Date.parse(a.updatedAt || a.createdAt) || 0));

      const printerFailedJobs = allStoredJobs
        .filter(
          (j) =>
            j.printerName === printer.name &&
            (j.printStatus === 'FAILED' ||
              j.printStatus === 'CANCELLED' ||
              j.printStatus === 'MANUAL_ATTENTION' ||
              j.printStatus === 'REQUIRES_ATTENTION' ||
              j.printStatus === 'AWAITING_RECONCILIATION')
        )
        .sort((a, b) => (Date.parse(b.updatedAt || b.createdAt) || 0) - (Date.parse(a.updatedAt || a.createdAt) || 0));

      const completedCount = printerCompletedJobs.length;
      const failedCount = printerFailedJobs.length;
      const lastCompletedJob = printerCompletedJobs[0];
      const snapshotNow = new Date().toISOString();

      let status: 'READY' | 'PRINTING' | 'OFFLINE' | 'PAUSED' | 'BUSY' | 'ERROR' | 'UNKNOWN' = 'READY';
      if (!printer.isOnline || printer.status === 'OFFLINE') {
        status = 'OFFLINE';
      } else if (isPaused) {
        status = 'PAUSED';
      } else if (currentJob) {
        status = 'PRINTING';
      } else if (printer.status === 'BUSY' || printer.status === 'ERROR' || printer.status === 'UNKNOWN') {
        status = printer.status;
      }

      return {
        printerName: printer.name,
        displayName: printer.displayName || printer.name,
        isOnline: printer.isOnline,
        status,
        isQueuePaused: isPaused,
        physicalDeviceId,
        capabilities: {
          paperSizes: printer.capabilities?.paperSizes || ['A4'],
          supportsColor: printer.capabilities?.supportsColor ?? null,
          supportsDuplex: printer.capabilities?.supportsDuplex ?? null
        },
        currentJob: status === 'OFFLINE' ? undefined : currentJob,
        waitingQueue,
        completedCount,
        failedCount,
        lastCompletedJob,
        completedJobs: printerCompletedJobs.slice(0, 20),
        failedJobs: printerFailedJobs.slice(0, 20),
        snapshotVersion: this.snapshotVersion,
        updatedAt: snapshotNow
      };
    });
  }

  public notifyQueueStateChanged(): void {
    this.snapshotVersion += 1;
    if (this.onQueueStateChangeListener) {
      try {
        const queues = this.getPrinterQueues();
        this.onQueueStateChangeListener(queues);
      } catch {
        // Ignore listener errors
      }
    }
  }

  private notify(job: PrintJobItem): void {
    localVault.saveJob(job);
    this.notifyQueueStateChanged();
    if (this.onJobUpdateListener) {
      try {
        this.onJobUpdateListener(job);
      } catch {
        // Ignore IPC listener error
      }
    }
  }

  public enqueueJob(job: PrintJobItem): void {
    const existing = this.activeJobs.get(job.id) || localVault.getJob(job.id);
    const protectedStatuses = new Set([
      'DOWNLOADING',
      'PRINTING',
      'SUBMITTED_TO_SPOOLER',
      'COMPLETED',
      'CANCELLED',
      'AWAITING_RECONCILIATION',
      'REQUIRES_ATTENTION',
      'MANUAL_ATTENTION'
    ]);
    if (existing && (protectedStatuses.has(existing.printStatus) || Boolean(existing.spoolSubmittedAt))) {
      return;
    }

    this.activeJobs.set(job.id, job);
    this.notify(job);
    void this.dispatchQueue();
  }

  public enqueueJobs(jobs: PrintJobItem[]): void {
    for (const j of jobs) {
      this.enqueueJob(j);
    }
  }

  /**
   * Smart Automatic Load Balancing routing algorithm:
   * Selects best eligible online registered printer based on strategy,
   * capabilities, availability, pause state, and least estimated workload.
   */
  public selectEligiblePrinter(job: PrintJobItem, printerListOverride?: DiscoveredPrinter[]): string | null {
    const config = localVault.getConfig();
    const registeredNames = config.registeredPrinterNames || [];
    const disabledNames = config.disabledPrinterNames || [];
    const entitlements = this.entitlements || localVault.getEntitlements();
    const features = this.getEffectiveFeatures();

    // Rule 0: Subscription status check
    if (entitlements && !entitlements.isOperational && entitlements.status !== 'active' && entitlements.status !== 'trialing') {
      job.assignmentReason = `Printing halted: Shop subscription status is ${entitlements.status.toUpperCase()}. Please renew your subscription plan.`;
      return null;
    }

    if (!features.canAutoPrint) {
      job.assignmentReason = 'Automatic printing is disabled for this subscription tier. Please upgrade or renew.';
      return null;
    }

    const sourcePrinters = printerListOverride || this.printerManager.getCachedPrinters();
    const physicalOnlinePrinters = sourcePrinters.filter((printer) =>
      !PrintSettingsAdapter.isVirtualPrinter(printer.name, printer.driverName, printer.portName) &&
      printer.isOnline &&
      !disabledNames.includes(printer.name) &&
      !this.printerPaused.get(printer.name) &&
      printer.status !== 'OFFLINE'
    );
    const registeredPhysical = physicalOnlinePrinters.filter((printer) => registeredNames.includes(printer.name));
    const availablePrinters = registeredPhysical.length > 0 ? registeredPhysical : physicalOnlinePrinters;

    if (availablePrinters.length === 0) {
      job.assignmentReason = 'No registered physical printers are currently online.';
      return null;
    }

    // 1. Comprehensive capability compatibility check
    const canPrintJob = (printer: (typeof availablePrinters)[number]) => {
      const jobSettings: any = (job as any).settings;
      const requestedColor = jobSettings?.colorMode || (job.files.some((f) => f.colorMode === 'COLOR') ? 'COLOR' : 'BW');
      const requestedDuplex = Boolean(jobSettings?.duplex || job.files.some((f) => f.duplex));
      const requestedPaper = (jobSettings?.paperSize || job.files[0]?.paperSize || 'A4').toUpperCase();

      const printerSizes = (printer.capabilities?.paperSizes || ['A4']).map((s: string) => s.toUpperCase());
      const sizeMatches = printerSizes.length === 0 || printerSizes.includes(requestedPaper);
      const colorMatches = requestedColor !== 'COLOR' || printer.capabilities?.supportsColor === true;
      const duplexMatches = !requestedDuplex || printer.capabilities?.supportsDuplex === true;

      return sizeMatches && colorMatches && duplexMatches;
    };

    // Rule 1: STARTER TIER (Smart printer selection is BLOCKED, manual selection required)
    if (!features.canSmartPrinterSelection) {
      const validSelected =
        config.selectedPrinterName &&
        !PrintSettingsAdapter.isVirtualPrinter(config.selectedPrinterName) &&
        availablePrinters.find((p) => p.name === config.selectedPrinterName);
      const preferred = validSelected || availablePrinters.find((p) => p.isDefault) || availablePrinters[0];
      if (!preferred) {
        job.assignmentReason = 'Manual printer selection required on Starter plan. Select a physical printer in settings.';
        return null;
      }
      job.assignmentReason = `Assigned to manual printer "${preferred.name}" (Starter plan manual printer selection).`;
      return preferred.name;
    }

    const compatiblePrinters = availablePrinters.filter(canPrintJob);
    if (compatiblePrinters.length === 0) {
      job.assignmentReason = 'No available online printers match this document\'s color, paper size, or duplex requirements.';
      return null;
    }

    // Rule 2: GROWTH TIER (Smart printer selection ALLOWED, Load Balancing is BLOCKED)
    if (!features.canLoadBalancing) {
      // Smart printer selection evaluates printer availability and matches paper size, color capability, and print requirements
      let chosen = compatiblePrinters[0];
      if (config.selectedPrinterName) {
        const preferred = compatiblePrinters.find((p) => p.name === config.selectedPrinterName);
        if (preferred) chosen = preferred;
      }
      const colorDesc = chosen.capabilities.supportsColor ? 'Colour' : 'B&W';
      const paperDesc = chosen.capabilities.paperSizes?.join(', ') || 'A4';
      job.assignmentReason = `Assigned to "${chosen.name}" (${colorDesc}, ${paperDesc}) via Smart Printer Selection. (Growth plan active · Load Balancing requires Business plan).`;
      return chosen.name;
    }

    // Rule 3: BUSINESS TIER (Smart Load Balancing ALLOWED across compatible available printers)
    const strategy = config.loadBalancingStrategy || 'CAPABILITY_LEAST_WORKLOAD';
    const lbEnabled = config.loadBalancingEnabled !== false;

    if (!lbEnabled || strategy === 'MANUAL_ASSIGNMENT') {
      if (config.selectedPrinterName) {
        const preferred = compatiblePrinters.find((p) => p.name === config.selectedPrinterName);
        if (preferred) {
          job.assignmentReason = `Assigned to preferred printer "${preferred.name}" (Manual Assignment).`;
          return preferred.name;
        }
      }
    }

    // Calculate active job counts and pending workload pages for each compatible printer
    const printerWorkloadPages = new Map<string, number>();
    const printerJobCounts = new Map<string, number>();
    for (const p of compatiblePrinters) {
      printerWorkloadPages.set(p.name, 0);
      printerJobCounts.set(p.name, 0);
    }

    for (const j of this.activeJobs.values()) {
      if (j.printerName && printerWorkloadPages.has(j.printerName) && ['PRINTING', 'DOWNLOADING', 'ASSIGNED', 'QUEUED'].includes(j.printStatus)) {
        const pages = j.files.reduce((acc, f) => acc + ((f.pageCount || 1) * (f.copies || 1)), 0);
        printerWorkloadPages.set(j.printerName, (printerWorkloadPages.get(j.printerName) || 0) + pages);
        printerJobCounts.set(j.printerName, (printerJobCounts.get(j.printerName) || 0) + 1);
      }
    }

    // Sort compatible printers according to selected load balancing strategy
    compatiblePrinters.sort((a, b) => {
      const workloadA = printerWorkloadPages.get(a.name) || 0;
      const workloadB = printerWorkloadPages.get(b.name) || 0;
      const countA = printerJobCounts.get(a.name) || 0;
      const countB = printerJobCounts.get(b.name) || 0;

      if (strategy === 'LEAST_QUEUE') {
        if (countA !== countB) return countA - countB;
        if (workloadA !== workloadB) return workloadA - workloadB;
      } else if (strategy === 'LEAST_WORKLOAD') {
        if (workloadA !== workloadB) return workloadA - workloadB;
        if (countA !== countB) return countA - countB;
      } else if (strategy === 'FASTEST_AVAILABLE') {
        const isReadyA = a.status === 'READY' ? 0 : 1;
        const isReadyB = b.status === 'READY' ? 0 : 1;
        if (isReadyA !== isReadyB) return isReadyA - isReadyB;
        if (workloadA !== workloadB) return workloadA - workloadB;
      } else {
        // Default: CAPABILITY_LEAST_WORKLOAD
        if (workloadA !== workloadB) return workloadA - workloadB;
        if (countA !== countB) return countA - countB;
      }

      if (a.isDefault && !b.isDefault) return -1;
      if (!a.isDefault && b.isDefault) return 1;
      return a.name.localeCompare(b.name);
    });

    const selected = compatiblePrinters[0];
    if (selected) {
      const wLoad = printerWorkloadPages.get(selected.name) || 0;
      const qCount = printerJobCounts.get(selected.name) || 0;
      const colorDesc = selected.capabilities.supportsColor ? 'Colour' : 'B&W';
      const paperDesc = selected.capabilities.paperSizes?.join(', ') || 'A4';
      job.assignmentReason = `Assigned to "${selected.name}" (${colorDesc}, ${paperDesc}) using ${strategy} load balancing (Active Queue: ${qCount} jobs, Workload: ${wLoad} pages) [Business Plan].`;
    }

    return selected?.name || null;
  }

  /**
   * Dispatches pending jobs to their respective printer queues concurrently.
   */
  public async dispatchQueue(): Promise<void> {
    let pendingJobs = Array.from(this.activeJobs.values()).filter(
      (j) => j.printStatus === 'QUEUED' || j.printStatus === 'ASSIGNED'
    );

    if (pendingJobs.length === 0) return;

    const entitlements = this.entitlements || localVault.getEntitlements();
    const canAutoPrint = entitlements?.features?.automaticPrinting ?? true;
    const canOptimizeQueue = entitlements?.features?.queueOptimization ?? false;

    if (!canAutoPrint) {
      logger.info('QUEUE', 'Automatic printing is disabled for this subscription tier.');
      return;
    }

    // BUSINESS TIER: Automated Queue Optimization
    if (canOptimizeQueue) {
      pendingJobs.sort((a, b) => {
        const priorityA = (a as any).priority || 0;
        const priorityB = (b as any).priority || 0;
        if (priorityA !== priorityB) return priorityB - priorityA;
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      });
    }

    for (const job of pendingJobs) {
      const printerName = this.selectEligiblePrinter(job);
      if (!printerName) continue; // Keep queued until a compatible printer is available

      job.printerName = printerName;
      if (!this.printerProcessing.get(printerName) && !this.printerPaused.get(printerName)) {
        this.printerProcessing.set(printerName, true);
        void this.processPrinterQueue(printerName);
      }
    }
  }

  /**
   * Processes the queue for a specific printer sequentially (concurrency = 1 per physical printer)
   * while allowing other physical printers to run concurrently.
   */
  private async processPrinterQueue(printerName: string): Promise<void> {
    try {
      while (true) {
        if (this.printerPaused.get(printerName)) break;

        // Find next queued job assigned to this printer
        const nextJob = Array.from(this.activeJobs.values()).find(
          (j) => (j.printStatus === 'QUEUED' || j.printStatus === 'ASSIGNED') && j.printerName === printerName
        );

        if (!nextJob) break;

        await this.executeJobProcessing(nextJob, printerName);
      }
    } finally {
      this.printerProcessing.set(printerName, false);
      this.notifyQueueStateChanged();
    }
  }

  private async executeJobProcessing(job: PrintJobItem, printerName: string): Promise<void> {
    if (this.inFlightJobIds.has(job.id)) {
      logger.warn('QUEUE', `Duplicate dispatch blocked for already active job ${job.id}.`);
      return;
    }

    const persistedBeforeStart = localVault.getJob(job.id);
    if (
      persistedBeforeStart &&
      (persistedBeforeStart.spoolSubmittedAt ||
        ['COMPLETED', 'CANCELLED', 'SUBMITTED_TO_SPOOLER', 'AWAITING_RECONCILIATION', 'MANUAL_ATTENTION', 'REQUIRES_ATTENTION'].includes(
          persistedBeforeStart.printStatus
        ))
    ) {
      logger.warn(
        'QUEUE',
        `Duplicate-print prevention skipped job ${job.id} (already ${persistedBeforeStart.printStatus}).`
      );
      this.activeJobs.delete(job.id);
      return;
    }

    this.inFlightJobIds.add(job.id);
    logger.info('AGENT', `Starting processing for print order ${job.id} on printer "${printerName}"`);
    const tempFilePaths: string[] = [];
    let spoolAttempted = false;
    const physicalId = this.getPhysicalDeviceId(printerName);

    // Enforce physical-device lock across logical printer aliases
    while (this.physicalDeviceProcessing.has(physicalId) && this.physicalDeviceProcessing.get(physicalId) !== job.id) {
      logger.info('QUEUE', `Physical hardware "${physicalId}" is active; waiting for lock release...`);
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
    this.physicalDeviceProcessing.set(physicalId, job.id);

    try {
      // 1. Claim on cloud backend atomically before downloading or printing
      if (job.printStatus === 'QUEUED' || job.printStatus === 'ASSIGNED') {
        const claimResult = await this.apiClient.claimJob(job.id);
        if (!claimResult.success) {
          logger.warn('AGENT', `Could not claim job ${job.id} from cloud: ${claimResult.error}`);
          this.activeJobs.delete(job.id);
          // If backend explicitly says job is already claimed/completed/gone (409/404) and was never spooled here, clear stale QUEUED entry
          if (claimResult.httpStatus && [404, 409].includes(claimResult.httpStatus) && !persistedBeforeStart?.spoolSubmittedAt) {
            job.printStatus = 'CANCELLED';
            job.errorMessage = claimResult.error || `Backend claim rejected (HTTP ${claimResult.httpStatus}).`;
            job.updatedAt = new Date().toISOString();
            this.notify(job);
          }
          return;
        }
        if (claimResult.job) Object.assign(job, claimResult.job);
      }

      // 2. Mark DOWNLOADING
      job.printStatus = 'DOWNLOADING';
      job.downloadProgress = 0;
      job.printerName = printerName;
      job.updatedAt = new Date().toISOString();
      this.notify(job);

      outboxManager.enqueue({
        jobId: job.id,
        eventType: 'document_download_started',
        status: 'DOWNLOADING',
        printerName
      });

      if (!job.files || job.files.length === 0) throw new Error('Print job contains no documents.');

      // 3. Throttle concurrent downloads to prevent memory exhaustion
      while (this.activeDownloadsCount >= this.maxConcurrentDownloads) {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }

      this.activeDownloadsCount++;
      try {
        for (let i = 0; i < job.files.length; i++) {
          const file = job.files[i];
          const downloadResult = await this.apiClient.downloadDocument(job.id, file.downloadUrl || file.fileUrl, file.id);
          if (!downloadResult.success || !downloadResult.filePath) {
            throw new Error(downloadResult.error || `Failed to download ${file.fileName}.`);
          }
          tempFilePaths.push(downloadResult.filePath);

          const exists = fs.existsSync(downloadResult.filePath);
          const sizeBytes = exists ? fs.statSync(downloadResult.filePath).size : 0;
          logger.info('AGENT', `Downloaded & verified document local storage for ${job.id}:`, {
            originalFileName: file.fileName,
            absoluteFilePath: downloadResult.filePath,
            sizeBytes,
            fileExistsBeforePrinting: exists
          });

          job.downloadProgress = Math.round(((i + 1) / job.files.length) * 100);
          this.notify(job);
        }
      } finally {
        this.activeDownloadsCount--;
      }

      outboxManager.enqueue({
        jobId: job.id,
        eventType: 'document_download_completed',
        status: 'DOWNLOADING',
        printerName
      });

      // 4. Mark PRINTING (Spooling to Windows Printer)
      job.printStatus = 'PRINTING';
      job.printProgress = undefined;
      job.updatedAt = new Date().toISOString();
      this.notify(job);

      outboxManager.enqueue({
        jobId: job.id,
        eventType: 'print_submission_started',
        status: 'PRINTING',
        printerName
      });

      const config = localVault.getConfig();
      let pagesPrinted = 0;
      let anyNeedsConfirmation = false;
      let anyStillSpooling = false;
      let reconciliationNote: string | undefined;

      for (let i = 0; i < job.files.length; i++) {
        const file = job.files[i];
        const spoolResult = await this.printerManager.spoolJob(
          file,
          tempFilePaths[i],
          printerName,
          config.spoolerTimeoutMs
        );
        spoolAttempted = spoolAttempted || spoolResult.submitted;
        if (spoolResult.spoolerJobId) {
          job.spoolerJobId = spoolResult.spoolerJobId;
        }

        if (!spoolResult.submitted) {
          throw new Error(spoolResult.error || `Windows spooler rejected ${file.fileName}.`);
        }

        const outcome = spoolResult.spoolerOutcome;
        if (outcome === 'FAILED') {
          throw new Error(
            spoolResult.error ||
            spoolResult.spoolerEvidence ||
            `Windows Print Spooler reported an error while printing ${file.fileName}.`
          );
        }

        if (outcome === 'NEEDS_CONFIRMATION' || outcome === 'UNKNOWN') {
          anyNeedsConfirmation = true;
          reconciliationNote =
            spoolResult.spoolerEvidence ||
            `Spooler accepted ${file.fileName}, but physical paper output could not be confirmed automatically. Please verify at the printer before reprinting.`;
        } else if (outcome === 'SUBMITTED' || outcome === 'PRINTING') {
          anyStillSpooling = true;
          reconciliationNote =
            spoolResult.spoolerEvidence ||
            `Document ${file.fileName} is still actively spooling on "${printerName}".`;
        } else if (!spoolResult.success && !outcome) {
          throw new Error(spoolResult.error || `Windows spooler did not confirm ${file.fileName}.`);
        }

        pagesPrinted +=
          typeof spoolResult.pagesPrinted === 'number' && spoolResult.pagesPrinted > 0
            ? spoolResult.pagesPrinted
            : file.pageCount * file.copies;
      }

      const nowIso = new Date().toISOString();
      job.spoolSubmittedAt = nowIso;
      job.retrySafe = false;
      job.pagesPrinted = pagesPrinted;
      job.updatedAt = nowIso;

      if (anyNeedsConfirmation) {
        // P1-13: Honest status for host-based/USB printers (e.g., HP LaserJet P1007) when physical confirmation is unavailable.
        // Never silently retry or fabricate COMPLETED.
        job.printStatus = 'AWAITING_RECONCILIATION';
        job.errorMessage = reconciliationNote;
        this.notify(job);

        outboxManager.enqueue({
          jobId: job.id,
          eventType: 'spooler_submission_accepted',
          status: 'AWAITING_RECONCILIATION',
          spoolerJobId: job.spoolerJobId,
          errorMessage: reconciliationNote,
          printerName,
          retrySafe: false,
          pagesPrinted
        });

        logger.warn(
          'AGENT',
          `Job ${job.id} submitted to "${printerName}" and marked AWAITING_RECONCILIATION (no duplicate auto-reprint): ${reconciliationNote}`
        );
        this.activeJobs.delete(job.id);
      } else if (anyStillSpooling) {
        job.printStatus = 'SUBMITTED_TO_SPOOLER';
        job.errorMessage = reconciliationNote;
        this.notify(job);

        outboxManager.enqueue({
          jobId: job.id,
          eventType: 'spooler_submission_accepted',
          status: 'SUBMITTED_TO_SPOOLER',
          spoolerJobId: job.spoolerJobId,
          errorMessage: reconciliationNote,
          printerName,
          retrySafe: false,
          pagesPrinted
        });

        logger.info(
          'AGENT',
          `Job ${job.id} actively spooling on "${printerName}" (SUBMITTED_TO_SPOOLER). Spooler Job ID: ${job.spoolerJobId || 'assigned'}`
        );
        this.activeJobs.delete(job.id);
      } else {
        // 5. Physical print confirmed by Windows Print Spooler
        job.printStatus = 'COMPLETED';
        job.errorMessage = undefined;
        this.notify(job);

        outboxManager.enqueue({
          jobId: job.id,
          eventType: 'spooler_job_completed',
          status: 'COMPLETED',
          spoolerJobId: job.spoolerJobId,
          printerName,
          retrySafe: false,
          pagesPrinted
        });

        logger.info('AGENT', `Physical printing confirmed completed for job ${job.id} on "${printerName}". Spooler Job ID: ${job.spoolerJobId || 'assigned'}`);
        this.activeJobs.delete(job.id);
      }
    } catch (err: any) {
      const errorMessage = err instanceof Error ? err.message : 'Unknown print error';
      logger.error('AGENT', `Print pipeline error for job ${job.id} on "${printerName}": ${errorMessage}`);

      if (spoolAttempted) {
        job.printStatus = 'AWAITING_RECONCILIATION';
        job.errorMessage = `Document submitted to printer. Verification required: ${errorMessage}`;
        job.retrySafe = false;
      } else {
        job.printStatus = 'FAILED';
        job.errorMessage = errorMessage;
        job.retrySafe = true;
      }

      job.updatedAt = new Date().toISOString();
      this.notify(job);

      // Enqueue the terminal status into outbox
      outboxManager.enqueue({
        jobId: job.id,
        eventType: spoolAttempted ? 'spooler_submission_accepted' : 'backend_status_sync_failed',
        status: job.printStatus,
        spoolerJobId: job.spoolerJobId,
        errorMessage: job.errorMessage,
        printerName,
        retrySafe: job.retrySafe
      });

      if (spoolAttempted) {
        this.activeJobs.delete(job.id); // Prevent re-execution loop
      }
    } finally {
      this.inFlightJobIds.delete(job.id);
      if (this.physicalDeviceProcessing.get(physicalId) === job.id) {
        this.physicalDeviceProcessing.delete(physicalId);
      }
      // Clean up temp files safely
      for (const filePath of tempFilePaths) {
        try {
          if (fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
            logger.info('AGENT', `Deleted temporary spool file after print execution: ${filePath}`);
          }
        } catch (unlinkErr: any) {
          logger.warn('AGENT', `Notice during temp file deletion (${filePath}): ${unlinkErr?.message || unlinkErr}`);
        }
      }
    }
  }

  public async retryJob(jobId: string): Promise<{ success: boolean; error?: string }> {
    const job = localVault.getJob(jobId) || this.activeJobs.get(jobId);
    if (!job || job.printStatus !== 'FAILED' || job.retrySafe !== true) {
      return { success: false, error: 'Job is not eligible for retry. Only failures before printing can be retried safely.' };
    }
    const createdMs = job.createdAt ? Date.parse(job.createdAt) : NaN;
    if (Number.isFinite(createdMs) && Date.now() - createdMs > 24 * 60 * 60 * 1000) {
      return { success: false, error: 'Document has expired under the 24-hour privacy retention policy and cannot be retried.' };
    }

    const reset = await this.apiClient.updateJobStatus(job.id, 'QUEUED', undefined, undefined, true);
    if (!reset.success) {
      return { success: false, error: reset.error || 'Backend could not return job to queue.' };
    }

    job.printStatus = 'QUEUED';
    job.errorMessage = undefined;
    job.retrySafe = undefined;
    job.retryCount = (job.retryCount || 0) + 1;
    job.updatedAt = new Date().toISOString();
    this.activeJobs.set(job.id, job);
    this.enqueueJob(job);
    return { success: true };
  }

  public cancelJob(jobId: string): boolean {
    const job = this.activeJobs.get(jobId) || localVault.getJob(jobId);
    if (!job || !['QUEUED', 'ASSIGNED', 'PAUSED'].includes(job.printStatus)) return false;

    job.printStatus = 'CANCELLED';
    job.errorMessage = 'Cancelled by shop operator at desktop terminal.';
    job.updatedAt = new Date().toISOString();
    this.activeJobs.delete(jobId);
    this.notify(job);
    return true;
  }
}
