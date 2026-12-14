import React, { useMemo, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { ArrowUp, ChevronDown, ChevronUp } from 'lucide-react';
import { PrintJobItem, PrinterQueueItem } from '../../types/agent';
import { AnimatedFileCard } from './AnimatedFileCard';

interface VerticalQueueProps {
  waitingJobs: PrinterQueueItem[];
  newlyArrivedJobIds: Record<string, number>;
  isExpanded: boolean;
  isPrinterActive: boolean;
  onInspect: (job: PrintJobItem) => void;
  onCancel?: (jobId: string) => void;
  onRetry?: (job: PrintJobItem) => void;
}

const ANIMATED_VISIBLE_LIMIT = 25;

/**
 * Vertical FIFO print queue below the active printing slot.
 * Top card (#1 / NEXT) is next to enter the printer; new jobs insert at the bottom
 * and shift upward smoothly as earlier jobs complete.
 *
 * For long queues (50+ files), the top 25 cards animate with Framer Motion layout
 * transitions while overflow cards render without expensive layout thrashing.
 */
export const VerticalQueue: React.FC<VerticalQueueProps> = React.memo(
  ({
    waitingJobs,
    newlyArrivedJobIds,
    isExpanded,
    isPrinterActive,
    onInspect,
    onCancel,
    onRetry
  }) => {
    const [showOverflow, setShowOverflow] = useState(false);

    const animatedSlice = useMemo(
      () => waitingJobs.slice(0, ANIMATED_VISIBLE_LIMIT),
      [waitingJobs]
    );
    const overflowSlice = useMemo(
      () => waitingJobs.slice(ANIMATED_VISIBLE_LIMIT),
      [waitingJobs]
    );

    const hasOverflow = overflowSlice.length > 0;

    return (
      <div className="px-4 pt-1 pb-3 flex-1 flex flex-col min-h-0">
        {/* Queue Flow Header */}
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-[#646B65] dark:text-slate-400">
            <span>Waiting Queue</span>
            <span className="px-1.5 py-0.5 rounded bg-[#F0F4F1] dark:bg-slate-800 text-[#111111] dark:text-slate-200 font-mono text-[10.5px]">
              {waitingJobs.length}
            </span>
          </div>
          <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#008F25] dark:text-emerald-400">
            <ArrowUp className={`w-3 h-3 ${isPrinterActive ? 'etp-upward-flow' : ''}`} />
            <span>Moves upward</span>
          </span>
        </div>

        {/* Independent Scrollable Vertical Queue Viewport */}
        <div
          className={`relative rounded-[10px] border border-[#E1E7E1] dark:border-slate-800 bg-[#F7F8F7]/80 dark:bg-slate-950/30 p-2 overflow-y-auto transition-[max-height] duration-200 ${
            isExpanded ? 'max-h-[540px]' : 'max-h-[320px]'
          }`}
          role="list"
          aria-label="Waiting print jobs in FIFO order"
        >
          <div className="space-y-1.5">
            <AnimatePresence initial={false} mode="popLayout">
              {animatedSlice.map((item, idx) => (
                <div key={item.job.id} role="listitem">
                  {idx === 0 && (
                    <div className="flex items-center justify-center gap-1 pb-1 text-[10px] font-bold text-[#008F25] dark:text-emerald-400 select-none">
                      <ArrowUp className={`w-3 h-3 ${isPrinterActive ? 'etp-upward-flow' : ''}`} />
                      <span>Next into printer</span>
                    </div>
                  )}
                  <AnimatedFileCard
                    job={item.job}
                    queuePosition={item.queuePosition}
                    isNextUp={idx === 0}
                    isNewlyArrived={Boolean(newlyArrivedJobIds[item.job.id])}
                    onInspect={onInspect}
                    onCancel={onCancel}
                    onRetry={onRetry}
                  />
                </div>
              ))}
            </AnimatePresence>

            {/* Long Queue (50+ files) Safe Overflow Handling */}
            {hasOverflow && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowOverflow((prev) => !prev)}
                  className="w-full py-2 px-3 rounded-lg border border-dashed border-[#C8D1C8] dark:border-slate-700 bg-white/80 dark:bg-slate-900/70 hover:bg-[#E8F8EC]/60 dark:hover:bg-slate-800 text-[11px] font-bold text-[#646B65] dark:text-slate-300 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  {showOverflow ? (
                    <>
                      <ChevronUp className="w-3.5 h-3.5" />
                      <span>Hide {overflowSlice.length} queued files below</span>
                    </>
                  ) : (
                    <>
                      <ChevronDown className="w-3.5 h-3.5" />
                      <span>
                        Show +{overflowSlice.length} more queued{' '}
                        {overflowSlice.length === 1 ? 'file' : 'files'} (Positions #
                        {ANIMATED_VISIBLE_LIMIT + 1}–#{waitingJobs.length})
                      </span>
                    </>
                  )}
                </button>

                {showOverflow && (
                  <div className="space-y-1.5 mt-1.5">
                    {overflowSlice.map((item) => (
                      <div key={item.job.id} role="listitem">
                        <AnimatedFileCard
                          job={item.job}
                          queuePosition={item.queuePosition}
                          isNextUp={false}
                          isNewlyArrived={Boolean(newlyArrivedJobIds[item.job.id])}
                          compact
                          disableLayoutAnimation
                          onInspect={onInspect}
                          onCancel={onCancel}
                          onRetry={onRetry}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Subtle Bottom Queue Entry Indicator */}
          <div className="mt-2 pt-2 border-t border-dashed border-[#E1E7E1] dark:border-slate-800 flex items-center justify-center gap-1 text-[10.5px] text-[#848D86] dark:text-slate-500 select-none">
            <ArrowUp className="w-3 h-3" />
            <span>New incoming files join here</span>
          </div>
        </div>
      </div>
    );
  }
);

VerticalQueue.displayName = 'VerticalQueue';
