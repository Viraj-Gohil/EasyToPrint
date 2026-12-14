import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import {
  AlertTriangle,
  FlaskConical,
  Plus,
  Printer,
  RefreshCw,
  SkipForward,
  WifiOff
} from 'lucide-react';
import { PrintJobItem } from '../../types/agent';
import {
  MultiPrinterQueueStoreState,
  PrinterQueueViewModel,
  expireVisualHighlights
} from '../../state/multiPrinterQueueStore';
import { PrinterQueueContainer } from './PrinterQueueContainer';
import {
  completeActivePreviewJob,
  createInitialPreviewStore,
  enqueuePreviewJob,
  togglePreviewPrinterOnline
} from './devPreviewSimulator';

interface MultiPrinterQueueDashboardProps {
  printerQueues: PrinterQueueViewModel[];
  newlyArrivedJobIds: Record<string, number>;
  isLoading: boolean;
  error: string | null;
  onTogglePause: (printerName: string, isCurrentlyPaused: boolean) => Promise<void> | void;
  onInspectJob: (job: PrintJobItem) => void;
  onCancelJob: (jobId: string) => void;
  onRetryJob: (job: PrintJobItem) => void;
  onRefresh: () => void;
}

const IS_DEV = Boolean(import.meta.env?.DEV);

