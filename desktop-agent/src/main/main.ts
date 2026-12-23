import { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, nativeTheme, Notification, shell, dialog, clipboard, protocol, powerMonitor } from 'electron';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import {
  loadBundledEnv,
  resolvePackagedAsset,
  writeCrashErrorLog,
  getErrorLogPath
} from './storage/AppPaths.js';

// Load bundled .env from process.resourcesPath (when packaged) or project root (in dev)
// with safe fallbacks so missing .env variables never crash the installed Windows .exe.
loadBundledEnv();

import { agentService } from './agent/PrintAgentService.js';
import { localVault } from './storage/LocalDataVault.js';
import { outboxManager } from './storage/OutboxManager.js';
import { printerManager } from './printer/WindowsPrinterManager.js';
import { logger } from './logger/AgentLogger.js';
import { systemHealthManager } from './health/SystemHealthManager.js';
import { ConnectivityService, ConnectivityReason } from './network/ConnectivityService.js';
import { AutoUpdateService } from './updater/AutoUpdateService.js';
import { AgentConfig, AgentConnectionStatus } from '../renderer/types/agent.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const APP_PROTOCOL_SCHEME = 'app';
const APP_PROTOCOL_HOST = 'easytoprint-agent';
const APP_PROTOCOL_ORIGIN = `${APP_PROTOCOL_SCHEME}://${APP_PROTOCOL_HOST}`;

// P0-08: Register privileged local custom scheme so Vite ES modules execute cleanly
// with webSecurity: true and sandbox: true (without allow-file-access-from-files).
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_PROTOCOL_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true
    }
  }
]);

const electronApp = app as typeof app & { isQuitting?: boolean };
electronApp.isQuitting = false;

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let connectivityService: ConnectivityService | null = null;
let autoUpdateService: AutoUpdateService | null = null;
let unsubscribeConnectivity: (() => void) | null = null;
let isQuitting = false;
let hasShutdownServices = false;
let shutdownPromise: Promise<void> | null = null;
let hasCompletedGracefulShutdown = false;
let lastNotifiedStatus: AgentConnectionStatus | null = null;
const notifiedJobIds = new Set<string>();
let hasShownFatalDialog = false;

function resolveRendererDistDir(): string | null {
  const candidates = app.isPackaged
    ? [
        path.resolve(__dirname, '../renderer'),
        path.join(app.getAppPath(), 'dist', 'renderer'),
        path.join(process.resourcesPath, 'app.asar', 'dist', 'renderer')
      ]
    : [
        path.resolve(__dirname, '../renderer'),
        path.resolve(__dirname, '../../dist/renderer')
      ];
  return candidates.find((dir) => fs.existsSync(path.join(dir, 'index.html'))) || null;
}

function getStaticMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const map: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf'
  };
  return map[ext] || 'application/octet-stream';
}

function registerAppProtocolHandler(): void {
  protocol.handle(APP_PROTOCOL_SCHEME, async (request) => {
    try {
      const parsed = new URL(request.url);
      if (parsed.hostname !== APP_PROTOCOL_HOST) {
        return new Response('Forbidden', { status: 403 });
      }
      const rendererRoot = resolveRendererDistDir();
      if (!rendererRoot) {
        return new Response('Renderer bundle missing', { status: 500 });
      }

      let relPath = decodeURIComponent(parsed.pathname || '/');
      if (relPath === '/' || relPath === '') {
        relPath = '/index.html';
      }
      const normalizedRel = relPath.replace(/^\/+/, '');
      const candidatePath = path.resolve(rendererRoot, normalizedRel);
      const resolvedRoot = path.resolve(rendererRoot);

      // Strict path-traversal boundary check
      if (candidatePath !== resolvedRoot && !candidatePath.startsWith(resolvedRoot + path.sep)) {
        return new Response('Forbidden', { status: 403 });
      }

      let fileToServe = candidatePath;
      if (!fs.existsSync(fileToServe) || !fs.statSync(fileToServe).isFile()) {
        // SPA fallback to index.html for client-side routes without file extension
        if (!path.extname(normalizedRel)) {
          fileToServe = path.join(resolvedRoot, 'index.html');
        } else {
          return new Response('Not Found', { status: 404 });
        }
      }

      const data = await fs.promises.readFile(fileToServe);
      return new Response(data, {
        status: 200,
        headers: {
          'Content-Type': getStaticMimeType(fileToServe),
          'X-Content-Type-Options': 'nosniff'
        }
      });
    } catch (err: any) {
      logger.error('AGENT', `[PROTOCOL] Failed to serve app:// asset: ${err?.message || err}`);
      return new Response('Internal Server Error', { status: 500 });
    }
  });
}

/**
 * Validates that IPC invocations originate strictly from the authorized EasyToPrint main window
 * loaded from the local app:// bundle origin (or trusted Vite dev server when unpackaged).
 */
