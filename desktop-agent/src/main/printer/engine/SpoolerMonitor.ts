import { execFile } from 'child_process';
import util from 'util';
import { SpoolerJobStatus, SpoolerOutcome } from '../types/printing.js';
import { logger } from '../../logger/AgentLogger.js';

const execFileAsync = util.promisify(execFile);

export interface PrinterHardwareSnapshot {
  found: boolean;
  isOffline: boolean;
  printerStatus: number;
  detectedErrorState: number;
  errorReason?: string;
  portName?: string;
  driverName?: string;
  isHostBasedUsb?: boolean;
}

export interface SpoolerTrackingResult {
  completed: boolean;
  outcome: SpoolerOutcome;
  spoolerJobId?: number;
  pagesPrinted?: number;
  error?: string;
  statusDetail?: string;
  evidence: string;
}

const DETECTED_ERROR_LABELS: Record<number, string> = {
  4: 'Paper Low',
  5: 'Paper Out',
  6: 'No Toner / Ink Empty',
  7: 'Toner / Ink Low',
  8: 'Door Open',
  9: 'Paper Jam',
  10: 'Printer Offline',
  11: 'Service / User Intervention Required',
  12: 'Output Bin Full'
};

/**
 * Pure, deterministic Windows Print Spooler outcome classifier (unit-testable across platforms).
 * Ensures host-based USB printers (e.g. HP LaserJet P1007) that despool without bidirectional
 * page-completion telemetry are handled honestly without false COMPLETED claims or duplicate reprints.
 */
export function classifySpoolerOutcome(input: {
  submitted: boolean;
  observedSpoolerJob: boolean;
  observedPrintingState: boolean;
  maxPagesPrintedObserved: number;
  stillInQueueAtTimeout: boolean;
  spoolerJobError?: string;
  printerHardware?: PrinterHardwareSnapshot | null;
  spoolerJobId?: number;
}): SpoolerTrackingResult {
  if (!input.submitted) {
    return {
      completed: false,
      outcome: 'FAILED',
      spoolerJobId: input.spoolerJobId,
      pagesPrinted: 0,
      error: input.spoolerJobError || 'Print job was not accepted by the Windows Print Spooler.',
      statusDetail: 'SUBMISSION_FAILED',
      evidence: 'Spooler submission failed before job entered queue.'
    };
  }

  if (input.spoolerJobError) {
    return {
      completed: false,
      outcome: 'FAILED',
      spoolerJobId: input.spoolerJobId,
      pagesPrinted: input.maxPagesPrintedObserved,
      error: `Spooler error: ${input.spoolerJobError}`,
      statusDetail: 'SPOOLER_ERROR',
      evidence: `Win32_PrintJob reported error state: ${input.spoolerJobError}`
    };
  }

  if (input.printerHardware) {
    if (input.printerHardware.isOffline) {
      return {
        completed: false,
        outcome: 'FAILED',
        spoolerJobId: input.spoolerJobId,
        pagesPrinted: input.maxPagesPrintedObserved,
        error: `Printer went offline while printing (${input.printerHardware.errorReason || 'WorkOffline'}).`,
        statusDetail: 'PRINTER_OFFLINE',
        evidence: 'Win32_Printer reported offline state during job tracking.'
      };
    }
    if (input.printerHardware.errorReason && [5, 6, 8, 9, 10, 11, 12].includes(input.printerHardware.detectedErrorState)) {
      return {
        completed: false,
        outcome: 'FAILED',
        spoolerJobId: input.spoolerJobId,
        pagesPrinted: input.maxPagesPrintedObserved,
        error: `Printer hardware fault: ${input.printerHardware.errorReason}.`,
        statusDetail: 'HARDWARE_FAULT',
        evidence: `Win32_Printer DetectedErrorState=${input.printerHardware.detectedErrorState} (${input.printerHardware.errorReason})`
      };
    }
  }

  if (input.stillInQueueAtTimeout) {
    return {
      completed: false,
      outcome: input.observedPrintingState ? 'PRINTING' : 'SUBMITTED',
      spoolerJobId: input.spoolerJobId,
      pagesPrinted: input.maxPagesPrintedObserved,
      statusDetail: input.observedPrintingState ? 'STILL_PRINTING' : 'STILL_QUEUED',
      evidence: 'Job remains active in Windows Print Spooler without errors; physical printing is still in progress.'
    };
  }

  // Job left the Windows Print Spooler with no errors:
  // If we observed actual PagesPrinted > 0 or observed the job actively Printing/Printed before clean exit -> COMPLETED.
  if (input.maxPagesPrintedObserved > 0 || (input.observedSpoolerJob && input.observedPrintingState)) {
    return {
      completed: true,
      outcome: 'COMPLETED',
      spoolerJobId: input.spoolerJobId,
      pagesPrinted: input.maxPagesPrintedObserved,
      statusDetail: 'CONFIRMED_PRINTED',
      evidence:
        input.maxPagesPrintedObserved > 0
          ? `Win32_PrintJob confirmed ${input.maxPagesPrintedObserved} page(s) printed before clean despool.`
          : 'Win32_PrintJob transitioned through Printing state and exited queue cleanly with healthy printer status.'
    };
  }

  // Host-based USB printers (e.g. HP LaserJet P1007, Canon LBP2900) frequently hand off to the USB buffer
  // instantaneously before Win32_PrintJob polling can observe PagesPrinted. Report honestly as NEEDS_CONFIRMATION
  // (never silently auto-reprint, and never fabricate confirmed physical output when unverified).
  if (input.printerHardware?.isHostBasedUsb || !input.observedSpoolerJob) {
    return {
      completed: false,
      outcome: 'NEEDS_CONFIRMATION',
      spoolerJobId: input.spoolerJobId,
      pagesPrinted: 0,
      statusDetail: 'FAST_DESPOOL_UNVERIFIED',
      evidence:
        'Job was accepted and despooled by Windows Print Spooler, but this printer driver does not report bidirectional physical page completion. Confirm physical output before retrying.'
    };
  }

  return {
    completed: false,
    outcome: 'UNKNOWN',
    spoolerJobId: input.spoolerJobId,
    pagesPrinted: 0,
    statusDetail: 'OUTCOME_UNCERTAIN',
    evidence: 'Job exited Windows Print Spooler without explicit page-completion confirmation.'
  };
}

