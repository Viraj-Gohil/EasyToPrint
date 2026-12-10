import React from 'react';
import { motion } from 'framer-motion';
import {
  Eye,
  File,
  FileImage,
  FileSpreadsheet,
  FileText,
  RotateCcw,
  X
} from 'lucide-react';
import { PrintJobItem } from '../../types/agent';
import { JobStatusBadge } from '../StatusBadge';

interface AnimatedFileCardProps {
  job: PrintJobItem;
  queuePosition?: number;
  isNextUp?: boolean;
  isNewlyArrived?: boolean;
  compact?: boolean;
  disableLayoutAnimation?: boolean;
  onInspect: (job: PrintJobItem) => void;
  onCancel?: (jobId: string) => void;
  onRetry?: (job: PrintJobItem) => void;
}

export function getFileKindMeta(fileName: string) {
  const lower = (fileName || '').toLowerCase();
  if (lower.endsWith('.pdf')) {
    return {
      label: 'PDF',
      icon: FileText,
      bg: 'bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300 border-red-100 dark:border-red-900/50'
    };
  }
  if (/\.(png|jpe?g|webp|bmp|gif|tiff?)$/.test(lower)) {
    return {
      label: 'IMG',
      icon: FileImage,
      bg: 'bg-sky-50 dark:bg-sky-950/40 text-sky-600 dark:text-sky-300 border-sky-100 dark:border-sky-900/50'
    };
  }
  if (/\.(xlsx?|csv)$/.test(lower)) {
    return {
      label: 'XLS',
      icon: FileSpreadsheet,
      bg: 'bg-[#E8F8EC] dark:bg-emerald-950/40 text-[#008F25] dark:text-emerald-300 border-[#BCEAC4] dark:border-emerald-900/50'
    };
  }
  if (/\.(docx?|rtf|txt)$/.test(lower)) {
    return {
      label: 'DOC',
      icon: FileText,
      bg: 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-300 border-indigo-100 dark:border-indigo-900/50'
    };
  }
  return {
    label: 'FILE',
    icon: File,
    bg: 'bg-[#F0F4F1] dark:bg-slate-800 text-[#646B65] dark:text-slate-300 border-[#E1E7E1] dark:border-slate-700'
  };
}