function assertTrustedIpcSender(event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent): void {
  if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) {
    throw new Error('Unauthorized IPC sender.');
  }
  const frameUrl = event.senderFrame?.url || '';
  if (!frameUrl) {
    throw new Error('Unauthorized IPC frame origin.');
  }
  const isAppBundle = frameUrl.startsWith(`${APP_PROTOCOL_ORIGIN}/`) || frameUrl === APP_PROTOCOL_ORIGIN;
  const devServerUrl = process.env.VITE_DEV_SERVER_URL || '';
  const isTrustedDev = !app.isPackaged && Boolean(devServerUrl) && frameUrl.startsWith(devServerUrl);
  if (!isAppBundle && !isTrustedDev) {
    throw new Error('Unauthorized IPC frame origin.');
  }
}

async function gracefulShutdownAndQuit(): Promise<void> {
  electronApp.isQuitting = true;
  isQuitting = true;
  if (shutdownPromise) {
    return shutdownPromise;
  }
  shutdownPromise = (async () => {
    try {
      await Promise.race([
        agentService.prepareForAppShutdown(),
        new Promise<void>((resolve) => setTimeout(resolve, 1800))
      ]);
    } catch {}
    shutdownBackgroundServices();
    hasCompletedGracefulShutdown = true;
  })();
  return shutdownPromise;
}

function shutdownBackgroundServices(): void {
  electronApp.isQuitting = true;
  isQuitting = true;
  if (hasShutdownServices) return;
  hasShutdownServices = true;

  try {
    unsubscribeConnectivity?.();
    unsubscribeConnectivity = null;
  } catch {}
  try {
    connectivityService?.stop();
    connectivityService = null;
  } catch {}
  try {
    autoUpdateService?.stop();
    autoUpdateService = null;
  } catch {}
  try {
    agentService.stop();
  } catch {}
  try {
    outboxManager.stopWorker();
  } catch {}
  try {
    if (tray && !tray.isDestroyed()) {
      tray.destroy();
    }
    tray = null;
  } catch {}
}

// Global crash & unhandled rejection handlers: log to userData/error.log and show readable Windows dialog
process.on('uncaughtException', (error: Error) => {
  const logFile = writeCrashErrorLog('uncaughtException', error);
  try {
    logger.error('AGENT', `Uncaught Exception: ${error?.message || String(error)}`, {
      stack: error?.stack,
      errorLogPath: logFile
    });
  } catch {}

  if (!hasShownFatalDialog && app.isReady()) {
    hasShownFatalDialog = true;
    try {
      dialog.showErrorBox(
        'EasyToPrint Error',
        `An unexpected error occurred in EasyToPrint:\n\n${error?.message || String(error)}\n\nDetails have been written to:\n${logFile || getErrorLogPath()}`
      );
    } catch {}
  }
});

process.on('unhandledRejection', (reason: unknown) => {
  const logFile = writeCrashErrorLog('unhandledRejection', reason);
  const message = reason instanceof Error ? reason.message : String(reason);
  try {
    logger.error('AGENT', `Unhandled Promise Rejection: ${message}`, {
      errorLogPath: logFile
    });
  } catch {}
});

// Configure Windows desktop application identity
try {
  app.setName('EasyToPrint');
  if (process.platform === 'win32') {
    app.setAppUserModelId('app.easytoprint.agent');
  }
} catch {}

function resolveAssetPath(...relativeCandidates: string[]): string | undefined {
  return resolvePackagedAsset(...relativeCandidates);
}

function getAppWindowIcon(): Electron.NativeImage | string | undefined {
  const iconFile = process.platform === 'win32'
    ? resolveAssetPath('build/icon.ico', 'public/assets/icon.ico', 'dist/renderer/assets/icon.ico', 'build/icon.png')
    : resolveAssetPath('build/icon.png', 'public/assets/icon.png', 'dist/renderer/assets/icon.png');
  return iconFile;
}

function getTrayNativeImage(): Electron.NativeImage {
  const trayFile = process.platform === 'win32'
    ? resolveAssetPath('build/tray-icon.ico', 'build/tray-icon.png', 'public/assets/tray-icon.png', 'build/icon.ico')
    : resolveAssetPath('build/tray-icon.png', 'public/assets/tray-icon.png', 'build/icon.png');
  if (trayFile) {
    const img = nativeImage.createFromPath(trayFile);
    if (!img.isEmpty()) {
      return process.platform === 'win32' ? img : img.resize({ width: 16, height: 16 });
    }
  }
  return nativeImage.createEmpty();
}

function showAgentNotification(title: string, body: string) {
  try {
    if (Notification && Notification.isSupported()) {
      const notification = new Notification({
        title,
        body,
        icon: getAppWindowIcon(),
        silent: true
      });
      notification.show();
    }
  } catch {}
}

