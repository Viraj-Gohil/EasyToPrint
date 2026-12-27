/**
 * LocalDataVault: Local configuration vault for EasyToPrint Windows Agent.
 * Supabase PostgreSQL is the sole authoritative cloud database for all print jobs and business state.
 */
import fs from 'fs';
import path from 'path';
import { getUserDataDir } from './AppPaths.js';
import {
  HardwareCapabilities,
  OwnerPrinterConfiguration,
  EffectivePrinterCapabilities,
  StoredPrinterConfig,
  computeEffectiveCapabilities,
  createDefaultOwnerConfig,
  validateOwnerConfigAgainstHardware
} from '../../renderer/types/capabilities.js';
import { AgentConfig, PrintJobItem, QueueMetrics, PlanEntitlements } from '../../renderer/types/agent.js';
import { safeVault } from './SafeStorageVault.js';
import { logger } from '../logger/AgentLogger.js';
import {
  getDefaultAgentServerUrl,
  normalizeAgentServerUrl
} from '../../shared/agentDomainConfig.js';

const DEFAULT_SERVER_URL = getDefaultAgentServerUrl();

function normalizeServerUrl(url: unknown): string {
  return normalizeAgentServerUrl(url);
}

function isVirtualPrinterName(name: unknown): boolean {
  if (typeof name !== 'string' || !name.trim()) return false;
  return /(microsoft print to pdf|microsoft xps document writer|microsoft office document image writer|send to onenote|onenote|fax|microsoft shared fax|adobe pdf|foxit (reader |phantompdf )?pdf|pdfcreator|cutepdf|bullzip pdf|dopdf|primopdf|nitro pdf|pdf24|print to pdf|anydesk printer|journal note writer|snagit \d* printer)/i.test(
    name
  );
}

function sanitizePrinterNames(names: unknown): string[] | undefined {
  if (!Array.isArray(names)) return undefined;
  return names.filter((n): n is string => typeof n === 'string' && n.trim().length > 0 && !isVirtualPrinterName(n));
}

const DEFAULT_CONFIG: AgentConfig = {
  serverUrl: DEFAULT_SERVER_URL,
  shopId: '',
  shopSlug: '',
  agentId: '',
  authToken: '',
  deviceName: '',
  pollIntervalMs: Number(process.env.AGENT_POLL_INTERVAL_MS) || 5000,
  autoStartOnBoot: process.env.AGENT_AUTO_START_ON_BOOT !== 'false',
  selectedPrinterName: undefined,
  disabledPrinterNames: [],
  allowColorFallback: true,
  spoolerTimeoutMs: Number(process.env.AGENT_SPOOLER_TIMEOUT_MS) || 30000,
  themePreference: 'system',
  loadBalancingEnabled: true,
  loadBalancingStrategy: 'CAPABILITY_LEAST_WORKLOAD'
};

const CONFIG_VERSION = 1;

export class LocalDataVault {
  private static instance: LocalDataVault;
  private configFilePath: string;
  private jobsFilePath: string;
  private stateFilePath: string;
  private config: AgentConfig;
  private jobs: Map<string, PrintJobItem> = new Map();
  private lastHeartbeatAt: string | null = null;
  private lastSyncAt: string | null = null;
  private cachedEntitlements: PlanEntitlements | null = null;
  private credentialStorageSecure = true;

  private constructor() {
    const basePath = getUserDataDir();

    // Backward-compatible migration: preserve existing credentials & queue when upgrading
    // from "Print Agent", "EasyToPrint Agent", or "PrintFlow Agent" into "EasyToPrint".
    try {
      const targetConfig = path.join(basePath, 'config.json');
      if (!fs.existsSync(targetConfig)) {
        const appDataParent = path.dirname(basePath);
        const legacyDirs = [
          path.join(appDataParent, 'Print Agent'),
          path.join(appDataParent, 'print-agent'),
          path.join(appDataParent, 'EasyToPrint Agent'),
          path.join(appDataParent, 'easytoprint-agent'),
          path.join(appDataParent, 'PrintFlow Agent'),
          path.join(appDataParent, 'printflow-agent')
        ];
        for (const legacyDir of legacyDirs) {
          if (legacyDir !== basePath && fs.existsSync(path.join(legacyDir, 'config.json'))) {
            for (const fileName of [
              'Local State',
              'config.json',
              'agent_state.json',
              'jobs_queue.json',
              'printer_configs.json',
              'status_outbox.json',
              'status_outbox_unresolved.json'
            ]) {
              const srcFile = path.join(legacyDir, fileName);
              const dstFile = path.join(basePath, fileName);
              if (fs.existsSync(srcFile) && !fs.existsSync(dstFile)) {
                fs.copyFileSync(srcFile, dstFile);
              }
            }
            break;
          }
        }
      }
    } catch {
      // Non-fatal fallback
    }

    this.configFilePath = path.join(basePath, 'config.json');
    this.jobsFilePath = path.join(basePath, 'jobs_queue.json');
    this.stateFilePath = path.join(basePath, 'agent_state.json');
    this.printerConfigsFilePath = path.join(basePath, 'printer_configs.json');
    this.config = { ...DEFAULT_CONFIG };
    this.loadAgentState();
    this.loadJobs();
    this.loadPrinterConfigs();
  }

