import { BrowserWindow } from 'electron';
import { AgentConfig, AgentConnectionStatus, DiscoveredPrinter, PrintJobItem, PlanEntitlements } from '../../renderer/types/agent.js';
import { localVault } from '../storage/LocalDataVault.js';
import { outboxManager } from '../storage/OutboxManager.js';
import { ApiClient } from '../api/ApiClient.js';
import { WindowsPrinterManager } from '../printer/WindowsPrinterManager.js';
import { PrintSettingsAdapter } from '../printer/PrintSettingsAdapter.js';
import { JobQueueManager } from '../queue/JobQueueManager.js';
import { CrashRecoveryManager } from '../recovery/CrashRecoveryManager.js';
import { logger } from '../logger/AgentLogger.js';
import { systemHealthManager } from '../health/SystemHealthManager.js';
import { normalizeAgentServerUrl } from '../../shared/agentDomainConfig.js';

export class PrintAgentService {
  private static instance: PrintAgentService;
  private apiClient: ApiClient;
  private printerManager: WindowsPrinterManager;
  private queueManager: JobQueueManager;
  private currentStatus: AgentConnectionStatus = 'CONNECTING';
  private heartbeatInProgress = false;
  private pollingInProgress = false;
  private pairingInProgress = false;
  private backgroundLoopsActive = false;
  private hasStarted = false;
  private networkAvailable = false;
  private configRevision = 0;
  private heartbeatTimer?: NodeJS.Timeout;
  private pollingTimer?: NodeJS.Timeout;
  private pollFailureCount = 0;
  private mainWindow?: BrowserWindow | null;
  private onStatusChangeListener?: (status: AgentConnectionStatus) => void;
  private onNetworkFailureListener?: () => void;
  private revocationReason: string | null = null;

  private constructor() {
    const config = localVault.getConfig();
    this.apiClient = new ApiClient(config);
    this.printerManager = WindowsPrinterManager.getInstance();
    this.queueManager = new JobQueueManager(this.apiClient, this.printerManager);
    const cachedEntitlements = localVault.getEntitlements();
    if (cachedEntitlements) {
      this.queueManager.setEntitlements(cachedEntitlements);
    }
  }

  public static getInstance(): PrintAgentService {
    if (!PrintAgentService.instance) {
      PrintAgentService.instance = new PrintAgentService();
    }
    return PrintAgentService.instance;
  }

  public setMainWindow(window: BrowserWindow | null): void {
    this.mainWindow = window;
  }

  public setOnStatusChangeListener(listener: (status: AgentConnectionStatus) => void): void {
    this.onStatusChangeListener = listener;
  }

  public setOnNetworkFailureListener(listener: () => void): void {
    this.onNetworkFailureListener = listener;
  }

  private isTransportNetworkError(errorText?: string): boolean {
    if (!errorText) return false;
    const msg = errorText.toLowerCase();
    return (
      msg.includes('fetch failed') ||
      msg.includes('enotfound') ||
      msg.includes('eai_again') ||
      msg.includes('enetunreach') ||
      msg.includes('ehostunreach') ||
      msg.includes('econnrefused') ||
      msg.includes('econnreset') ||
      msg.includes('etimedout') ||
      msg.includes('network')
    );
  }