// 1. Single Instance Lock — prevent multiple instances of Print Agent from running simultaneously
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      registerAppProtocolHandler();
      localVault.reloadConfig();
      const initialThemePref = localVault.getConfig().themePreference;
      nativeTheme.themeSource =
        initialThemePref === 'light' || initialThemePref === 'dark' || initialThemePref === 'system'
          ? initialThemePref
          : 'system';
      createMainWindow();
      createSystemTray();

      // Configure Windows startup auto-launch safely when packaged
      try {
        const shouldOpenAtLogin = localVault.getConfig().autoStartOnBoot ?? true;
        if (process.platform === 'win32' && app.isPackaged) {
          app.setLoginItemSettings({
            openAtLogin: shouldOpenAtLogin,
            path: process.execPath
          });
        } else {
          app.setLoginItemSettings({ openAtLogin: shouldOpenAtLogin });
        }
      } catch (loginErr: any) {
        logger.warn('AGENT', `Could not set Windows login item settings: ${loginErr?.message || loginErr}`);
      }

      // Wire up logger broadcast to renderer
      logger.setBroadcastListener((entry) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('event:log-added', entry);
        }
      });

      // Wire up agent service listeners
      agentService.setMainWindow(mainWindow);
      agentService.setOnStatusChangeListener((status) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('event:status-changed', status);
        }
        updateTrayMenu();

        if (status !== lastNotifiedStatus) {
          if (status === 'ONLINE' || status === 'CONNECTED') {
            showAgentNotification('EasyToPrint Agent – Connected', 'Your counter PC is online and ready to process print jobs.');
          } else if (lastNotifiedStatus === 'ONLINE' && (status === 'ERROR' || status === 'OFFLINE' || status === 'DISCONNECTED')) {
            showAgentNotification('EasyToPrint Agent – Disconnected', 'Connection to EasyToPrint Cloud was interrupted. Reconnecting in background...');
          }
          lastNotifiedStatus = status;
        }
      });

      agentService.setOnJobUpdateListener((job) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('event:job-updated', job);
        }
        if (job.printStatus === 'COMPLETED' && !notifiedJobIds.has(`${job.id}:COMPLETED`)) {
          notifiedJobIds.add(`${job.id}:COMPLETED`);
          showAgentNotification(
            'EasyToPrint Agent – Print Job Completed',
            `Order ${job.id} (${job.files?.[0]?.fileName || 'Document'}) printed on ${job.printerName || 'default printer'}.`
          );
        } else if (
          (job.printStatus === 'FAILED' || job.printStatus === 'MANUAL_ATTENTION' || job.printStatus === 'REQUIRES_ATTENTION') &&
          !notifiedJobIds.has(`${job.id}:ERROR`)
        ) {
          notifiedJobIds.add(`${job.id}:ERROR`);
          showAgentNotification(
            'EasyToPrint Agent – Printer Attention Required',
            job.errorMessage || `Order ${job.id} requires operator review.`
          );
        }
      });

      agentService.setOnQueueStateChangeListener((queues) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('event:queue-state-changed', queues);
        }
      });

      // Initialize main-process internet connectivity verification & startup orchestrator.
      // IMPORTANT: agentService.start() only executes inside onPrepareWorkspace AFTER internet & backend succeed.
      connectivityService = new ConnectivityService({
        getBackendBaseUrl: () => localVault.getConfig().serverUrl,
        onPrepareWorkspace: async ({ isInitialStartup, reportProgress }) => {
          if (isInitialStartup) {
            await agentService.start(reportProgress);
          } else {
            await agentService.resumeAfterReconnect(reportProgress);
          }
        },
        onRuntimeOffline: () => {
          agentService.pauseForOffline();
          updateTrayMenu();
        },
        onLog: (level, message, details) => {
          if (level === 'ERROR') logger.error('NETWORK', message, details);
          else if (level === 'WARN') logger.warn('NETWORK', message, details);
          else logger.info('NETWORK', message, details);
        }
      });

      agentService.setOnNetworkFailureListener(() => {
        connectivityService?.notifyApiNetworkError();
      });

      unsubscribeConnectivity = connectivityService.subscribe((snapshot) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('event:connectivity-changed', snapshot);
        }
        updateTrayMenu();
      });

      // P1-13: Initialize real signed AutoUpdateService with active-job deferral
      const configuredBaseUrl = (localVault.getConfig().serverUrl || 'https://api.easytoprint.app').replace(/\/+$/, '');
      const defaultFeedUrl = /^https:\/\//i.test(configuredBaseUrl)
        ? `${configuredBaseUrl}/api/agent/releases/latest`
        : 'https://api.easytoprint.app/api/agent/releases/latest';
      autoUpdateService = new AutoUpdateService({
        currentVersion: app.getVersion() || '1.4.2',
        feedUrl: process.env.EASYTOPRINT_UPDATE_URL || defaultFeedUrl,
        publicKeyPem: process.env.EASYTOPRINT_UPDATE_PUBLIC_KEY || '',
        hasActivePrintJobs: () => agentService.hasActivePrintJobs(),
        onStateChanged: (snapshot) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('event:updater-changed', snapshot);
          }
        }
      });

      // Handle Windows sleep/hibernate & wake gracefully so print polling & connectivity recover immediately
      try {
        powerMonitor.on('suspend', () => {
          logger.info('AGENT', 'Windows system suspending; pausing background cloud sync cleanly.');
          agentService.pauseForOffline();
          updateTrayMenu();
        });
        powerMonitor.on('resume', () => {
          logger.info('AGENT', 'Windows system resumed from sleep; revalidating backend connectivity...');
          void connectivityService?.verifyConnectivity('network_event');
        });
      } catch (pmErr: any) {
        logger.warn('AGENT', `Power monitor registration notice: ${pmErr?.message || pmErr}`);
      }

      // Start mandatory startup connectivity verification immediately (non-blocking)
      void connectivityService.startStartupSequence();
    } catch (startupError: any) {
      const logFile = writeCrashErrorLog('startupException', startupError);
      dialog.showErrorBox(
        'EasyToPrint Startup Error',
        `EasyToPrint encountered an error during startup:\n\n${startupError?.message || String(startupError)}\n\nError log saved to:\n${logFile}`
      );
    }
  });
}