  private printerConfigsFilePath: string;
  private printerConfigs: Map<string, StoredPrinterConfig> = new Map();

  public reloadConfig(): void {
    const rawExists = fs.existsSync(this.configFilePath);
    const prevSelected = rawExists ? (() => {
      try {
        return JSON.parse(fs.readFileSync(this.configFilePath, 'utf8'));
      } catch {
        return null;
      }
    })() : null;

    this.config = this.loadConfig();

    const hadVirtualInDiskConfig = Boolean(
      prevSelected &&
      (isVirtualPrinterName(prevSelected.selectedPrinterName) ||
        (Array.isArray(prevSelected.disabledPrinterNames) && prevSelected.disabledPrinterNames.some(isVirtualPrinterName)) ||
        (Array.isArray(prevSelected.registeredPrinterNames) && prevSelected.registeredPrinterNames.some(isVirtualPrinterName)))
    );

    if (hadVirtualInDiskConfig) {
      try {
        this.writeConfigFile(this.config);
        logger.info('SPOOLER', 'Auto-removed virtual printer entries (e.g. Microsoft Print to PDF) from local agent config.');
      } catch {
        // Non-fatal
      }
    }

    if (this.config.authToken && !this.credentialStorageSecure) {
      try {
        this.saveConfig({});
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown credential migration error';
        logger.error('AUTH', 'Could not migrate the saved credential to OS-backed encryption; the device must be paired again.', { error: message });
        this.config = { ...this.config, authToken: '' };
        try {
          this.writeConfigFile(this.config);
        } catch (writeError) {
          const writeMessage = writeError instanceof Error ? writeError.message : 'Unknown storage error';
          logger.error('STORAGE', 'Could not remove a legacy plaintext credential from configuration.', { error: writeMessage });
        }
      }
    }
  }

  public static getInstance(): LocalDataVault {
    if (!LocalDataVault.instance) {
      LocalDataVault.instance = new LocalDataVault();
    }
    return LocalDataVault.instance;
  }