export const MultiPrinterQueueDashboard: React.FC<MultiPrinterQueueDashboardProps> = ({
  printerQueues,
  newlyArrivedJobIds,
  isLoading,
  error,
  onTogglePause,
  onInspectJob,
  onCancelJob,
  onRetryJob,
  onRefresh
}) => {
  const [pausingPrinter, setPausingPrinter] = useState<string | null>(null);

  // Strictly development-only interactive preview mode (never active in production builds)
  const [devPreviewEnabled, setDevPreviewEnabled] = useState(false);
  const [devStore, setDevStore] = useState<MultiPrinterQueueStoreState | null>(null);

  useEffect(() => {
    if (!IS_DEV || !devPreviewEnabled) return;
    const timer = window.setInterval(() => {
      setDevStore((prev) => (prev ? expireVisualHighlights(prev) : prev));
    }, 500);
    return () => window.clearInterval(timer);
  }, [devPreviewEnabled]);

  const toggleDevPreview = useCallback(() => {
    if (!IS_DEV) return;
    setDevPreviewEnabled((prev) => {
      const next = !prev;
      if (next && !devStore) {
        setDevStore(createInitialPreviewStore());
      }
      return next;
    });
  }, [devStore]);

  const activeQueues = useMemo<PrinterQueueViewModel[]>(() => {
    if (IS_DEV && devPreviewEnabled && devStore) {
      return devStore.printerOrder
        .map((id) => devStore.printersById[id])
        .filter((p): p is PrinterQueueViewModel => Boolean(p));
    }
    return printerQueues;
  }, [devPreviewEnabled, devStore, printerQueues]);

  const activeNewlyArrived =
    IS_DEV && devPreviewEnabled && devStore
      ? devStore.newlyArrivedJobIds
      : newlyArrivedJobIds;

  const handleTogglePause = useCallback(
    async (printerName: string, isCurrentlyPaused: boolean) => {
      if (IS_DEV && devPreviewEnabled && devStore) {
        setDevStore((prev) => {
          if (!prev) return prev;
          const p = prev.printersById[printerName];
          if (!p) return prev;
          const nextPaused = !p.isQueuePaused;
          return {
            ...prev,
            printersById: {
              ...prev.printersById,
              [printerName]: {
                ...p,
                isQueuePaused: nextPaused,
                status: !p.isOnline
                  ? 'OFFLINE'
                  : nextPaused
                    ? 'PAUSED'
                    : p.activeJob
                      ? 'PRINTING'
                      : 'READY'
              }
            }
          };
        });
        return;
      }

      setPausingPrinter(printerName);
      try {
        await onTogglePause(printerName, isCurrentlyPaused);
      } finally {
        setPausingPrinter(null);
      }
    },
    [devPreviewEnabled, devStore, onTogglePause]
  );

  const handleCancelJob = useCallback(
    (jobId: string) => {
      if (IS_DEV && devPreviewEnabled && devStore) {
        setDevStore((prev) => {
          if (!prev) return prev;
          const nextPrinters = { ...prev.printersById };
          for (const id of prev.printerOrder) {
            const p = nextPrinters[id];
            if (p.waitingJobs.some((item) => item.job.id === jobId)) {
              nextPrinters[id] = {
                ...p,
                waitingJobs: p.waitingJobs
                  .filter((item) => item.job.id !== jobId)
                  .map((item, idx) => ({ queuePosition: idx + 1, job: item.job }))
              };
            }
          }
          return { ...prev, printersById: nextPrinters };
        });
        return;
      }
      onCancelJob(jobId);
    },
    [devPreviewEnabled, devStore, onCancelJob]
  );

  const onlineCount = useMemo(
    () => activeQueues.filter((p) => p.isOnline && p.status !== 'OFFLINE').length,
    [activeQueues]
  );
  const printingCount = useMemo(
    () => activeQueues.filter((p) => p.status === 'PRINTING' || p.status === 'DOWNLOADING').length,
    [activeQueues]
  );

  // Responsive desktop grid tuned for 1, 2, 3, and 4+ printers across 1366x768 to 1920x1080+
  const gridClassName = useMemo(() => {
    const count = activeQueues.length;
    if (count === 1) {
      return 'grid grid-cols-1 max-w-xl mx-auto w-full gap-5';
    }
    if (count === 2) {
      return 'grid grid-cols-1 lg:grid-cols-2 gap-5 items-start';
    }
    if (count === 3) {
      return 'grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-5 items-start';
    }
    return 'grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-5 items-start';
  }, [activeQueues.length]);

  return (
    <MotionConfig reducedMotion="user">
      <div className="space-y-4">
        {/* Connected Printers Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-[12px] font-extrabold uppercase tracking-[0.08em] text-[#111111] dark:text-white flex items-center gap-2">
              <span>Connected Printers ({activeQueues.length})</span>
            </h2>
            {activeQueues.length > 0 && (
              <span className="text-[11.5px] font-semibold text-[#646B65] dark:text-slate-400">
                {onlineCount} online · {printingCount} actively printing
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {IS_DEV && (
              <button
                type="button"
                onClick={toggleDevPreview}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-bold transition-colors cursor-pointer ${
                  devPreviewEnabled
                    ? 'bg-[#00B32D] text-white border-[#00B32D]'
                    : 'bg-white dark:bg-slate-900 text-[#646B65] dark:text-slate-300 border-[#E1E7E1] dark:border-slate-700 hover:border-[#00B32D]'
                }`}
              >
                <FlaskConical className="w-3.5 h-3.5" />
                <span>{devPreviewEnabled ? 'Exit Dev Preview' : 'Dev Preview'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Strictly Development-Only Preview Control Strip */}
        {IS_DEV && devPreviewEnabled && devStore && (
          <div className="rounded-[10px] border border-[#BCEAC4] dark:border-emerald-800 bg-[#E8F8EC]/60 dark:bg-emerald-950/25 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
            <div className="flex items-center gap-2 font-semibold text-[#008F25] dark:text-emerald-300">
              <FlaskConical className="w-3.5 h-3.5" />
              <span>Development Preview Mode (Simulated Events — Not Used in Production)</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {devStore.printerOrder.map((printerName, idx) => (
                <div key={printerName} className="inline-flex items-center gap-1 bg-white dark:bg-slate-900 border border-[#E1E7E1] dark:border-slate-700 rounded-md p-1">
                  <span className="px-1.5 text-[10.5px] font-bold text-[#111111] dark:text-white">
                    P{idx + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setDevStore((prev) => (prev ? enqueuePreviewJob(prev, printerName) : prev))
                    }
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#E8F8EC] text-[#008F25] hover:bg-[#00B32D] hover:text-white font-bold text-[10.5px] cursor-pointer"
                    title={`Add file to bottom of ${printerName}`}
                  >
                    <Plus className="w-3 h-3" /> Job
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDevStore((prev) =>
                        prev ? completeActivePreviewJob(prev, printerName) : prev
                      )
                    }
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#F0F4F1] dark:bg-slate-800 text-[#111111] dark:text-slate-200 hover:bg-[#E1E7E1] font-bold text-[10.5px] cursor-pointer"
                    title={`Complete active job on ${printerName}`}
                  >
                    <SkipForward className="w-3 h-3" /> Complete
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDevStore((prev) =>
                        prev ? togglePreviewPrinterOnline(prev, printerName) : prev
                      )
                    }
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-red-50 dark:bg-red-950/40 text-[#B91C1C] dark:text-red-300 hover:bg-red-100 font-bold text-[10.5px] cursor-pointer"
                    title={`Toggle offline/online for ${printerName}`}
                  >
                    <WifiOff className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* IPC Error Banner */}
        {error && !devPreviewEnabled && (
          <div className="rounded-[10px] border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-3 flex items-center justify-between gap-3 text-xs text-[#B91C1C] dark:text-red-300">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={onRefresh}
              className="secondary-button !min-h-[30px] !py-1 !px-2.5 !text-[11px]"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {/* Loading / Empty / Responsive Multi-Printer Grid */}
        {isLoading && activeQueues.length === 0 ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {[0, 1].map((idx) => (
              <div
                key={idx}
                className="rounded-[12px] border border-[#E1E7E1] dark:border-slate-800 bg-white dark:bg-[#131D33] p-5 space-y-4 animate-pulse"
              >
                <div className="h-5 w-44 rounded bg-[#F0F4F1] dark:bg-slate-800" />
                <div className="h-20 rounded-lg bg-[#F7F8F7] dark:bg-slate-900" />
                <div className="h-32 rounded-lg bg-[#F7F8F7] dark:bg-slate-900" />
              </div>
            ))}
          </div>
        ) : activeQueues.length === 0 ? (
          <div className="pf-card p-12 text-center border border-[#E1E7E1] dark:border-slate-800 bg-white dark:bg-[#131D33] rounded-[12px] shadow-card space-y-3">
            <div className="w-12 h-12 rounded-xl bg-[#F0F4F1] dark:bg-slate-800 text-[#646B65] dark:text-slate-400 flex items-center justify-center mx-auto">
              <Printer className="w-6 h-6 stroke-[1.6]" />
            </div>
            <h3 className="text-[15px] font-bold text-[#111111] dark:text-white">
              No Connected Printers Detected
            </h3>
            <p className="text-[12.5px] text-[#646B65] dark:text-slate-400 max-w-md mx-auto leading-relaxed">
              Connect a physical printer in Windows and register it in the{' '}
              <strong className="text-[#111111] dark:text-white">Printers</strong> tab. Each
              connected printer automatically receives its own live vertical print queue.
            </p>
          </div>
        ) : (
          <div className={gridClassName}>
            {activeQueues.map((printer) => (
              <PrinterQueueContainer
                key={printer.printerId}
                printer={printer}
                newlyArrivedJobIds={activeNewlyArrived}
                isPauseUpdating={pausingPrinter === printer.printerName}
                onTogglePause={handleTogglePause}
                onInspectJob={onInspectJob}
                onCancelJob={handleCancelJob}
                onRetryJob={onRetryJob}
              />
            ))}
          </div>
        )}
      </div>
    </MotionConfig>
  );
};