function resolvePreloadPath(): string {
  const candidates = app.isPackaged
    ? [
        path.join(__dirname, 'preload.cjs'),
        path.join(app.getAppPath(), 'dist', 'main', 'preload.cjs'),
        path.join(process.resourcesPath, 'app.asar', 'dist', 'main', 'preload.cjs')
      ]
    : [
        path.join(__dirname, 'preload.cjs'),
        path.resolve(__dirname, '../../dist/main/preload.cjs')
      ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return path.join(__dirname, 'preload.cjs');
}

function createMainWindow() {
  const windowIcon = getAppWindowIcon();
  mainWindow = new BrowserWindow({
    width: 1080,
    height: 740,
    minWidth: 860,
    minHeight: 600,
    title: 'EasyToPrint',
    icon: windowIcon,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0B1120' : '#F7F8F7',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: resolvePreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      devTools: !app.isPackaged
    }
  });

  // Prevent opening secondary windows or navigating away to untrusted origins
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    const devServerUrl = process.env.VITE_DEV_SERVER_URL || '';
    const isAllowedLocal =
      targetUrl.startsWith(`${APP_PROTOCOL_ORIGIN}/`) ||
      targetUrl === APP_PROTOCOL_ORIGIN ||
      (!app.isPackaged && Boolean(devServerUrl) && targetUrl.startsWith(devServerUrl));
    if (!isAllowedLocal) {
      event.preventDefault();
    }
  });

  // Diagnostics: Wire renderer console and loading events to agent logger
  mainWindow.webContents.on('console-message', (_event, level, message, lineNumber, sourceId) => {
    if (level >= 2) {
      logger.warn('AGENT', `[RENDERER-CONSOLE] [Level ${level}] ${message} (${sourceId}:${lineNumber})`);
    }
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    logger.error('AGENT', `[WINDOW] Failed to load renderer: ${errorDescription} (${errorCode}) at ${validatedURL}`);
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    const errMsg = `Renderer process gone: reason=${details.reason}, exitCode=${details.exitCode}`;
    logger.error('AGENT', `[RENDERER-CRASH] ${errMsg}`);
    writeCrashErrorLog('render-process-gone', new Error(errMsg));
  });

  // P0-08: Disable DevTools shortcuts in packaged production builds; allow only in unpackaged dev builds
  mainWindow.webContents.on('before-input-event', (event, input) => {
    const isDevToolsShortcut =
      (input.key === 'F12' && input.type === 'keyDown') ||
      (input.control && input.shift && ['i', 'j', 'c'].includes(input.key.toLowerCase()) && input.type === 'keyDown');
    if (isDevToolsShortcut) {
      event.preventDefault();
      if (!app.isPackaged) {
        mainWindow?.webContents.toggleDevTools();
      }
    }
  });

  if (app.isPackaged) {
    mainWindow.webContents.on('devtools-opened', () => {
      mainWindow?.webContents.closeDevTools();
    });
  }

  const loadLocalBundle = () => {
    const rendererRoot = resolveRendererDistDir();
    if (rendererRoot) {
      mainWindow?.loadURL(`${APP_PROTOCOL_ORIGIN}/index.html`).catch((err) => {
        logger.error('AGENT', `[WINDOW] Failed to load renderer bundle (${APP_PROTOCOL_ORIGIN}/index.html): ${err.message}`);
      });
    } else {
      const msg = 'No built renderer bundle found in dist/renderer.';
      logger.error('AGENT', `[WINDOW] ${msg}`);
      writeCrashErrorLog('missingRendererBundle', new Error(msg));
    }
  };

  const isDev = !app.isPackaged && process.env.NODE_ENV === 'development';
  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL).catch((err) => {
      logger.warn('AGENT', `[WINDOW] Could not connect to dev server (${process.env.VITE_DEV_SERVER_URL}): ${err.message}. Loading local bundle...`);
      loadLocalBundle();
    });
  } else {
    loadLocalBundle();
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
    mainWindow?.focus();
  });

  mainWindow.on('close', (event) => {
    if (!hasCompletedGracefulShutdown) {
      event.preventDefault();
      void gracefulShutdownAndQuit().finally(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.removeAllListeners('close');
          mainWindow.close();
        }
        app.quit();
      });
      return;
    }

    shutdownBackgroundServices();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.removeAllListeners('close');
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createSystemTray() {
  const icon = getTrayNativeImage();
  tray = new Tray(icon);
  tray.setToolTip('EasyToPrint Agent – Connected');
  updateTrayMenu();

  tray.on('double-click', () => {
    mainWindow?.show();
    mainWindow?.focus();
  });
}

