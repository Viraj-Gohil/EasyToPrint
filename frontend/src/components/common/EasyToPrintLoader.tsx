import React, { useEffect, useState } from 'react';

interface EasyToPrintLoaderProps {
  variant?: 'fullscreen' | 'card' | 'inline';
  title?: string;
  subtitle?: string;
  showProgressBar?: boolean;
  className?: string;
}

/**
 * Minimal, Apple-inspired EasyToPrint loader supporting Light, Dark, and System themes
 * via semantic CSS classes in index.css, with GPU-friendly animations and reduced-motion support.
 */
export const EasyToPrintLoader: React.FC<EasyToPrintLoaderProps> = ({
  variant = 'fullscreen',
  title = 'EasyToPrint',
  subtitle = 'Preparing your workspace...',
  showProgressBar = true,
  className = ''
}) => {
  const isFullscreen = variant === 'fullscreen';
  const isInline = variant === 'inline';

  const emblem = (
    <div className="relative flex flex-col items-center select-none" aria-hidden="true">
      <div className="etp-loader-emblem relative w-16 h-16 rounded-2xl flex flex-col items-center justify-start pt-2 overflow-hidden shadow-xs">
        {/* Top Printer Housing Bar */}
        <div className="w-10 h-3 rounded-md bg-[#111111] dark:bg-[#0F172A] flex items-center justify-between px-1.5 z-10 shadow-2xs border border-white/10">
          <span className="w-3 h-0.5 rounded-full bg-white/40" />
          <span className="w-1.5 h-1.5 rounded-full bg-[#00B32D]" />
        </div>

        {/* Printer Feed Slot */}
        <div className="w-8 h-1 bg-[#1F2937] rounded-b-sm z-10" />

        {/* Emerging Printed Sheet */}
        <div className="etp-loader-sheet relative w-7 h-9 -mt-0.5 rounded-b-md px-1 pt-1.5 pb-1 flex flex-col gap-1 etp-sheet-feed">
          <span className="block h-1 w-full rounded-full bg-[#00B32D] etp-line-reveal" />
          <span
            className="block h-1 w-4/5 rounded-full bg-current opacity-60 etp-line-reveal"
            style={{ animationDelay: '0.12s' }}
          />
          <span
            className="block h-1 w-full rounded-full bg-current opacity-30 etp-line-reveal"
            style={{ animationDelay: '0.24s' }}
          />
        </div>

        {/* Precision Laser Scan Beam */}
        <div className="absolute inset-x-2.5 top-5 h-0.5 rounded-full bg-[#00B32D] shadow-[0_0_8px_2px_rgba(0,179,45,0.45)] etp-laser-beam pointer-events-none z-20" />
      </div>
    </div>
  );

  if (isInline) {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`flex flex-col items-center justify-center py-6 px-4 text-center ${className}`}
      >
        {emblem}
        <div className="mt-3.5 space-y-1 max-w-xs">
          <p className="etp-loader-title text-sm font-bold tracking-tight">{title}</p>
          {subtitle && <p className="etp-loader-subtitle text-xs">{subtitle}</p>}
        </div>
        {showProgressBar && (
          <div className="etp-loader-track mt-3.5 w-36 h-1 rounded-full overflow-hidden">
            <div className="h-full w-2/5 rounded-full bg-gradient-to-r from-[#008F25] via-[#00B32D] to-[#22C55E] etp-progress-sweep" />
          </div>
        )}
      </div>
    );
  }

  const cardContent = (
    <div className="etp-loader-card relative backdrop-blur-md px-8 py-7 rounded-2xl shadow-xl flex flex-col items-center text-center max-w-xs w-full">
      {emblem}

      <div className="mt-5 space-y-1">
        <div className="etp-loader-title text-lg font-extrabold tracking-tight">
          {title === 'EasyToPrint' ? (
            <>
              Easy<span className="text-[#00B32D]">To</span>Print
            </>
          ) : (
            title
          )}
        </div>
        {subtitle && (
          <p className="etp-loader-subtitle text-xs font-medium leading-relaxed">{subtitle}</p>
        )}
      </div>

      {showProgressBar && (
        <div className="etp-loader-track mt-5 w-full h-1.5 rounded-full overflow-hidden">
          <div className="h-full w-2/5 rounded-full bg-gradient-to-r from-[#008F25] via-[#00B32D] to-[#22C55E] etp-progress-sweep" />
        </div>
      )}
    </div>
  );

  if (!isFullscreen) {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`flex items-center justify-center p-4 ${className}`}
      >
        {cardContent}
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={title}
      className={`etp-loader-backdrop fixed inset-0 z-[100] flex flex-col items-center justify-center p-4 ${className}`}
    >
      <div
        aria-hidden="true"
        className="etp-loader-grid absolute inset-0 pointer-events-none opacity-40"
      />
      <div className="relative z-10 w-full flex justify-center">{cardContent}</div>
    </div>
  );
};