export class SpoolerMonitor {
  private static instance: SpoolerMonitor;

  private constructor() {}

  public static getInstance(): SpoolerMonitor {
    if (!SpoolerMonitor.instance) {
      SpoolerMonitor.instance = new SpoolerMonitor();
    }
    return SpoolerMonitor.instance;
  }

  /**
   * Queries Win32_Printer hardware state (WorkOffline, PrinterStatus, DetectedErrorState, PortName).
   */
  public async getPrinterHardwareState(printerName: string): Promise<PrinterHardwareSnapshot | null> {
    if (process.platform !== 'win32') return null;

    const safePrinterName = printerName.replace(/'/g, "''");
    const script = `
$ErrorActionPreference = 'SilentlyContinue'
$p = Get-CimInstance Win32_Printer | Where-Object {
  $_.Name -eq '${safePrinterName}' -or $_.Name.Trim().ToLower() -eq '${safePrinterName}'.Trim().ToLower()
} | Select-Object -First 1 Name, DriverName, PortName, WorkOffline, PrinterStatus, DetectedErrorState
if ($p) {
  $p | ConvertTo-Json -Depth 2 -Compress
} else {
  "{}"
}
`.trim();

    try {
      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', script],
        { timeout: 6000 }
      );
      const trimmed = (stdout || '').trim();
      if (!trimmed || trimmed === '{}') return null;
      const item = JSON.parse(trimmed);
      const printerStatus = Number(item.PrinterStatus) || 0;
      const detectedErrorState = Number(item.DetectedErrorState) || 0;
      const isOffline = Boolean(item.WorkOffline) || printerStatus === 7 || detectedErrorState === 10;
      const portName = String(item.PortName || '');
      const driverName = String(item.DriverName || '');
      const isHostBasedUsb =
        /^usb|^dot4/i.test(portName) ||
        /(laserjet\s*p100|p1007|p1008|lbp2900|host-?based|capt)/i.test(`${printerName} ${driverName}`);

      return {
        found: true,
        isOffline,
        printerStatus,
        detectedErrorState,
        errorReason: DETECTED_ERROR_LABELS[detectedErrorState],
        portName,
        driverName,
        isHostBasedUsb
      };
    } catch {
      return null;
    }
  }

  /**
   * Queries active Windows Print Spooler jobs for a target printer.
   */
  public async getActiveJobs(printerName: string): Promise<SpoolerJobStatus[]> {
    if (process.platform !== 'win32') {
      return [];
    }

    const safePrinterName = printerName.replace(/'/g, "''");
    const script = `
$ErrorActionPreference = 'SilentlyContinue'
$jobs = Get-CimInstance Win32_PrintJob | Where-Object {
    $_.Name -like "*${safePrinterName}*" -or $_.Caption -like "*${safePrinterName}*"
} | Select-Object JobId, Document, Name, JobStatus, Status, TotalPages, PagesPrinted

if ($jobs) {
    @($jobs) | ConvertTo-Json -Depth 2 -Compress
} else {
    "[]"
}
`.trim();

    try {
      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', script],
        { timeout: 8000 }
      );

      const trimmed = (stdout || '').trim();
      if (!trimmed || trimmed === '[]') {
        return [];
      }

      const parsed = JSON.parse(trimmed);
      const list = Array.isArray(parsed) ? parsed : [parsed];

      return list.map((item: any) => {
        const statusText = String(item.JobStatus || item.Status || '');
        const hasError = /error|paperout|paper\s*out|blocked|userintervention|degraded|offline|jam|deleted/i.test(statusText);
        return {
          found: true,
          jobId: Number(item.JobId) || undefined,
          document: item.Document ? String(item.Document) : undefined,
          status: statusText || 'QUEUED',
          isDespooled: false,
          hasError,
          errorMessage: hasError ? statusText : undefined,
          pagesPrinted: Number(item.PagesPrinted) || 0,
          totalPages: Number(item.TotalPages) || 0
        };
      });
    } catch (err: any) {
      logger.warn('SPOOLER', `Spooler monitor query notice: ${err?.message || err}`);
      return [];
    }
  }

