import React from 'react';
import { Pause, Play, Printer } from 'lucide-react';
import { PrinterQueueViewModel } from '../../state/multiPrinterQueueStore';

interface PrinterHeaderProps {
  printer: PrinterQueueViewModel;
  onTogglePause: (printerName: string, isCurrentlyPaused: boolean) => void;
  isPauseUpdating?: boolean;
}

export const PrinterHeader: React.FC<PrinterHeaderProps> = React.memo(
  ({ printer, onTogglePause, isPauseUpdating }) => {
    const isOffline = !printer.isOnline || printer.status === 'OFFLINE';
    const isPaused = printer.isQueuePaused;
    const isPrinting = printer.status === 'PRINTING' || printer.status === 'DOWNLOADING';
    const isUnknown = printer.status === 'UNKNOWN' && !isOffline && !isPaused && !isPrinting;
    const queuedCount = printer.waitingJobs.length + (printer.activeJob ? 1 : 0);

    const statusBadgeClass = isOffline
      ? 'bg-red-50 text-[#B91C1C] border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900'
      : isPaused
        ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A] dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900'
        : isPrinting
          ? 'bg-[#E8F8EC] text-[#008F25] border-[#BCEAC4] dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
          : isUnknown
            ? 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
            : 'bg-[#F0F4F1] text-[#008F25] border-[#E1E7E1] dark:bg-slate-800 dark:text-emerald-300 dark:border-slate-700';

    const statusLabel = isOffline
      ? 'Offline'
      : isPaused
        ? 'Paused'
        : printer.status === 'DOWNLOADING'
          ? 'Fetching'
          : isPrinting
            ? 'Printing'
            : isUnknown
              ? 'Status Unknown'
              : 'Online';

    return (
      <div className="px-4 py-3.5 bg-white dark:bg-[#131D33] border-b border-[#E1E7E1] dark:border-slate-800 flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border transition-colors ${
              isOffline
                ? 'bg-red-50 text-[#DC2626] border-red-200 dark:bg-red-950/40 dark:border-red-900'
                : isPaused
                  ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A] dark:bg-amber-950/40 dark:border-amber-900'
                  : 'bg-[#E8F8EC] text-[#008F25] border-[#BCEAC4] dark:bg-emerald-950/40 dark:border-emerald-800'
            }`}
          >
            <Printer className="w-4 h-4 stroke-[2]" />
          </div>

          <div className="min-w-0">
            <h3
              className="text-[14px] font-bold text-[#111111] dark:text-white truncate leading-snug"
              title={printer.displayName}
            >
              {printer.displayName}
            </h3>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[11px] text-[#646B65] dark:text-slate-400">
              <span>{printer.capabilities.supportsColor ? 'Color' : 'Monochrome'}</span>
              <span aria-hidden="true">·</span>
              <span className="truncate max-w-[140px]">
                {(printer.capabilities.paperSizes || ['A4']).slice(0, 3).join(', ')}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono font-semibold text-[#111111] dark:text-slate-200">
                {queuedCount} {queuedCount === 1 ? 'job' : 'jobs'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-bold leading-none ${statusBadgeClass}`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isOffline
                  ? 'bg-[#DC2626]'
                  : isPaused
                    ? 'bg-[#E6A000]'
                    : isPrinting
                      ? 'bg-[#00B32D] animate-pulse'
                      : 'bg-[#00B32D]'
              }`}
            />
            <span>{statusLabel}</span>
          </span>

          <button
            type="button"
            disabled={isPauseUpdating}
            onClick={() => onTogglePause(printer.printerName, isPaused)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border text-[11px] font-bold transition-colors cursor-pointer ${
              isPaused
                ? 'bg-[#00B32D] text-white border-[#00B32D] hover:bg-[#008F25]'
                : 'bg-white dark:bg-slate-800 text-[#646B65] dark:text-slate-300 border-[#E1E7E1] dark:border-slate-700 hover:border-[#C8D1C8] hover:text-[#111111] dark:hover:text-white'
            }`}
            title={isPaused ? 'Resume printer queue' : 'Pause printer queue'}
            aria-label={isPaused ? `Resume ${printer.displayName}` : `Pause ${printer.displayName}`}
          >
            {isPaused ? (
              <>
                <Play className="w-3 h-3 fill-current" />
                <span>Resume</span>
              </>
            ) : (
              <>
                <Pause className="w-3 h-3 fill-current" />
                <span>Pause</span>
              </>
            )}
          </button>
        </div>
      </div>
    );
  }
);

PrinterHeader.displayName = 'PrinterHeader';