interface TopRouteLoaderProps {
  active?: boolean;
  routeKey: string;
}

/**
 * Sleek top-edge progress bar for route changes and active fetches.
 * Never triggers a full-screen overlay or flickers on background polling.
 */
export const TopRouteLoader: React.FC<TopRouteLoaderProps> = ({ active = false, routeKey }) => {
  const [navigating, setNavigating] = useState(false);

  useEffect(() => {
    setNavigating(true);
    const timer = window.setTimeout(() => {
      setNavigating(false);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [routeKey]);

  const isVisible = active || navigating;

  return isVisible ? (
    <div
      aria-hidden="true"
      className="fixed top-0 left-0 right-0 z-[120] h-[2.5px] bg-transparent pointer-events-none overflow-hidden"
    >
      <div className="h-full w-2/5 bg-gradient-to-r from-[#008F25] via-[#00B32D] to-[#22C55E] shadow-[0_0_8px_rgba(0,179,45,0.45)] etp-progress-sweep" />
    </div>
  ) : null;
};

export const InlineButtonLoader: React.FC<{ label?: string; className?: string }> = ({
  label,
  className = ''
}) => (
  <span className={`inline-flex items-center gap-2 ${className}`} role="status" aria-live="polite">
    <span
      aria-hidden="true"
      className="w-3.5 h-3.5 rounded-full border-2 border-current border-t-transparent animate-spin shrink-0"
    />
    {label ? <span>{label}</span> : null}
  </span>
);

export const SkeletonBlock: React.FC<{ className?: string }> = ({ className = 'h-4 w-full' }) => (
  <div
    aria-hidden="true"
    className={`rounded-lg bg-slate-200/75 dark:bg-slate-700/50 animate-pulse ${className}`}
  />
);

export const SkeletonMetricGrid: React.FC<{ count?: number; className?: string }> = ({
  count = 4,
  className = ''
}) => (
  <div
    aria-hidden="true"
    className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-${Math.min(count, 4)} gap-4 ${className}`}
  >
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="rounded-2xl border border-[#E1E7E1] dark:border-[#263244] bg-white dark:bg-[#141E2F] p-5 space-y-3 shadow-2xs"
      >
        <div className="flex items-center justify-between">
          <SkeletonBlock className="h-3.5 w-24" />
          <SkeletonBlock className="h-8 w-8 rounded-xl" />
        </div>
        <SkeletonBlock className="h-7 w-20" />
        <SkeletonBlock className="h-3 w-32" />
      </div>
    ))}
  </div>
);

export const SkeletonTableRows: React.FC<{ rows?: number; cols?: number }> = ({
  rows = 4,
  cols = 5
}) => (
  <>
    {Array.from({ length: rows }).map((_, rIdx) => (
      <tr key={rIdx} aria-hidden="true" className="border-b border-slate-100 dark:border-slate-800/70">
        {Array.from({ length: cols }).map((__, cIdx) => (
          <td key={cIdx} className="py-3.5 px-4">
            <SkeletonBlock className={`h-4 ${cIdx === 0 ? 'w-32' : cIdx === cols - 1 ? 'w-16 ml-auto' : 'w-20'}`} />
          </td>
        ))}
      </tr>
    ))}
  </>
);

export const DashboardSkeleton: React.FC<{ title?: string }> = ({ title = 'Loading dashboard...' }) => (
  <div role="status" aria-live="polite" aria-label={title} className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
    <div className="flex items-center justify-between gap-4">
      <div className="space-y-2">
        <SkeletonBlock className="h-6 w-48" />
        <SkeletonBlock className="h-3.5 w-72" />
      </div>
      <SkeletonBlock className="h-9 w-28 rounded-xl" />
    </div>
    <SkeletonMetricGrid count={4} />
    <div className="rounded-2xl border border-[#E1E7E1] dark:border-[#263244] bg-white dark:bg-[#141E2F] p-5 space-y-4">
      <SkeletonBlock className="h-5 w-40" />
      <div className="space-y-3">
        <SkeletonBlock className="h-10 w-full" />
        <SkeletonBlock className="h-10 w-full" />
        <SkeletonBlock className="h-10 w-full" />
      </div>
    </div>
  </div>
);