  private loadConfig(): AgentConfig {
    try {
      if (fs.existsSync(this.configFilePath)) {
        const raw = fs.readFileSync(this.configFilePath, 'utf8');
        const parsed = JSON.parse(raw) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Configuration must be a JSON object.');
        }
        const stored = parsed as Record<string, unknown>;
        const version = stored.configVersion === undefined ? 0 : stored.configVersion;
        if (version !== 0 && version !== CONFIG_VERSION) {
          throw new Error(`Unsupported configuration version: ${String(version)}`);
        }
        if (stored.encryptedToken !== undefined && typeof stored.encryptedToken !== 'string') {
          throw new Error('Stored encrypted credential has an invalid format.');
        }
        const authToken = typeof stored.encryptedToken === 'string'
          ? safeVault.decryptSecret(stored.encryptedToken)
          : typeof stored.authToken === 'string'
            ? stored.authToken
            : '';
        this.credentialStorageSecure = Boolean(stored.encryptedToken) || !authToken;
        const config: AgentConfig = {
          ...DEFAULT_CONFIG,
          serverUrl: normalizeServerUrl(stored.serverUrl),
          shopId: typeof stored.shopId === 'string' ? stored.shopId : DEFAULT_CONFIG.shopId,
          shopSlug: typeof stored.shopSlug === 'string' ? stored.shopSlug : DEFAULT_CONFIG.shopSlug,
          agentId: typeof stored.agentId === 'string' ? stored.agentId : DEFAULT_CONFIG.agentId,
          authToken,
          deviceName: typeof stored.deviceName === 'string' ? stored.deviceName : DEFAULT_CONFIG.deviceName,
          pollIntervalMs: this.validNumber(stored.pollIntervalMs, 3000, 10000)
            ? stored.pollIntervalMs
            : DEFAULT_CONFIG.pollIntervalMs,
          autoStartOnBoot: typeof stored.autoStartOnBoot === 'boolean'
            ? stored.autoStartOnBoot
            : DEFAULT_CONFIG.autoStartOnBoot,
          selectedPrinterName:
            typeof stored.selectedPrinterName === 'string' && !isVirtualPrinterName(stored.selectedPrinterName)
              ? stored.selectedPrinterName
              : undefined,
          disabledPrinterNames: sanitizePrinterNames(stored.disabledPrinterNames) || [],
          registeredPrinterNames: sanitizePrinterNames(stored.registeredPrinterNames),
          printerLimit: typeof stored.printerLimit === 'number' &&
            Number.isSafeInteger(stored.printerLimit) &&
            stored.printerLimit >= 0
            ? stored.printerLimit
            : undefined,
          allowColorFallback: typeof stored.allowColorFallback === 'boolean'
            ? stored.allowColorFallback
            : DEFAULT_CONFIG.allowColorFallback,
          spoolerTimeoutMs: this.validNumber(stored.spoolerTimeoutMs, 5000, 120000)
            ? stored.spoolerTimeoutMs
            : DEFAULT_CONFIG.spoolerTimeoutMs,
          themePreference: stored.themePreference === 'light' || stored.themePreference === 'dark' || stored.themePreference === 'system'
            ? stored.themePreference
            : DEFAULT_CONFIG.themePreference
        };
        return config;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown configuration error';
      logger.warn('AGENT', 'Could not load existing config, using defaults', { error: message });
    }
    return { ...DEFAULT_CONFIG };
  }

