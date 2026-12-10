import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUp, CheckCircle2, Eye } from 'lucide-react';
import { PrintJobItem } from '../../types/agent';
import { JobStatusBadge } from '../StatusBadge';
import { getFileKindMeta } from './AnimatedFileCard';

interface ActivePrintingJobProps {
  activeJob?: PrintJobItem;
  recentlyCompletedJob?: {
    job: PrintJobItem;
    completedAt: number;
  };
  isOffline: boolean;
  onInspect: (job: PrintJobItem) => void;
}

/**
 * Top active-job slot positioned directly below the AnimatedPrinterVisual intake.
 * When a queued file becomes active, it animates upward into this intake slot.
 * Never fabricates page completion percentages: uses real downloadProgress when
 * downloading, real printProgress if reported by Windows, and an honest
 * indeterminate green activity sweep otherwise.
 */
export const ActivePrintingJob: React.FC<ActivePrintingJobProps> = React.memo(
  ({ activeJob, recentlyCompletedJob, isOffline, onInspect }) => {
    const primaryFile = activeJob?.files[0];
    const fileName = primaryFile?.fileName || 'Document.pdf';
    const totalPages = activeJob
      ? activeJob.files.reduce(
          (sum, f) => sum + Math.max(1, f.pageCount || 1) * Math.max(1, f.copies || 1),
          0
        )
      : 0;

    const isDownloading = activeJob?.printStatus === 'DOWNLOADING';
    const determinatePercent = isDownloading
      ? typeof activeJob?.downloadProgress === 'number'
        ? Math.max(0, Math.min(100, Math.round(activeJob.downloadProgress)))
        : null
      : typeof activeJob?.printProgress === 'number' && activeJob.printProgress > 0
        ? Math.max(0, Math.min(100, Math.round(activeJob.printProgress)))
        : null;

    const kind = getFileKindMeta(fileName);
    const KindIcon = kind.icon;

    return (
      <div className="px-4 pt-3 pb-2">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#646B65] dark:text-slate-400 flex items-center gap-1.5">
            <span>Active Print Slot</span>
            {activeJob && !isOffline && (
              <ArrowUp className="w-3 h-3 text-[#00B32D] etp-upward-flow" />
            )}
          </span>
          {activeJob?.spoolerJobId && !isOffline && (
            <span className="text-[10.5px] font-mono font-bold px-1.5 py-0.5 rounded bg-[#E8F8EC] dark:bg-emerald-950/50 text-[#008F25] dark:text-emerald-300">
              Spooler #{activeJob.spoolerJobId}
            </span>
          )}
        </div>

        <AnimatePresence mode="popLayout" initial={false}>
          {activeJob && !isOffline ? (
            <motion.div
              key={activeJob.id}
              layout="position"
              initial={{ opacity: 0, y: 18, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -14, scale: 0.94 }}
              transition={{
                type: 'spring',
                stiffness: 400,
                damping: 30,
                mass: 0.72
              }}
              className="rounded-[10px] border border-[#00B32D]/50 dark:border-emerald-700/80 bg-[#E8F8EC]/65 dark:bg-emerald-950/25 p-3 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div
                    className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${kind.bg}`}
                  >
                    <KindIcon className="w-4 h-4 stroke-[1.8]" />
                  </div>
                  <div className="min-w-0">
                    <span
                      className="text-[13px] font-bold text-[#111111] dark:text-white truncate block"
                      title={fileName}
                    >
                      {fileName}
                    </span>
                    <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] font-mono text-[#646B65] dark:text-slate-300 mt-0.5">
                      <span>{activeJob.id}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {totalPages} {totalPages === 1 ? 'pg' : 'pgs'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {primaryFile?.colorMode === 'COLOR' ? 'Color' : 'B&W'} ·{' '}
                        {primaryFile?.paperSize || 'A4'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <JobStatusBadge status={activeJob.printStatus} />
                  <button
                    type="button"
                    onClick={() => onInspect(activeJob)}
                    className="p-1.5 rounded-md text-[#008F25] hover:bg-white/80 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    title="Inspect active print job"
                    aria-label={`Inspect active job ${activeJob.id}`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Honest Progress Indicator (real % only if available, indeterminate sweep otherwise) */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10.5px] font-semibold text-[#008F25] dark:text-emerald-300">
                  <span>
                    {isDownloading
                      ? 'Downloading print file...'
                      : activeJob.printStatus === 'SUBMITTED_TO_SPOOLER'
                        ? 'Processing in Windows Print Spooler'
                        : 'Feeding document into printer'}
                  </span>
                  {determinatePercent !== null && (
                    <span className="font-mono">{determinatePercent}%</span>
                  )}
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/90 dark:bg-slate-900 overflow-hidden border border-[#BCEAC4]/80 dark:border-emerald-900">
                  {determinatePercent !== null ? (
                    <div
                      className="h-full rounded-full bg-[#00B32D] transition-all duration-300"
                      style={{ width: `${determinatePercent}%` }}
                    />
                  ) : (
                    <div className="relative h-full w-full overflow-hidden">
                      <div className="absolute inset-y-0 left-0 w-1/3 rounded-full bg-[#00B32D] etp-roller-scan" />
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          ) : recentlyCompletedJob && !isOffline ? (
            <motion.div
              key={`completed-${recentlyCompletedJob.job.id}`}
              initial={{ opacity: 0, y: 6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.97 }}
              transition={{ duration: 0.22 }}
              className="rounded-[10px] border border-[#BCEAC4] dark:border-emerald-800 bg-[#E8F8EC]/60 dark:bg-emerald-950/25 px-3 py-2.5 flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-[#00B32D] shrink-0" />
                <div className="min-w-0">
                  <span className="text-[12px] font-bold text-[#008F25] dark:text-emerald-300 block truncate">
                    Completed: {recentlyCompletedJob.job.files[0]?.fileName || recentlyCompletedJob.job.id}
                  </span>
                  <span className="text-[10.5px] font-mono text-[#646B65] dark:text-slate-400">
                    {recentlyCompletedJob.job.id} finished printing
                  </span>
                </div>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="idle-slot"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="rounded-[10px] border border-dashed border-[#E1E7E1] dark:border-slate-800 bg-[#F7F8F7]/80 dark:bg-slate-900/30 px-3 py-3 text-center text-[11.5px] text-[#646B65] dark:text-slate-400"
            >
              {isOffline
                ? 'Active printing paused while printer is offline.'
                : 'No document currently inside printer.'}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }
);

ActivePrintingJob.displayName = 'ActivePrintingJob';