function updateTrayMenu() {
  if (!tray) return;

  const status = agentService.getStatus().status;
  const config = localVault.getConfig();
  const printers = printerManager.getCachedPrinters();
  const hasOfflineRegisteredPrinter = printers.some(
    (p) => (config.registeredPrinterNames || []).includes(p.name) && !p.isOnline
  );

  const tooltipStatus =
    status === 'ONLINE' || status === 'CONNECTED'
      ? hasOfflineRegisteredPrinter
        ? 'EasyToPrint Agent – Printer Offline'
        : 'EasyToPrint Agent – Connected'
      : status === 'CONNECTING'
      ? 'EasyToPrint Agent – Connecting...'
      : status === 'RESTRICTED'
      ? 'EasyToPrint Agent – Account Restricted'
      : 'EasyToPrint Agent – Offline';

  tray.setToolTip(tooltipStatus);

  const contextMenu = Menu.buildFromTemplate([
    { label: `EasyToPrint: ${config.shopDetails?.shopName || config.shopSlug || 'Counter'}`, enabled: false },
    { label: tooltipStatus, enabled: false },
    { type: 'separator' },
    {
      label: 'Open EasyToPrint',
      click: () => {
        if (!mainWindow || mainWindow.isDestroyed()) {
          createMainWindow();
          return;
        }
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
    },
    {
      label: 'Check for Jobs Now',
      enabled: connectivityService ? connectivityService.isOnline() : true,
      click: async () => {
        if (connectivityService && !connectivityService.isOnline()) return;
        await agentService.pollPendingJobs();
      }
    },
    {
      label: 'Rescan Printers',
      click: async () => {
        await agentService.rescanPrinters(true);
      }
    },
    { type: 'separator' },
    {
      label: 'Quit EasyToPrint',
      click: () => {
        electronApp.isQuitting = true;
        isQuitting = true;
        shutdownBackgroundServices();
        app.quit();
      }
    }
  ]);

  tray.setContextMenu(contextMenu);
}

// ============================================================================
// IPC MAIN HANDLERS
// ============================================================================

ipcMain.handle('connectivity:get-state', (event) => {
  assertTrustedIpcSender(event);
  if (connectivityService) {
    return connectivityService.getSnapshot();
  }
  return {
    phase: 'INITIALIZING',
    isOnline: false,
    internetVerified: false,
    backendVerified: false,
    isChecking: true,
    hasCompletedStartup: false,
    progress: 12,
    statusMessage: 'Initializing EasyToPrint...',
    errorCode: null,
    errorMessage: null,
    lastCheckedAt: null,
    lastVerifiedAt: null,
    retryCount: 0,
    runtimeDisconnected: false
  };
});

ipcMain.handle('connectivity:check', async (event, options?: unknown) => {
  assertTrustedIpcSender(event);
  if (!connectivityService) {
    return {
      phase: 'OFFLINE_BLOCKING_SCREEN',
      isOnline: false,
      internetVerified: false,
      backendVerified: false,
      isChecking: false,
      hasCompletedStartup: false,
      progress: 0,
      statusMessage: 'No internet connection',
      errorCode: 'OFFLINE',
      errorMessage: 'Connectivity service is not ready.',
      lastCheckedAt: new Date().toISOString(),
      lastVerifiedAt: null,
      retryCount: 1,
      runtimeDisconnected: false
    };
  }
  const allowedReasons = new Set<ConnectivityReason>(['startup', 'manual_retry', 'network_event', 'runtime_probe']);
  const rawReason =
    options && typeof options === 'object' && 'reason' in options
      ? (options as { reason?: unknown }).reason
      : 'manual_retry';
  const reason: ConnectivityReason =
    typeof rawReason === 'string' && allowedReasons.has(rawReason as ConnectivityReason)
      ? (rawReason as ConnectivityReason)
      : 'manual_retry';
  return connectivityService.verifyConnectivity(reason);
});

ipcMain.handle('connectivity:report-network-hint', async (event, onlineHint: unknown) => {
  assertTrustedIpcSender(event);
  if (typeof onlineHint !== 'boolean' || !connectivityService) return;
  await connectivityService.handleNetworkSignal(onlineHint);
});

ipcMain.handle('system:get-hostname', (event) => {
  assertTrustedIpcSender(event);
  return os.hostname();
});

ipcMain.handle('agent:get-config', (event) => {
  assertTrustedIpcSender(event);
  return localVault.getPublicConfig();
});

ipcMain.handle('agent:save-config', (event, partial: unknown) => {
  assertTrustedIpcSender(event);
  if (!partial || typeof partial !== 'object' || Array.isArray(partial) || 'authToken' in partial) {
    return { success: false, error: 'Invalid settings payload.' };
  }
  const settings = partial as Record<string, unknown>;
  const allowedKeys = new Set([
    'deviceName',
    'pollIntervalMs',
    'autoStartOnBoot',
    'selectedPrinterName',
    'disabledPrinterNames',
    'allowColorFallback',
    'spoolerTimeoutMs',
    'themePreference'
  ]);
  if (Object.keys(settings).some((key) => !allowedKeys.has(key))) {
    return { success: false, error: 'Unsupported agent setting.' };
  }
  if (
    (settings.themePreference !== undefined &&
      settings.themePreference !== 'light' &&
      settings.themePreference !== 'dark' &&
      settings.themePreference !== 'system') ||
    (settings.deviceName !== undefined && (typeof settings.deviceName !== 'string' || settings.deviceName.length > 100)) ||
    (settings.pollIntervalMs !== undefined &&
      (typeof settings.pollIntervalMs !== 'number' ||
        !Number.isInteger(settings.pollIntervalMs) ||
        settings.pollIntervalMs < 3000 ||
        settings.pollIntervalMs > 10000)) ||
    (settings.autoStartOnBoot !== undefined && typeof settings.autoStartOnBoot !== 'boolean') ||
    (settings.disabledPrinterNames !== undefined &&
      (!Array.isArray(settings.disabledPrinterNames) ||
        settings.disabledPrinterNames.length > 256 ||
        settings.disabledPrinterNames.some((name) => typeof name !== 'string' || name.length > 256))) ||
    (settings.allowColorFallback !== undefined && typeof settings.allowColorFallback !== 'boolean') ||
    (settings.spoolerTimeoutMs !== undefined &&
      (typeof settings.spoolerTimeoutMs !== 'number' ||
        !Number.isInteger(settings.spoolerTimeoutMs) ||
        settings.spoolerTimeoutMs < 5000 ||
        settings.spoolerTimeoutMs > 120000)) ||
    (settings.selectedPrinterName !== undefined &&
      (typeof settings.selectedPrinterName !== 'string' ||
        (settings.selectedPrinterName !== '' &&
          !printerManager.getCachedPrinters().some((printer) => printer.name === settings.selectedPrinterName))))
  ) {
    return { success: false, error: 'Invalid queue or printer settings.' };
  }
  const result = agentService.updateConfig(partial as Partial<AgentConfig>);
  if (result.success && settings.autoStartOnBoot !== undefined) {
    app.setLoginItemSettings({ openAtLogin: settings.autoStartOnBoot as boolean });
  }
  if (result.success && settings.themePreference !== undefined) {
    nativeTheme.themeSource = settings.themePreference as 'light' | 'dark' | 'system';
  }
  return result;
});

ipcMain.handle('agent:pair-device', async (event, pairingData: unknown) => {
  assertTrustedIpcSender(event);
  if (!pairingData || typeof pairingData !== 'object' || Array.isArray(pairingData)) {
    return { success: false, error: 'Enter the backend URL, shop ID, token, and device name.' };
  }
  const data = pairingData as Record<string, unknown>;
  if (
    typeof data.serverUrl !== 'string' ||
    typeof data.shopId !== 'string' ||
    typeof data.authToken !== 'string' ||
    typeof data.deviceName !== 'string' ||
    !data.serverUrl.trim() ||
    data.serverUrl.length > 2048 ||
    !data.shopId.trim() ||
    data.shopId.length > 200 ||
    !data.authToken ||
    data.authToken.length > 4096 ||
    !data.deviceName.trim() ||
    data.deviceName.length > 100
  ) return { success: false, error: 'Enter the backend URL, shop ID, token, and device name.' };
  return agentService.pairDevice({
    serverUrl: data.serverUrl,
    shopId: data.shopId,
    authToken: data.authToken,
    deviceName: data.deviceName
  });
});

ipcMain.handle('agent:disconnect-device', async (event) => {
  assertTrustedIpcSender(event);
  const result = await agentService.disconnectDevice();
  if (result.success) {
    app.setLoginItemSettings({ openAtLogin: false });
  }
  return result;
});

ipcMain.handle('agent:get-status', (event) => {
  assertTrustedIpcSender(event);
  return agentService.getStatus();
});

ipcMain.handle('agent:get-shop-info', async (event) => {
  assertTrustedIpcSender(event);
  return agentService.getShopInfo();
});

ipcMain.handle('agent:get-entitlements', (event) => {
  assertTrustedIpcSender(event);
  return agentService.getEntitlements();
});

ipcMain.handle('agent:test-connection', async (event) => {
  assertTrustedIpcSender(event);
  return agentService.testConnection();
});

ipcMain.handle('agent:reset-config', (event) => {
  assertTrustedIpcSender(event);
  const result = agentService.resetConfig();
  if (result.success) app.setLoginItemSettings({ openAtLogin: false });
  return result;
});

ipcMain.handle('agent:get-metrics', (event) => {
  assertTrustedIpcSender(event);
  return localVault.getMetrics();
});

ipcMain.handle('printer:get-list', (event) => {
  assertTrustedIpcSender(event);
  return printerManager.getCachedPrinters();
});

ipcMain.handle('printer:is-scanning', (event) => {
  assertTrustedIpcSender(event);
  return agentService.getIsScanningPrinters();
});

ipcMain.handle('printer:rescan', async (event) => {
  assertTrustedIpcSender(event);
  const printers = await agentService.rescanPrinters();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('event:printers-updated', printers);
  }
  return printers;
});