  private validNumber(value: unknown, minimum: number, maximum: number): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= minimum && value <= maximum;
  }

  private loadAgentState(): void {
    try {
      if (!fs.existsSync(this.stateFilePath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.stateFilePath, 'utf8')) as Record<string, unknown>;
      this.lastHeartbeatAt = this.validTimestamp(parsed.lastHeartbeatAt) ? parsed.lastHeartbeatAt : null;
      this.lastSyncAt = this.validTimestamp(parsed.lastSyncAt) ? parsed.lastSyncAt : null;
      if (parsed.entitlements && typeof parsed.entitlements === 'object') {
        this.cachedEntitlements = parsed.entitlements as PlanEntitlements;
        this.config.entitlements = this.cachedEntitlements;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown state error';
      logger.warn('STORAGE', 'Could not load saved agent status timestamps', { error: message });
    }
  }

  private validTimestamp(value: unknown): value is string {
    return typeof value === 'string' && Number.isFinite(Date.parse(value));
  }

  private persistAgentState(): void {
    try {
      fs.writeFileSync(
        this.stateFilePath,
        JSON.stringify({
          lastHeartbeatAt: this.lastHeartbeatAt,
          lastSyncAt: this.lastSyncAt,
          entitlements: this.cachedEntitlements
        }, null, 2),
        'utf8'
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown state storage error';
      logger.error('STORAGE', 'Could not persist agent status timestamps', { error: message });
    }
  }

  public getEntitlements(): PlanEntitlements | null {
    return this.cachedEntitlements;
  }

  public saveEntitlements(entitlements: PlanEntitlements): void {
    this.cachedEntitlements = entitlements;
    this.config.entitlements = entitlements;
    if (entitlements.limits?.printers) {
      this.config.printerLimit = entitlements.limits.printers;
    }
    this.persistAgentState();
  }

  public recordSuccessfulHeartbeat(timestamp = new Date().toISOString()): void {
    this.lastHeartbeatAt = timestamp;
    this.persistAgentState();
  }

  public recordSuccessfulSync(timestamp = new Date().toISOString()): void {
    this.lastSyncAt = timestamp;
    this.persistAgentState();
  }

  public getLastHeartbeatAt(): string | null {
    return this.lastHeartbeatAt;
  }

  public getConfig(): AgentConfig {
    return { ...this.config };
  }

  public getPublicConfig(): AgentConfig {
    return {
      serverUrl: this.config.serverUrl,
      shopId: this.config.shopId,
      shopSlug: this.config.shopSlug,
      agentId: this.config.agentId,
      authToken: '',
      deviceName: this.config.deviceName,
      pollIntervalMs: this.config.pollIntervalMs,
      autoStartOnBoot: this.config.autoStartOnBoot,
      selectedPrinterName: this.config.selectedPrinterName,
      disabledPrinterNames: [...(this.config.disabledPrinterNames || [])],
      registeredPrinterNames: [...(this.config.registeredPrinterNames || [])],
      printerLimit: this.config.printerLimit,
      allowColorFallback: this.config.allowColorFallback,
      spoolerTimeoutMs: this.config.spoolerTimeoutMs,
      hasStoredCredentials: Boolean(this.config.authToken),
      themePreference: this.config.themePreference || 'system',
      credentialStorageStatus: !this.config.authToken
        ? 'NONE'
        : this.credentialStorageSecure
          ? 'SECURE'
          : 'LEGACY'
    };
  }

  private writeConfigFile(config: AgentConfig): void {
    const toPersist: Omit<AgentConfig, 'authToken'> & {
      authToken?: string;
      encryptedToken?: string;
      configVersion: number;
    } = {
      ...config,
      configVersion: CONFIG_VERSION
    };
    if (toPersist.authToken) {
      toPersist.encryptedToken = safeVault.encryptSecret(toPersist.authToken);
    }
    delete toPersist.authToken;
    const temporaryPath = `${this.configFilePath}.tmp`;
    fs.writeFileSync(temporaryPath, JSON.stringify(toPersist, null, 2), 'utf8');
    fs.renameSync(temporaryPath, this.configFilePath);
  }

  public saveConfig(newConfig: Partial<AgentConfig>): void {
    const previousConfig = this.config;
    const sanitizedPartial: Partial<AgentConfig> = { ...newConfig };
    if (sanitizedPartial.selectedPrinterName !== undefined && isVirtualPrinterName(sanitizedPartial.selectedPrinterName)) {
      sanitizedPartial.selectedPrinterName = undefined;
    }
    if (sanitizedPartial.registeredPrinterNames !== undefined) {
      sanitizedPartial.registeredPrinterNames = sanitizePrinterNames(sanitizedPartial.registeredPrinterNames);
    }
    if (sanitizedPartial.disabledPrinterNames !== undefined) {
      sanitizedPartial.disabledPrinterNames = sanitizePrinterNames(sanitizedPartial.disabledPrinterNames) || [];
    }

    this.config = { ...this.config, ...sanitizedPartial };
    this.config.hasStoredCredentials = Boolean(this.config.authToken);
    try {
      this.writeConfigFile(this.config);
      this.credentialStorageSecure = true;
      logger.info('AGENT', 'Agent configuration updated and persisted securely');
    } catch (error) {
      this.config = previousConfig;
      const message = error instanceof Error ? error.message : 'Unknown storage error';
      logger.error('AGENT', 'Failed to save configuration securely', { error: message });
      throw new Error(`Could not securely save agent configuration: ${message}`);
    }
  }

  /**
   * Clears authentication credentials and shop session state on logout/revocation
   * while preserving device identity, printer settings, and theme preferences.
   */
  public clearCredentials(): void {
    this.saveConfig({
      authToken: '',
      hasStoredCredentials: false,
      shopId: '',
      shopSlug: undefined,
      shopDetails: undefined
    });
    this.lastHeartbeatAt = null;
    this.lastSyncAt = null;
    this.persistAgentState();
    logger.info('AUTH', 'Authentication credentials cleared; device identity and printer settings preserved.');
  }

  public resetConfig(): void {
    const previousConfig = this.config;
    this.config = { ...DEFAULT_CONFIG };
    try {
      fs.writeFileSync(
        `${this.configFilePath}.tmp`,
        JSON.stringify({ ...DEFAULT_CONFIG, configVersion: CONFIG_VERSION }, null, 2),
        'utf8'
      );
      fs.renameSync(`${this.configFilePath}.tmp`, this.configFilePath);
      this.credentialStorageSecure = true;
      this.lastHeartbeatAt = null;
      this.lastSyncAt = null;
      this.persistAgentState();
      logger.info('AGENT', 'Agent settings and credentials were reset');
    } catch (error) {
      this.config = previousConfig;
      const message = error instanceof Error ? error.message : 'Unknown storage error';
      logger.error('AGENT', 'Failed to reset agent settings', { error: message });
      throw new Error(`Could not reset agent settings: ${message}`);
    }
  }

  private loadJobs(): void {
    try {
      if (this.jobsFilePath && fs.existsSync(this.jobsFilePath)) {
        const raw = fs.readFileSync(this.jobsFilePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item && item.id) {
              this.jobs.set(item.id, item as PrintJobItem);
            }
          }
          logger.info('STORAGE', `Loaded ${this.jobs.size} persisted job items from local queue vault.`);
        }
      }
    } catch (err: any) {
      logger.warn('STORAGE', 'Could not load local jobs from queue vault', { error: err.message });
    }
  }

  public persistJobs(): void {
    try {
      if (!this.jobsFilePath) return;
      const list = Array.from(this.jobs.values());
      const tmpPath = `${this.jobsFilePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(list, null, 2), 'utf8');
      fs.renameSync(tmpPath, this.jobsFilePath);
    } catch (err: any) {
      logger.error('STORAGE', 'Failed persisting jobs to local queue vault', { error: err.message });
    }
  }

  public saveJob(job: PrintJobItem): void {
    this.jobs.set(job.id, job);
    this.persistJobs();
  }

  public getJob(id: string): PrintJobItem | undefined {
    return this.jobs.get(id);
  }

  public getAllJobs(): PrintJobItem[] {
    return Array.from(this.jobs.values()).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  public clearCompletedJobs(): void {
    for (const [id, job] of this.jobs.entries()) {
      if (job.printStatus === 'COMPLETED' || job.printStatus === 'CANCELLED') {
        this.jobs.delete(id);
      }
    }
    this.persistJobs();
  }

  public getMetrics(): QueueMetrics {
    const all = Array.from(this.jobs.values());
    const queued = all.filter((j) => j.printStatus === 'QUEUED' || j.printStatus === 'ASSIGNED').length;
    const printing = all.filter((j) => j.printStatus === 'DOWNLOADING' || j.printStatus === 'PRINTING').length;
    const completed = all.filter((j) => j.printStatus === 'COMPLETED').length;
    const failed = all.filter((j) => j.printStatus === 'FAILED').length;

    return {
      totalJobs: all.length,
      queuedJobs: queued,
      printingJobs: printing,
      completedJobs: completed,
      failedJobs: failed,
      manualAttentionJobs: all.filter((j) => j.printStatus === 'MANUAL_ATTENTION').length,
      uptimeSeconds: Math.floor(process.uptime()),
      lastSyncAt: this.lastSyncAt
    };
  }

  // --- Multi-Printer Capability & Configuration Storage ---

  private loadPrinterConfigs(): void {
    try {
      if (fs.existsSync(this.printerConfigsFilePath)) {
        const raw = fs.readFileSync(this.printerConfigsFilePath, 'utf8');
        const parsed = JSON.parse(raw);
        let removedVirtual = false;
        if (parsed && typeof parsed === 'object') {
          for (const [key, val] of Object.entries(parsed)) {
            if (isVirtualPrinterName(key) || isVirtualPrinterName((val as any)?.printerName)) {
              removedVirtual = true;
              continue;
            }
            if (val && typeof val === 'object' && (val as any).hardware) {
              this.printerConfigs.set(key.toLowerCase(), val as StoredPrinterConfig);
            }
          }
        }
        if (removedVirtual) {
          this.savePrinterConfigsFile();
          logger.info('STORAGE', 'Auto-removed virtual printer configs from printer_configs.json.');
        }
      }
    } catch (err: any) {
      logger.warn('STORAGE', 'Notice loading printer_configs.json', { error: err.message });
    }
  }

  private savePrinterConfigsFile(): void {
    try {
      const obj: Record<string, StoredPrinterConfig> = {};
      for (const [key, val] of this.printerConfigs.entries()) {
        obj[key] = val;
      }
      fs.writeFileSync(this.printerConfigsFilePath, JSON.stringify(obj, null, 2), { encoding: 'utf8' });
    } catch (err: any) {
      logger.error('STORAGE', 'Failed writing printer_configs.json', { error: err.message });
    }
  }

  public getPrinterConfig(printerName: string): StoredPrinterConfig | undefined {
    return this.printerConfigs.get(printerName.trim().toLowerCase());
  }

  public getAllPrinterConfigs(): StoredPrinterConfig[] {
    return Array.from(this.printerConfigs.values());
  }

  /**
   * Saves newly detected hardware capabilities, preserving existing owner configuration,
   * validating owner settings against the new hardware truth, and recomputing effective capabilities.
   */
  public saveHardwareAndReconcile(
    printerName: string,
    hardware: HardwareCapabilities,
    status = 'READY'
  ): StoredPrinterConfig {
    const key = printerName.trim().toLowerCase();
    const existing = this.printerConfigs.get(key);

    let ownerConfig: OwnerPrinterConfiguration;
    let invalidOwnerSettings: string[] | undefined;
    let version = 1;

    if (existing && existing.owner) {
      // Validate existing owner settings against newly detected hardware capabilities
      const validation = validateOwnerConfigAgainstHardware(hardware, existing.owner);
      ownerConfig = validation.sanitizedConfig;
      if (!validation.valid) {
        invalidOwnerSettings = validation.warnings;
        logger.warn('STORAGE', `Revalidated printer "${printerName}" configuration against updated driver`, {
          warnings: validation.warnings
        });
      }
      version = (existing.version || 1) + 1;
    } else {
      ownerConfig = createDefaultOwnerConfig(hardware);
    }

    const effective = computeEffectiveCapabilities(hardware, ownerConfig);

    const stored: StoredPrinterConfig = {
      printerName,
      hardware,
      owner: ownerConfig,
      effective,
      status: (status as any) || hardware.basicInfo?.status || 'READY',
      version,
      invalidOwnerSettings,
      lastSyncedAt: existing?.lastSyncedAt
    };

    this.printerConfigs.set(key, stored);
    this.savePrinterConfigsFile();
    return stored;
  }

  /**
   * Updates owner configuration for a printer, ensuring it does NOT exceed hardware capabilities.
   */
  public updateOwnerConfig(
    printerName: string,
    ownerPartial: Partial<OwnerPrinterConfiguration>
  ): StoredPrinterConfig {
    const key = printerName.trim().toLowerCase();
    const existing = this.printerConfigs.get(key);
    if (!existing) {
      throw new Error(`Printer "${printerName}" has not been detected yet.`);
    }

    const updatedOwner: OwnerPrinterConfiguration = {
      ...existing.owner,
      ...ownerPartial,
      color: {
        ...existing.owner.color,
        ...(ownerPartial.color || {})
      },
      paperSizes: {
        ...existing.owner.paperSizes,
        ...(ownerPartial.paperSizes || {})
      },
      sides: {
        ...existing.owner.sides,
        ...(ownerPartial.sides || {})
      },
      dpi: {
        ...existing.owner.dpi,
        ...(ownerPartial.dpi || {})
      },
      copies: {
        ...existing.owner.copies,
        ...(ownerPartial.copies || {})
      },
      orientation: {
        ...existing.owner.orientation,
        ...(ownerPartial.orientation || {})
      },
      version: (existing.owner.version || 1) + 1,
      updatedAt: new Date().toISOString()
    };

    // Revalidate against hardware to guarantee owner cannot exceed physical hardware
    const validation = validateOwnerConfigAgainstHardware(existing.hardware, updatedOwner);
    const sanitizedOwner = validation.sanitizedConfig;

    const effective = computeEffectiveCapabilities(existing.hardware, sanitizedOwner);

    existing.owner = sanitizedOwner;
    existing.effective = effective;
    existing.version = (existing.version || 1) + 1;
    existing.invalidOwnerSettings = validation.valid ? undefined : validation.warnings;

    this.printerConfigs.set(key, existing);
    this.savePrinterConfigsFile();

    logger.info('STORAGE', `Updated and persisted owner configuration for printer "${printerName}"`, {
      effectivePaperSizes: effective.paperSizes,
      effectiveColor: effective.supportsColor,
      effectiveDuplex: effective.supportsAutomaticDuplex
    });

    return existing;
  }

  /**
   * Resets owner configuration to detected hardware defaults.
   */
  public resetPrinterConfig(printerName: string): StoredPrinterConfig {
    const key = printerName.trim().toLowerCase();
    const existing = this.printerConfigs.get(key);
    if (!existing) {
      throw new Error(`Printer "${printerName}" has not been detected yet.`);
    }

    const defaultOwner = createDefaultOwnerConfig(existing.hardware);
    const effective = computeEffectiveCapabilities(existing.hardware, defaultOwner);

    existing.owner = defaultOwner;
    existing.effective = effective;
    existing.version = (existing.version || 1) + 1;
    existing.invalidOwnerSettings = undefined;

    this.printerConfigs.set(key, existing);
    this.savePrinterConfigsFile();
    return existing;
  }
}

export const localVault = LocalDataVault.getInstance();
