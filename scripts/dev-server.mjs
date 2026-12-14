import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const frontendDir = path.join(rootDir, 'frontend');
const backendDir = path.join(rootDir, 'backend');
const frontendDistDir = path.join(frontendDir, 'dist');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function runSyncOrExit(cmd, args, cwd, label) {
  const res = spawnSync(cmd, args, {
    cwd,
    stdio: 'inherit',
    env: process.env,
  });
  if (res.status !== 0) {
    console.error(`[dev-server] ${label} failed with exit code ${res.status ?? 1}.`);
    process.exit(res.status ?? 1);
  }
}

// 1. Ensure workspace dependencies exist (fallback if postinstall did not run)
if (!fs.existsSync(path.join(backendDir, 'node_modules', '.bin', 'tsx'))) {
  runSyncOrExit(npmCmd, ['ci', '--no-audit', '--no-fund'], backendDir, 'backend npm ci');
}
if (!fs.existsSync(path.join(frontendDir, 'node_modules', '.bin', 'vite'))) {
  runSyncOrExit(npmCmd, ['ci', '--no-audit', '--no-fund'], frontendDir, 'frontend npm ci');
}

// 2. Ensure frontend static bundle exists so port 3000 serves the web app + API together
if (!fs.existsSync(path.join(frontendDistDir, 'index.html'))) {
  console.log('[dev-server] Building frontend/dist before starting preview server...');
  runSyncOrExit(npmCmd, ['run', 'build'], frontendDir, 'frontend build');
}

// 3. Start backend Express server on PORT (default 3000) serving frontend/dist + /api/*
const tsxBin = path.join(
  backendDir,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
);

const child = spawn(tsxBin, ['src/server.ts'], {
  cwd: backendDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    PORT: process.env.PORT || '3000',
    FRONTEND_DIST_DIR: frontendDistDir,
  },
});

const forwardSignal = (signal) => {
  if (!child.killed) {
    child.kill(signal);
  }
};

process.on('SIGTERM', () => forwardSignal('SIGTERM'));
process.on('SIGINT', () => forwardSignal('SIGINT'));

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
