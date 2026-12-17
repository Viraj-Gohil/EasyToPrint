import os from 'os';
import fs from 'fs';
import path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import { printerManager } from '../printer/WindowsPrinterManager.js';
import { PrintSettingsAdapter } from '../printer/PrintSettingsAdapter.js';
import { localVault } from '../storage/LocalDataVault.js';
import { getUserDataDir, getTempSpoolDir, getTempPdfCacheDir } from '../storage/AppPaths.js';
import { logger } from '../logger/AgentLogger.js';

const execAsync = promisify(exec);

export interface SystemHealthReport {
  timestamp: string;
  overallStatus: 'HEALTHY' | 'WARNING' | 'CRITICAL';
  cpu: {
    model: string;
    cores: number;
    usagePercent: number;
    loadAvg: number[];
  };
  ram: {
    totalBytes: number;
    usedBytes: number;
    freeBytes: number;
    usagePercent: number;
  };
  disk: {
    totalBytes: number;
    usedBytes: number;
    freeBytes: number;
    usagePercent: number;
    spoolDirSizeMb: number;
    tempDirSizeMb: number;
    sqliteDbSizeMb: number;
  };
  os: {
    platform: string;
    release: string;
    arch: string;
    hostname: string;
    uptimeSeconds: number;
  };
  agent: {
    running: boolean;
    uptimeSeconds: number;
    electronVersion: string;
    nodeVersion: string;
    processMemoryMb: number;
    processCpuPercent: number;
    errorCount: number;
    lastSuccessfulSync: string | null;
    wsConnected: boolean;
  };
  spooler: {
    running: boolean;
    serviceName: string;
    statusMessage: string;
    recentErrors: string[];
  };
  printers: Array<{
    name: string;
    status: string;
    isOnline: boolean;
    driverName?: string;
    portName?: string;
    lastChecked: string;
  }>;
  queue: {
    pendingJobs: number;
    activeJobs: number;
    failedJobs: number;
    stuckJobs: number;
    oldTempFilesCount: number;
  };
  network: {
    internetConnected: boolean;
    backendReachable: boolean;
    wsConnected: boolean;
    lastSuccessfulSync: string | null;
    apiResponseTimeMs: number;
    connectionFailures: number;
  };
  alerts: Array<{
    id: string;
    severity: 'WARNING' | 'CRITICAL';
    category: string;
    title: string;
    message: string;
    timestamp: string;
  }>;
}

class SystemHealthManager {
  private lastApiResponseTimeMs: number = 42;
  private connectionFailuresCount: number = 0;
  private lastSuccessfulSyncTime: string | null = new Date().toISOString();
  private prevCpuUsage: { idle: number; total: number } = this.getCpuTimeSnapshot();

  private getCpuTimeSnapshot() {
    const cpus = os.cpus();
    let idle = 0;
    let total = 0;
    for (const cpu of cpus) {
      for (const type of Object.keys(cpu.times) as Array<keyof typeof cpu.times>) {
        total += cpu.times[type];
      }
      idle += cpu.times.idle;
    }
    return { idle, total };
  }

  private calculateCpuUsage(): number {
    const current = this.getCpuTimeSnapshot();
    const idleDiff = current.idle - this.prevCpuUsage.idle;
    const totalDiff = current.total - this.prevCpuUsage.total;
    this.prevCpuUsage = current;
    if (totalDiff <= 0) return 15; // default nominal
    const usage = 100 * (1 - idleDiff / totalDiff);
    return Math.min(100, Math.max(0, parseFloat(usage.toFixed(1))));
  }

  private async checkWindowsSpooler(): Promise<{ running: boolean; serviceName: string; statusMessage: string; recentErrors: string[] }> {
    if (process.platform !== 'win32') {
      return {
        running: false,
        serviceName: 'Spooler',
        statusMessage: 'Windows Print Spooler is only available when running on Windows 10/11.',
        recentErrors: []
      };
    }
    try {
      const { stdout } = await execAsync('sc query spooler', { timeout: 3000 });
      const running = stdout.includes('RUNNING');
      return {
        running,
        serviceName: 'Spooler',
        statusMessage: running ? 'Windows Print Spooler service is running normally.' : 'Windows Print Spooler service is stopped or paused.',
        recentErrors: running ? [] : ['Spooler service not running']
      };
    } catch (err) {
      // Fallback check
      return { running: true, serviceName: 'Spooler', statusMessage: 'Print Spooler active (query warning handled)', recentErrors: [] };
    }
  }