ipcMain.handle('printer:set-registered', async (event, printerName: unknown, registered: unknown) => {
  assertTrustedIpcSender(event);
  if (typeof printerName !== 'string' || !printerName.trim() || typeof registered !== 'boolean') {
    return { success: false, error: 'Select a valid printer registration action.' };
  }
  return agentService.setPrinterRegistered(printerName, registered);
});

ipcMain.handle('printer:set-enabled', async (event, printerName: unknown, enabled: unknown) => {
  assertTrustedIpcSender(event);
  if (typeof printerName !== 'string' || !printerName.trim() || typeof enabled !== 'boolean') {
    return { success: false, error: 'Select a valid printer enablement action.' };
  }
  return agentService.setPrinterEnabled(printerName, enabled);
});

ipcMain.handle('printer:test-print', async (event, printerName: unknown) => {
  assertTrustedIpcSender(event);
  if (typeof printerName !== 'string' || !printerName.trim()) {
    return { success: false, printerName: '', message: 'Select a valid installed printer.' };
  }
  return agentService.testPrint(printerName);
});

ipcMain.handle('printer:get-configs', (event) => {
  assertTrustedIpcSender(event);
  return localVault.getAllPrinterConfigs();
});

ipcMain.handle('printer:save-owner-config', async (event, printerName: unknown, config: unknown) => {
  assertTrustedIpcSender(event);
  if (typeof printerName !== 'string' || !printerName.trim() || printerName.length > 256 || typeof config !== 'object' || !config || Array.isArray(config)) {
    return { success: false, error: 'Valid printer name and configuration object required.' };
  }
  return agentService.savePrinterOwnerConfig(printerName, config as any);
});

