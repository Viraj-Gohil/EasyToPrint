import React from 'react';
import { WifiOff } from 'lucide-react';

interface PrinterOfflineStateProps {
  printerName: string;
  waitingCount: number;
}

export const PrinterOfflineState: React.FC<PrinterOfflineStateProps> = React.memo(
  ({ printerName, waitingCount }) => {
    return (
      <div className="mx-4 mt-3 mb-1 rounded-[10px] border border-red-200 dark:border-red-900/70 bg-red-50/80 dark:bg-red-950/30 px-3.5 py-2.5 flex items-start gap-2.5">
        <div className="w-7 h-7 rounded-md bg-white dark:bg-red-950/60 border border-red-200 dark:border-red-900 text-[#DC2626] flex items-center justify-center shrink-0 mt-0.5">
          <WifiOff className="w-3.5 h-3.5" />
        </div>
        <div className="min-w-0">
          <p className="text-[12px] font-bold text-[#B91C1C] dark:text-red-300 leading-snug">
            {printerName} is offline
          </p>
          <p className="text-[11px] text-[#7F1D1D] dark:text-red-200/80 mt-0.5 leading-relaxed">
            {waitingCount > 0
              ? `${waitingCount} pending ${waitingCount === 1 ? 'file is' : 'files are'} preserved in order below and will resume automatically once Windows detects the printer online.`
              : 'Check power and USB/network cable. Printing will resume automatically when the printer reconnects.'}
          </p>
        </div>
      </div>
    );
  }
);

PrinterOfflineState.displayName = 'PrinterOfflineState';