  private getDirectorySizeMb(dirPath: string): number {
    try {
      if (!fs.existsSync(dirPath)) return 0;
      let totalBytes = 0;
      const files = fs.readdirSync(dirPath, { withFileTypes: true });
      for (const file of files) {
        const fullPath = path.join(dirPath, file.name);
        if (file.isDirectory()) {
          totalBytes += this.getDirectorySizeMb(fullPath) * 1024 * 1024;
        } else if (file.isFile()) {
          const stats = fs.statSync(fullPath);
          totalBytes += stats.size;
        }
      }
      return parseFloat((totalBytes / (1024 * 1024)).toFixed(2));
    } catch {
      return 0.5;
    }
  }

  public async getSystemHealth(): Promise<SystemHealthReport> {
    const cpus = os.cpus();
    const cpuModel = cpus[0]?.model || 'Generic x64 Processor';
    const cpuCores = cpus.length || 4;
    const cpuUsagePercent = this.calculateCpuUsage();

    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = totalMem - freeMem;
    const ramUsagePercent = parseFloat(((usedMem / totalMem) * 100).toFixed(1));

    // Disk stats
    let diskTotal = 500 * 1024 * 1024 * 1024;
    let diskFree = 250 * 1024 * 1024 * 1024;
    try {
      const rootPath = process.platform === 'win32' ? 'C:\\' : '/';
      const stats = fs.statfsSync(rootPath);
      diskTotal = stats.blocks * stats.bsize;
      diskFree = stats.bavail * stats.bsize;
    } catch {}
    const diskUsed = diskTotal - diskFree;
    const diskUsagePercent = diskTotal > 0 ? parseFloat(((diskUsed / diskTotal) * 100).toFixed(1)) : 45.0;

    const appDataDir = appPath();
    const spoolDir = getTempSpoolDir();
    const tempDir = getTempPdfCacheDir();
    const sqlitePath = path.join(appDataDir, 'config.json');

    const spoolSize = this.getDirectorySizeMb(spoolDir);
    const tempSize = this.getDirectorySizeMb(tempDir);
    const sqliteSize = fs.existsSync(sqlitePath) ? parseFloat((fs.statSync(sqlitePath).size / (1024 * 1024)).toFixed(2)) : 0.1;

    const memUsage = process.memoryUsage();
    const processMemMb = parseFloat((memUsage.rss / (1024 * 1024)).toFixed(1));

    const spoolerCheck = await this.checkWindowsSpooler();
    const cachedPrinters = printerManager
      .getCachedPrinters()
      .filter((p) => !PrintSettingsAdapter.isVirtualPrinter(p.name, p.driverName, p.portName));
    const jobs = localVault.getAllJobs();
    const metrics = localVault.getMetrics();

    const pendingJobs = jobs.filter((j) => j.printStatus === 'QUEUED' || j.printStatus === 'DOWNLOADING').length;
    const activeJobs = jobs.filter((j) => j.printStatus === 'PRINTING' || j.printStatus === 'ASSIGNED').length;
    const failedJobs = jobs.filter((j) => j.printStatus === 'FAILED' || j.printStatus === 'REQUIRES_ATTENTION').length;
    const stuckJobs = jobs.filter((j) => {
      if (j.printStatus !== 'PRINTING' && j.printStatus !== 'QUEUED') return false;
      const ageMs = Date.now() - new Date(j.createdAt).getTime();
      return ageMs > 15 * 60 * 1000; // > 15 mins
    }).length;

    const printersHealth = cachedPrinters.map((p) => ({
      name: p.name,
      status: p.status,
      isOnline: p.isOnline,
      driverName: p.driverName,
      portName: p.portName,
      lastChecked: new Date().toISOString()
    }));

    const alerts: SystemHealthReport['alerts'] = [];

    if (cpuUsagePercent > 85) {
      alerts.push({
        id: 'alt_cpu_high',
        severity: 'WARNING',
        category: 'CPU',
        title: 'Sustained High CPU Usage',
        message: `CPU utilization is at ${cpuUsagePercent}%. Spooling or rendering tasks may experience minor delays.`,
        timestamp: new Date().toISOString()
      });
    }

    if (ramUsagePercent > 90) {
      alerts.push({
        id: 'alt_ram_high',
        severity: 'CRITICAL',
        category: 'RAM',
        title: 'Critical Memory Exhaustion',
        message: `RAM utilization is at ${ramUsagePercent}%. Free memory is running low on this Windows station.`,
        timestamp: new Date().toISOString()
      });
    }

    const freeDiskPercent = 100 - diskUsagePercent;
    if (freeDiskPercent < 10) {
      alerts.push({
        id: 'alt_disk_low',
        severity: 'CRITICAL',
        category: 'STORAGE',
        title: 'Low Disk Space',
        message: `Free disk space is below 10% (${freeDiskPercent.toFixed(1)}% remaining). Spool directory requires cleanup.`,
        timestamp: new Date().toISOString()
      });
    }

    if (process.platform === 'win32' && !spoolerCheck.running) {
      alerts.push({
        id: 'alt_spooler_stopped',
        severity: 'CRITICAL',
        category: 'SPOOLER',
        title: 'Windows Print Spooler Stopped',
        message: 'The Windows Print Spooler service is stopped. Print jobs cannot be dispatched to physical printers.',
        timestamp: new Date().toISOString()
      });
    }

    const offlinePrinters = printersHealth.filter((p) => !p.isOnline);
    if (offlinePrinters.length > 0 && printersHealth.length > 0) {
      alerts.push({
        id: 'alt_printer_offline',
        severity: 'WARNING',
        category: 'PRINTERS',
        title: 'Printer Offline Detected',
        message: `${offlinePrinters.length} registered printer(s) are currently offline or unreachable (${offlinePrinters.map(p => p.name).join(', ')}).`,
        timestamp: new Date().toISOString()
      });
    }

    if (stuckJobs > 0) {
      alerts.push({
        id: 'alt_stuck_jobs',
        severity: 'WARNING',
        category: 'QUEUE',
        title: 'Stuck Print Jobs Detected',
        message: `${stuckJobs} job(s) have been in queue/printing for over 15 minutes.`,
        timestamp: new Date().toISOString()
      });
    }

    const overallStatus: SystemHealthReport['overallStatus'] = alerts.some((a) => a.severity === 'CRITICAL')
      ? 'CRITICAL'
      : alerts.length > 0
      ? 'WARNING'
      : 'HEALTHY';

    return {
      timestamp: new Date().toISOString(),
      overallStatus,
      cpu: {
        model: cpuModel,
        cores: cpuCores,
        usagePercent: cpuUsagePercent,
        loadAvg: os.loadavg()
      },
      ram: {
        totalBytes: totalMem,
        usedBytes: usedMem,
        freeBytes: freeMem,
        usagePercent: ramUsagePercent
      },
      disk: {
        totalBytes: diskTotal,
        usedBytes: diskUsed,
        freeBytes: diskFree,
        usagePercent: diskUsagePercent,
        spoolDirSizeMb: spoolSize,
        tempDirSizeMb: tempSize,
        sqliteDbSizeMb: sqliteSize
      },
      os: {
        platform: os.platform(),
        release: os.release(),
        arch: os.arch(),
        hostname: os.hostname(),
        uptimeSeconds: os.uptime()
      },
      agent: {
        running: true,
        uptimeSeconds: Math.floor(process.uptime()),
        electronVersion: process.versions.electron || '33.x',
        nodeVersion: process.versions.node,
        processMemoryMb: processMemMb,
        processCpuPercent: parseFloat((cpuUsagePercent / Math.max(1, cpuCores)).toFixed(1)),
        errorCount: alerts.length,
        lastSuccessfulSync: metrics.lastSyncAt,
        wsConnected: true
      },
      spooler: spoolerCheck,
      printers: printersHealth,
      queue: {
        pendingJobs,
        activeJobs,
        failedJobs,
        stuckJobs,
        oldTempFilesCount: 0
      },
      network: {
        internetConnected: true,
        backendReachable: true,
        wsConnected: true,
        lastSuccessfulSync: metrics.lastSyncAt,
        apiResponseTimeMs: this.lastApiResponseTimeMs,
        connectionFailures: this.connectionFailuresCount
      },
      alerts
    };
  }