ipcMain.handle('printer:reset-config', async (event, printerName: unknown) => {
  assertTrustedIpcSender(event);
  if (typeof printerName !== 'string' || !printerName.trim()) {
    return { success: false, error: 'Valid printer name required.' };
  }
  return agentService.resetPrinterConfig(printerName);
});

ipcMain.handle('printer:get-detection-details', (event, printerName: unknown) => {
  assertTrustedIpcSender(event);
  if (typeof printerName !== 'string' || !printerName.trim()) {
    return { success: false, error: 'Valid printer name required.' };
  }
  const cfg = localVault.getPrinterConfig(printerName);
  return { success: Boolean(cfg), hardware: cfg?.hardware };
});

ipcMain.handle('printer:get-driver-status', async (event) => {
  assertTrustedIpcSender(event);
  return printerManager.checkDriverStatus();
});

ipcMain.handle('jobs:get-list', (event) => {
  assertTrustedIpcSender(event);
  return localVault.getAllJobs();
});

ipcMain.handle('queue:get-printer-queues', (event) => {
  assertTrustedIpcSender(event);
  return agentService.getPrinterQueues();
});

ipcMain.handle('queue:pause-printer', (event, printerName: unknown) => {
  assertTrustedIpcSender(event);
  if (typeof printerName !== 'string' || !printerName.trim()) {
    return { success: false, error: 'Valid printer name required.' };
  }
  const result = agentService.pausePrinterQueue(printerName);
  return { success: result };
});

ipcMain.handle('queue:resume-printer', (event, printerName: unknown) => {
  assertTrustedIpcSender(event);
  if (typeof printerName !== 'string' || !printerName.trim()) {
    return { success: false, error: 'Valid printer name required.' };
  }
  const result = agentService.resumePrinterQueue(printerName);
  return { success: result };
});

ipcMain.handle('jobs:poll-now', async (event) => {
  assertTrustedIpcSender(event);
  return agentService.pollPendingJobs();
});

ipcMain.handle('jobs:reprint', async (event, jobId: unknown) => {
  assertTrustedIpcSender(event);
  if (typeof jobId !== 'string' || !jobId.trim()) return { success: false, error: 'Invalid job ID.' };
  return agentService.reprintJob(jobId);
});

