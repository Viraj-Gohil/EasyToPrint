import React from 'react';
import { AgentConfig, AgentConnectionStatus } from '../types/agent';
import { AgentStatusBadge } from './StatusBadge';
import { Printer, RefreshCw, Settings, Minus, Sun, Moon, Store, Laptop } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import packageMetadata from '../../../package.json';

interface HeaderProps {
  status: AgentConnectionStatus;
  lastHeartbeat: string | null;
  config: AgentConfig;
  isPolling: boolean;
  onPollNow: () => void;
  onOpenSettings: () => void;
  onMinimizeToTray: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  status,
  lastHeartbeat,
  config,
  isPolling,
  onPollNow,
  onOpenSettings,
  onMinimizeToTray
}) => {
  const { theme, resolvedTheme, setTheme } = useTheme();

  return (
    <header className="agent-topbar px-6 py-3 flex items-center justify-between border-b border-[var(--border-default)] bg-[var(--bg-topbar)] transition-colors">
      {/* Brand & Terminal Meta */}
      <div className="flex items-center gap-3 min-w-0">
        <img
          src="./assets/icon.png"
          alt="EasyToPrint Agent"
          className="w-9 h-9 rounded-xl object-contain shrink-0 shadow-xs"
        />

        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[14px] font-extrabold text-[var(--text-primary)] tracking-tight">
              Easy<span className="text-[#00B32D]">To</span>Print <span className="font-semibold text-[#00B32D]">Agent</span>
            </span>
            <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded-md bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-default)]">
              v{packageMetadata.version}
            </span>
          </div>

          <div className="flex items-center gap-2 text-[11.5px] text-[var(--text-secondary)] mt-0.5 min-w-0">
            <span
              className="inline-flex items-center gap-1 font-medium text-[var(--text-primary)] truncate max-w-[200px]"
              title={config.shopDetails?.shopName || config.shopSlug || config.shopId || 'Unlinked Shop'}
            >
              <Store className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
              <span className="truncate">{config.shopDetails?.shopName || config.shopSlug || config.shopId || 'Unlinked Shop'}</span>
            </span>
            <span className="text-[var(--border-strong)]">•</span>
            <span className="inline-flex items-center gap-1 font-mono text-[var(--text-secondary)] truncate">
              <Laptop className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
              <span className="truncate">{config.deviceName || 'Desktop PC'}</span>
            </span>
            {lastHeartbeat && (
              <>
                <span className="hidden sm:inline text-[var(--border-strong)]">•</span>
                <span
                  className="hidden sm:inline text-[11px] text-[var(--text-muted)]"
                  title={`Last successful heartbeat: ${new Date(lastHeartbeat).toLocaleString()}`}
                >
                  Heartbeat {new Date(lastHeartbeat).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Status & Global Controls */}
      <div className="flex items-center gap-2.5 shrink-0">
        <AgentStatusBadge status={status} />

        {/* Manual Poll Button */}
        <button
          type="button"
          onClick={onPollNow}
          disabled={isPolling}
          className="secondary-button !min-h-[32px] !py-1 !px-2.5 text-xs font-semibold"
          title="Force poll cloud queue immediately"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[#00B32D] ${isPolling ? 'animate-spin' : ''}`} />
          <span className="hidden md:inline font-medium text-[var(--text-primary)]">
            {isPolling ? 'Checking...' : 'Check Jobs'}
          </span>
        </button>

        {/* Theme Selector */}
        <div
          role="group"
          aria-label="Appearance Mode"
          className="flex items-center p-0.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]"
        >
          <button
            type="button"
            onClick={() => setTheme('light')}
            className={`p-1 rounded-md transition-colors ${
              theme === 'light'
                ? 'bg-[var(--bg-card)] text-amber-500 shadow-xs'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
            title="Light Theme"
            aria-pressed={theme === 'light'}
            aria-label="Light Theme"
          >
            <Sun className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setTheme('dark')}
            className={`p-1 rounded-md transition-colors ${
              theme === 'dark'
                ? 'bg-[var(--bg-card)] text-[#00CC36] shadow-xs'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
            title="Dark Theme"
            aria-pressed={theme === 'dark'}
            aria-label="Dark Theme"
          >
            <Moon className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setTheme('system')}
            className={`p-1 rounded-md transition-colors ${
              theme === 'system'
                ? 'bg-[var(--bg-card)] text-[#00B32D] shadow-xs'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
            title={`System Theme (${resolvedTheme === 'dark' ? 'Dark OS' : 'Light OS'})`}
            aria-pressed={theme === 'system'}
            aria-label="System Theme"
          >
            <Laptop className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Settings Button */}
        <button
          type="button"
          onClick={onOpenSettings}
          className="p-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
          title="Agent Setup & Connection"
          aria-label="Agent Setup & Connection"
        >
          <Settings className="w-4 h-4" />
        </button>

        {/* Minimize to Tray */}
        <button
          type="button"
          onClick={onMinimizeToTray}
          className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
          title="Minimize to System Tray"
          aria-label="Minimize to System Tray"
        >
          <Minus className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};