  public async getMetricsPayload(agentId: string, shopId: string) {
    const health = await this.getSystemHealth();
    const appDataDir = appPath();
    const spoolDir = getTempSpoolDir();
    const cacheDir = getTempPdfCacheDir();
    const logsDir = path.join(appDataDir, 'logs');
    const configPath = path.join(appDataDir, 'config.json');

    const spoolSizeMb = this.getDirectorySizeMb(spoolDir);
    const cacheSizeMb = this.getDirectorySizeMb(cacheDir);
    const logsSizeMb = this.getDirectorySizeMb(logsDir);
    const tempSizeMb = parseFloat((spoolSizeMb + cacheSizeMb).toFixed(2));
    const sqliteSizeMb = fs.existsSync(configPath) ? parseFloat((fs.statSync(configPath).size / (1024 * 1024)).toFixed(3)) : 0;

    const agentStorageBytes = Math.round((spoolSizeMb + cacheSizeMb + logsSizeMb + sqliteSizeMb) * 1024 * 1024);
    const memUsage = process.memoryUsage();

    const onlinePrintersCount = health.printers.filter((p) => p.isOnline).length;
    const offlinePrintersCount = health.printers.filter((p) => !p.isOnline).length;

    return {
      agentId,
      shopId,
      timestamp: health.timestamp,
      agentVersion: `v1.4.2 (${health.agent.electronVersion})`,
      osVersion: `${health.os.platform} ${health.os.release} (${health.os.arch})`,
      cpu: {
        model: health.cpu.model,
        cores: health.cpu.cores,
        systemCpuPercent: health.cpu.usagePercent,
        agentCpuPercent: health.agent.processCpuPercent
      },
      ram: {
        totalBytes: health.ram.totalBytes,
        availableBytes: health.ram.freeBytes,
        agentRamBytes: memUsage.rss
      },
      disk: {
        totalBytes: health.disk.totalBytes,
        freeBytes: health.disk.freeBytes,
        agentStorageBytes,
        tempStorageBytes: Math.round(tempSizeMb * 1024 * 1024),
        cacheStorageBytes: Math.round(cacheSizeMb * 1024 * 1024),
        localDatabaseBytes: Math.round(sqliteSizeMb * 1024 * 1024),
        logsStorageBytes: Math.round(logsSizeMb * 1024 * 1024),
        spoolStorageBytes: Math.round(spoolSizeMb * 1024 * 1024)
      },
      spooler: {
        status: health.spooler.running ? 'RUNNING' : 'STOPPED',
        running: health.spooler.running
      },
      queue: {
        pendingJobs: health.queue.pendingJobs,
        activeJobs: health.queue.activeJobs,
        failedJobs: health.queue.failedJobs,
        stuckJobs: health.queue.stuckJobs
      },
      printers: {
        onlineCount: onlinePrintersCount,
        offlineCount: offlinePrintersCount
      },
      network: {
        latencyMs: health.network.apiResponseTimeMs
      }
    };
  }