  /**
   * Pauses cloud synchronization, heartbeats, and outbox flushes when internet drops
   * without losing queued local print jobs, printers, or local application state.
   */
  public pauseForOffline(): void {
    this.networkAvailable = false;
    this.backgroundLoopsActive = false;
    outboxManager.setNetworkAvailable(false);
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = undefined;
    }
    if (this.pollingTimer) {
      clearTimeout(this.pollingTimer);
      this.pollingTimer = undefined;
    }
    if (this.printerScanTimer) {
      clearInterval(this.printerScanTimer);
      this.printerScanTimer = undefined;
    }
    this.setStatus('OFFLINE');
    logger.warn('NETWORK', 'Internet connection lost. Cloud sync paused while preserving local print queue.');
  }

  /**
   * Revalidates backend connectivity and resumes background sync & outbox delivery once internet returns.
   */
  public async resumeAfterReconnect(reportProgress?: (progress: number, message: string) => void): Promise<void> {
    this.networkAvailable = true;
    outboxManager.setNetworkAvailable(true);

    if (!this.hasStarted) {
      await this.start(reportProgress);
      return;
    }

    reportProgress?.(84, 'Verifying shop credentials...');
    const config = localVault.getConfig();
    this.apiClient.updateConfig(config);
    if (!config.serverUrl || !config.shopId || !config.agentId || !config.authToken) {
      this.setStatus('OFFLINE');
      return;
    }

    logger.info('NETWORK', 'Internet restored. Revalidating backend connection and resuming synchronization...');
    const hb = await this.triggerHeartbeat();
    if (
      hb.status === 'REVOKED' ||
      this.currentStatus === 'REVOKED' ||
      this.currentStatus === 'DISCONNECTED' ||
      this.currentStatus === 'UNAUTHORIZED'
    ) {
      return;
    }
    reportProgress?.(94, 'Synchronizing your shop...');
    await this.pollPendingJobs();
    void outboxManager.flush();
    this.startBackgroundLoops();
    reportProgress?.(100, 'Preparing dashboard...');
  }

  public setOnJobUpdateListener(listener: (job: PrintJobItem) => void): void {
    this.queueManager.setOnJobUpdateListener(listener);
  }

  public setOnQueueStateChangeListener(listener: (queues: import('../../renderer/types/agent.js').PrinterQueueState[]) => void): void {
    this.queueManager.setOnQueueStateChangeListener(listener);
  }

  public getPrinterQueues(): import('../../renderer/types/agent.js').PrinterQueueState[] {
    return this.queueManager.getPrinterQueues();
  }

  public pausePrinterQueue(printerName: string): boolean {
    return this.queueManager.pausePrinterQueue(printerName);
  }

  public resumePrinterQueue(printerName: string): boolean {
    return this.queueManager.resumePrinterQueue(printerName);
  }

  public async retryJob(jobId: string): Promise<{ success: boolean; error?: string }> {
    return this.queueManager.retryJob(jobId);
  }

  public hasActivePrintJobs(): boolean {
    return this.queueManager.hasActivePrintJobs();
  }

  private setStatus(status: AgentConnectionStatus): void {
    this.currentStatus = status;
    if (this.onStatusChangeListener) {
      this.onStatusChangeListener(status);
    }
  }

  private isScanningPrinters = false;
  private printerScanTimer?: NodeJS.Timeout;
  private syncedPrinterCache: Map<string, string> = new Map();
  private pendingReconciliation = true;

  private notifyPrinterScanning(isScanning: boolean): void {
    this.isScanningPrinters = isScanning;
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send('event:printer-scanning', isScanning);
    }
  }

  public getIsScanningPrinters(): boolean {
    return this.isScanningPrinters;
  }

  /**
   * Evaluates changes between currently discovered printers and previously synced cache.
   */
  private detectPrinterChanges(currentPrinters: any[]): {
    hasChanges: boolean;
    events: Array<{
      printerName: string;
      eventType: 'PRINTER_ADDED' | 'PRINTER_REMOVED' | 'STATUS_CHANGED' | 'CONFIG_CHANGED';
      changedFields: string[];
    }>;
    currentPrinterMap: Map<string, { printer: any; stateKey: string }>;
  } {
    const events: Array<{
      printerName: string;
      eventType: 'PRINTER_ADDED' | 'PRINTER_REMOVED' | 'STATUS_CHANGED' | 'CONFIG_CHANGED';
      changedFields: string[];
    }> = [];

    const currentPrinterMap = new Map<string, { printer: any; stateKey: string }>();

    for (const printer of currentPrinters) {
      const key = printer.name.trim().toLowerCase();
      const stateObj = {
        name: printer.name,
        status: printer.status,
        isOnline: Boolean(printer.isOnline),
        isDefault: Boolean(printer.isDefault),
        driverName: printer.driverName || '',
        portName: printer.portName || '',
        capabilities: printer.capabilities || {},
        isRegistered: Boolean(printer.isRegistered),
        isEnabled: Boolean(printer.isEnabled)
      };
      const stateKey = JSON.stringify(stateObj);
      currentPrinterMap.set(key, { printer, stateKey });

      const cachedStateKey = this.syncedPrinterCache.get(key);
      if (!cachedStateKey) {
        events.push({
          printerName: printer.name,
          eventType: 'PRINTER_ADDED',
          changedFields: ['new_device_detected']
        });
      } else if (cachedStateKey !== stateKey) {
        const changedFields: string[] = [];
        try {
          const oldObj = JSON.parse(cachedStateKey);
          if (oldObj.status !== stateObj.status) changedFields.push(`status (${oldObj.status} -> ${stateObj.status})`);
          if (oldObj.isOnline !== stateObj.isOnline) changedFields.push(`isOnline (${oldObj.isOnline} -> ${stateObj.isOnline})`);
          if (oldObj.isDefault !== stateObj.isDefault) changedFields.push(`isDefault (${oldObj.isDefault} -> ${stateObj.isDefault})`);
          if (oldObj.isRegistered !== stateObj.isRegistered) changedFields.push(`isRegistered (${oldObj.isRegistered} -> ${stateObj.isRegistered})`);
          if (oldObj.isEnabled !== stateObj.isEnabled) changedFields.push(`isEnabled (${oldObj.isEnabled} -> ${stateObj.isEnabled})`);
          if (JSON.stringify(oldObj.capabilities) !== JSON.stringify(stateObj.capabilities)) changedFields.push('capabilities');
          if (oldObj.driverName !== stateObj.driverName) changedFields.push('driverName');
          if (oldObj.portName !== stateObj.portName) changedFields.push('portName');
        } catch {
          changedFields.push('state_mismatch');
        }

        const isStatusChange = changedFields.some((f) => f.startsWith('status') || f.startsWith('isOnline'));
        events.push({
          printerName: printer.name,
          eventType: isStatusChange ? 'STATUS_CHANGED' : 'CONFIG_CHANGED',
          changedFields: changedFields.length > 0 ? changedFields : ['configuration_updated']
        });
      }
    }

    // Check for removed printers
    for (const [cachedKey, cachedStateKey] of this.syncedPrinterCache.entries()) {
      if (!currentPrinterMap.has(cachedKey)) {
        let origName = cachedKey;
        try {
          const parsed = JSON.parse(cachedStateKey);
          if (parsed.name) origName = parsed.name;
        } catch {}
        events.push({
          printerName: origName,
          eventType: 'PRINTER_REMOVED',
          changedFields: ['device_removed']
        });
      }
    }

    return {
      hasChanges: events.length > 0,
      events,
      currentPrinterMap
    };
  }

  /**
   * Initializes agent lifecycle, recovery audit, and background sync.
   * Must only be called after internet & backend connectivity have been verified.
   */
  public async start(reportProgress?: (progress: number, message: string) => void): Promise<void> {
    this.networkAvailable = true;
    outboxManager.setNetworkAvailable(true);

    if (this.hasStarted) {
      await this.resumeAfterReconnect(reportProgress);
      return;
    }

    this.hasStarted = true;
    logger.info('AGENT', 'Starting EasyToPrint Windows Desktop Agent Service...');

    // 1. Crash recovery audit
    reportProgress?.(60, 'Starting EasyToPrint...');
    CrashRecoveryManager.performStartupRecovery();

    // 2. Discover local printers automatically on app startup with initial reconciliation
    reportProgress?.(70, 'Detecting printers...');
    try {
      this.pendingReconciliation = true;
      await this.rescanPrinters(true);
    } catch (error) {
      logger.warn('SPOOLER', `Initial printer discovery completed with notice: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }

    const config = localVault.getConfig();
    this.apiClient.updateConfig(config);
    if (!config.serverUrl || !config.shopId || !config.agentId || !config.authToken) {
      this.setStatus('OFFLINE');
      logger.info('AUTH', 'Agent setup is required before connecting to EasyToPrint.');
      return;
    }

    // 3. Initial heartbeat & credential verification
    reportProgress?.(82, 'Verifying shop credentials...');
    const hb = await this.triggerHeartbeat();
    if (
      hb.status === 'REVOKED' ||
      this.currentStatus === 'REVOKED' ||
      this.currentStatus === 'DISCONNECTED' ||
      this.currentStatus === 'UNAUTHORIZED'
    ) {
      return;
    }

    // 4. Initial job poll & shop synchronization
    reportProgress?.(92, 'Synchronizing your shop...');
    await this.pollPendingJobs();

    // 5. Start background periodic loops
    this.startBackgroundLoops();
    reportProgress?.(100, 'Preparing dashboard...');
  }

  public stop(options?: { clearWindow?: boolean }): void {
    this.networkAvailable = false;
    this.backgroundLoopsActive = false;
    this.configRevision++;
    outboxManager.setNetworkAvailable(false);
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = undefined;
    }
    if (this.pollingTimer) {
      clearTimeout(this.pollingTimer);
      this.pollingTimer = undefined;
    }
    if (this.printerScanTimer) {
      clearInterval(this.printerScanTimer);
      this.printerScanTimer = undefined;
    }

    // Safely handle any in-progress jobs before shutdown without losing records or duplicate printing
    const inProgressJobs = localVault.getAllJobs().filter(
      (job) => job.printStatus === 'PRINTING' || job.printStatus === 'DOWNLOADING'
    );
    for (const job of inProgressJobs) {
      job.printStatus = 'REQUIRES_ATTENTION';
      job.errorMessage = 'Printing interrupted: EasyToPrint Desktop Agent was closed. Verify physical print output before resuming.';
      job.updatedAt = new Date().toISOString();
      localVault.saveJob(job);
      logger.warn('SPOOLER', `Job ${job.id} interrupted on shutdown; marked REQUIRES_ATTENTION.`);
    }

    outboxManager.stopWorker();
    if (options?.clearWindow) {
      this.mainWindow = null;
    }
    this.setStatus('OFFLINE');
    logger.info('AGENT', 'EasyToPrint Agent service stopped.');
  }

  public async prepareForAppShutdown(): Promise<void> {
    const config = localVault.getConfig();
    this.stop({ clearWindow: true });
    if (config.agentId && config.authToken) {
      await this.apiClient.notifyOffline(1500).catch(() => ({ success: false }));
    }
  }

  private startBackgroundLoops(): void {
    this.backgroundLoopsActive = true;
    const config = localVault.getConfig();
    const interval = Math.max(3000, config.pollIntervalMs || 5000);

    // Clear existing
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.pollingTimer) clearTimeout(this.pollingTimer);
    if (this.printerScanTimer) clearInterval(this.printerScanTimer);

    // Heartbeat loop (every 4s so remote website disconnect logs out within 5 seconds)
    this.heartbeatTimer = setInterval(() => {
      if (this.backgroundLoopsActive) {
        void this.triggerHeartbeat();
      }
    }, 4000);
    if (this.heartbeatTimer.unref) this.heartbeatTimer.unref();

    // Automatic background printer hardware status refresh (every 20s)
    this.printerScanTimer = setInterval(() => {
      if (this.backgroundLoopsActive && !this.isScanningPrinters) {
        this.rescanPrinters(false).catch(() => {});
      }
    }, 20000);
    if (this.printerScanTimer.unref) this.printerScanTimer.unref();

    // Job polling loop
    this.pollFailureCount = 0;
    this.scheduleNextPoll(interval);
  }

  private scheduleNextPoll(delay: number): void {
    if (!this.backgroundLoopsActive) return;
    if (this.pollingTimer) clearTimeout(this.pollingTimer);
    this.pollingTimer = setTimeout(async () => {
      try {
        const result = await this.pollPendingJobs();
        if (result.success) {
          this.pollFailureCount = 0;
        } else {
          this.pollFailureCount = Math.min(this.pollFailureCount + 1, 5);
        }
      } catch (error) {
        this.pollFailureCount = Math.min(this.pollFailureCount + 1, 5);
        logger.error('NETWORK', 'Scheduled queue polling failed unexpectedly', {
          error: error instanceof Error ? error.message : 'Unknown polling error'
        });
      }
      if (!this.backgroundLoopsActive) return;
      const configuredInterval = Math.max(3000, localVault.getConfig().pollIntervalMs || 5000);
      const backoff = Math.min(configuredInterval * (2 ** this.pollFailureCount), 60000);
      this.scheduleNextPoll(this.pollFailureCount ? backoff : configuredInterval);
    }, delay);
  }

  public async syncEntitlements(): Promise<PlanEntitlements | null> {
    try {
      const res = await this.apiClient.fetchEntitlements();
      if (res.success && res.entitlements) {
        localVault.saveEntitlements(res.entitlements);
        this.queueManager.setEntitlements(res.entitlements);
        if (this.mainWindow && !this.mainWindow.isDestroyed()) {
          this.mainWindow.webContents.send('event:entitlements-changed', res.entitlements);
        }
        return res.entitlements;
      }
    } catch (err) {
      logger.warn('AUTH', `Failed to sync subscription entitlements: ${err instanceof Error ? err.message : err}`);
    }
    return localVault.getEntitlements();
  }

  public getEntitlements(): PlanEntitlements | null {
    return this.queueManager.getEntitlements() || localVault.getEntitlements();
  }

  public async getShopInfo(): Promise<{ success: boolean; shopInfo?: import('../../renderer/types/agent.js').ShopDetails; error?: string }> {
    const res = await this.apiClient.getShopInfo();
    if (res.success && res.shopInfo) {
      localVault.saveConfig({
        printerLimit: res.shopInfo.printerLimit,
        shopSlug: res.shopInfo.shopSlug,
        shopId: res.shopInfo.shopId,
        shopDetails: res.shopInfo
      });
      if (!res.shopInfo.isOperational) {
        this.setStatus('RESTRICTED');
      }
      await this.syncEntitlements();
    }
    return res;
  }

  public async triggerHeartbeat(): Promise<{ success: boolean; status?: string }> {
    if (!this.networkAvailable) return { success: false, status: 'OFFLINE' };
    if (this.currentStatus === 'REVOKED' || this.currentStatus === 'DISCONNECTED') {
      return { success: false, status: this.currentStatus };
    }
    if (this.heartbeatInProgress || this.pairingInProgress) return { success: false };
    this.heartbeatInProgress = true;
    const requestRevision = this.configRevision;
    const shouldResumeQueue = this.currentStatus !== 'ONLINE';
    try {
      const config = localVault.getConfig();
      if (!config.authToken || !config.agentId) {
        return { success: false, status: 'DISCONNECTED' };
      }
      let metricsPayload: any;
      if (config.agentId && config.shopId) {
        try {
          metricsPayload = await systemHealthManager.getMetricsPayload(config.agentId, config.shopId);
        } catch {}
      }
      const res = await this.apiClient.sendHeartbeat(metricsPayload);
      if (requestRevision !== this.configRevision) return { success: false };
      if (res.success) {
        localVault.recordSuccessfulHeartbeat();
        
        // Refresh shop and subscription details
        const infoRes = await this.apiClient.getShopInfo();
        if (infoRes.success && infoRes.shopInfo) {
          localVault.saveConfig({
            printerLimit: infoRes.shopInfo.printerLimit,
            shopSlug: infoRes.shopInfo.shopSlug,
            shopId: infoRes.shopInfo.shopId,
            shopDetails: infoRes.shopInfo
          });

          if (!infoRes.shopInfo.isOperational) {
            this.setStatus('RESTRICTED');
            logger.warn('AUTH', infoRes.shopInfo.restrictionReason || 'Shop operational status restricted.');
            return { success: true, status: 'RESTRICTED' };
          }
        }
        await this.syncEntitlements();
        if (requestRevision !== this.configRevision) return { success: false };

        this.setStatus('ONLINE');
        if (shouldResumeQueue) {
          this.pendingReconciliation = true;
          await this.recoverInterruptedDownloads();
          this.queueManager.reloadPendingJobs();
          // Perform full printer reconciliation on initial connect or reconnect
          this.rescanPrinters(true).catch((err) => {
            logger.warn('SPOOLER', `Reconnect printer reconciliation notice: ${err instanceof Error ? err.message : err}`);
          });
        }
        return { success: true, status: res.status };
      }

      if (res.sessionReplaced || res.code === 'SESSION_REPLACED' || res.error?.includes('replaced by another device')) {
        await this.handleSessionReplaced(res.error || 'This agent session has been replaced by another device.');
        return { success: false, status: 'REVOKED' };
      }

      if (res.authInvalid) {
        const reason = res.error || 'Agent session was disconnected or revoked by the shop dashboard.';
        logger.error('AUTH', `Heartbeat unauthorized (HTTP ${res.httpStatus || 401}): ${reason}`);
        await this.handleSessionReplaced(reason);
        return { success: false, status: 'REVOKED' };
      }

      this.setStatus('ERROR');
      logger.warn('NETWORK', `Heartbeat ping failed: ${res.error}`);
      if (this.isTransportNetworkError(res.error) && this.onNetworkFailureListener) {
        this.onNetworkFailureListener();
      }
      return { success: false };
    } finally {
      this.heartbeatInProgress = false;
    }
  }

  public async pollPendingJobs(): Promise<{ success: boolean; newJobsCount: number; error?: string }> {
    if (!this.networkAvailable) {
      return { success: false, newJobsCount: 0, error: 'Internet connection is unavailable. Print queue sync is paused.' };
    }
    if (this.pairingInProgress) return { success: false, newJobsCount: 0, error: 'Device pairing is in progress.' };
    if (this.currentStatus === 'RESTRICTED' || this.currentStatus === 'UNAUTHORIZED' || this.currentStatus === 'REVOKED') {
      return { success: false, newJobsCount: 0, error: 'Shop account or device session is currently restricted or revoked.' };
    }
    if (this.pollingInProgress) return { success: false, newJobsCount: 0, error: 'A queue check is already running.' };
    this.pollingInProgress = true;
    const requestRevision = this.configRevision;
    try {
      const res = await this.apiClient.fetchPendingJobs();
      if (requestRevision !== this.configRevision) {
        return { success: false, newJobsCount: 0, error: 'Device configuration changed during the queue check.' };
      }

      if (!res.success) {
        if (res.sessionReplaced || res.code === 'SESSION_REPLACED' || res.error?.includes('replaced by another device')) {
          await this.handleSessionReplaced(res.error || 'This agent session has been replaced by another device.');
          return { success: false, newJobsCount: 0, error: res.error };
        }
        if (res.authInvalid) {
          const reason = res.error || 'Agent session was disconnected or revoked by the shop dashboard.';
          logger.error('AUTH', `Job poll unauthorized (HTTP ${res.httpStatus || 401}): ${reason}`);
          await this.handleSessionReplaced(reason);
          return { success: false, newJobsCount: 0, error: reason };
        }
        logger.warn('NETWORK', `Could not fetch the print queue: ${res.error || 'backend request failed'}`);
        if (this.isTransportNetworkError(res.error) && this.onNetworkFailureListener) {
          this.onNetworkFailureListener();
        }
        return { success: false, newJobsCount: 0, error: res.error || 'The backend request failed.' };
      }

      localVault.recordSuccessfulSync();
      let newCount = 0;
      if (Array.isArray(res.jobs) && res.jobs.length > 0) {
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
        for (const remoteJob of res.jobs) {
          const existing = localVault.getJob(remoteJob.id);
          if (!existing || (!protectedStatuses.has(existing.printStatus) && !existing.spoolSubmittedAt)) {
            this.queueManager.enqueueJob(remoteJob);
            newCount++;
          }
        }
      }
      return { success: true, newJobsCount: newCount };
    } finally {
      this.pollingInProgress = false;
    }
  }

  private async recoverInterruptedDownloads(): Promise<void> {
    const interruptedJobs = localVault.getAllJobs().filter((job) => job.printStatus === 'DOWNLOADING');
    for (const job of interruptedJobs) {
      const result = await this.apiClient.updateJobStatus(job.id, 'QUEUED');
      if (!result.success) {
        const message = 'Download was interrupted before printing, but the backend queue could not be safely reset. Check the job in EasyToPrint before taking further action.';
        this.queueManager.markManualAttention(job, message);
        logger.warn('RECOVERY', `Could not reset interrupted download ${job.id} in the backend: ${result.error || 'status update failed'}`);
        continue;
      }
      job.printStatus = 'QUEUED';
      job.errorMessage = 'Recovered after an interrupted download.';
      job.retryCount = (job.retryCount || 0) + 1;
      job.retrySafe = undefined;
      job.updatedAt = new Date().toISOString();
      localVault.saveJob(job);
      logger.info('RECOVERY', `Interrupted download ${job.id} was safely returned to the backend queue.`);
    }

    const interruptedPrints = localVault.getAllJobs().filter((job) => job.printStatus === 'MANUAL_ATTENTION');
    for (const job of interruptedPrints) {
      const result = await this.apiClient.updateJobStatus(
        job.id,
        'REQUIRES_ATTENTION',
        job.errorMessage || 'The previous print outcome is uncertain. Check the printer output before reprinting.',
        job.printerName,
        false
      );
      if (!result.success) {
        logger.error('RECOVERY', `Could not persist the uncertain print outcome for ${job.id}: ${result.error || 'backend rejected the update'}`);
      }
    }
  }

  public async rescanPrinters(forceSync = false): Promise<DiscoveredPrinter[]> {
    this.notifyPrinterScanning(true);
    try {
      const hasCached = this.printerManager.getCachedPrinters().length > 0;
      const rawPrinters =
        !forceSync && hasCached
          ? await this.printerManager.refreshPrinterStatuses()
          : await this.printerManager.discoverPrinters(this.mainWindow, forceSync);
      const printers = rawPrinters.filter(
        (p) => !PrintSettingsAdapter.isVirtualPrinter(p.name, p.driverName, p.portName)
      );
      if (this.mainWindow && !this.mainWindow.isDestroyed()) {
        this.mainWindow.webContents.send('event:printers-updated', printers);
      }

      const config = localVault.getConfig();
      const cleanedDisabled = (config.disabledPrinterNames || []).filter(
        (name) => !PrintSettingsAdapter.isVirtualPrinter(name)
      );
      let cleanedSelected =
        config.selectedPrinterName && !PrintSettingsAdapter.isVirtualPrinter(config.selectedPrinterName)
          ? config.selectedPrinterName
          : '';
      if (cleanedSelected && printers.length > 0 && !printers.some((p) => p.name === cleanedSelected)) {
        cleanedSelected = '';
      }

      if (!config.agentId || !config.authToken) {
        const fallbackReg = (config.registeredPrinterNames || []).filter(
          (name) => !PrintSettingsAdapter.isVirtualPrinter(name)
        );
        localVault.saveConfig({
          disabledPrinterNames: cleanedDisabled,
          registeredPrinterNames: fallbackReg,
          selectedPrinterName:
            cleanedSelected ||
            printers.find((p) => p.isDefault && p.isOnline)?.name ||
            printers.find((p) => p.isOnline)?.name ||
            printers[0]?.name ||
            ''
        });
        this.queueManager.notifyQueueStateChanged();
        return printers;
      }

      try {
        const entitlement = await this.apiClient.getPrinterEntitlements();
        if (entitlement.success && entitlement.printerLimit !== undefined) {
          let registeredNames = (config.registeredPrinterNames || []).filter(
            (name) => !PrintSettingsAdapter.isVirtualPrinter(name)
          );
          const ownRegisteredCount = entitlement.agentRegisteredCount ?? registeredNames.length;
          const otherRegisteredCount = Math.max(0, (entitlement.registeredCount ?? ownRegisteredCount) - ownRegisteredCount);
          const agentCapacity = Math.max(0, entitlement.printerLimit - otherRegisteredCount);

          // Drop stale registered names only if physical printers exist and none of the registered names exist on this PC
          if (printers.length > 0 && registeredNames.length > 0 && !registeredNames.some((n) => printers.some((p) => p.name === n))) {
            registeredNames = [];
          }

          if (registeredNames.length === 0 && printers.length > 0) {
            // Auto-register preferred physical printer (e.g. HP LaserJet P1007 or default online physical printer) if capacity allows
            const preferred =
              (cleanedSelected && printers.some((p) => p.name === cleanedSelected && !cleanedDisabled.includes(p.name))
                ? cleanedSelected
                : '') ||
              printers.find((p) => p.isDefault && p.isOnline && !cleanedDisabled.includes(p.name))?.name ||
              printers.find((p) => p.isOnline && !cleanedDisabled.includes(p.name))?.name ||
              printers.find((p) => p.isOnline)?.name ||
              printers.find((p) => p.isDefault)?.name ||
              printers[0]?.name;
            registeredNames = preferred && agentCapacity > 0 ? [preferred] : [];
          }

          registeredNames = registeredNames.slice(0, agentCapacity);
          const nextSelected =
            cleanedSelected ||
            registeredNames[0] ||
            printers.find((p) => p.isDefault && p.isOnline)?.name ||
            printers.find((p) => p.isOnline)?.name ||
            printers[0]?.name ||
            '';

          localVault.saveConfig({
            printerLimit: entitlement.printerLimit,
            registeredPrinterNames: registeredNames,
            disabledPrinterNames: cleanedDisabled,
            selectedPrinterName: nextSelected
          });
          this.apiClient.updateConfig(localVault.getConfig());
          this.queueManager.notifyQueueStateChanged();

          // Send ALL discovered physical printers to the backend with their real registration & enablement state.
          const syncPayload = printers.map((printer) => ({
            ...printer,
            isRegistered: registeredNames.includes(printer.name),
            isEnabled: !cleanedDisabled.includes(printer.name)
          }));

          // Evaluate event-driven delta between current state and previously synced cache
          const diff = this.detectPrinterChanges(syncPayload);

          if (forceSync || this.pendingReconciliation || diff.hasChanges) {
            logger.info('SPOOLER', `Executing printer hardware sync with backend (forceSync: ${forceSync}, pendingReconciliation: ${this.pendingReconciliation}, eventCount: ${diff.events.length})`, {
              eventDetails: diff.events.map((e) => `${e.printerName}: [${e.eventType}] fields: (${e.changedFields.join(', ')})`),
              totalPrinters: syncPayload.length
            });

            const syncRes = await this.apiClient.syncPrinters(syncPayload as any);
            if (syncRes.success) {
              this.syncedPrinterCache.clear();
              for (const [key, value] of diff.currentPrinterMap.entries()) {
                this.syncedPrinterCache.set(key, value.stateKey);
              }
              this.pendingReconciliation = false;
              logger.info('SPOOLER', `Successfully synchronized ${syncPayload.length} printer(s) with backend.`, {
                syncedCount: syncPayload.length,
                eventsProcessed: diff.events.map((e) => `${e.printerName}:${e.eventType}`)
              });
            } else {
              this.pendingReconciliation = true;
              logger.warn('SPOOLER', `Printer hardware sync API request failed: ${syncRes.error}. Queued for retry on next scan or heartbeat reconciliation.`);
            }
          } else {
            logger.info('SPOOLER', 'Background printer hardware scan complete: No printer state or configuration changes detected. Skipped backend API request.');
          }
        }
      } catch (syncErr: any) {
        this.pendingReconciliation = true;
        logger.warn('SPOOLER', 'Printer backend sync notice during rescan', { error: syncErr?.message || syncErr });
      }

      if (printers.some((p) => p.isOnline)) {
        void this.queueManager.dispatchQueue();
      }
      return printers;
    } finally {
      this.notifyPrinterScanning(false);
    }
  }

  public async setPrinterRegistered(
    printerName: string,
    registered: boolean
  ): Promise<{ success: boolean; error?: string }> {
    const config = localVault.getConfig();
    const printers = this.printerManager.getCachedPrinters();
    const printer = printers.find((item) => item.name === printerName);
    if (!printer || !printer.isOnline) return { success: false, error: 'Only an available physical printer can be registered.' };
    const entitlement = await this.apiClient.getPrinterEntitlements();
    if (!entitlement.success || entitlement.printerLimit === undefined) {
      return { success: false, error: entitlement.error || 'Could not verify the shop printer plan.' };
    }
    const existingNames = config.registeredPrinterNames || [];
    const ownRegisteredCount = entitlement.agentRegisteredCount ?? existingNames.length;
    const otherRegisteredCount = Math.max(0, (entitlement.registeredCount ?? ownRegisteredCount) - ownRegisteredCount);
    const agentCapacity = Math.max(0, entitlement.printerLimit - otherRegisteredCount);
    const current = existingNames.slice(0, agentCapacity);
    const alreadyRegistered = existingNames.includes(printerName);
    if (alreadyRegistered === registered && existingNames.length <= agentCapacity) return { success: true };
    const next = registered ? [...current, printerName] : current.filter((name) => name !== printerName);
    if (registered && next.length > agentCapacity) {
      return {
        success: false,
        error: `${entitlement.planName || 'Current'} plan has room for ${agentCapacity} printer(s) on this agent after other shop devices are counted.`
      };
    }

    // Call backend registration endpoint first to validate and persist
    const regResult = await this.apiClient.registerPrinter(printerName, registered);
    if (!regResult.success) {
      return { success: false, error: regResult.error || 'Backend rejected printer registration update.' };
    }

    localVault.saveConfig({
      registeredPrinterNames: next,
      printerLimit: entitlement.printerLimit,
      selectedPrinterName: next.includes(config.selectedPrinterName || '') ? config.selectedPrinterName : (next[0] || '')
    });
    this.apiClient.updateConfig(localVault.getConfig());

    // Trigger explicit sync to refresh backend, queue states, and synced printer cache
    await this.rescanPrinters(true);
    this.queueManager.notifyQueueStateChanged();
    return { success: true };
  }

  public async setPrinterEnabled(
    printerName: string,
    enabled: boolean
  ): Promise<{ success: boolean; error?: string }> {
    const config = localVault.getConfig();
    const currentDisabled = new Set(config.disabledPrinterNames || []);
    if (enabled) {
      currentDisabled.delete(printerName);
    } else {
      currentDisabled.add(printerName);
    }
    const nextDisabled = Array.from(currentDisabled);
    localVault.saveConfig({ disabledPrinterNames: nextDisabled });
    this.apiClient.updateConfig(localVault.getConfig());

    // Trigger explicit sync to refresh backend, queue states, and synced printer cache
    await this.rescanPrinters(true);
    this.queueManager.notifyQueueStateChanged();
    return { success: true };
  }

  public async savePrinterOwnerConfig(
    printerName: string,
    ownerConfig: Partial<import('../../renderer/types/capabilities.js').OwnerPrinterConfiguration>
  ): Promise<{ success: boolean; config?: import('../../renderer/types/capabilities.js').StoredPrinterConfig; error?: string }> {
    try {
      const updated = localVault.updateOwnerConfig(printerName, ownerConfig);
      await this.apiClient.updatePrinterOwnerConfig(printerName, updated.owner, updated.effective);
      await this.rescanPrinters(true);
      return { success: true, config: updated };
    } catch (err: any) {
      logger.error('SPOOLER', `Failed saving owner config for "${printerName}": ${err.message}`);
      return { success: false, error: err.message };
    }
  }

  public async resetPrinterConfig(
    printerName: string
  ): Promise<{ success: boolean; config?: import('../../renderer/types/capabilities.js').StoredPrinterConfig; error?: string }> {
    try {
      const reset = localVault.resetPrinterConfig(printerName);
      await this.apiClient.updatePrinterOwnerConfig(printerName, reset.owner, reset.effective);
      await this.rescanPrinters(true);
      return { success: true, config: reset };
    } catch (err: any) {
      logger.error('SPOOLER', `Failed resetting config for "${printerName}": ${err.message}`);
      return { success: false, error: err.message };
    }
  }

  public async testPrint(printerName: string) {
    const config = localVault.getConfig();
    if (
      (config.disabledPrinterNames || []).includes(printerName) ||
      !(config.registeredPrinterNames || []).includes(printerName)
    ) {
      return { success: false, printerName, message: 'Register and enable this printer for the EasyToPrint Agent before testing it.' };
    }
    return this.printerManager.executeTestPrint(printerName);
  }

  public async reprintJob(jobId: string): Promise<{ success: boolean; error?: string }> {
    return this.queueManager.retryJob(jobId);
  }

  public cancelJob(jobId: string): { success: boolean; error?: string } {
    const ok = this.queueManager.cancelJob(jobId);
    return { success: ok, error: ok ? undefined : 'Job not found.' };
  }

  private notifyPairProgress(stage: string): void {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send('event:pair-progress', stage);
    }
  }

  public async pairDevice(pairingData: {
    serverUrl: string;
    shopId: string;
    authToken: string;
    deviceName?: string;
  }): Promise<{ success: boolean; error?: string; shopId?: string; agentId?: string; code?: string; activeDevice?: any }> {
    this.configRevision++;
    this.pairingInProgress = true;
    try {
      this.notifyPairProgress('Validating credentials...');
      if (!pairingData.shopId?.trim() || !pairingData.authToken?.trim()) {
        return { success: false, error: 'Shop ID and Authentication Token are required.' };
      }

      this.notifyPairProgress('Authenticating shop...');
      const normalizedUrl = normalizeAgentServerUrl(pairingData.serverUrl);
      const currentCfg = localVault.getConfig();
      const sameShopAgentId =
        currentCfg.agentId && (!currentCfg.shopId || currentCfg.shopId === pairingData.shopId)
          ? currentCfg.agentId
          : undefined;
      const res = await this.apiClient.pairDevice({
        ...pairingData,
        serverUrl: normalizedUrl,
        agentId: sameShopAgentId
      });
      if (!res.success) return { success: false, error: res.error, code: res.code, activeDevice: res.activeDevice };

      this.notifyPairProgress('Registering this device...');
      try {
        localVault.saveConfig({
          serverUrl: normalizedUrl,
          shopId: res.shopId || pairingData.shopId,
          shopSlug: (res.shopId || pairingData.shopId).replace(/^shop_/, '').replace(/_/g, '-'),
          authToken: pairingData.authToken,
          hasStoredCredentials: true,
          agentId: res.agentId || '',
          deviceName: pairingData.deviceName || 'EasyToPrint Counter'
        });
      } catch (error) {
        return { success: false, error: error instanceof Error ? error.message : 'Unable to save credentials securely' };
      }

      const newConfig = localVault.getConfig();
      this.apiClient.updateConfig(newConfig);
      const entitlement = await this.apiClient.getPrinterEntitlements();
      if (!entitlement.success || entitlement.printerLimit === undefined) {
        return { success: false, error: entitlement.error || 'Could not verify the shop printer plan.' };
      }
      const discovered = this.printerManager
        .getCachedPrinters()
        .filter((p) => !PrintSettingsAdapter.isVirtualPrinter(p.name, p.driverName, p.portName));
      const existingSelected =
        newConfig.selectedPrinterName && !PrintSettingsAdapter.isVirtualPrinter(newConfig.selectedPrinterName)
          ? newConfig.selectedPrinterName
          : '';
      const preferred =
        existingSelected ||
        discovered.find((printer) => printer.isDefault && printer.isOnline)?.name ||
        discovered.find((printer) => printer.isOnline)?.name;
      const existingRegistered = (newConfig.registeredPrinterNames || []).filter(
        (name) => !PrintSettingsAdapter.isVirtualPrinter(name)
      );
      const registeredPrinterNames =
        existingRegistered.length > 0
          ? existingRegistered
          : preferred && discovered.some((printer) => printer.name === preferred && printer.isOnline)
            ? [preferred]
            : [];
      localVault.saveConfig({
        printerLimit: entitlement.printerLimit,
        registeredPrinterNames,
        selectedPrinterName: preferred || registeredPrinterNames[0] || ''
      });
      this.apiClient.updateConfig(localVault.getConfig());
      this.configRevision++;

      this.notifyPairProgress('Establishing secure connection...');
      this.pairingInProgress = false;
      this.networkAvailable = true;
      outboxManager.setNetworkAvailable(true);
      this.revocationReason = undefined;
      if (this.currentStatus === 'REVOKED' || this.currentStatus === 'DISCONNECTED' || this.currentStatus === 'UNAUTHORIZED') {
        this.setStatus('OFFLINE');
      }
      this.startBackgroundLoops();
      const heartbeat = await this.triggerHeartbeat();
      if (!heartbeat.success) {
        return { success: false, error: 'Token was accepted during pairing, but the agent heartbeat could not be verified.' };
      }
      try {
        await this.rescanPrinters(true);
      } catch (error) {
        return { success: false, error: error instanceof Error ? error.message : 'Could not sync registered printers.' };
      }

      return { success: true, shopId: res.shopId || pairingData.shopId, agentId: res.agentId };
    } finally {
      this.pairingInProgress = false;
    }
  }

  public updateConfig(partial: Partial<AgentConfig>): { success: boolean; error?: string } {
    try {
      localVault.saveConfig(partial);
      const newConfig = localVault.getConfig();
      this.apiClient.updateConfig(newConfig);
      this.configRevision++;
      this.queueManager.notifyQueueStateChanged();
      this.startBackgroundLoops();
      return { success: true };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unable to save agent settings' };
    }
  }

  public async testConnection(): Promise<{ success: boolean; error?: string }> {
    const result = await this.triggerHeartbeat();
    return result.success
      ? { success: true }
      : { success: false, error: 'Authenticated connection check failed. Check the backend URL and device credentials.' };
  }

  public async disconnectDevice(): Promise<{ success: boolean; error?: string }> {
    logger.info('AUTH', 'Initiating secure agent disconnect from shop...');
    try {
      const config = localVault.getConfig();
      if (config.authToken && config.agentId) {
        await this.apiClient.disconnectDevice();
      }
    } catch (err: any) {
      logger.warn('AUTH', `Backend disconnect notification error: ${err.message}`);
    }

    // Stop background polling and heartbeat loops
    this.stop();

    // Safely handle currently printing or downloading jobs: never mark unfinished job as completed!
    const activeJobs = localVault.getAllJobs().filter(
      (job) => job.printStatus === 'PRINTING' || job.printStatus === 'DOWNLOADING'
    );
    for (const job of activeJobs) {
      job.printStatus = 'REQUIRES_ATTENTION';
      job.errorMessage = 'Printing stopped: agent was disconnected from counter PC. Verify physical output.';
      job.updatedAt = new Date().toISOString();
      localVault.saveJob(job);
      logger.warn('SPOOLER', `Job ${job.id} interrupted due to agent disconnect; marked REQUIRES_ATTENTION.`);
    }

    try {
      localVault.clearCredentials();
      this.apiClient.updateConfig(localVault.getConfig());
      this.configRevision++;
      this.revocationReason = undefined;
      this.setStatus('DISCONNECTED');
      logger.info('AUTH', 'Agent device disconnected successfully. Stored credentials cleared.');
      return { success: true };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unable to purge agent settings.' };
    }
  }

  public resetConfig(): { success: boolean; error?: string } {
    if (this.queueManager.isProcessingJob()) {
      return { success: false, error: 'Wait for the active download or print operation to finish before resetting settings.' };
    }
    try {
      this.stop();
      localVault.resetConfig();
      this.apiClient.updateConfig(localVault.getConfig());
      this.configRevision++;
      this.setStatus('OFFLINE');
      return { success: true };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unable to reset agent settings.' };
    }
  }

  public async handleSessionReplaced(reason: string = 'This agent session has been replaced by another device.'): Promise<void> {
    logger.warn('AUTH', `Session handover detected: ${reason}. Halting active loops and safely stopping print processing.`);

    // 1. Immediately stop background polling and heartbeat loops
    this.stop();

    // 2. Safely handle currently printing/downloading jobs: never mark unfinished job as completed or blind reprint
    const activeJobs = localVault.getAllJobs().filter(
      (job) => job.printStatus === 'PRINTING' || job.printStatus === 'DOWNLOADING'
    );
    for (const job of activeJobs) {
      job.printStatus = 'REQUIRES_ATTENTION';
      job.errorMessage = 'Printing stopped: agent session was replaced by another device. Verify physical print output before resuming.';
      job.updatedAt = new Date().toISOString();
      localVault.saveJob(job);
      logger.warn('SPOOLER', `Job ${job.id} interrupted due to session handover; marked REQUIRES_ATTENTION.`);
    }

    // 3. Clear active auth credentials in local vault so old session cannot reconnect automatically
    localVault.saveConfig({
      authToken: '',
      hasStoredCredentials: false
    });
    this.apiClient.updateConfig(localVault.getConfig());
    this.configRevision++;

    // 4. Update status to REVOKED and save revocation message
    this.revocationReason = reason;
    this.setStatus('REVOKED');
  }

  public getStatus(): { status: AgentConnectionStatus; lastHeartbeat: string | null; error?: string } {
    return {
      status: this.currentStatus,
      lastHeartbeat: localVault.getLastHeartbeatAt(),
      error: this.currentStatus === 'REVOKED'
        ? (this.revocationReason || 'This agent session has been replaced by another device.')
        : undefined
    };
  }
}

export const agentService = PrintAgentService.getInstance();