ipcMain.handle('jobs:cancel', (event, jobId: unknown) => {
  assertTrustedIpcSender(event);
  if (typeof jobId !== 'string' || !jobId.trim()) return { success: false, error: 'Invalid job ID.' };
  return agentService.cancelJob(jobId);
});

ipcMain.handle('jobs:clear-completed', (event) => {
  assertTrustedIpcSender(event);
  localVault.clearCompletedJobs();
  return true;
});

ipcMain.handle('logs:get-list', (event) => {
  assertTrustedIpcSender(event);
  return logger.getRecentLogs();
});

ipcMain.handle('logs:clear', (event) => {
  assertTrustedIpcSender(event);
  logger.clear();
  return true;
});

ipcMain.handle('logs:export', async (event) => {
  assertTrustedIpcSender(event);
  const options = {
    title: 'Export sanitized EasyToPrint Agent logs',
    defaultPath: `easytoprint-agent-logs-${new Date().toISOString().slice(0, 10)}.json`,
    filters: [{ name: 'JSON', extensions: ['json'] }]
  };
  const result: any = mainWindow && !mainWindow.isDestroyed()
    ? await dialog.showSaveDialog(mainWindow, options)
    : await dialog.showSaveDialog(options);
  if (result.canceled || !result.filePath) return { success: false };
  fs.writeFileSync(result.filePath, logger.getSanitizedExport(), 'utf8');
  return { success: true, filePath: result.filePath };
});

ipcMain.handle('health:get-system-health', async (event) => {
  assertTrustedIpcSender(event);
  return systemHealthManager.getSystemHealth();
});

ipcMain.handle('health:run-cleanup', async (event) => {
  assertTrustedIpcSender(event);
  return systemHealthManager.runStorageCleanup();
});

// P1-13: Real Signed Auto-Updater IPC Handlers
ipcMain.handle('updater:get-state', (event) => {
  assertTrustedIpcSender(event);
  if (!autoUpdateService) {
    return {
      status: 'IDLE',
      currentVersion: app.getVersion() || '1.4.2',
      latestVersion: null,
      channel: 'stable',
      lastCheckedAt: null,
      downloadProgress: 0,
      downloadedFilePath: null,
      releaseNotes: [],
      errorMessage: null,
      deferredReason: null,
      verifiedSha512: false,
      verifiedSignature: false,
      feedUrl: 'https://api.easytoprint.app/api/agent/releases/latest'
    };
  }
  return autoUpdateService.getState();
});

ipcMain.handle('updater:check', async (event) => {
  assertTrustedIpcSender(event);
  if (!autoUpdateService) {
    throw new Error('Updater service is not initialized yet.');
  }
  return autoUpdateService.checkForUpdates();
});

ipcMain.handle('updater:download', async (event) => {
  assertTrustedIpcSender(event);
  if (!autoUpdateService) {
    throw new Error('Updater service is not initialized yet.');
  }
  return autoUpdateService.downloadUpdate();
});

ipcMain.handle('updater:install', async (event) => {
  assertTrustedIpcSender(event);
  if (!autoUpdateService) {
    throw new Error('Updater service is not initialized yet.');
  }
  return autoUpdateService.installUpdate({
    onBeforeRestart: () => {
      electronApp.isQuitting = true;
      isQuitting = true;
      shutdownBackgroundServices();
      setTimeout(() => app.quit(), 400);
    }
  });
});

ipcMain.handle('window:copy-text', (event, value: unknown) => {
  assertTrustedIpcSender(event);
  if (typeof value !== 'string' || value.length > 500) return false;
  clipboard.writeText(value);
  return true;
});
ipcMain.handle('window:open-external', async (event, url: unknown) => {
  assertTrustedIpcSender(event);
  if (typeof url !== 'string' || url.length > 2048) throw new Error('Invalid external URL.');
  const parsed = new URL(url);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('Only HTTP(S) URLs are allowed.');
  await shell.openExternal(parsed.toString());
});

ipcMain.on('window:minimize-to-tray', (event) => {
  assertTrustedIpcSender(event);
  mainWindow?.minimize();
});

ipcMain.on('window:quit-app', (event) => {
  assertTrustedIpcSender(event);
  void gracefulShutdownAndQuit().finally(() => {
    app.quit();
  });
});

app.on('before-quit', (event) => {
  electronApp.isQuitting = true;
  isQuitting = true;
  if (!hasCompletedGracefulShutdown) {
    event.preventDefault();
    void gracefulShutdownAndQuit().finally(() => {
      app.quit();
    });
    return;
  }
  shutdownBackgroundServices();
});

app.on('will-quit', () => {
  shutdownBackgroundServices();
  app.exit(0);
});

app.on('window-all-closed', () => {
  void gracefulShutdownAndQuit().finally(() => {
    app.quit();
  });
});
