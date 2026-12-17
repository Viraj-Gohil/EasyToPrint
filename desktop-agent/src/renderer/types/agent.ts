export type AgentConnectionStatus =
  | 'ONLINE'
  | 'CONNECTED'
  | 'OFFLINE'
  | 'DISCONNECTED'
  | 'REVOKED'
  | 'CONNECTING'
  | 'RECONNECTING'
  | 'UNAUTHORIZED'
  | 'RESTRICTED'
  | 'PRINTER_LIMIT_REACHED'
  | 'ERROR';

export type JobPrintStatus =
  | 'QUEUED'
  | 'ASSIGNED'
  | 'DOWNLOADING'
  | 'PRINTING'
  | 'SUBMITTED_TO_SPOOLER'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED'
  | 'PAUSED'
  | 'MANUAL_ATTENTION'
  | 'REQUIRES_ATTENTION'
  | 'AWAITING_RECONCILIATION';

export interface ShopDetails {
  shopId: string;
  shopName: string;
  name?: string;
  shopSlug: string;
  shopStatus: 'ACTIVE' | 'SUSPENDED' | 'PENDING';
  agentId: string;
  deviceName: string;
  planName: string;
  planStatus: 'ACTIVE' | 'TRIAL' | 'EXPIRED' | 'SUSPENDED' | 'CANCELLED';
  subscriptionStatus?: string;
  subscriptionPeriodStart: string | null;
  subscriptionPeriodEnd: string | null;
  printerLimit: number;
  registeredCount: number;
  agentRegisteredCount: number;
  isOperational: boolean;
  restrictionReason: string | null;
  permissions: string[];
  entitlements?: PlanEntitlements;
}

export interface PlanFeatures {
  qrUpload: boolean;
  automaticPrinting: boolean;
  basicQueue: boolean;
  manualPrinterSelection: boolean;
  smartPrinterSelection: boolean;
  canSmartPrinterSelection?: boolean;
  multipleQueues: boolean;
  canMultipleQueues?: boolean;
  advancedQueue: boolean;
  priorityManagement: boolean;
  loadBalancing: boolean;
  canLoadBalancing?: boolean;
  queueOptimization: boolean;
  canQueueOptimization?: boolean;
  advancedAnalytics: boolean;
  printerFailureMonitoring: boolean;
  advancedPrinterManagement: boolean;
}

export interface PlanEntitlements {
  plan: 'starter' | 'growth' | 'business';
  planName: string;
  status: 'trialing' | 'active' | 'past_due' | 'cancelled' | 'expired' | 'suspended';
  isOperational: boolean;
  remainingTrialDays: number | null;
  limits: {
    monthlyPrintJobs: number;
    printers: number;
    shops: number;
    trialDays: number;
  };
  usage: {
    printJobsUsed: number;
    monthlyPrintJobs?: number;
    printersUsed: number;
    usagePercent: number;
    warningThreshold: 'NORMAL' | 'WARNING_80' | 'WARNING_90' | 'LIMIT_100';
  };
  features: PlanFeatures;
  entitlementVersion: string;
  syncedAt: string;
}

export interface AgentConfig {
  serverUrl: string;
  shopId: string;
  shopSlug: string;
  agentId: string;
  authToken: string;
  deviceName: string;
  pollIntervalMs: number;
  autoStartOnBoot: boolean;
  selectedPrinterName?: string;
  disabledPrinterNames?: string[];
  registeredPrinterNames?: string[];
  printerLimit?: number;
  allowColorFallback: boolean;
  spoolerTimeoutMs: number;
  hasStoredCredentials?: boolean;
  credentialStorageStatus?: 'SECURE' | 'LEGACY' | 'NONE';
  themePreference?: 'light' | 'dark' | 'system';
  loadBalancingEnabled?: boolean;
  loadBalancingStrategy?: 'CAPABILITY_LEAST_WORKLOAD' | 'LEAST_QUEUE' | 'LEAST_WORKLOAD' | 'FASTEST_AVAILABLE' | 'MANUAL_ASSIGNMENT';
  shopDetails?: ShopDetails;
  entitlements?: PlanEntitlements;
}

