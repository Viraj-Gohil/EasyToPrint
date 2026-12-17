import { exec } from 'child_process';
import util from 'util';
import { DiscoveredPrinter, PrintFileItem } from '../../../renderer/types/agent.js';
import {
  IPrinterAdapter,
  PrinterCategory,
  ExtendedPrinterCapabilities,
  ValidationResult,
  PrintExecutionOptions,
  PrintExecutionResult
} from './IPrinterAdapter.js';
import { logger } from '../../logger/AgentLogger.js';

const execAsync = util.promisify(exec);

export class EscPosAdapter implements IPrinterAdapter {
  public readonly adapterName = 'EscPosAdapter';
  public readonly category: PrinterCategory = 'ESC_POS_THERMAL';

  public canHandle(printerName: string, driverName?: string): boolean {
    const text = `${printerName} ${driverName || ''}`.toLowerCase();
    const thermalKeywords = [
      'thermal',
      'receipt',
      'pos-58',
      'pos-80',
      'pos 58',
      'pos 80',
      'xprinter',
      'epson tm-',
      'star tsp',
      'star mc-print',
      'bixolon',
      'munbyn',
      'custom tm',
      '80mm',
      '58mm',
      'bill printer',
      'counter receipt'
    ];
    return thermalKeywords.some((keyword) => text.includes(keyword));
  }

  public async discover(): Promise<DiscoveredPrinter[]> {
    if (process.platform !== 'win32') return [];
    try {
      const psCommand = `powershell -NoProfile -NonInteractive -Command "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Get-CimInstance Win32_Printer | Select-Object Name, DriverName, Default, PrinterStatus, WorkOffline, DetectedErrorState, PortName | ConvertTo-Json -Depth 2"`;
      const { stdout } = await execAsync(psCommand, { timeout: 10000 });
      if (!stdout || !stdout.trim()) return [];

      const parsed = JSON.parse(stdout);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      const discovered: DiscoveredPrinter[] = [];

      for (const item of list) {
        const name = item.Name;
        if (typeof name !== 'string' || !name || !name.trim()) continue;
        const driverName = item.DriverName || '';

        if (!this.canHandle(name, driverName)) continue;

        const isOffline =
          Boolean(item.WorkOffline) ||
          Number(item.PrinterStatus) === 6 ||
          Number(item.PrinterStatus) === 7 ||
          Number(item.DetectedErrorState) === 10;

        discovered.push({
          name,
          displayName: `${name} (Thermal Receipt Printer)`,
          isDefault: Boolean(item.Default),
          status: isOffline ? 'OFFLINE' : 'READY',
          isOnline: !isOffline,
          driverName,
          portName: item.PortName,
          capabilities: {
            paperSizes: ['Roll_80mm', 'Roll_58mm'],
            supportsColor: false,
            supportsDuplex: false
          }
        });
      }

      return discovered;
    } catch (err: any) {
      logger.warn('SPOOLER', 'EscPosAdapter discovery notice', { error: err.message });
      return [];
    }
  }

  public async getCapabilities(printerName: string): Promise<ExtendedPrinterCapabilities> {
    const discovered = await this.discover();
    const target = discovered.find((p) => p.name.trim().toLowerCase() === printerName.trim().toLowerCase());
    const is58mm = /58mm|pos-?58/i.test(printerName);

    return {
      paperSizes: is58mm ? ['Roll_58mm'] : ['Roll_80mm', 'Roll_58mm'],
      supportsColor: false,
      supportsDuplex: false,
      maxDpi: 203,
      printerCategory: 'ESC_POS_THERMAL',
      driverName: target?.driverName || 'ESC/POS Thermal Driver',
      connectionType: 'USB'
    };
  }

  public async getStatus(printerName: string): Promise<'READY' | 'PRINTING' | 'OFFLINE' | 'BUSY' | 'ERROR' | 'UNKNOWN'> {
    const discovered = await this.discover();
    const target = discovered.find((p) => p.name.trim().toLowerCase() === printerName.trim().toLowerCase());
    return target ? target.status : 'OFFLINE';
  }

  public validateJob(
    printerName: string,
    fileItem: PrintFileItem,
    _capabilities?: ExtendedPrinterCapabilities
  ): ValidationResult {
    const warnings: string[] = [];

    if (fileItem.colorMode === 'COLOR') {
      return {
        isValid: false,
        error: `Thermal receipt printer "${printerName}" is a Black & White thermal hardware device. Color printing is not physically possible.`
      };
    }

    if (fileItem.duplex) {
      return {
        isValid: false,
        error: `Thermal receipt printer "${printerName}" uses continuous paper roll media and does not support Duplex (double-sided) printing.`
      };
    }

    if (fileItem.paperSize && ['A3', 'LEGAL'].includes(fileItem.paperSize.toUpperCase())) {
      warnings.push(`File requests large paper format (${fileItem.paperSize}). Document content will be scaled to fit thermal roll width.`);
    }

    return { isValid: true, warnings };
  }

  /**
   * Routes thermal receipt print jobs through the real WindowsSpoolerAdapter / UniversalPrintService
   * pipeline so PDFs and images are rasterized, scaled, monochrome-converted, and tracked via Win32_PrintJob.
   * Never returns synthetic success without submitting to Windows Print Spooler.
   */
  public async print(options: PrintExecutionOptions): Promise<PrintExecutionResult> {
    const { printerName, fileItem } = options;
    logger.info('SPOOLER', `[EscPosAdapter] Dispatching thermal print job for "${printerName}" through Windows Spooler raster pipeline`);

    const { WindowsSpoolerAdapter } = await import('./WindowsSpoolerAdapter.js');
    const spooler = new WindowsSpoolerAdapter();

    const thermalFileItem: PrintFileItem = {
      ...fileItem,
      colorMode: 'BW',
      duplex: false,
      scaling: fileItem.scaling || 'fit'
    };

    const result = await spooler.print({
      ...options,
      fileItem: thermalFileItem
    });

    return {
      ...result,
      adapterName: this.adapterName
    };
  }

  public async cancelJob(_jobId: string): Promise<boolean> {
    return true;
  }
}
