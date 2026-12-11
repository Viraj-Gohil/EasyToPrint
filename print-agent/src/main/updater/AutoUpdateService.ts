import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import https from 'https';
import http from 'http';
import { execFile, spawn } from 'child_process';
import util from 'util';
import { logger } from '../logger/AgentLogger.js';

const execFileAsync = util.promisify(execFile);

export type UpdaterStatus =
  | 'IDLE'
  | 'CHECKING'
  | 'UP_TO_DATE'
  | 'UPDATE_AVAILABLE'
  | 'DOWNLOADING'
  | 'VERIFYING'
  | 'READY_TO_INSTALL'
  | 'DEFERRED_PRINTING'
  | 'INSTALLING'
  | 'ERROR';

export interface ReleaseManifest {
  version: string;
  releaseDate: string;
  downloadUrl: string;
  sha512: string; // Hex or base64 SHA-512 digest of the Windows installer
  sizeBytes?: number;
  releaseNotes?: string[];
  channel?: 'stable' | 'beta';
  signature?: string; // Base64 Ed25519 signature over canonical manifest payload
  authenticodeRequired?: boolean;
}

export interface UpdaterStateSnapshot {
  status: UpdaterStatus;
  currentVersion: string;
  latestVersion: string | null;
  channel: 'stable' | 'beta';
  lastCheckedAt: string | null;
  downloadProgress: number;
  downloadedFilePath: string | null;
  releaseNotes: string[];
  errorMessage: string | null;
  deferredReason: string | null;
  verifiedSha512: boolean;
  verifiedSignature: boolean;
  feedUrl: string;
}

const TRUSTED_DOWNLOAD_HOST_PATTERNS = [
  /^easytoprint\.app$/i,
  /^api\.easytoprint\.app$/i,
  /^releases\.easytoprint\.app$/i,
  /^downloads\.easytoprint\.app$/i,
  /^github\.com$/i,
  /^objects\.githubusercontent\.com$/i,
  /^release-assets\.githubusercontent\.com$/i
];

export function compareSemver(a: string, b: string): number {
  const normalize = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((part) => {
        const n = parseInt(part, 10);
        return Number.isFinite(n) ? n : 0;
      });
  const pa = normalize(a);
  const pb = normalize(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export function isTrustedUpdateDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') {
      return false;
    }
    return TRUSTED_DOWNLOAD_HOST_PATTERNS.some((pattern) => pattern.test(parsed.hostname));
  } catch {
    return false;
  }
}

export function buildCanonicalManifestPayload(manifest: Pick<ReleaseManifest, 'version' | 'releaseDate' | 'downloadUrl' | 'sha512'>): string {
  return `${manifest.version.trim()}|${manifest.releaseDate.trim()}|${manifest.downloadUrl.trim()}|${manifest.sha512.trim().toLowerCase()}`;
}

export function verifyManifestEd25519Signature(
  manifest: ReleaseManifest,
  publicKeyPem: string
): boolean {
  if (!manifest.signature || !publicKeyPem.trim()) {
    return false;
  }
  try {
    const payload = Buffer.from(buildCanonicalManifestPayload(manifest), 'utf8');
    const sigBuf = Buffer.from(manifest.signature.trim(), 'base64');
    return crypto.verify(null, payload, publicKeyPem, sigBuf);
  } catch {
    return false;
  }
}

export function normalizeSha512ToHex(rawDigest: string): string | null {
  const cleaned = rawDigest.trim();
  if (/^[a-fA-F0-9]{128}$/.test(cleaned)) {
    return cleaned.toLowerCase();
  }
  try {
    const buf = Buffer.from(cleaned, 'base64');
    if (buf.length === 64) {
      return buf.toString('hex').toLowerCase();
    }
  } catch {}
  return null;
}

export class AutoUpdateService {
  private currentVersion: string;
  private feedUrl: string;
  private publicKeyPem: string;
  private hasActivePrintJobs: () => boolean;
  private onStateChanged?: (snapshot: UpdaterStateSnapshot) => void;
  private state: UpdaterStateSnapshot;
  private latestManifest: ReleaseManifest | null = null;
  private updateDir: string;
  private deferredInstallPollTimer: NodeJS.Timeout | null = null;

