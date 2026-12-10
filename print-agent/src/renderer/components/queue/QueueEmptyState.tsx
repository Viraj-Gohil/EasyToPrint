import React from 'react';
import { CheckCircle2, Inbox } from 'lucide-react';

interface QueueEmptyStateProps {
  printerName: string;
  isPaused?: boolean;
}

export const QueueEmptyState: React.FC<QueueEmptyStateProps> = React.memo(
  ({ printerName, isPaused }) => {
    return (
      <div className="mx-4 my-2.5 rounded-[10px] border border-dashed border-[#E1E7E1] dark:border-slate-800 bg-[#F7F8F7]/70 dark:bg-slate-900/30 px-4 py-7 text-center">
        <div className="w-9 h-9 rounded-lg bg-[#E8F8EC] dark:bg-emerald-950/40 text-[#00B32D] border border-[#BCEAC4] dark:border-emerald-900/60 flex items-center justify-center mx-auto mb-2.5">
          {isPaused ? (
            <Inbox className="w-4 h-4 stroke-[1.8]" />
          ) : (
            <CheckCircle2 className="w-4 h-4 stroke-[1.8]" />
          )}
        </div>
        <p className="text-[12.5px] font-bold text-[#111111] dark:text-white">
          {isPaused ? 'Queue Paused & Empty' : 'Queue Clear — Printer Idle'}
        </p>
        <p className="text-[11px] text-[#646B65] dark:text-slate-400 mt-1 max-w-[240px] mx-auto leading-relaxed">
          {isPaused
            ? `Resume ${printerName} when ready to receive incoming customer files.`
            : 'New print jobs enter at the bottom and move upward into this printer automatically.'}
        </p>
      </div>
    );
  }
);

QueueEmptyState.displayName = 'QueueEmptyState';
