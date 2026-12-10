import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Maximize2,
  Minimize2
} from 'lucide-react';
import { PrinterQueueViewModel } from '../../state/multiPrinterQueueStore';

export type QueueDrawerTab = 'QUEUE' | 'FAILED' | 'COMPLETED';

interface QueueStatusFooterProps {
  printer: PrinterQueueViewModel;
  activeTab: QueueDrawerTab;
  onChangeTab: (tab: QueueDrawerTab) => void;
  isExpanded: boolean;
  onToggleExpand: () => void;
}

export const QueueStatusFooter: React.FC<QueueStatusFooterProps> = React.memo(
  ({ printer, activeTab, onChangeTab, isExpanded, onToggleExpand }) => {
    const hasFailed = printer.failedCount > 0 || printer.failedJobs.length > 0;
    const hasCompleted = printer.completedCount > 0 || printer.completedJobs.length > 0;

    return (
      <div className="px-4 py-2.5 bg-[#F7F8F7] dark:bg-slate-900/70 border-t border-[#E1E7E1] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        {/* Left: Queue / Completed / Failed Filter Pills */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onChangeTab('QUEUE')}
            className={`px-2 py-1 rounded-md font-bold transition-colors cursor-pointer ${
              activeTab === 'QUEUE'
                ? 'bg-[#111111] text-white dark:bg-white dark:text-[#111111]'
                : 'text-[#646B65] dark:text-slate-400 hover:bg-[#E1E7E1]/60 dark:hover:bg-slate-800'
            }`}
          >
            Queue ({printer.waitingJobs.length})
          </button>

          <button
            type="button"
            onClick={() => onChangeTab(activeTab === 'COMPLETED' ? 'QUEUE' : 'COMPLETED')}
            disabled={!hasCompleted && activeTab !== 'COMPLETED'}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-bold transition-colors cursor-pointer ${
              activeTab === 'COMPLETED'
                ? 'bg-[#00B32D] text-white'
                : 'text-[#008F25] dark:text-emerald-400 hover:bg-[#E8F8EC] dark:hover:bg-emerald-950/40'
            }`}
          >
            <CheckCircle2 className="w-3 h-3" />
            <span>Done ({printer.completedCount})</span>
          </button>

          {hasFailed && (
            <button
              type="button"
              onClick={() => onChangeTab(activeTab === 'FAILED' ? 'QUEUE' : 'FAILED')}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-bold transition-colors cursor-pointer ${
                activeTab === 'FAILED'
                  ? 'bg-[#DC2626] text-white'
                  : 'text-[#B91C1C] dark:text-red-300 bg-red-50 dark:bg-red-950/30 hover:bg-red-100 dark:hover:bg-red-950/50'
              }`}
            >
              <AlertTriangle className="w-3 h-3" />
              <span>Failed ({printer.failedCount})</span>
            </button>
          )}
        </div>

        {/* Right: Last Completed / Expand Queue */}
        <div className="flex items-center gap-2 ml-auto">
          {printer.lastCompletedJob && activeTab === 'QUEUE' && (
            <span
              className="hidden sm:inline-block text-[10.5px] text-[#646B65] dark:text-slate-400 truncate max-w-[140px]"
              title={`Last completed: ${printer.lastCompletedJob.files[0]?.fileName || printer.lastCompletedJob.id}`}
            >
              Last: {printer.lastCompletedJob.files[0]?.fileName || printer.lastCompletedJob.id}
            </span>
          )}

          {printer.waitingJobs.length > 3 && activeTab === 'QUEUE' && (
            <button
              type="button"
              onClick={onToggleExpand}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#E1E7E1] dark:border-slate-700 bg-white dark:bg-slate-800 text-[#646B65] dark:text-slate-300 hover:text-[#111111] dark:hover:text-white font-semibold transition-colors cursor-pointer"
              title={isExpanded ? 'Compact queue height' : 'Expand queue height'}
            >
              {isExpanded ? (
                <>
                  <Minimize2 className="w-3 h-3" />
                  <span>Compact</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3 h-3" />
                  <span>Expand</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    );
  }
);

QueueStatusFooter.displayName = 'QueueStatusFooter';