  constructor(options: {
    currentVersion: string;
    feedUrl?: string;
    publicKeyPem?: string;
    hasActivePrintJobs: () => boolean;
    onStateChanged?: (snapshot: UpdaterStateSnapshot) => void;
  }) {
    this.currentVersion = options.currentVersion || '1.4.2';
    this.feedUrl =
      (options.feedUrl || process.env.EASYTOPRINT_UPDATE_URL || 'https://api.easytoprint.app/api/agent/releases/latest').trim();
    this.publicKeyPem = (options.publicKeyPem || process.env.EASYTOPRINT_UPDATE_PUBLIC_KEY || '').trim();
    this.hasActivePrintJobs = options.hasActivePrintJobs;
    this.onStateChanged = options.onStateChanged;
    this.updateDir = path.join(os.tmpdir(), 'easytoprint-agent-updates');

    this.state = {
      status: 'IDLE',
      currentVersion: this.currentVersion,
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
      feedUrl: this.feedUrl
    };
  }

  public getState(): UpdaterStateSnapshot {
    return { ...this.state, releaseNotes: [...this.state.releaseNotes] };
  }

  public setFeedUrl(url: string): void {
    const cleaned = url.trim();
    if (cleaned && /^https:\/\//i.test(cleaned)) {
      this.feedUrl = cleaned;
      this.updateState({ feedUrl: cleaned });
    }
  }

  private updateState(patch: Partial<UpdaterStateSnapshot>): UpdaterStateSnapshot {
    this.state = { ...this.state, ...patch };
    try {
      this.onStateChanged?.(this.getState());
    } catch {}
    return this.getState();
  }

  public stop(): void {
    if (this.deferredInstallPollTimer) {
      clearInterval(this.deferredInstallPollTimer);
      this.deferredInstallPollTimer = null;
    }
  }

  public async checkForUpdates(): Promise<UpdaterStateSnapshot> {
    if (this.state.status === 'CHECKING' || this.state.status === 'DOWNLOADING') {
      return this.getState();
    }

    this.updateState({
      status: 'CHECKING',
      errorMessage: null,
      deferredReason: null
    });

    try {
      const manifest = await this.fetchManifest(this.feedUrl);
      const checkedAt = new Date().toISOString();

      if (!manifest || !manifest.version || !manifest.downloadUrl || !manifest.sha512) {
        return this.updateState({
          status: 'UP_TO_DATE',
          latestVersion: this.currentVersion,
          lastCheckedAt: checkedAt,
          errorMessage: null
        });
      }

      if (!isTrustedUpdateDownloadUrl(manifest.downloadUrl)) {
        throw new Error('Release download URL failed trusted HTTPS origin verification.');
      }

      if (!normalizeSha512ToHex(manifest.sha512)) {
        throw new Error('Release manifest is missing a valid SHA-512 checksum.');
      }

      let signatureVerified = false;
      if (this.publicKeyPem) {
        signatureVerified = verifyManifestEd25519Signature(manifest, this.publicKeyPem);
        if (!signatureVerified) {
          throw new Error('Release manifest cryptographic signature verification failed.');
        }
      }

      const cmp = compareSemver(manifest.version, this.currentVersion);
      if (cmp <= 0) {
        this.latestManifest = manifest;
        return this.updateState({
          status: 'UP_TO_DATE',
          latestVersion: manifest.version,
          lastCheckedAt: checkedAt,
          releaseNotes: Array.isArray(manifest.releaseNotes) ? manifest.releaseNotes : [],
          verifiedSignature: signatureVerified,
          errorMessage: null
        });
      }

      this.latestManifest = manifest;
      logger.info('AGENT', `Signed update v${manifest.version} available (current v${this.currentVersion}).`);
      return this.updateState({
        status: 'UPDATE_AVAILABLE',
        latestVersion: manifest.version,
        lastCheckedAt: checkedAt,
        releaseNotes: Array.isArray(manifest.releaseNotes) ? manifest.releaseNotes : [],
        verifiedSignature: signatureVerified,
        downloadProgress: 0,
        downloadedFilePath: null,
        verifiedSha512: false,
        errorMessage: null
      });
    } catch (err: any) {
      const msg = err instanceof Error ? err.message : 'Unable to reach EasyToPrint update channel.';
      logger.warn('AGENT', `Update check notice: ${msg}`);
      return this.updateState({
        status: 'ERROR',
        lastCheckedAt: new Date().toISOString(),
        errorMessage: msg
      });
    }
  }

