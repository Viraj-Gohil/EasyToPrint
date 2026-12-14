import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const workspaces = [
  { name: 'frontend', checkBin: path.join('node_modules', '.bin', 'vite') },
  { name: 'backend', checkBin: path.join('node_modules', '.bin', 'tsx') },
];

for (const ws of workspaces) {
  const wsDir = path.join(rootDir, ws.name);
  const pkgFile = path.join(wsDir, 'package.json');
  const lockFile = path.join(wsDir, 'package-lock.json');
  const binPath = path.join(wsDir, ws.checkBin);

  if (!fs.existsSync(pkgFile)) continue;
  if (fs.existsSync(binPath)) continue;

  const args = fs.existsSync(lockFile)
    ? ['ci', '--no-audit', '--no-fund']
    : ['install', '--no-audit', '--no-fund'];

  console.log(`[bootstrap] Installing ${ws.name} dependencies (npm ${args[0]})...`);
  const res = spawnSync(npmCmd, args, {
    cwd: wsDir,
    stdio: 'inherit',
    env: process.env,
  });

  if (res.status !== 0) {
    console.error(`[bootstrap] Failed to install ${ws.name} dependencies (exit ${res.status ?? 1}).`);
    process.exit(res.status ?? 1);
  }
}