import {
  CapabilityStatus,
  HardwareCapabilities,
  HardwarePaperSize,
  OwnerPrinterConfiguration,
  EffectivePrinterCapabilities,
  StoredPrinterConfig
} from './capabilities.js';

export * from './capabilities.js';

export interface DiscoveredPrinter {
  name: string;
  displayName: string;
  isDefault: boolean;
  status: 'READY' | 'PRINTING' | 'OFFLINE' | 'BUSY' | 'ERROR' | 'UNKNOWN';
  isOnline: boolean;
  driverName?: string;
  portName?: string;
  hardwareCapabilities?: HardwareCapabilities;
  ownerConfiguration?: OwnerPrinterConfiguration;
  effectiveCapabilities?: EffectivePrinterCapabilities;
  capabilities: {
    paperSizes: Array<'A4' | 'A3' | 'A5' | 'Letter' | 'Legal' | 'Roll_80mm' | 'Roll_58mm' | string>;
    supportsColor: boolean | null;
    supportsDuplex: boolean | null;
  };
}

export interface PrintFileItem {
  id: string;
  fileName: string;
  fileUrl?: string;
  downloadUrl?: string;
  pageCount: number;
  copies: number;
  colorMode: 'BW' | 'COLOR';
  paperSize: 'A4' | 'A3' | 'A5' | 'Letter' | 'Legal';
  duplex: boolean;
  orientation?: 'PORTRAIT' | 'LANDSCAPE' | 'AUTO';
  scaling?: 'fit' | 'actual' | 'fill';
  margins?: 'default' | 'narrow' | 'none';
  pagesPerSheet?: 1 | 2 | 4;
  pageRange?: string;
  pagesToPrint?: string;
  printConfig?: Record<string, any>;
}