  public async downloadUpdate(): Promise<UpdaterStateSnapshot> {
    if (!this.latestManifest) {
      return this.updateState({
        status: 'ERROR',
        errorMessage: 'Check for updates before downloading.'
      });
    }

    const manifest = this.latestManifest;
    const expectedHex = normalizeSha512ToHex(manifest.sha512);
    if (!expectedHex || !isTrustedUpdateDownloadUrl(manifest.downloadUrl)) {
      return this.updateState({
        status: 'ERROR',
        errorMessage: 'Release metadata failed integrity pre-check.'
      });
    }

    this.updateState({
      status: 'DOWNLOADING',
      downloadProgress: 0,
      errorMessage: null,
      verifiedSha512: false
    });

    fs.mkdirSync(this.updateDir, { recursive: true, mode: 0o700 });
    const safeVersion = manifest.version.replace(/[^a-zA-Z0-9._-]/g, '_');
    const partialPath = path.join(this.updateDir, `EasyToPrint-Agent-${safeVersion}.exe.part`);
    const finalPath = path.join(this.updateDir, `EasyToPrint-Agent-${safeVersion}.exe`);

    try {
      const actualHex = await this.downloadAndHashFile(manifest.downloadUrl, partialPath, (pct) => {
        this.updateState({ downloadProgress: pct });
      });

      this.updateState({ status: 'VERIFYING', downloadProgress: 100 });

      const expectedBuf = Buffer.from(expectedHex, 'hex');
      const actualBuf = Buffer.from(actualHex, 'hex');
      if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
        try { fs.unlinkSync(partialPath); } catch {}
        throw new Error('Downloaded installer SHA-512 checksum mismatch. File discarded.');
      }

      if (process.platform === 'win32' && manifest.authenticodeRequired !== false) {
        const sigValid = await this.verifyWindowsAuthenticode(partialPath);
        if (!sigValid) {
          try { fs.unlinkSync(partialPath); } catch {}
          throw new Error('Downloaded Windows installer failed Authenticode signature verification.');
        }
      }

      if (fs.existsSync(finalPath)) {
        try { fs.unlinkSync(finalPath); } catch {}
      }
      fs.renameSync(partialPath, finalPath);

      logger.info('AGENT', `Update installer v${manifest.version} verified (SHA-512 OK) at ${finalPath}`);
      return this.updateState({
        status: 'READY_TO_INSTALL',
        downloadedFilePath: finalPath,
        verifiedSha512: true,
        errorMessage: null
      });
    } catch (err: any) {
      try {
        if (fs.existsSync(partialPath)) fs.unlinkSync(partialPath);
      } catch {}
      const msg = err instanceof Error ? err.message : 'Update download failed.';
      logger.error('AGENT', `Update download/verification failed: ${msg}`);
      return this.updateState({
        status: 'ERROR',
        downloadedFilePath: null,
        verifiedSha512: false,
        errorMessage: msg
      });
    }
  }

  /**
   * Installs a verified downloaded update. Never interrupts an active print job:
   * if printing is underway, enters DEFERRED_PRINTING and installs safely once idle.
   */
  public async installUpdate(options?: { onBeforeRestart?: () => void }): Promise<UpdaterStateSnapshot> {
    const filePath = this.state.downloadedFilePath;
    if (!filePath || !this.state.verifiedSha512 || !fs.existsSync(filePath)) {
      return this.updateState({
        status: 'ERROR',
        errorMessage: 'No verified update package is ready to install.'
      });
    }

    if (this.hasActivePrintJobs()) {
      logger.info('AGENT', 'Update installation deferred because print jobs are currently active.');
      this.updateState({
        status: 'DEFERRED_PRINTING',
        deferredReason: 'Active print jobs in progress. Update will be ready as soon as current printing finishes.'
      });

      if (!this.deferredInstallPollTimer) {
        this.deferredInstallPollTimer = setInterval(() => {
          if (!this.hasActivePrintJobs()) {
            if (this.deferredInstallPollTimer) {
              clearInterval(this.deferredInstallPollTimer);
              this.deferredInstallPollTimer = null;
            }
            this.updateState({
              status: 'READY_TO_INSTALL',
              deferredReason: null
            });
          }
        }, 3000);
        this.deferredInstallPollTimer.unref?.();
      }
      return this.getState();
    }

    if (process.platform !== 'win32') {
      return this.updateState({
        status: 'ERROR',
        errorMessage: 'Automatic Windows NSIS installation is only available on Windows workstations.'
      });
    }

    try {
      this.updateState({ status: 'INSTALLING', deferredReason: null, errorMessage: null });
      options?.onBeforeRestart?.();

      // Launch verified NSIS installer detached; DPAPI vault in %APPDATA% is preserved across upgrades.
      const child = spawn(filePath, ['/S'], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true
      });
      child.unref();

      logger.info('AGENT', `Launched verified update installer: ${filePath}`);
      return this.getState();
    } catch (err: any) {
      const msg = err instanceof Error ? err.message : 'Could not launch update installer.';
      return this.updateState({
        status: 'ERROR',
        errorMessage: msg
      });
    }
  }

  private async verifyWindowsAuthenticode(installerPath: string): Promise<boolean> {
    if (process.platform !== 'win32') return true;
    try {
      const safePath = installerPath.replace(/'/g, "''");
      const { stdout } = await execFileAsync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `(Get-AuthenticodeSignature -FilePath '${safePath}').Status`
        ],
        { timeout: 10_000 }
      );
      return stdout.trim().toLowerCase() === 'valid';
    } catch {
      return false;
    }
  }

  private fetchManifest(urlStr: string): Promise<ReleaseManifest | null> {
    return new Promise((resolve, reject) => {
      const parsed = new URL(urlStr);
      if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
        return reject(new Error('Update feed URL must use HTTPS.'));
      }
      const client = parsed.protocol === 'https:' ? https : http;
      const req = client.get(
        urlStr,
        {
          timeout: 12_000,
          headers: {
            Accept: 'application/json',
            'User-Agent': `EasyToPrint-Agent/${this.currentVersion}`
          }
        },
        (res) => {
          if (res.statusCode === 204 || res.statusCode === 404) {
            res.resume();
            return resolve(null);
          }
          if ((res.statusCode || 500) >= 400) {
            res.resume();
            return reject(new Error(`Update server responded with HTTP ${res.statusCode}.`));
          }
          let raw = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            raw += chunk;
            if (raw.length > 256 * 1024) {
              req.destroy(new Error('Update manifest exceeded size limit.'));
            }
          });
          res.on('end', () => {
            try {
              const json = JSON.parse(raw);
              const release = json?.release || json;
              if (!release || !release.version) return resolve(null);
              resolve(release as ReleaseManifest);
            } catch {
              reject(new Error('Update server returned invalid JSON manifest.'));
            }
          });
        }
      );
      req.on('timeout', () => {
        req.destroy(new Error('Update check timed out.'));
      });
      req.on('error', reject);
    });
  }

  private downloadAndHashFile(
    urlStr: string,
    destinationPath: string,
    onProgress: (percent: number) => void,
    redirectDepth = 0
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      if (redirectDepth > 3) {
        return reject(new Error('Too many redirects while downloading update installer.'));
      }
      if (!isTrustedUpdateDownloadUrl(urlStr)) {
        return reject(new Error('Update redirect pointed to an untrusted host.'));
      }

      const req = https.get(
        urlStr,
        {
          timeout: 60_000,
          headers: { 'User-Agent': `EasyToPrint-Agent/${this.currentVersion}` }
        },
        (res) => {
          const status = res.statusCode || 500;
          if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
            res.resume();
            const nextUrl = new URL(res.headers.location, urlStr).toString();
            return this.downloadAndHashFile(nextUrl, destinationPath, onProgress, redirectDepth + 1)
              .then(resolve)
              .catch(reject);
          }
          if (status >= 400) {
            res.resume();
            return reject(new Error(`Installer download failed with HTTP ${status}.`));
          }

          const totalBytes = Number(res.headers['content-length'] || 0);
          const MAX_INSTALLER_BYTES = 250 * 1024 * 1024; // 250 MB safety cap
          let receivedBytes = 0;
          const hash = crypto.createHash('sha512');
          const out = fs.createWriteStream(destinationPath, { mode: 0o600 });

          res.on('data', (chunk: Buffer) => {
            receivedBytes += chunk.length;
            if (receivedBytes > MAX_INSTALLER_BYTES) {
              req.destroy(new Error('Update installer exceeded maximum size limit.'));
              out.destroy();
              return;
            }
            hash.update(chunk);
            if (totalBytes > 0) {
              onProgress(Math.min(99, Math.round((receivedBytes / totalBytes) * 100)));
            }
          });

          res.pipe(out);

          out.on('finish', () => {
            out.close(() => resolve(hash.digest('hex')));
          });
          out.on('error', (err) => {
            req.destroy();
            reject(err);
          });
          res.on('error', reject);
        }
      );

      req.on('timeout', () => req.destroy(new Error('Update download timed out.')));
      req.on('error', reject);
    });
  }
}
