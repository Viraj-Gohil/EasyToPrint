import fs from 'fs';
import path from 'path';
import { localVault } from '../storage/LocalDataVault.js';
import { getTempSpoolDir, getTempPdfCacheDir } from '../storage/AppPaths.js';
import { logger } from '../logger/AgentLogger.js';

export class CrashRecoveryManager {
  /**
   * Scans local vault for jobs left in intermediate states during an unexpected shutdown
   * and immediately purges interrupted `.part` downloads and stale temporary files.
   */
  public static performStartupRecovery(): void {
    logger.info('RECOVERY', 'Running system startup check & recovery audit...');
    const allJobs = localVault.getAllJobs();

    let pendingDownloadRecoveryCount = 0;
    let attentionCount = 0;
    for (const job of allJobs) {
      if (job.printStatus === 'DOWNLOADING') {
        logger.warn('RECOVERY', `Job ${job.id} download was interrupted; it will be reset with the backend after authentication.`);
        pendingDownloadRecoveryCount++;
      } else if (job.printStatus === 'PRINTING' || job.printStatus === 'SUBMITTED_TO_SPOOLER') {
        logger.warn('RECOVERY', `Job ${job.id} was interrupted during printing and requires operator confirmation.`);
        job.printStatus = 'MANUAL_ATTENTION';
        job.retrySafe = false;
        job.errorMessage = 'The previous print outcome is uncertain. Check the printer output before deciding whether to reprint.';
        job.updatedAt = new Date().toISOString();
        localVault.saveJob(job);
        attentionCount++;
      }
    }

    if (pendingDownloadRecoveryCount === 0 && attentionCount === 0) {
      logger.info('RECOVERY', 'No interrupted jobs detected. Queue integrity verified clean.');
    } else {
      if (pendingDownloadRecoveryCount > 0) {
        logger.info('RECOVERY', `${pendingDownloadRecoveryCount} interrupted download(s) are waiting for backend queue recovery.`);
      }
      if (attentionCount > 0) {
        logger.warn('RECOVERY', `${attentionCount} interrupted print job(s) require operator confirmation.`);
      }
    }

    this.cleanStaleSpoolFiles();
  }

  public static cleanStaleSpoolFiles(now = Date.now()): { removedPartFiles: number; removedStaleFiles: number } {
    let removedPartFiles = 0;
    let removedStaleFiles = 0;
    const maxSpoolAgeMs = 24 * 60 * 60 * 1000; // 24 hours
    const maxCacheAgeMs = 72 * 60 * 60 * 1000; // 72 hours

    try {
      const spoolDir = getTempSpoolDir();
      if (fs.existsSync(spoolDir)) {
        for (const file of fs.readdirSync(spoolDir)) {
          const filePath = path.join(spoolDir, file);
          try {
            const stat = fs.statSync(filePath);
            // Always clean up incomplete `.part` partial downloads immediately on startup
            if (file.endsWith('.part')) {
              if (stat.isFile()) {
                fs.unlinkSync(filePath);
                removedPartFiles++;
              }
              continue;
            }
            if (now - stat.mtimeMs > maxSpoolAgeMs) {
              if (stat.isDirectory()) {
                fs.rmSync(filePath, { recursive: true, force: true });
              } else {
                fs.unlinkSync(filePath);
              }
              removedStaleFiles++;
            }
          } catch {}
        }
      }
    } catch {}

    try {
      const cacheDir = getTempPdfCacheDir();
      if (fs.existsSync(cacheDir)) {
        for (const file of fs.readdirSync(cacheDir)) {
          const filePath = path.join(cacheDir, file);
          try {
            const stat = fs.statSync(filePath);
            if (now - stat.mtimeMs > maxCacheAgeMs) {
              if (stat.isDirectory()) {
                fs.rmSync(filePath, { recursive: true, force: true });
              } else {
                fs.unlinkSync(filePath);
              }
              removedStaleFiles++;
            }
          } catch {}
        }
      }
    } catch {}

    if (removedPartFiles > 0 || removedStaleFiles > 0) {
      logger.info('RECOVERY', `Spool & cache cleanup removed ${removedPartFiles} orphaned .part file(s) and ${removedStaleFiles} expired temp artifact(s).`);
    }

    return { removedPartFiles, removedStaleFiles };
  }
}
