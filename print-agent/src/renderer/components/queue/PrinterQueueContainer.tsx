import React, { useCallback, useState } from 'react';
import { PrintJobItem } from '../../types/agent';
import { PrinterQueueViewModel } from '../../state/multiPrinterQueueStore';
import { PrinterHeader } from './PrinterHeader';
import { AnimatedPrinterVisual } from './AnimatedPrinterVisual';
import { PrinterOfflineState } from './PrinterOfflineState';
import { ActivePrintingJob } from './ActivePrintingJob';
import { VerticalQueue } from './VerticalQueue';
import { QueueEmptyState } from './QueueEmptyState';
import { QueueDrawerTab, QueueStatusFooter } from './QueueStatusFooter';
import { AnimatedFileCard } from './AnimatedFileCard';

interface PrinterQueueContainerProps {
  printer: PrinterQueueViewModel;
  newlyArrivedJobIds: Record<string, number>;
  isPauseUpdating?: boolean;
  onTogglePause: (printerName: string, isCurrentlyPaused: boolean) => void;
  onInspectJob: (job: PrintJobItem) => void;
  onCancelJob: (jobId: string) => void;
  onRetryJob: (job: PrintJobItem) => void;
}

/**
 * Isolated vertical printer queue container for a single connected physical printer.
 * Wrapped in React.memo so live updates to one printer never trigger re-renders
 * in sibling printer containers.
 */
export const PrinterQueueContainer: React.FC<PrinterQueueContainerProps> = React.memo(
  ({
    printer,
    newlyArrivedJobIds,
    isPauseUpdating,
    onTogglePause,
    onInspectJob,
    onCancelJob,
    onRetryJob
  }) => {
    const [activeTab, setActiveTab] = useState<QueueDrawerTab>('QUEUE');
    const [isExpanded, setIsExpanded] = useState(false);

    const isOffline = !printer.isOnline || printer.status === 'OFFLINE';
    const isPaused = printer.isQueuePaused;
    const isPrinting =
      !isOffline &&
      (printer.status === 'PRINTING' || printer.status === 'DOWNLOADING');

    const handleToggleExpand = useCallback(() => {
      setIsExpanded((prev) => !prev);
    }, []);

    const borderClass = isOffline
      ? 'border-red-200 dark:border-red-900/70'
      : isPaused
        ? 'border-[#FDE68A] dark:border-amber-800/70'
        : isPrinting
          ? 'border-[#00B32D]/60 dark:border-emerald-700/80 shadow-sm'
          : 'border-[#E1E7E1] dark:border-slate-800';

    return (
      <article
        aria-label={`${printer.displayName} print queue`}
        className={`flex flex-col rounded-[12px] border bg-white dark:bg-[#131D33] overflow-hidden shadow-card transition-colors ${borderClass}`}
      >
        {/* 1. Printer Header */}
        <PrinterHeader
          printer={printer}
          onTogglePause={onTogglePause}
          isPauseUpdating={isPauseUpdating}
        />

        {/* 2. Top Animated Printer Hardware Unit */}
        <AnimatedPrinterVisual
          status={printer.status}
          activeJob={printer.activeJob}
          recentlyCompletedJob={printer.recentlyCompletedJob}
          waitingCount={printer.waitingJobs.length}
        />

        {/* 3. Offline Alert (if disconnected) */}
        {isOffline && (
          <PrinterOfflineState
            printerName={printer.displayName}
            waitingCount={printer.waitingJobs.length}
          />
        )}

        {/* 4. Main Body — Live Vertical Pipeline OR Failed/Completed Drawer */}
        {activeTab === 'QUEUE' ? (
          <div className="flex-1 flex flex-col min-h-0">
            <ActivePrintingJob
              activeJob={printer.activeJob}
              recentlyCompletedJob={printer.recentlyCompletedJob}
              isOffline={isOffline}
              onInspect={onInspectJob}
            />

            {printer.waitingJobs.length > 0 ? (
              <VerticalQueue
                waitingJobs={printer.waitingJobs}
                newlyArrivedJobIds={newlyArrivedJobIds}
                isExpanded={isExpanded}
                isPrinterActive={isPrinting}
                onInspect={onInspectJob}
                onCancel={onCancelJob}
                onRetry={onRetryJob}
              />
            ) : !printer.activeJob && !isOffline ? (
              <QueueEmptyState
                printerName={printer.displayName}
                isPaused={isPaused}
              />
            ) : (
              <div className="px-4 pb-3 pt-1">
                <div className="rounded-[10px] border border-dashed border-[#E1E7E1] dark:border-slate-800 bg-[#F7F8F7]/60 dark:bg-slate-900/20 px-3 py-3 text-center text-[11px] text-[#646B65] dark:text-slate-400">
                  No additional files waiting behind current job.
                </div>
              </div>
            )}
          </div>
        ) : activeTab === 'FAILED' ? (
          <div className="p-4 flex-1 flex flex-col min-h-0">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#B91C1C] dark:text-red-300">
                Failed / Attention Jobs ({printer.failedJobs.length})
              </span>
              <button
                type="button"
                onClick={() => setActiveTab('QUEUE')}
                className="text-[11px] font-semibold text-[#008F25] hover:underline cursor-pointer"
              >
                Back to Live Queue
              </button>
            </div>
            {printer.failedJobs.length === 0 ? (
              <div className="rounded-[10px] border border-dashed border-[#E1E7E1] dark:border-slate-800 p-6 text-center text-xs text-[#646B65] dark:text-slate-400">
                No failed jobs recorded for this printer.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-[340px] overflow-y-auto pr-0.5">
                {printer.failedJobs.map((job) => (
                  <AnimatedFileCard
                    key={job.id}
                    job={job}
                    compact
                    disableLayoutAnimation
                    onInspect={onInspectJob}
                    onRetry={onRetryJob}
                  />
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="p-4 flex-1 flex flex-col min-h-0">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#008F25] dark:text-emerald-400">
                Recently Completed ({printer.completedJobs.length})
              </span>
              <button
                type="button"
                onClick={() => setActiveTab('QUEUE')}
                className="text-[11px] font-semibold text-[#008F25] hover:underline cursor-pointer"
              >
                Back to Live Queue
              </button>
            </div>
            {printer.completedJobs.length === 0 ? (
              <div className="rounded-[10px] border border-dashed border-[#E1E7E1] dark:border-slate-800 p-6 text-center text-xs text-[#646B65] dark:text-slate-400">
                No completed jobs in recent history.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-[340px] overflow-y-auto pr-0.5">
                {printer.completedJobs.map((job) => (
                  <AnimatedFileCard
                    key={job.id}
                    job={job}
                    compact
                    disableLayoutAnimation
                    onInspect={onInspectJob}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {/* 5. Footer */}
        <QueueStatusFooter
          printer={printer}
          activeTab={activeTab}
          onChangeTab={setActiveTab}
          isExpanded={isExpanded}
          onToggleExpand={handleToggleExpand}
        />
      </article>
    );
  }
);

PrinterQueueContainer.displayName = 'PrinterQueueContainer';