export interface PrintJobItem {
  id: string;
  orderCode: string;
  shopId: string;
  customerName: string;
  customerPhone?: string;
  files: PrintFileItem[];
  totalAmount: number;
  paymentStatus: 'SUCCESS';
  printStatus: JobPrintStatus;
  claimedBy?: string;
  claimedAt?: string;
  downloadProgress?: number;
  printProgress?: number;
  retryCount?: number;
  errorMessage?: string;
  retrySafe?: boolean;
  pagesPrinted?: number;
  printerName?: string;
  spoolerJobId?: string | number;
  spoolSubmittedAt?: string;
  reconciledAt?: string;
  reconciliationAction?: 'CONFIRM_PRINTED' | 'CONFIRM_NOT_PRINTED' | 'INVESTIGATE';
  reconciliationNotes?: string;
  assignmentReason?: string;
  outboxPending?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface QueueMetrics {
  totalJobs: number;
  queuedJobs: number;
  printingJobs: number;
  completedJobs: number;
  failedJobs: number;
  manualAttentionJobs?: number;
  uptimeSeconds: number;
  lastSyncAt: string | null;
}

export interface AgentLogEntry {
  id: string;
  timestamp: string;
  level: 'INFO' | 'WARN' | 'ERROR' | 'DEBUG';
  category: 'AGENT' | 'SPOOLER' | 'NETWORK' | 'AUTH' | 'RECOVERY' | 'STORAGE' | 'QUEUE';
  message: string;
  details?: Record<string, any>;
}

export interface TestPrintResult {
  success: boolean;
  jobId?: string;
  printerName: string;
  message: string;
}

export interface PrinterQueueItem {
  queuePosition: number;
  job: PrintJobItem;
}

export interface PrinterQueueState {
  printerName: string;
  displayName: string;
  isOnline: boolean;
  status: 'READY' | 'PRINTING' | 'OFFLINE' | 'PAUSED' | 'BUSY' | 'ERROR' | 'UNKNOWN';
  isQueuePaused: boolean;
  physicalDeviceId: string;
  capabilities: {
    paperSizes: string[];
    supportsColor: boolean | null;
    supportsDuplex: boolean | null;
  };
  currentJob?: PrintJobItem;
  waitingQueue: PrinterQueueItem[];
  completedCount: number;
  failedCount: number;
  lastCompletedJob?: PrintJobItem;
  completedJobs?: PrintJobItem[];
  failedJobs?: PrintJobItem[];
  snapshotVersion?: number;
  updatedAt?: string;
}

export type StartupPhase =
  | 'INITIALIZING'
  | 'CHECKING_INTERNET'
  | 'VERIFY_BACKEND'
  | 'LOADING_APP'
  | 'DASHBOARD'
  | 'OFFLINE_BLOCKING_SCREEN';

export type ConnectivityErrorCode =
  | 'OFFLINE'
  | 'DNS_FAILED'
  | 'TIMEOUT'
  | 'CONNECTION_REFUSED'
  | 'TLS_ERROR'
  | 'BACKEND_UNREACHABLE'
  | 'UNKNOWN';

export interface ConnectivitySnapshot {
  phase: StartupPhase;
  isOnline: boolean;
  internetVerified: boolean;
  backendVerified: boolean;
  isChecking: boolean;
  hasCompletedStartup: boolean;
  progress: number;
  statusMessage: string;
  errorCode: ConnectivityErrorCode | null;
  errorMessage: string | null;
  lastCheckedAt: string | null;
  lastVerifiedAt: string | null;
  retryCount: number;
  runtimeDisconnected: boolean;
}

export type UpdaterStatus =
  | 'IDLE'
  | 'CHECKING'
  | 'UP_TO_DATE'
  | 'UPDATE_AVAILABLE'
  | 'DOWNLOADING'
  | 'VERIFYING'
  | 'READY_TO_INSTALL'
  | 'DEFERRED_PRINTING'
  | 'INSTALLING'
  | 'ERROR';

export interface UpdaterStateSnapshot {
  status: UpdaterStatus;
  currentVersion: string;
  latestVersion: string | null;
  channel: 'stable' | 'beta';
  lastCheckedAt: string | null;
  downloadProgress: number;
  downloadedFilePath: string | null;
  releaseNotes: string[];
  errorMessage: string | null;
  deferredReason: string | null;
  verifiedSha512: boolean;
  verifiedSignature: boolean;
  feedUrl: string;
}

export interface ElectronAgentAPI {
  // Startup & Network Connectivity
  getConnectivityState: () => Promise<ConnectivitySnapshot>;
  checkConnectivity: (options?: { reason?: 'startup' | 'manual_retry' | 'network_event' | 'runtime_probe' }) => Promise<ConnectivitySnapshot>;
  reportNetworkHint: (onlineHint: boolean) => Promise<void>;
  onConnectivityChanged: (callback: (snapshot: ConnectivitySnapshot) => void) => () => void;

  // Configuration
  getConfig: () => Promise<AgentConfig>;
  saveConfig: (config: Partial<AgentConfig>) => Promise<{ success: boolean; error?: string }>;
  pairDevice: (pairingData: { serverUrl: string; shopId: string; authToken: string; deviceName?: string }) => Promise<{ success: boolean; error?: string; code?: string; activeDevice?: any }>;
  disconnectDevice: () => Promise<{ success: boolean; error?: string }>;
  testConnection: () => Promise<{ success: boolean; error?: string }>;
  resetConfig: () => Promise<{ success: boolean; error?: string }>;
  
  // Status & Metrics
  getStatus: () => Promise<{ status: AgentConnectionStatus; lastHeartbeat: string | null; error?: string }>;
  getShopInfo: () => Promise<{ success: boolean; shopInfo?: ShopDetails; error?: string }>;
  getEntitlements: () => Promise<PlanEntitlements | null>;
  getMetrics: () => Promise<QueueMetrics>;
  
