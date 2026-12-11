import { contextBridge, ipcRenderer } from 'electron';
import {
  AgentConfig,
  AgentConnectionStatus,
  ConnectivitySnapshot,
  DiscoveredPrinter,
  PrintJobItem,
  AgentLogEntry,
  TestPrintResult,
  QueueMetrics,
  UpdaterStateSnapshot
} from '../renderer/types/agent.js';

// Secure Preload Bridge exposing strictly typed IPC methods
contextBridge.exposeInMainWorld('electronAgentAPI', {
  // Startup & Network Connectivity
  getConnectivityState: (): Promise<ConnectivitySnapshot> =>
    ipcRenderer.invoke('connectivity:get-state'),
  checkConnectivity: (options?: {
    reason?: 'startup' | 'manual_retry' | 'network_event' | 'runtime_probe';
  }): Promise<ConnectivitySnapshot> => ipcRenderer.invoke('connectivity:check', options),
  reportNetworkHint: (onlineHint: boolean): Promise<void> =>
    ipcRenderer.invoke('connectivity:report-network-hint', onlineHint),
  onConnectivityChanged: (callback: (snapshot: ConnectivitySnapshot) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, snapshot: ConnectivitySnapshot) => callback(snapshot);
    ipcRenderer.on('event:connectivity-changed', handler);
    return () => ipcRenderer.removeListener('event:connectivity-changed', handler);
  },

  // Configuration
  getConfig: (): Promise<AgentConfig> => ipcRenderer.invoke('agent:get-config'),
  getHostname: (): Promise<string> => ipcRenderer.invoke('system:get-hostname'),
  saveConfig: (config: Partial<AgentConfig>): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('agent:save-config', config),
  pairDevice: (pairingData: { serverUrl: string; shopId: string; authToken: string; deviceName?: string }): Promise<{ success: boolean; error?: string; code?: string; activeDevice?: any }> =>
    ipcRenderer.invoke('agent:pair-device', pairingData),
  disconnectDevice: (): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('agent:disconnect-device'),
  testConnection: (): Promise<{ success: boolean; error?: string }> => ipcRenderer.invoke('agent:test-connection'),
  resetConfig: (): Promise<{ success: boolean; error?: string }> => ipcRenderer.invoke('agent:reset-config'),

  // Status & Metrics
  getStatus: (): Promise<{ status: AgentConnectionStatus; lastHeartbeat: string | null; error?: string }> =>
    ipcRenderer.invoke('agent:get-status'),
  getShopInfo: (): Promise<{ success: boolean; shopInfo?: import('../renderer/types/agent.js').ShopDetails; error?: string }> =>
    ipcRenderer.invoke('agent:get-shop-info'),
  getEntitlements: (): Promise<any> => ipcRenderer.invoke('agent:get-entitlements'),
  getMetrics: (): Promise<QueueMetrics> => ipcRenderer.invoke('agent:get-metrics'),

  // Printers
  getPrinters: (): Promise<DiscoveredPrinter[]> => ipcRenderer.invoke('printer:get-list'),
  getIsScanning: (): Promise<boolean> => ipcRenderer.invoke('printer:is-scanning'),
  rescanPrinters: (): Promise<DiscoveredPrinter[]> => ipcRenderer.invoke('printer:rescan'),
  setPrinterRegistered: (printerName: string, registered: boolean): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('printer:set-registered', printerName, registered),
  setPrinterEnabled: (printerName: string, enabled: boolean): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('printer:set-enabled', printerName, enabled),
  testPrint: (printerName: string): Promise<TestPrintResult> => ipcRenderer.invoke('printer:test-print', printerName),
  getPrinterConfigs: (): Promise<any[]> => ipcRenderer.invoke('printer:get-configs'),
  savePrinterOwnerConfig: (printerName: string, config: any): Promise<{ success: boolean; config?: any; error?: string }> =>
    ipcRenderer.invoke('printer:save-owner-config', printerName, config),
  resetPrinterConfig: (printerName: string): Promise<{ success: boolean; config?: any; error?: string }> =>
    ipcRenderer.invoke('printer:reset-config', printerName),
  getPrinterDetectionDetails: (printerName: string): Promise<{ success: boolean; hardware?: any; error?: string }> =>
    ipcRenderer.invoke('printer:get-detection-details', printerName),
  getDriverStatus: (): Promise<{
    success: boolean;
    drivers: Array<{ name: string; environment?: string; driverPath?: string; manufacturer?: string }>;
    manufacturerLinks: Record<string, string>;
    error?: string;
  }> => ipcRenderer.invoke('printer:get-driver-status'),

  // Jobs Queue & Multi-Printer Management
  getJobs: (): Promise<PrintJobItem[]> => ipcRenderer.invoke('jobs:get-list'),
  getPrinterQueues: (): Promise<any[]> => ipcRenderer.invoke('queue:get-printer-queues'),
  pausePrinterQueue: (printerName: string): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('queue:pause-printer', printerName),
  resumePrinterQueue: (printerName: string): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('queue:resume-printer', printerName),
  pollNow: (): Promise<{ success: boolean; newJobsCount: number; error?: string }> => ipcRenderer.invoke('jobs:poll-now'),
  reprintJob: (jobId: string): Promise<{ success: boolean; error?: string }> => ipcRenderer.invoke('jobs:reprint', jobId),
  cancelJob: (jobId: string): Promise<{ success: boolean; error?: string }> => ipcRenderer.invoke('jobs:cancel', jobId),
  clearCompletedJobs: (): Promise<boolean> => ipcRenderer.invoke('jobs:clear-completed'),

  // Logs
  getLogs: (): Promise<AgentLogEntry[]> => ipcRenderer.invoke('logs:get-list'),
  clearLogs: (): Promise<boolean> => ipcRenderer.invoke('logs:clear'),
  exportLogs: (): Promise<{ success: boolean; filePath?: string }> => ipcRenderer.invoke('logs:export'),

  // System Health
  getSystemHealth: (): Promise<any> => ipcRenderer.invoke('health:get-system-health'),
  runStorageCleanup: (): Promise<{ success: boolean; freedMb: number; message: string }> => ipcRenderer.invoke('health:run-cleanup'),

  // P1-13: Real Signed Auto-Updater
  getUpdaterState: (): Promise<UpdaterStateSnapshot> => ipcRenderer.invoke('updater:get-state'),
  checkForUpdates: (): Promise<UpdaterStateSnapshot> => ipcRenderer.invoke('updater:check'),
  downloadUpdate: (): Promise<UpdaterStateSnapshot> => ipcRenderer.invoke('updater:download'),
  installUpdate: (): Promise<UpdaterStateSnapshot> => ipcRenderer.invoke('updater:install'),
  onUpdaterChanged: (callback: (snapshot: UpdaterStateSnapshot) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, snapshot: UpdaterStateSnapshot) => callback(snapshot);
    ipcRenderer.on('event:updater-changed', handler);
    return () => ipcRenderer.removeListener('event:updater-changed', handler);
  },

  // Window Controls
  minimizeToTray: (): void => ipcRenderer.send('window:minimize-to-tray'),
  quitApp: (): void => ipcRenderer.send('window:quit-app'),
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke('window:open-external', url),
  copyText: (text: string): Promise<boolean> => ipcRenderer.invoke('window:copy-text', text),

  // Event Push Subscriptions
  onStatusChanged: (callback: (status: AgentConnectionStatus) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, status: AgentConnectionStatus) => callback(status);
    ipcRenderer.on('event:status-changed', handler);
    return () => ipcRenderer.removeListener('event:status-changed', handler);
  },

  onJobUpdated: (callback: (job: PrintJobItem) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, job: PrintJobItem) => callback(job);
    ipcRenderer.on('event:job-updated', handler);
    return () => ipcRenderer.removeListener('event:job-updated', handler);
  },

  onLogAdded: (callback: (log: AgentLogEntry) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, log: AgentLogEntry) => callback(log);
    ipcRenderer.on('event:log-added', handler);
    return () => ipcRenderer.removeListener('event:log-added', handler);
  },

  onPrintersUpdated: (callback: (printers: DiscoveredPrinter[]) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, printers: DiscoveredPrinter[]) => callback(printers);
    ipcRenderer.on('event:printers-updated', handler);
    return () => ipcRenderer.removeListener('event:printers-updated', handler);
  },

  onPrinterScanningChanged: (callback: (isScanning: boolean) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, isScanning: boolean) => callback(isScanning);
    ipcRenderer.on('event:printer-scanning', handler);
    return () => ipcRenderer.removeListener('event:printer-scanning', handler);
  },

  onQueueStateChanged: (callback: (queues: any[]) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, queues: any[]) => callback(queues);
    ipcRenderer.on('event:queue-state-changed', handler);
    return () => ipcRenderer.removeListener('event:queue-state-changed', handler);
  },

  onEntitlementsChanged: (callback: (entitlements: any) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, entitlements: any) => callback(entitlements);
    ipcRenderer.on('event:entitlements-changed', handler);
    return () => ipcRenderer.removeListener('event:entitlements-changed', handler);
  },

  onPairProgress: (callback: (stage: string) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, stage: string) => callback(stage);
    ipcRenderer.on('event:pair-progress', handler);
    return () => ipcRenderer.removeListener('event:pair-progress', handler);
  }
});