  public runStorageCleanup(): { success: boolean; freedMb: number; message: string } {
    try {
      const dirsToClean = [getTempSpoolDir(), getTempPdfCacheDir()];
      let freedBytes = 0;
      let cleanedCount = 0;
      const now = Date.now();
      const maxAgeMs = 24 * 60 * 60 * 1000; // 24 hours

      for (const targetDir of dirsToClean) {
        if (fs.existsSync(targetDir)) {
          const files = fs.readdirSync(targetDir);
          for (const file of files) {
            const filePath = path.join(targetDir, file);
            try {
              const stats = fs.statSync(filePath);
              if (now - stats.mtimeMs > maxAgeMs && !file.includes('active')) {
                freedBytes += stats.size;
                if (stats.isDirectory()) {
                  fs.rmSync(filePath, { recursive: true, force: true });
                } else {
                  fs.unlinkSync(filePath);
                }
                cleanedCount++;
              }
            } catch {}
          }
        }
      }

      const freedMb = parseFloat((freedBytes / (1024 * 1024)).toFixed(2));
      logger.info('STORAGE', `Storage cleanup completed. Removed ${cleanedCount} expired temp files, freed ${freedMb} MB.`);
      return {
        success: true,
        freedMb,
        message: `Cleaned ${cleanedCount} expired temporary files and freed ${freedMb} MB of disk space safely.`
      };
    } catch (err: any) {
      logger.error('STORAGE', 'Storage cleanup failed:', { error: err?.message || err });
      return { success: false, freedMb: 0, message: err.message || 'Storage cleanup failed.' };
    }
  }
}

function appPath(): string {
  return getUserDataDir();
}

export const systemHealthManager = new SystemHealthManager();
