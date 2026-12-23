import React, { useState, useEffect } from 'react';
import {
  Activity,
  Cpu,
  HardDrive,
  Database,
  Printer,
  Wifi,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Server,
  ShieldCheck,
  Zap,
  Clock,
  Trash2,
  Layers,
  ArrowRight,
  X,
  AlertCircle,
  XCircle
} from 'lucide-react';

interface HealthViewProps {
  onNavigateQueue?: () => void;
}

export const HealthView: React.FC<HealthViewProps> = ({ onNavigateQueue }) => {
  const [healthData, setHealthData] = useState<any | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [cleaning, setCleaning] = useState<boolean>(false);
  const [showCleanupModal, setShowCleanupModal] = useState<boolean>(false);
  const [cleanupResult, setCleanupResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchHealth = async () => {
    setLoading(true);
    setError(null);
    try {
      const api = window.electronAgentAPI;
      if (!api || !api.getSystemHealth) {
        setError('System telemetry bridge is unavailable outside the EasyToPrint Desktop runtime.');
        setLoading(false);
        return;
      }
      const data = await api.getSystemHealth();
      if (!data) {
        setError('System telemetry returned empty metrics.');
      } else {
        setHealthData(data);
      }
    } catch (err: any) {
      setError(err?.message || 'Could not fetch system health metrics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHealth();
    const interval = setInterval(fetchHealth, 10000);
    return () => clearInterval(interval);
  }, []);

  const handleRunCleanup = async () => {
    setShowCleanupModal(false);
    if (cleaning) return;
    setCleaning(true);
    setCleanupResult(null);
    try {
      const api = window.electronAgentAPI;
      if (!api?.runStorageCleanup) {
        throw new Error('Storage cleanup is unavailable outside the desktop agent.');
      }
      const res = await api.runStorageCleanup();
      setCleanupResult(res.message);
      await fetchHealth();
    } catch (err: any) {
      setCleanupResult(err?.message || 'Storage cleanup failed.');
    } finally {
      setCleaning(false);
    }
  };

  if (loading && !healthData) {
    return (
      <div className="p-6 space-y-6 animate-pulse font-sans">
        <div className="h-8 bg-[#F0F4F1] dark:bg-slate-800 rounded-lg w-64" />
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3.5">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-28 bg-[#F0F4F1] dark:bg-slate-800 rounded-lg" />
          ))}
        </div>
      </div>
    );
  }

  if (!healthData) {
    return (
      <div className="pf-card p-8 border border-[#FECACA] bg-[#FEF2F2] dark:bg-red-950/30 dark:border-red-900 rounded-[10px] space-y-4 font-sans">
        <div className="flex items-start gap-3 text-[#B91C1C] dark:text-red-300">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-base font-bold">System Health Telemetry Unavailable</h2>
            <p className="text-xs mt-1">{error || 'Unable to read live Windows telemetry from the desktop agent.'}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={fetchHealth}
          className="secondary-button !min-h-[34px] !text-xs font-semibold cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5 text-[#00B32D]" />
          <span>Retry Telemetry Check</span>
        </button>
      </div>
    );
  }

  const h = healthData;
  const overall = h.overallStatus || 'HEALTHY';
  const lastUpdated = h.timestamp ? new Date(h.timestamp).toLocaleTimeString() : 'Unknown';

  // Filter physical printers (virtual drivers are auto-excluded)
  const allPrinters = h.printers || [];
  const physicalPrinters = allPrinters.filter((p: any) => {
    const combined = `${p.name || ''} ${p.displayName || ''} ${p.driverName || ''}`.toLowerCase();
    return !combined.includes('pdf') && !combined.includes('xps') && !combined.includes('onenote') && !combined.includes('fax');
  });

  return (
    <div className="space-y-6 pb-12 font-sans animate-fade-in">
      {/* 2. PAGE HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#E1E7E1] dark:border-slate-800">
        <div>
          <h1 className="text-[24px] font-bold text-[#111111] dark:text-white tracking-tight leading-tight">
            System Health
          </h1>
          <p className="text-[14px] text-[#646B65] dark:text-slate-400 mt-1">
            Monitor your agent, Windows services, hardware resources and network connectivity.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs text-[#646B65] dark:text-slate-400 font-mono hidden sm:inline">
            Updated: {lastUpdated}
          </span>
          <button
            type="button"
            onClick={fetchHealth}
            disabled={loading}
            className="secondary-button !min-h-[34px] !py-1.5 !px-3 !text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#00B32D] ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Telemetry</span>
          </button>
        </div>
      </div>

      {/* 3. OVERALL HEALTH SUMMARY GRID (5 Core Components) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-[16px] font-bold text-[#111111] dark:text-white">
            Overall Health Summary
          </h2>
          <span className={`inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-0.5 rounded-full border ${
            overall === 'HEALTHY'
              ? 'bg-[#E8F8EC] text-[#008F25] border-[#BCEAC4] dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
              : overall === 'WARNING'
              ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A] dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
              : 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA] dark:bg-red-950/40 dark:text-red-300 dark:border-red-800'
          }`}>
            <span className={`w-2 h-2 rounded-full ${
              overall === 'HEALTHY' ? 'bg-[#00B32D]' : overall === 'WARNING' ? 'bg-[#E6A000]' : 'bg-[#DC2626]'
            }`} />
            <span>System Status: {overall}</span>
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {/* Component 1: Agent Service */}
          <div className="pf-card p-4 border border-[#E1E7E1] dark:border-slate-800 bg-white dark:bg-[#131D33] rounded-[10px] shadow-card">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-bold text-[#111111] dark:text-white truncate">Agent Service</span>
              <Cpu className="w-4 h-4 text-[#00B32D] shrink-0" />
            </div>
            <p className="text-[13px] font-bold text-[#008F25] dark:text-emerald-400 mt-2 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#00B32D]" />
              <span>{h.agent?.running ? 'Running' : 'Stopped'}</span>
            </p>
            <p className="text-[12px] text-[#646B65] dark:text-slate-400 mt-1 truncate">
              Background event loop
            </p>
            <span className="text-[11px] text-[#848D86] block mt-1 font-mono">
              Sync: {lastUpdated}
            </span>
          </div>

          {/* Component 2: Windows Print Spooler */}
          <div className="pf-card p-4 border border-[#E1E7E1] dark:border-slate-800 bg-white dark:bg-[#131D33] rounded-[10px] shadow-card">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-bold text-[#111111] dark:text-white truncate">Print Spooler</span>
              <Printer className="w-4 h-4 text-[#00B32D] shrink-0" />
            </div>
            <p className={`text-[13px] font-bold mt-2 flex items-center gap-1.5 ${
              h.spooler?.running ? 'text-[#008F25] dark:text-emerald-400' : 'text-[#B91C1C] dark:text-red-400'
            }`}>
              {h.spooler?.running ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-[#00B32D]" />
              ) : (
                <XCircle className="w-3.5 h-3.5 text-[#DC2626]" />
              )}
              <span>{h.spooler?.running ? 'Running' : 'Stopped'}</span>
            </p>
            <p className="text-[12px] text-[#646B65] dark:text-slate-400 mt-1 truncate">
              Win32 Spooler Service
            </p>
            <span className="text-[11px] text-[#848D86] block mt-1 font-mono">
              Sync: {lastUpdated}
            </span>
          </div>

          {/* Component 3: Network Connection */}
          <div className="pf-card p-4 border border-[#E1E7E1] dark:border-slate-800 bg-white dark:bg-[#131D33] rounded-[10px] shadow-card">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-bold text-[#111111] dark:text-white truncate">Network</span>
              <Wifi className={`w-4 h-4 shrink-0 ${h.network?.internetConnected ? 'text-[#00B32D]' : 'text-[#DC2626]'}`} />
            </div>
            <p className={`text-[13px] font-bold mt-2 flex items-center gap-1.5 ${
              h.network?.internetConnected ? 'text-[#008F25] dark:text-emerald-400' : 'text-[#B91C1C] dark:text-red-400'
            }`}>
              {h.network?.internetConnected ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-[#00B32D]" />
              ) : (
                <XCircle className="w-3.5 h-3.5 text-[#DC2626]" />
              )}
              <span>{h.network?.internetConnected ? 'Connected' : 'Offline'}</span>
            </p>
            <p className="text-[12px] text-[#646B65] dark:text-slate-400 mt-1 truncate">
              Internet reachability
            </p>
            <span className="text-[11px] text-[#848D86] block mt-1 font-mono">
              Sync: {lastUpdated}
            </span>
          </div>

          {/* Component 4: Cloud Backend */}
          <div className="pf-card p-4 border border-[#E1E7E1] dark:border-slate-800 bg-white dark:bg-[#131D33] rounded-[10px] shadow-card">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-bold text-[#111111] dark:text-white truncate">Cloud Backend</span>
              <Server className={`w-4 h-4 shrink-0 ${h.network?.backendReachable ? 'text-[#00B32D]' : 'text-[#DC2626]'}`} />
            </div>
            <p className={`text-[13px] font-bold mt-2 flex items-center gap-1.5 ${
              h.network?.backendReachable ? 'text-[#008F25] dark:text-emerald-400' : 'text-[#B91C1C] dark:text-red-400'
            }`}>
              {h.network?.backendReachable ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-[#00B32D]" />
              ) : (
                <XCircle className="w-3.5 h-3.5 text-[#DC2626]" />
              )}
              <span>{h.network?.backendReachable ? 'Reachable' : 'Unreachable'}</span>
            </p>
            <p className="text-[12px] text-[#646B65] dark:text-slate-400 mt-1 truncate font-mono">
              Latency: {h.network?.apiResponseTimeMs != null ? `${h.network.apiResponseTimeMs} ms` : 'Unavailable'}
            </p>
            <span className="text-[11px] text-[#848D86] block mt-1 font-mono">
              Sync: {lastUpdated}
            </span>
          </div>

          {/* Component 5: Local Storage */}
          <div className="pf-card p-4 border border-[#E1E7E1] dark:border-slate-800 bg-white dark:bg-[#131D33] rounded-[10px] shadow-card">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-bold text-[#111111] dark:text-white truncate">Local Storage</span>
              <Database className="w-4 h-4 text-[#00B32D] shrink-0" />
            </div>
            <p className="text-[13px] font-bold text-[#008F25] dark:text-emerald-400 mt-2 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#00B32D]" />
              <span>Nominal</span>
            </p>
            <p className="text-[12px] text-[#646B65] dark:text-slate-400 mt-1 truncate">
              SQLite Vault & Temp Spool
            </p>
            <span className="text-[11px] text-[#848D86] block mt-1 font-mono">
              Sync: {lastUpdated}
            </span>
          </div>
        </div>
      </div>

      {/* CLEANUP RESULT DISMISSIBLE BANNER */}
      {cleanupResult && (
        <div className="p-3.5 rounded-[10px] bg-[#E8F8EC] border border-[#BCEAC4] text-[#008F25] dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300 text-xs flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-[#00B32D] shrink-0" />
            <span className="font-medium">{cleanupResult}</span>
          </div>
          <button
            type="button"
            onClick={() => setCleanupResult(null)}
            className="text-[#008F25] font-bold hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 9. ACTIVE SYSTEM ALERTS (REAL ISSUES ONLY) */}
      {h.alerts && h.alerts.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-[16px] font-bold text-[#111111] dark:text-white">
            Active System Alerts ({h.alerts.length})
          </h3>
          <div className="grid grid-cols-1 gap-2.5">
            {h.alerts.map((alert: any) => (
              <div
                key={alert.id}
                className={`p-4 rounded-[10px] border flex items-start gap-3 shadow-card ${
                  alert.severity === 'CRITICAL'
                    ? 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C] dark:bg-red-950/30 dark:border-red-900 dark:text-red-200'
                    : 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309] dark:bg-amber-950/30 dark:border-amber-900 dark:text-amber-200'
                }`}
              >
                <AlertTriangle
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    alert.severity === 'CRITICAL' ? 'text-[#DC2626]' : 'text-[#E6A000]'
                  }`}
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-xs">{alert.title}</span>
                    <span className="text-[11px] font-mono opacity-75">
                      {new Date(alert.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="text-[12px] mt-0.5 leading-relaxed opacity-90">{alert.message}</p>
                  {alert.action && (
                    <p className="text-[11px] mt-1 font-semibold underline cursor-pointer">
                      Action required: {alert.action}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. HARDWARE MONITORING (Compact Metric Cards) */}
      <div className="space-y-2">
        <h2 className="text-[16px] font-bold text-[#111111] dark:text-white">
          Hardware Resource Monitoring
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* CPU Usage */}
          <div className="pf-card p-4 border border-[#E1E7E1] dark:border-slate-800 bg-white dark:bg-[#131D33] rounded-[10px] shadow-card space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold text-[#646B65] dark:text-slate-400">
                CPU Utilization
              </span>
              <Cpu className="w-4 h-4 text-[#00B32D]" />
            </div>
            <div>
              <p className="text-[28px] font-bold text-[#111111] dark:text-white font-mono leading-none tracking-tight">
                {h.cpu?.usagePercent}%
              </p>
              <p className="text-[12px] text-[#646B65] dark:text-slate-400 truncate mt-1" title={h.cpu?.model}>
                {h.cpu?.cores || 8} Cores · {h.cpu?.model || 'Processor'}
              </p>
            </div>
            <div className="w-full bg-[#E1E7E1] dark:bg-slate-800 h-2 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  h.cpu?.usagePercent > 85 ? 'bg-[#DC2626]' : h.cpu?.usagePercent > 60 ? 'bg-[#E6A000]' : 'bg-[#00B32D]'
                }`}
                style={{ width: `${Math.min(100, h.cpu?.usagePercent || 0)}%` }}
              />
            </div>
          </div>

          {/* RAM Usage */}
          <div className="pf-card p-4 border border-[#E1E7E1] dark:border-slate-800 bg-white dark:bg-[#131D33] rounded-[10px] shadow-card space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold text-[#646B65] dark:text-slate-400">
                Memory (RAM)
              </span>
              <Activity className="w-4 h-4 text-[#00B32D]" />
            </div>
            <div>
              <p className="text-[28px] font-bold text-[#111111] dark:text-white font-mono leading-none tracking-tight">
                {h.ram?.usagePercent}%
              </p>
              <p className="text-[12px] text-[#646B65] dark:text-slate-400 mt-1 font-mono">
                {((h.ram?.usedBytes || 0) / (1024 ** 3)).toFixed(1)} GB used of {((h.ram?.totalBytes || 0) / (1024 ** 3)).toFixed(1)} GB
              </p>
            </div>
            <div className="w-full bg-[#E1E7E1] dark:bg-slate-800 h-2 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  h.ram?.usagePercent > 90 ? 'bg-[#DC2626]' : h.ram?.usagePercent > 75 ? 'bg-[#E6A000]' : 'bg-[#00B32D]'
                }`}
                style={{ width: `${Math.min(100, h.ram?.usagePercent || 0)}%` }}
              />
            </div>
          </div>

          {/* Disk Storage */}
          <div className="pf-card p-4 border border-[#E1E7E1] dark:border-slate-800 bg-white dark:bg-[#131D33] rounded-[10px] shadow-card space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold text-[#646B65] dark:text-slate-400">
                Storage (Disk)
              </span>
              <HardDrive className="w-4 h-4 text-[#00B32D]" />
            </div>
            <div>
              <p className="text-[28px] font-bold text-[#111111] dark:text-white font-mono leading-none tracking-tight">
                {h.disk?.usagePercent}%
              </p>
              <p className="text-[12px] text-[#646B65] dark:text-slate-400 mt-1 font-mono">
                {((h.disk?.freeBytes || 0) / (1024 ** 3)).toFixed(1)} GB free of {((h.disk?.totalBytes || 0) / (1024 ** 3)).toFixed(1)} GB
              </p>
            </div>
            <div className="w-full bg-[#E1E7E1] dark:bg-slate-800 h-2 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  h.disk?.usagePercent > 90 ? 'bg-[#DC2626]' : h.disk?.usagePercent > 80 ? 'bg-[#E6A000]' : 'bg-[#00B32D]'
                }`}
                style={{ width: `${Math.min(100, h.disk?.usagePercent || 0)}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* 5. STORAGE & SPOOL DIRECTORIES & 6. NETWORK CONNECTIVITY */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Storage & Directories Card */}
        <div className="pf-card p-5 border border-[#E1E7E1] dark:border-slate-800 bg-white dark:bg-[#131D33] rounded-[10px] shadow-card space-y-4">
          <div className="flex items-center justify-between border-b border-[#E1E7E1] dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-[#00B32D]" />
              <h3 className="text-[16px] font-bold text-[#111111] dark:text-white">Local Storage & Directories</h3>
            </div>
            <button
              type="button"
              onClick={() => setShowCleanupModal(true)}
              disabled={cleaning}
              className="secondary-button !min-h-[30px] !py-1 !px-2.5 !text-xs font-semibold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5 text-[#00B32D]" />
              <span>{cleaning ? 'Cleaning...' : 'Safe Cleanup'}</span>
            </button>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between p-3 rounded-lg bg-[#F0F4F1] dark:bg-slate-900 border border-[#E1E7E1] dark:border-slate-800">
              <span className="text-[#646B65] dark:text-slate-300 font-medium">Print Spool Directory</span>
              <span className="font-mono font-bold text-[#111111] dark:text-white">{h.disk?.spoolDirSizeMb || 0} MB</span>
            </div>
            <div className="flex items-center justify-between p-3 rounded-lg bg-[#F0F4F1] dark:bg-slate-900 border border-[#E1E7E1] dark:border-slate-800">
              <span className="text-[#646B65] dark:text-slate-300 font-medium">Temporary Document Directory</span>
              <span className="font-mono font-bold text-[#111111] dark:text-white">{h.disk?.tempDirSizeMb || 0} MB</span>
            </div>
            <div className="flex items-center justify-between p-3 rounded-lg bg-[#F0F4F1] dark:bg-slate-900 border border-[#E1E7E1] dark:border-slate-800">
              <span className="text-[#646B65] dark:text-slate-300 font-medium">SQLite Vault Database Size</span>
              <span className="font-mono font-bold text-[#111111] dark:text-white">{h.disk?.sqliteDbSizeMb || 0} MB</span>
            </div>
          </div>

          <p className="text-[12px] text-[#646B65] dark:text-slate-400 leading-relaxed p-3 rounded-lg bg-[#F0F4F1] dark:bg-slate-900 border border-[#E1E7E1] dark:border-slate-800">
            Safe cleanup automatically purges expired temporary print files older than 24 hours while strictly protecting active or pending print jobs.
          </p>
        </div>

        {/* Network & Cloud Connectivity Card */}
        <div className="pf-card p-5 border border-[#E1E7E1] dark:border-slate-800 bg-white dark:bg-[#131D33] rounded-[10px] shadow-card space-y-4">
          <div className="flex items-center justify-between border-b border-[#E1E7E1] dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Wifi className="w-4 h-4 text-[#00B32D]" />
              <h3 className="text-[16px] font-bold text-[#111111] dark:text-white">Network & Cloud Connectivity</h3>
            </div>
            <span className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded-md border ${
              h.network?.backendReachable
                ? 'bg-[#E8F8EC] text-[#008F25] border-[#BCEAC4]'
                : 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
            }`}>
              {h.network?.backendReachable ? 'Connected' : 'Disconnected'}
            </span>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between p-3 rounded-lg bg-[#F0F4F1] dark:bg-slate-900 border border-[#E1E7E1] dark:border-slate-800">
              <span className="text-[#646B65] dark:text-slate-300 font-medium">Cloud Backend Reachability</span>
              <span className={`font-bold flex items-center gap-1 ${
                h.network?.backendReachable ? 'text-[#008F25] dark:text-emerald-400' : 'text-[#B91C1C] dark:text-red-400'
              }`}>
                {h.network?.backendReachable ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#00B32D]" />
                ) : (
                  <XCircle className="w-3.5 h-3.5 text-[#DC2626]" />
                )}
                {h.network?.backendReachable ? 'Reachable' : 'Unreachable'}
              </span>
            </div>
            <div className="flex items-center justify-between p-3 rounded-lg bg-[#F0F4F1] dark:bg-slate-900 border border-[#E1E7E1] dark:border-slate-800">
              <span className="text-[#646B65] dark:text-slate-300 font-medium">API Response Latency</span>
              <span className="font-mono font-bold text-[#111111] dark:text-white">
                {h.network?.apiResponseTimeMs != null ? `${h.network.apiResponseTimeMs} ms` : 'Unavailable'}
              </span>
            </div>
            <div className="flex items-center justify-between p-3 rounded-lg bg-[#F0F4F1] dark:bg-slate-900 border border-[#E1E7E1] dark:border-slate-800">
              <span className="text-[#646B65] dark:text-slate-300 font-medium">Last Successful Sync</span>
              <span className="font-mono text-[#111111] dark:text-slate-300">
                {h.network?.lastSuccessfulSync ? new Date(h.network.lastSuccessfulSync).toLocaleTimeString() : 'Never'}
              </span>
            </div>
            <div className="flex items-center justify-between p-3 rounded-lg bg-[#F0F4F1] dark:bg-slate-900 border border-[#E1E7E1] dark:border-slate-800">
              <span className="text-[#646B65] dark:text-slate-300 font-medium">Transport Mode</span>
              <span className="font-semibold text-[#111111] dark:text-slate-300">
                {h.network?.wsConnected ? 'Live Polling + WebSocket' : 'HTTPS Polling Fallback'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 7. CONNECTED PRINTER HEALTH & 8. PRINT QUEUE WORKLOAD */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Connected Printers Table (2 Cols) */}
        <div className="lg:col-span-2 pf-card p-5 border border-[#E1E7E1] dark:border-slate-800 bg-white dark:bg-[#131D33] rounded-[10px] shadow-card space-y-3.5">
          <div className="flex items-center justify-between pb-3 border-b border-[#E1E7E1] dark:border-slate-800">
            <div>
              <h3 className="text-[16px] font-bold text-[#111111] dark:text-white">Connected Printer Health</h3>
              <p className="text-[13px] text-[#646B65] dark:text-slate-400">
                {physicalPrinters.length} physical device(s) &middot; Virtual drivers auto-excluded
              </p>
            </div>
            <span className="text-xs text-[#848D86] font-mono">Win32 Spooler</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E1E7E1] dark:border-slate-800 text-[#646B65] dark:text-slate-400">
                  <th className="py-2 px-2 font-bold">Printer Name</th>
                  <th className="py-2 px-2 font-bold">Driver</th>
                  <th className="py-2 px-2 font-bold">Type</th>
                  <th className="py-2 px-2 font-bold">Status</th>
                  <th className="py-2 px-2 font-bold text-right">Readiness</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E1E7E1] dark:divide-slate-800">
                {physicalPrinters.map((p: any, idx: number) => (
                  <tr key={p.name || idx} className="hover:bg-[#F0F4F1] dark:hover:bg-slate-800/50 transition-colors">
                    <td className="py-2.5 px-2 font-bold text-[#111111] dark:text-white">{p.name || p.displayName}</td>
                    <td className="py-2.5 px-2 text-[#646B65] dark:text-slate-300 font-mono truncate max-w-[160px]">{p.driverName || 'Standard Driver'}</td>
                    <td className="py-2.5 px-2 text-[#646B65] dark:text-slate-300">Physical</td>
                    <td className="py-2.5 px-2">
                      <span className={`inline-flex items-center gap-1 font-bold ${
                        p.isOnline ? 'text-[#008F25]' : 'text-[#B91C1C]'
                      }`}>
                        <span className={`w-2 h-2 rounded-full ${p.isOnline ? 'bg-[#00B32D]' : 'bg-[#DC2626]'}`} />
                        {p.isOnline ? 'Online' : 'Offline'}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 text-right">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                        p.isOnline
                          ? 'bg-[#E8F8EC] text-[#008F25] border-[#BCEAC4]'
                          : 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                      }`}>
                        {p.status || (p.isOnline ? 'Ready' : 'Unavailable')}
                      </span>
                    </td>
                  </tr>
                ))}

                {physicalPrinters.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-[#646B65] dark:text-slate-400">
                      No physical Windows printers detected on this station.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Print Queue Workload Card (1 Col) */}
        <div className="pf-card p-5 border border-[#E1E7E1] dark:border-slate-800 bg-white dark:bg-[#131D33] rounded-[10px] shadow-card space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#E1E7E1] dark:border-slate-800">
            <div>
              <h3 className="text-[16px] font-bold text-[#111111] dark:text-white">Queue Workload</h3>
              <p className="text-[13px] text-[#646B65] dark:text-slate-400">Local station buffer</p>
            </div>
            {onNavigateQueue && (
              <button
                type="button"
                onClick={onNavigateQueue}
                className="text-xs font-semibold text-[#00B32D] hover:text-[#008F25] flex items-center gap-1 cursor-pointer"
              >
                <span>View Queue</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-[#F0F4F1] dark:bg-slate-900 border border-[#E1E7E1] dark:border-slate-800 space-y-1">
              <span className="text-[#646B65] dark:text-slate-400 block font-medium">Pending Jobs</span>
              <span className="text-[24px] font-bold text-[#111111] dark:text-white font-mono leading-none">
                {h.queue?.pendingJobs || 0}
              </span>
            </div>

            <div className="p-3 rounded-lg bg-[#F0F4F1] dark:bg-slate-900 border border-[#E1E1E1] dark:border-slate-800 space-y-1">
              <span className="text-[#646B65] dark:text-slate-400 block font-medium">Active Spooling</span>
              <span className="text-[24px] font-bold text-[#00B32D] font-mono leading-none">
                {h.queue?.activeJobs || 0}
              </span>
            </div>

            <div className="p-3 rounded-lg bg-[#F0F4F1] dark:bg-slate-900 border border-[#E1E1E1] dark:border-slate-800 space-y-1">
              <span className="text-[#646B65] dark:text-slate-400 block font-medium">Failed / Attention</span>
              <span className="text-[24px] font-bold text-[#DC2626] font-mono leading-none">
                {h.queue?.failedJobs || 0}
              </span>
            </div>

            <div className="p-3 rounded-lg bg-[#F0F4F1] dark:bg-slate-900 border border-[#E1E7E1] dark:border-slate-800 space-y-1">
              <span className="text-[#646B65] dark:text-slate-400 block font-medium">Stuck Jobs (&gt;15m)</span>
              <span className="text-[24px] font-bold text-[#E6A000] font-mono leading-none">
                {h.queue?.stuckJobs || 0}
              </span>
            </div>
          </div>

          <p className="text-[12px] text-[#646B65] dark:text-slate-400 leading-relaxed pt-1">
            Jobs in local queue are processed automatically in FIFO sequence based on target printer readiness.
          </p>
        </div>
      </div>

      {/* CONFIRM SAFE CLEANUP MODAL */}
      {showCleanupModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white dark:bg-[#131D33] border border-[#E1E7E1] dark:border-slate-800 rounded-[10px] p-6 max-w-md w-full shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-[#E1E7E1] dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2 font-bold text-[#111111] dark:text-white text-base">
                <Trash2 className="w-5 h-5 text-[#00B32D]" />
                <span>Confirm Storage Cleanup</span>
              </div>
              <button
                type="button"
                onClick={() => setShowCleanupModal(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#646B65] dark:text-slate-300 leading-relaxed">
              This action will safely purge expired temporary print payload files older than 24 hours from local storage.
            </p>

            <div className="p-3 rounded-lg bg-[#E8F8EC] border border-[#BCEAC4] text-xs text-[#008F25] font-medium leading-relaxed">
              <strong>Strict Safety Guarantee:</strong> Active, pending, or unresolved print job files will NEVER be deleted.
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowCleanupModal(false)}
                className="secondary-button !text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRunCleanup}
                className="primary-button !text-xs font-semibold cursor-pointer"
              >
                Confirm & Clean Storage
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

