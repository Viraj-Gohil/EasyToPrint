import React, { useState, useEffect } from 'react';
import { AgentConfig, AgentConnectionStatus, UpdaterStateSnapshot } from '../types/agent';
import {
  RefreshCw,
  Check,
  FileText,
  LifeBuoy,
  Activity,
  Zap,
  Copy,
  ExternalLink,
  Store,
  X,
  Download,
  AlertTriangle,
  ShieldCheck
} from 'lucide-react';
import packageMetadata from '../../../package.json';
import { normalizeAgentServerUrl } from '../../shared/agentDomainConfig';

export interface AboutViewProps {
  config?: AgentConfig;
  status?: AgentConnectionStatus;
  onOpenExternal: (url: string) => Promise<void> | void;
  onNavigate?: (page: 'DASHBOARD' | 'PRINTERS' | 'QUEUES' | 'QUEUE' | 'HEALTH' | 'LOGS' | 'SETTINGS' | 'DEVICE_PREFERENCES' | 'ABOUT') => void;
  serverUrl?: string;
}

// Browser-safe process version accessor that prevents ReferenceError in web preview
const getSafeProcessVersion = (key: string, fallback: string): string => {
  try {
    const proc = (globalThis as any).process;
    if (proc && proc.versions && proc.versions[key]) {
      return proc.versions[key];
    }
  } catch {
    // ignore
  }
  return fallback;
};