  /**
   * Actively polls Win32_PrintJob and Win32_Printer until the job completes, errors, or times out.
   * Returns honest outcome classification (COMPLETED | PRINTING | SUBMITTED | FAILED | NEEDS_CONFIRMATION | UNKNOWN).
   */
  public async trackJobUntilDespooled(
    printerName: string,
    timeoutMs = 30000,
    pollIntervalMs = 1200,
    expectedSpoolerJobId?: number
  ): Promise<SpoolerTrackingResult> {
    if (process.platform !== 'win32') {
      return {
        completed: true,
        outcome: 'COMPLETED',
        spoolerJobId: expectedSpoolerJobId,
        statusDetail: 'NON_WINDOWS_SIMULATION',
        evidence: 'Non-Windows environment bypass.'
      };
    }

    const startTime = Date.now();
    let observedSpoolerJob = false;
    let observedPrintingState = false;
    let maxPagesPrintedObserved = 0;
    let trackedJobId: number | undefined = expectedSpoolerJobId;

    while (Date.now() - startTime < timeoutMs) {
      const [activeJobs, hardware] = await Promise.all([
        this.getActiveJobs(printerName),
        this.getPrinterHardwareState(printerName)
      ]);

      // Filter to specific job ID when known, otherwise inspect printer's active jobs
      const relevantJobs = trackedJobId
        ? activeJobs.filter((j) => j.jobId === trackedJobId)
        : activeJobs;

      if (relevantJobs.length > 0) {
        observedSpoolerJob = true;
        if (!trackedJobId && relevantJobs[0].jobId) {
          trackedJobId = relevantJobs[0].jobId;
        }
        for (const j of relevantJobs) {
          if ((j.pagesPrinted || 0) > maxPagesPrintedObserved) {
            maxPagesPrintedObserved = j.pagesPrinted || 0;
          }
          if (/printing|printed|complete/i.test(String(j.status || ''))) {
            observedPrintingState = true;
          }
          if (j.hasError) {
            logger.warn('SPOOLER', `Spooler reported error on printer "${printerName}": ${j.errorMessage}`);
            return classifySpoolerOutcome({
              submitted: true,
              observedSpoolerJob,
              observedPrintingState,
              maxPagesPrintedObserved,
              stillInQueueAtTimeout: false,
              spoolerJobError: j.errorMessage || 'Printer queue reported hardware error',
              printerHardware: hardware,
              spoolerJobId: trackedJobId
            });
          }
        }
      } else {
        // Check for hardware errors immediately if queue emptied
        if (hardware && (hardware.isOffline || [5, 6, 8, 9, 10, 11, 12].includes(hardware.detectedErrorState))) {
          return classifySpoolerOutcome({
            submitted: true,
            observedSpoolerJob,
            observedPrintingState,
            maxPagesPrintedObserved,
            stillInQueueAtTimeout: false,
            printerHardware: hardware,
            spoolerJobId: trackedJobId
          });
        }

        if (observedSpoolerJob || Date.now() - startTime > 3000) {
          const outcome = classifySpoolerOutcome({
            submitted: true,
            observedSpoolerJob,
            observedPrintingState,
            maxPagesPrintedObserved,
            stillInQueueAtTimeout: false,
            printerHardware: hardware,
            spoolerJobId: trackedJobId
          });
          logger.info('SPOOLER', `Spooler tracking resolved for "${printerName}": ${outcome.outcome} (${outcome.evidence})`);
          return outcome;
        }
      }

      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }

    const [finalJobs, finalHardware] = await Promise.all([
      this.getActiveJobs(printerName),
      this.getPrinterHardwareState(printerName)
    ]);
    const stillQueued = trackedJobId
      ? finalJobs.some((j) => j.jobId === trackedJobId)
      : finalJobs.length > 0;

    return classifySpoolerOutcome({
      submitted: true,
      observedSpoolerJob,
      observedPrintingState,
      maxPagesPrintedObserved,
      stillInQueueAtTimeout: stillQueued,
      printerHardware: finalHardware,
      spoolerJobId: trackedJobId
    });
  }
}

export const spoolerMonitor = SpoolerMonitor.getInstance();