  // Printers
  getPrinters: () => Promise<DiscoveredPrinter[]>;
  getIsScanning?: () => Promise<boolean>;
  rescanPrinters: () => Promise<DiscoveredPrinter[]>;
  setPrinterRegistered: (printerName: string, registered: boolean) => Promise<{ success: boolean; error?: string }>;
  setPrinterEnabled: (printerName: string, enabled: boolean) => Promise<{ success: boolean; error?: string }>;
  testPrint: (printerName: string) => Promise<TestPrintResult>;
  getPrinterConfigs?: () => Promise<StoredPrinterConfig[]>;
  savePrinterOwnerConfig?: (printerName: string, config: Partial<OwnerPrinterConfiguration>) => Promise<{ success: boolean; config?: StoredPrinterConfig; error?: string }>;
  resetPrinterConfig?: (printerName: string) => Promise<{ success: boolean; config?: StoredPrinterConfig; error?: string }>;
  getPrinterDetectionDetails?: (printerName: string) => Promise<{ success: boolean; hardware?: HardwareCapabilities; error?: string }>;
  getDriverStatus?: () => Promise<{
    success: boolean;
    drivers: Array<{ name: string; environment?: string; driverPath?: string; manufacturer?: string }>;
    manufacturerLinks: Record<string, string>;
    error?: string;
  }>;
  
  // Jobs Queue & Per-Printer Queue Management
  getJobs: () => Promise<PrintJobItem[]>;
  getPrinterQueues: () => Promise<PrinterQueueState[]>;
  pausePrinterQueue: (printerName: string) => Promise<{ success: boolean; error?: string }>;
  resumePrinterQueue: (printerName: string) => Promise<{ success: boolean; error?: string }>;
  pollNow: () => Promise<{ success: boolean; newJobsCount: number; error?: string }>;
  reprintJob: (jobId: string) => Promise<{ success: boolean; error?: string }>;
  cancelJob: (jobId: string) => Promise<{ success: boolean; error?: string }>;
  clearCompletedJobs: () => Promise<boolean>;
  
  // Logs
  getLogs: () => Promise<AgentLogEntry[]>;
  clearLogs: () => Promise<boolean>;
  exportLogs: () => Promise<{ success: boolean; filePath?: string }>;
  getSystemHealth: () => Promise<any>;
  runStorageCleanup: () => Promise<{ success: boolean; freedMb: number; message: string }>;

  // P1-13: Real Signed Auto-Updater
  getUpdaterState?: () => Promise<UpdaterStateSnapshot>;
  checkForUpdates?: () => Promise<UpdaterStateSnapshot>;
  downloadUpdate?: () => Promise<UpdaterStateSnapshot>;
  installUpdate?: () => Promise<UpdaterStateSnapshot>;
  onUpdaterChanged?: (callback: (snapshot: UpdaterStateSnapshot) => void) => () => void;
  
  // Window & System
  minimizeToTray: () => void;
  quitApp: () => void;
  openExternal: (url: string) => Promise<void>;
  getHostname?: () => Promise<string>;
  
  // Event listeners
  onStatusChanged: (callback: (status: AgentConnectionStatus) => void) => () => void;
  onJobUpdated: (callback: (job: PrintJobItem) => void) => () => void;
  onLogAdded: (callback: (log: AgentLogEntry) => void) => () => void;
  onPrintersUpdated: (callback: (printers: DiscoveredPrinter[]) => void) => () => void;
  onPrinterScanningChanged?: (callback: (isScanning: boolean) => void) => () => void;
  onQueueStateChanged?: (callback: (queues: PrinterQueueState[]) => void) => () => void;
  onEntitlementsChanged?: (callback: (entitlements: PlanEntitlements) => void) => () => void;
  onPairProgress?: (callback: (stage: string) => void) => () => void;
  copyText: (text: string) => Promise<boolean>;
}

declare global {
  interface Window {
    electronAgentAPI?: ElectronAgentAPI;
  }
}