export const AnimatedFileCard: React.FC<AnimatedFileCardProps> = React.memo(
  ({
    job,
    queuePosition,
    isNextUp,
    isNewlyArrived,
    compact,
    disableLayoutAnimation,
    onInspect,
    onCancel,
    onRetry
  }) => {
    const primaryFile = job.files[0];
    const fileName = primaryFile?.fileName || 'Untitled Document.pdf';
    const extraFilesCount = Math.max(0, job.files.length - 1);
    const totalPages = job.files.reduce(
      (sum, f) => sum + Math.max(1, f.pageCount || 1) * Math.max(1, f.copies || 1),
      0
    );
    const totalCopies = primaryFile?.copies || 1;
    const colorLabel = primaryFile?.colorMode === 'COLOR' ? 'Color' : 'B&W';
    const paperSize = primaryFile?.paperSize || 'A4';
    const kind = getFileKindMeta(fileName);
    const KindIcon = kind.icon;

    const canCancel =
      Boolean(onCancel) &&
      (job.printStatus === 'QUEUED' ||
        job.printStatus === 'ASSIGNED' ||
        job.printStatus === 'PAUSED');

    const canRetry =
      Boolean(onRetry) &&
      job.printStatus === 'FAILED' &&
      job.retrySafe === true;

    const content = (
      <div
        className={`group rounded-[10px] border transition-colors ${
          isNewlyArrived
            ? 'bg-[#E8F8EC]/70 dark:bg-emerald-950/30 border-[#00B32D] shadow-xs'
            : isNextUp
              ? 'bg-white dark:bg-slate-900 border-[#BCEAC4] dark:border-emerald-800/70 shadow-xs'
              : 'bg-white dark:bg-slate-900/90 border-[#E1E7E1] dark:border-slate-800 hover:border-[#C8D1C8] dark:hover:border-slate-700'
        } ${compact ? 'px-2.5 py-2' : 'px-3 py-2.5'}`}
      >
        <div className="flex items-center justify-between gap-2.5">
          {/* Left: Queue Position + File Type + Name/Metadata */}
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {typeof queuePosition === 'number' && (
              <span
                className={`shrink-0 font-mono font-bold text-[10px] px-1.5 py-1 rounded-md border text-center min-w-[38px] ${
                  isNextUp
                    ? 'bg-[#E8F8EC] text-[#008F25] border-[#BCEAC4] dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                    : 'bg-[#F7F8F7] text-[#646B65] border-[#E1E7E1] dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                }`}
              >
                {isNextUp ? 'NEXT' : `#${queuePosition}`}
              </span>
            )}

            <div
              className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${kind.bg}`}
              title={`${kind.label} document`}
            >
              <KindIcon className="w-4 h-4 stroke-[1.8]" />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className="text-[12.5px] font-bold text-[#111111] dark:text-white truncate"
                  title={fileName}
                >
                  {fileName}
                </span>
                {extraFilesCount > 0 && (
                  <span className="shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#F0F4F1] dark:bg-slate-800 text-[#646B65] dark:text-slate-300">
                    +{extraFilesCount}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5 text-[11px] text-[#646B65] dark:text-slate-400 font-mono">
                <span>{job.id}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {totalPages} {totalPages === 1 ? 'pg' : 'pgs'}
                  {totalCopies > 1 ? ` (${totalCopies}x)` : ''}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {colorLabel} · {paperSize}
                </span>
              </div>
            </div>
          </div>

          {/* Right: Status + Safe Actions */}
          <div className="flex items-center gap-1.5 shrink-0">
            <JobStatusBadge status={job.printStatus} />

            <button
              type="button"
              onClick={() => onInspect(job)}
              className="p-1.5 rounded-md text-[#646B65] hover:text-[#111111] dark:hover:text-white hover:bg-[#F0F4F1] dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title="Inspect job details"
              aria-label={`Inspect job ${job.id}`}
            >
              <Eye className="w-3.5 h-3.5" />
            </button>

            {canRetry && (
              <button
                type="button"
                onClick={() => onRetry?.(job)}
                className="p-1.5 rounded-md text-[#008F25] bg-[#E8F8EC] hover:bg-[#00B32D] hover:text-white transition-colors cursor-pointer"
                title="Safe retry (confirmed zero physical pages printed)"
                aria-label={`Retry failed job ${job.id}`}
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}

            {canCancel && (
              <button
                type="button"
                onClick={() => onCancel?.(job.id)}
                className="p-1.5 rounded-md text-[#848D86] hover:text-[#DC2626] hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                title="Cancel waiting job"
                aria-label={`Cancel waiting job ${job.id}`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {job.errorMessage && job.printStatus === 'FAILED' && (
          <p className="mt-1.5 text-[11px] text-[#B91C1C] dark:text-red-300 bg-red-50/80 dark:bg-red-950/30 border border-red-100 dark:border-red-900/50 rounded-md px-2 py-1 truncate">
            {job.errorMessage}
          </p>
        )}
      </div>
    );

    if (disableLayoutAnimation) {
      return content;
    }

    return (
      <motion.div
        layout="position"
        initial={{ opacity: 0, y: 22, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -16, scale: 0.96 }}
        transition={{
          layout: { type: 'spring', stiffness: 420, damping: 32, mass: 0.72 },
          opacity: { duration: 0.2 },
          y: { type: 'spring', stiffness: 420, damping: 32, mass: 0.72 },
          scale: { duration: 0.2 }
        }}
      >
        {content}
      </motion.div>
    );
  }
);

AnimatedFileCard.displayName = 'AnimatedFileCard';