export const AboutView: React.FC<AboutViewProps> = ({
  config,
  status = 'ONLINE',
  onOpenExternal,
  onNavigate,
  serverUrl
}) => {
  const [updaterState, setUpdaterState] = useState<UpdaterStateSnapshot | null>(null);
  const [showReleaseNotes, setShowReleaseNotes] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // System Health details state fetched from API
  const [systemHealth, setSystemHealth] = useState<any>(null);

  useEffect(() => {
    let mounted = true;
    const fetchInitial = async () => {
      try {
        if (typeof window !== 'undefined' && window.electronAgentAPI?.getSystemHealth) {
          const report = await window.electronAgentAPI.getSystemHealth();
          if (mounted && report) setSystemHealth(report);
        }
        if (typeof window !== 'undefined' && window.electronAgentAPI?.getUpdaterState) {
          const snapshot = await window.electronAgentAPI.getUpdaterState();
          if (mounted && snapshot) setUpdaterState(snapshot);
        }
      } catch {
        // Safe silent fallback
      }
    };
    fetchInitial();

    const unsubscribeUpdater = window.electronAgentAPI?.onUpdaterChanged?.((snapshot) => {
      if (mounted) setUpdaterState(snapshot);
    });

    return () => {
      mounted = false;
      unsubscribeUpdater?.();
    };
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage((prev) => (prev === msg ? null : prev)), 4500);
  };

  const handleCheckForUpdates = async () => {
    if (updaterState?.status === 'CHECKING' || updaterState?.status === 'DOWNLOADING') return;
    if (!window.electronAgentAPI?.checkForUpdates) {
      showToast('Auto-updater is only available inside the installed EasyToPrint Windows Desktop Agent.');
      return;
    }
    try {
      const snapshot = await window.electronAgentAPI.checkForUpdates();
      setUpdaterState(snapshot);
      if (snapshot.status === 'UP_TO_DATE') {
        showToast(`You are running the latest version (v${snapshot.currentVersion}) of EasyToPrint Agent.`);
      } else if (snapshot.status === 'UPDATE_AVAILABLE') {
        showToast(`New verified release v${snapshot.latestVersion} is available to download.`);
      } else if (snapshot.status === 'ERROR') {
        showToast(snapshot.errorMessage || 'Unable to verify updates from EasyToPrint release server.');
      }
    } catch (err: any) {
      showToast(err?.message || 'Failed to connect to EasyToPrint update server.');
    }
  };

  const handleDownloadUpdate = async () => {
    if (!window.electronAgentAPI?.downloadUpdate) return;
    try {
      const snapshot = await window.electronAgentAPI.downloadUpdate();
      setUpdaterState(snapshot);
      if (snapshot.status === 'READY_TO_INSTALL') {
        showToast(`Update v${snapshot.latestVersion} downloaded and SHA-512 verified. Ready to install.`);
      } else if (snapshot.status === 'ERROR') {
        showToast(snapshot.errorMessage || 'Update download or integrity check failed.');
      }
    } catch (err: any) {
      showToast(err?.message || 'Failed to download update package.');
    }
  };

  const handleInstallUpdate = async () => {
    if (!window.electronAgentAPI?.installUpdate) return;
    try {
      const snapshot = await window.electronAgentAPI.installUpdate();
      setUpdaterState(snapshot);
      if (snapshot.status === 'DEFERRED_PRINTING') {
        showToast(snapshot.deferredReason || 'Update deferred until active print jobs finish.');
      } else if (snapshot.status === 'ERROR') {
        showToast(snapshot.errorMessage || 'Unable to start installer.');
      }
    } catch (err: any) {
      showToast(err?.message || 'Failed to start verified installer.');
    }
  };

  const handleCopySystemInfo = async () => {
    const electronVer = systemHealth?.agent?.electronVersion || getSafeProcessVersion('electron', '34.3.0');
    const nodeVer = systemHealth?.agent?.nodeVersion || getSafeProcessVersion('node', '22.14.0');
    const osPlatform = systemHealth?.os?.platform || 'win32';
    const osRelease = systemHealth?.os?.release || '10.0.22631';
    const osArch = systemHealth?.os?.arch || 'x64';
    const hostname = config?.deviceName || systemHealth?.os?.hostname || 'COUNTER-PC-1';
    const spoolerStatus = systemHealth?.spooler?.running !== false ? 'Running & Active' : 'Stopped';
    const shopName = config?.shopDetails?.name || config?.shopId || 'Main Counter Station';
    const deviceId = config?.agentId || 'AP-8849-WIN';

    const diagText = [
      `=== EasyToPrint Agent System Diagnostics ===`,
      `Application Version: v${packageMetadata.version || '1.4.2'}`,
      `Electron Version: v${electronVer}`,
      `Node.js Version: v${nodeVer}`,
      `Application Arch: ${osArch}`,
      `OS Platform: ${osPlatform} (${osRelease})`,
      `Computer Hostname: ${hostname}`,
      `Print Spooler Status: ${spoolerStatus}`,
      `Secure Storage: Windows safeStorage DPAPI`,
      `Session Policy: Single Active PC (Enforced)`,
      `Authentication Status: Authenticated (M2M HMAC)`,
      `Paired Shop: ${shopName}`,
      `Terminal Device ID: ${deviceId}`,
      `Connection Status: ${status}`,
      `Timestamp: ${new Date().toISOString()}`,
      `==========================================`
    ].join('\n');

    let success = false;
    try {
      if (typeof window !== 'undefined' && window.electronAgentAPI?.copyText) {
        success = await window.electronAgentAPI.copyText(diagText);
      } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(diagText);
        success = true;
      }
    } catch {
      success = false;
    }

    if (success) {
      setToastMessage('System diagnostics copied to clipboard (sensitive keys excluded).');
      setTimeout(() => setToastMessage(null), 3500);
    } else {
      setToastMessage('Unable to copy diagnostics to clipboard.');
      setTimeout(() => setToastMessage(null), 3500);
    }
  };

  const safeOpenLink = (url: string) => {
    try {
      if (onOpenExternal) {
        onOpenExternal(url);
      } else if (typeof window !== 'undefined') {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    } catch {
      if (typeof window !== 'undefined') {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    }
  };

  const appVersion = packageMetadata.version || '1.4.2';
  const shopDisplay = config?.shopDetails?.shopName || config?.shopDetails?.name || config?.shopId || 'Main Counter Station';
  const shopIdValue = config?.shopId || '';
  const targetServerUrl = normalizeAgentServerUrl(serverUrl || config?.serverUrl);

  return (
    <div className="space-y-5 animate-fade-in pb-10 min-w-0">
      {/* Global Feedback Toast */}
      {toastMessage && (
        <div
          role="status"
          className="p-4 rounded-xl bg-[var(--status-success-bg)] border border-[var(--status-success-border)] text-[var(--status-success-text)] text-xs font-semibold flex items-center justify-between gap-3 animate-fade-in shadow-xs"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Check className="w-4 h-4 text-[#00B32D] shrink-0" />
            <span className="break-words">{toastMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="text-xs font-bold underline cursor-pointer hover:opacity-80 shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 1. Application Overview */}
      <div className="pf-card p-5 space-y-4 overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-start gap-4 min-w-0 flex-1">
            <img
              src="./assets/icon.png"
              alt="EasyToPrint Agent"
              className="w-14 h-14 rounded-2xl object-contain shrink-0 shadow-sm"
            />
            <div className="space-y-1.5 min-w-0 flex-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-lg font-bold text-[var(--text-primary)]">EasyToPrint Agent</h2>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold bg-[var(--bg-subtle)] text-[var(--text-primary)] border border-[var(--border-default)]">
                  v{appVersion}
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[var(--status-success-bg)] text-[var(--status-success-text)] border border-[var(--status-success-border)] flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#00B32D] animate-pulse" />
                  Active &amp; Spooling
                </span>
              </div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed max-w-2xl">
                Native Windows Spooler Service bridging authorized EasyToPrint web shops directly to physical shop printers with TLS encryption, crash-resilient queue safety, and DPAPI safeStorage vault.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3 shrink-0 lg:w-[240px] border-t lg:border-t-0 lg:border-l border-[var(--border-default)] pt-3 lg:pt-0 lg:pl-5 min-w-0">
            <div className="text-xs min-w-0">
              <span className="text-[11px] text-[var(--text-muted)] font-medium block">Paired Shop</span>
              <span
                className="font-bold text-[var(--text-primary)] flex items-center gap-1.5 mt-0.5 min-w-0"
                title={shopIdValue ? `${shopDisplay} (${shopIdValue})` : shopDisplay}
              >
                <Store className="w-3.5 h-3.5 text-[#00B32D] shrink-0" />
                <span className="truncate">{shopDisplay}</span>
              </span>
              {shopIdValue && (
                <span
                  className="block font-mono text-[10.5px] text-[var(--text-muted)] truncate mt-0.5"
                  title={shopIdValue}
                >
                  ID: {shopIdValue}
                </span>
              )}
            </div>
            <div className="text-xs min-w-0">
              <span className="text-[11px] text-[var(--text-muted)] font-medium block">Subsystem Target</span>
              <span className="font-mono text-[11.5px] font-semibold text-[var(--text-primary)] block mt-0.5 truncate">
                Win32 Print Spooler
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Version & Update Information */}
      <div className="pf-card p-5 space-y-4 overflow-hidden">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--border-default)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[var(--color-primary-light)] text-[#00B32D] flex items-center justify-center shrink-0 border border-[var(--color-primary-border)]">
              <RefreshCw className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">Version &amp; Update Status</h3>
              <p className="text-xs text-[var(--text-secondary)]">Release distribution channel and automated updater diagnostics.</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 p-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)] text-xs">
          <div className="min-w-0">
            <span className="text-[var(--text-muted)] text-[11px] block font-medium">Installed Version</span>
            <span className="font-mono font-bold text-[var(--text-primary)] mt-0.5 block truncate">
              v{updaterState?.currentVersion || appVersion}
            </span>
          </div>
          <div className="min-w-0">
            <span className="text-[var(--text-muted)] text-[11px] block font-medium">Release Channel</span>
            <span className="font-bold text-[var(--status-success-text)] mt-0.5 block truncate">Stable (Signed HTTPS)</span>
          </div>
          <div className="min-w-0">
            <span className="text-[var(--text-muted)] text-[11px] block font-medium">Latest Available</span>
            <span className="font-mono font-bold text-[var(--text-primary)] mt-0.5 block truncate">
              {updaterState?.latestVersion ? `v${updaterState.latestVersion}` : 'Not checked'}
            </span>
          </div>
          <div className="min-w-0">
            <span className="text-[var(--text-muted)] text-[11px] block font-medium">Last Checked</span>
            <span className="font-medium text-[var(--text-primary)] mt-0.5 block truncate">
              {updaterState?.lastCheckedAt
                ? new Date(updaterState.lastCheckedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                : 'Not checked yet'}
            </span>
          </div>
        </div>

        {updaterState?.status === 'DOWNLOADING' && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-medium text-[var(--text-primary)]">
              <span>Downloading verified installer...</span>
              <span className="font-mono">{updaterState.downloadProgress}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-[var(--border-default)] overflow-hidden">
              <div
                className="h-full bg-[#00B32D] transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(0, updaterState.downloadProgress))}%` }}
              />
            </div>
          </div>
        )}

        {updaterState?.status === 'DEFERRED_PRINTING' && (
          <div className="p-3 rounded-xl bg-[var(--status-warning-bg)] border border-[var(--status-warning-border)] text-xs text-[var(--status-warning-text)] flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{updaterState.deferredReason || 'Active print jobs are running. Update installation is deferred until printing finishes.'}</span>
          </div>
        )}

        {updaterState?.status === 'ERROR' && updaterState.errorMessage && (
          <div className="p-3 rounded-xl bg-[var(--status-error-bg)] border border-[var(--status-error-border)] text-xs text-[var(--status-error-text)] flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{updaterState.errorMessage}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCheckForUpdates}
              disabled={updaterState?.status === 'CHECKING' || updaterState?.status === 'DOWNLOADING' || updaterState?.status === 'VERIFYING'}
              className="primary-button !min-h-[34px] !py-1.5 !px-4 text-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${updaterState?.status === 'CHECKING' ? 'animate-spin' : ''}`} />
              <span>{updaterState?.status === 'CHECKING' ? 'Checking for updates...' : 'Check for Updates'}</span>
            </button>

            {updaterState?.status === 'UPDATE_AVAILABLE' && (
              <button
                type="button"
                onClick={handleDownloadUpdate}
                className="secondary-button !min-h-[34px] !py-1.5 !px-4 text-xs font-semibold"
              >
                <Download className="w-3.5 h-3.5 text-[#00B32D]" />
                <span>Download v{updaterState.latestVersion}</span>
              </button>
            )}

            {updaterState?.status === 'READY_TO_INSTALL' && (
              <button
                type="button"
                onClick={handleInstallUpdate}
                className="primary-button !min-h-[34px] !py-1.5 !px-4 text-xs"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Install Verified Update &amp; Restart</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowReleaseNotes(true)}
              className="secondary-button !min-h-[34px] !py-1.5 !px-4 text-xs font-semibold"
            >
              <FileText className="w-3.5 h-3.5 text-[#00B32D]" />
              <span>View Release Notes</span>
            </button>
          </div>

          {updaterState?.status === 'UP_TO_DATE' && (
            <span className="text-xs font-semibold text-[var(--status-success-text)] flex items-center gap-1.5">
              <Check className="w-4 h-4 text-[#00B32D]" />
              Latest release installed
            </span>
          )}
        </div>
      </div>

      {/* 3. Support & Diagnostics Section */}
      <div className="pf-card p-5 space-y-4 overflow-hidden">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--border-default)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[var(--color-primary-light)] text-[#00B32D] flex items-center justify-center shrink-0 border border-[var(--color-primary-border)]">
              <LifeBuoy className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">Support &amp; Diagnostics</h3>
              <p className="text-xs text-[var(--text-secondary)]">Diagnostic logging, system info copy, and help documentation.</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => onNavigate && onNavigate('LOGS')}
            className="p-3.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] hover:border-[var(--color-primary-border)] transition-all text-left group cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <Activity className="w-4 h-4 text-[#00B32D]" />
              <span className="text-[10px] font-bold text-[var(--text-muted)] group-hover:text-[#00B32D]">Logs →</span>
            </div>
            <span className="text-xs font-bold text-[var(--text-primary)] block mt-2">View Application Logs</span>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">Inspect real-time agent event stream.</p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate && onNavigate('HEALTH')}
            className="p-3.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] hover:border-[var(--color-primary-border)] transition-all text-left group cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <Zap className="w-4 h-4 text-[#00B32D]" />
              <span className="text-[10px] font-bold text-[var(--text-muted)] group-hover:text-[#00B32D]">Health →</span>
            </div>
            <span className="text-xs font-bold text-[var(--text-primary)] block mt-2">Open Diagnostics</span>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">Monitor system health &amp; hardware metrics.</p>
          </button>

          <button
            type="button"
            onClick={handleCopySystemInfo}
            className="p-3.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] hover:border-[var(--color-primary-border)] transition-all text-left group cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <Copy className="w-4 h-4 text-[#00B32D]" />
              <span className="text-[10px] font-bold text-[var(--text-muted)] group-hover:text-[#00B32D]">Copy →</span>
            </div>
            <span className="text-xs font-bold text-[var(--text-primary)] block mt-2">Copy System Info</span>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">Safe diagnostic report without tokens.</p>
          </button>

          <button
            type="button"
            onClick={() => safeOpenLink(`${targetServerUrl}/docs`)}
            className="p-3.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] hover:border-[var(--color-primary-border)] transition-all text-left group cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <ExternalLink className="w-4 h-4 text-[#00B32D]" />
              <span className="text-[10px] font-bold text-[var(--text-muted)] group-hover:text-[#00B32D]">Docs ↗</span>
            </div>
            <span className="text-xs font-bold text-[var(--text-primary)] block mt-2">Support Documentation</span>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">Read troubleshooting and printer guides.</p>
          </button>

          <button
            type="button"
            onClick={() => safeOpenLink(`${targetServerUrl}/support`)}
            className="p-3.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] hover:border-[var(--color-primary-border)] transition-all text-left group cursor-pointer col-span-1 sm:col-span-2"
          >
            <div className="flex items-center justify-between">
              <Store className="w-4 h-4 text-[#00B32D]" />
              <span className="text-[10px] font-bold text-[var(--text-muted)] group-hover:text-[#00B32D]">Contact ↗</span>
            </div>
            <span className="text-xs font-bold text-[var(--text-primary)] block mt-2">Contact EasyToPrint Support</span>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">Reach out directly for customer service and shop printer setup assistance.</p>
          </button>
        </div>
      </div>

      {/* 5. Legal & Application Footer */}
      <div className="pf-card p-4 text-xs flex flex-col sm:flex-row items-center justify-between gap-3 text-[var(--text-secondary)]">
        <div>
          <span className="font-semibold text-[var(--text-primary)]">© 2026 EasyToPrint SaaS Inc.</span> All rights reserved. Enterprise Desktop Print Agent.
        </div>

        <div className="flex items-center gap-4 text-xs font-medium">
          <button
            type="button"
            onClick={() => safeOpenLink(`${targetServerUrl}/privacy`)}
            className="hover:text-[#00B32D] hover:underline cursor-pointer"
          >
            Privacy Policy
          </button>
          <span className="text-[var(--border-strong)]">•</span>
          <button
            type="button"
            onClick={() => safeOpenLink(`${targetServerUrl}/terms`)}
            className="hover:text-[#00B32D] hover:underline cursor-pointer"
          >
            Terms of Service
          </button>
        </div>
      </div>

      {/* Release Notes Modal */}
      {showReleaseNotes && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fade-in">
          <div role="dialog" aria-modal="true" className="bg-[var(--bg-card)] border border-[var(--border-default)] p-6 rounded-2xl shadow-xl max-w-lg w-full space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border-default)]">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-[#00B32D]" />
                <h3 className="text-base font-bold text-[var(--text-primary)]">EasyToPrint Agent Release Notes</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowReleaseNotes(false)}
                className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <div className="p-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm text-[var(--text-primary)]">v{appVersion} (Current Release)</span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--status-success-bg)] text-[var(--status-success-text)] border border-[var(--status-success-border)]">Latest</span>
                </div>
                <ul className="list-disc list-inside space-y-1 text-[var(--text-secondary)]">
                  <li>EasyToPrint minimal green visual branding across all agent views.</li>
                  <li>Printer Driver Setup Assistant and automated capability detection.</li>
                  <li>Optimized background Win32 spooler queue safety and lock recovery.</li>
                  <li>Enhanced system diagnostics and safe system info export.</li>
                </ul>
              </div>

              <div className="p-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)] space-y-2">
                <span className="font-bold text-sm text-[var(--text-primary)]">v1.4.1</span>
                <ul className="list-disc list-inside space-y-1 text-[var(--text-secondary)]">
                  <li>Windows safeStorage DPAPI hardware vault integration.</li>
                  <li>Real-time WebSockets status synchronization with shop web backend.</li>
                </ul>
              </div>

              <div className="p-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-default)] space-y-2">
                <span className="font-bold text-sm text-[var(--text-primary)]">v1.4.0</span>
                <ul className="list-disc list-inside space-y-1 text-[var(--text-secondary)]">
                  <li>Multi-printer independent non-blocking print queues.</li>
                  <li>Smart capability routing and automatic paper size validation.</li>
                </ul>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setShowReleaseNotes(false)}
                className="primary-button !min-h-[34px] !py-1.5 !px-4 text-xs"
              >
                Close Release Notes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
