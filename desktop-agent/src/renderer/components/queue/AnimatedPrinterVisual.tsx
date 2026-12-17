import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Download, Pause, WifiOff } from 'lucide-react';
import { PrinterVisualStatus } from '../../state/multiPrinterQueueStore';
import { PrintJobItem } from '../../types/agent';

interface AnimatedPrinterVisualProps {
  status: PrinterVisualStatus;
  activeJob?: PrintJobItem;
  recentlyCompletedJob?: {
    job: PrintJobItem;
    completedAt: number;
  };
  waitingCount: number;
}

/**
 * Realistic, lightweight SVG + CSS printer unit placed at the TOP of each
 * printer's vertical queue container. Paper intake pulls upward from the queue
 * and output sheets glide gently out ONLY while a real job is printing.
 */
export const AnimatedPrinterVisual: React.FC<AnimatedPrinterVisualProps> = React.memo(
  ({ status, activeJob, recentlyCompletedJob, waitingCount }) => {
    const isPrinting = status === 'PRINTING' && Boolean(activeJob);
    const isDownloading = status === 'DOWNLOADING' && Boolean(activeJob);
    const isOffline = status === 'OFFLINE' || status === 'ERROR';
    const isPaused = status === 'PAUSED';
    const isUnknown = status === 'UNKNOWN';
    const showCompletedPulse = Boolean(recentlyCompletedJob) && !isOffline;

    const ledColor = isOffline
      ? '#DC2626'
      : isPaused || isUnknown
        ? '#E6A000'
        : isPrinting || isDownloading
          ? '#00B32D'
          : '#00B32D';

    return (
      <div
        className={`relative px-4 pt-3.5 pb-2.5 border-b transition-colors ${
          isOffline
            ? 'bg-[#F7F8F7] dark:bg-slate-900/60 border-[#E1E7E1] dark:border-slate-800'
            : isPrinting
              ? 'bg-gradient-to-b from-[#E8F8EC]/70 via-[#F7F8F7]/60 to-white dark:from-emerald-950/30 dark:via-slate-900/40 dark:to-[#131D33] border-[#BCEAC4] dark:border-emerald-900/60'
              : 'bg-[#F7F8F7]/80 dark:bg-slate-900/40 border-[#E1E7E1] dark:border-slate-800'
        }`}
      >
        <div className="flex items-center justify-between gap-4">
          {/* Printer Hardware Illustration */}
          <div className="relative flex items-center justify-center w-[124px] h-[74px] shrink-0 select-none">
            <svg
              viewBox="0 0 132 82"
              className="w-full h-full overflow-visible"
              aria-hidden="true"
            >
              {/* Top Output Paper Sheet (animates smoothly only while printing) */}
              <g className={isPrinting ? 'etp-paper-feed-out' : ''}>
                <rect
                  x="40"
                  y={isPrinting ? 3 : 9}
                  width="52"
                  height="24"
                  rx="2.5"
                  fill={isOffline ? '#E2E8F0' : '#FFFFFF'}
                  stroke={isPrinting ? '#00B32D' : '#CBD5E1'}
                  strokeWidth="1.25"
                />
                <line
                  x1="48"
                  y1={isPrinting ? 10 : 16}
                  x2="84"
                  y2={isPrinting ? 10 : 16}
                  stroke={isPrinting ? '#00B32D' : '#CBD5E1'}
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
                <line
                  x1="48"
                  y1={isPrinting ? 15 : 21}
                  x2="78"
                  y2={isPrinting ? 15 : 21}
                  stroke={isPrinting ? '#86EFAC' : '#E2E8F0'}
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
                <line
                  x1="48"
                  y1={isPrinting ? 20 : 26}
                  x2="70"
                  y2={isPrinting ? 20 : 26}
                  stroke="#E2E8F0"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
              </g>

              {/* Output Slot Lip */}
              <rect
                x="33"
                y="24"
                width="66"
                height="6"
                rx="2"
                fill={isOffline ? '#94A3B8' : '#1E293B'}
              />

              {/* Main Printer Chassis */}
              <rect
                x="14"
                y="27"
                width="104"
                height="36"
                rx="7"
                fill={isOffline ? '#F1F5F9' : '#FFFFFF'}
                stroke={isPrinting ? '#00B32D' : isPaused ? '#E6A000' : isOffline ? '#CBD5E1' : '#C8D1C8'}
                strokeWidth="1.6"
              />

              {/* Subtle Top Panel Strip */}
              <rect
                x="16"
                y="29"
                width="100"
                height="11"
                rx="5"
                fill={isOffline ? '#E2E8F0' : '#F7F8F7'}
              />

              {/* Brand Accent Stripe */}
              <rect
                x="22"
                y="33"
                width="26"
                height="3.2"
                rx="1.6"
                fill={isOffline ? '#94A3B8' : '#00B32D'}
                opacity={isOffline ? 0.55 : 0.9}
              />

              {/* Status LED */}
              <circle
                cx="104"
                cy="34.5"
                r="3.2"
                fill={ledColor}
                className={isPrinting || isDownloading ? 'animate-pulse' : ''}
              />
              {isPrinting && (
                <circle
                  cx="104"
                  cy="34.5"
                  r="6"
                  fill="#00B32D"
                  opacity="0.18"
                />
              )}

              {/* Active Roller / Processing Bar Inside Chassis */}
              <rect
                x="24"
                y="45"
                width="84"
                height="5"
                rx="2.5"
                fill={isOffline ? '#E2E8F0' : '#E8F8EC'}
              />
              <clipPath id="etp-roller-clip">
                <rect x="24" y="45" width="84" height="5" rx="2.5" />
              </clipPath>
              {isPrinting && (
                <g clipPath="url(#etp-roller-clip)">
                  <rect
                    x="24"
                    y="45"
                    width="34"
                    height="5"
                    rx="2.5"
                    fill="#00B32D"
                    className="etp-roller-scan"
                  />
                </g>
              )}
              {isDownloading && (
                <g clipPath="url(#etp-roller-clip)">
                  <rect
                    x="24"
                    y="45"
                    width="28"
                    height="5"
                    rx="2.5"
                    fill="#0284C7"
                    className="etp-roller-scan"
                  />
                </g>
              )}

              {/* Bottom Paper Intake Chute (receives queued files moving UPWARD) */}
              <rect
                x="32"
                y="57"
                width="68"
                height="7"
                rx="2"
                fill={isOffline ? '#CBD5E1' : '#1E293B'}
              />

              {/* Incoming Sheet Moving Upward Into Intake Chute */}
              {isPrinting && (
                <g className="etp-intake-pull-up">
                  <rect
                    x="43"
                    y="62"
                    width="46"
                    height="15"
                    rx="2"
                    fill="#FFFFFF"
                    stroke="#00B32D"
                    strokeWidth="1.2"
                  />
                  <line
                    x1="50"
                    y1="67"
                    x2="82"
                    y2="67"
                    stroke="#00B32D"
                    strokeWidth="1.3"
                    strokeLinecap="round"
                  />
                  <line
                    x1="50"
                    y1="71.5"
                    x2="74"
                    y2="71.5"
                    stroke="#BCEAC4"
                    strokeWidth="1.3"
                    strokeLinecap="round"
                  />
                </g>
              )}
            </svg>

            {/* Brief Completion Confirmation Pulse */}
            <AnimatePresence>
              {showCompletedPulse && (
                <motion.div
                  key={recentlyCompletedJob!.job.id}
                  initial={{ opacity: 0, scale: 0.85, y: 4 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.9, y: -6 }}
                  transition={{ duration: 0.24, ease: 'easeOut' }}
                  className="absolute -top-1 -right-1 flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#00B32D] text-white text-[10px] font-bold shadow-sm"
                >
                  <CheckCircle2 className="w-3 h-3" />
                  <span>Done</span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Right-side Hardware State Readout */}
          <div className="flex-1 min-w-0 space-y-1.5">
            <div className="flex items-center gap-1.5">
              {isOffline ? (
                <WifiOff className="w-3.5 h-3.5 text-[#DC2626] shrink-0" />
              ) : isPaused ? (
                <Pause className="w-3.5 h-3.5 text-[#B45309] shrink-0" />
              ) : isDownloading ? (
                <Download className="w-3.5 h-3.5 text-[#0284C7] shrink-0 animate-bounce" />
              ) : (
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    isPrinting ? 'bg-[#00B32D] animate-pulse' : isUnknown ? 'bg-[#E6A000]' : 'bg-[#00B32D]'
                  }`}
                />
              )}
              <span className="text-[12px] font-bold text-[#111111] dark:text-white truncate">
                {isOffline
                  ? 'Printer Disconnected'
                  : isPaused
                    ? 'Queue Paused'
                    : isDownloading
                      ? 'Fetching Document'
                      : isPrinting
                        ? 'Printing in Progress'
                        : isUnknown
                          ? 'Spooler State Unverified'
                          : 'Ready for Next File'}
              </span>
            </div>

            <p className="text-[11px] text-[#646B65] dark:text-slate-400 leading-snug">
              {isOffline
                ? waitingCount > 0
                  ? `${waitingCount} queued ${waitingCount === 1 ? 'job' : 'jobs'} held safely until reconnection.`
                  : 'Waiting for Windows printer connection.'
                : isPaused
                  ? waitingCount > 0
                    ? `${waitingCount} ${waitingCount === 1 ? 'file' : 'files'} waiting — resume to continue.`
                    : 'Paused by operator.'
                  : isDownloading
                    ? 'Downloading verified print file before spooling.'
                    : isPrinting
                      ? activeJob?.spoolerJobId
                        ? `Windows Spooler #${activeJob.spoolerJobId} active.`
                        : 'Sending document to Windows Print Spooler.'
                      : isUnknown
                        ? waitingCount > 0
                          ? `${waitingCount} ${waitingCount === 1 ? 'file' : 'files'} queued — driver status not explicitly reported.`
                          : 'Windows driver did not publish an explicit readiness bit.'
                        : waitingCount > 0
                          ? `${waitingCount} ${waitingCount === 1 ? 'file' : 'files'} lined up below.`
                          : 'Idle — incoming files appear below and feed upward.'}
            </p>
          </div>
        </div>
      </div>
    );
  }
);

AnimatedPrinterVisual.displayName = 'AnimatedPrinterVisual';
