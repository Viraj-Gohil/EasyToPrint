import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { AgentConfig, DiscoveredPrinter, PrintJobItem, PlanEntitlements } from '../../renderer/types/agent.js';
import { M2MCrypto, getAgentUserAgent } from '../security/M2MCrypto.js';
import { getTempSpoolDir } from '../storage/AppPaths.js';
import { logger } from '../logger/AgentLogger.js';
import { normalizeAgentServerUrl } from '../../shared/agentDomainConfig.js';

const MAX_DOCUMENT_BYTES = 100 * 1024 * 1024;
const TIMEOUT_DEFAULT_MS = 12_000;
const TIMEOUT_HEARTBEAT_MS = 10_000;
const TIMEOUT_MUTATION_MS = 15_000;
const TIMEOUT_DOWNLOAD_MS = 60_000;

function detectMagicFormat(header: Buffer): 'pdf' | 'png' | 'jpeg' | 'webp' | null {
  if (header.length >= 5 && header.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
    return 'pdf';
  }
  if (
    header.length >= 8 &&
    header.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'png';
  }
  if (header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
    return 'jpeg';
  }
  if (
    header.length >= 12 &&
    header.toString('ascii', 0, 4) === 'RIFF' &&
    header.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 502 || status === 503 || status === 504;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class ApiClient {
  private config: AgentConfig;

  constructor(config: AgentConfig) {
    this.config = config;
  }

  public updateConfig(config: AgentConfig): void {
    this.config = config;
  }

  private normalizeUrl(rawUrl: string): string {
    return normalizeAgentServerUrl(rawUrl);
  }

  private getBaseUrl(): string {
    return this.normalizeUrl(this.config.serverUrl);
  }

  private getHeaders(): Record<string, string> {
    return M2MCrypto.buildAuthHeaders({
      agentId: this.config.agentId,
      authToken: this.config.authToken,
      shopId: this.config.shopId
    });
  }

  private async fetchWithTimeout(
    input: string | URL,
    init: RequestInit,
    timeoutMs: number
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort(new Error(`Request timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    try {
      return await fetch(input, {
        ...init,
        signal: controller.signal
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchWithRetry(
    input: string | URL,
    init: RequestInit,
    timeoutMs: number,
    maxRetries = 2
  ): Promise<Response> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const res = await this.fetchWithTimeout(input, init, timeoutMs);
        if (!isRetryableStatus(res.status) || attempt === maxRetries) {
          return res;
        }
        try {
          await res.body?.cancel();
        } catch {}
      } catch (err) {
        lastError = err;
        if (attempt === maxRetries) {
          throw err;
        }
      }
      const backoff = 350 * Math.pow(2, attempt) + Math.floor(Math.random() * 150);
      await sleep(backoff);
    }
    throw lastError instanceof Error ? lastError : new Error('Request failed after retries.');
  }

  /**
   * Pairs the agent device with the shop cloud backend
   */
  public async pairDevice(pairingData: {
    serverUrl: string;
    shopId: string;
    authToken: string;
    deviceName?: string;
    agentId?: string;
  }): Promise<{ success: boolean; agentId?: string; shopId?: string; error?: string; code?: string; activeDevice?: any }> {
    let backendUrl: URL;
    try {
      backendUrl = new URL(this.normalizeUrl(pairingData.serverUrl));
    } catch {
      return { success: false, error: 'Enter a valid EasyToPrint backend URL.' };
    }
    const isLocalhost = ['localhost', '127.0.0.1', '[::1]'].includes(backendUrl.hostname);
    if (
      (backendUrl.protocol !== 'https:' && !(backendUrl.protocol === 'http:' && isLocalhost)) ||
      backendUrl.username ||
      backendUrl.password ||
      backendUrl.search ||
      backendUrl.hash
    ) {
      return { success: false, error: 'Use an HTTPS backend URL (HTTP is only allowed for localhost).' };
    }
    const url = `${backendUrl.toString().replace(/\/+$/, '')}/api/agent/pair`;
    logger.info('AUTH', `Initiating device pairing at ${url}...`);

    try {
      const payload: Record<string, unknown> = {
        shopId: pairingData.shopId,
        authToken: pairingData.authToken,
        deviceName: pairingData.deviceName || this.config.deviceName
      };
      if (pairingData.agentId) {
        payload.agentId = pairingData.agentId;
      }

      const response = await this.fetchWithTimeout(
        url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': getAgentUserAgent()
          },
          body: JSON.stringify(payload)
        },
        TIMEOUT_MUTATION_MS
      );

      const data = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
        shopId?: string;
        agentId?: string;
        code?: string;
        activeDevice?: any;
      };
      if (!response.ok || !data.success) {
        return {
          success: false,
          error: data.error || `Pairing failed with status ${response.status}`,
          code: data.code,
          activeDevice: data.activeDevice
        };
      }
      if (data.shopId !== pairingData.shopId || typeof data.agentId !== 'string' || !data.agentId) {
        return { success: false, error: 'The server returned an invalid device identity.' };
      }

      logger.info('AUTH', `Successfully paired with shop ${data.shopId} as device ${data.agentId}`);
      return { success: true, agentId: data.agentId, shopId: data.shopId };
    } catch (err: any) {
      logger.error('AUTH', `Network error during pairing: ${err?.message || err}`);
      return { success: false, error: `Connection failed: ${err?.message || 'Network timeout'}` };
    }
  }

  /**
   * Securely disconnects this desktop agent from the backend shop
   */
  public async disconnectDevice(): Promise<{ success: boolean; error?: string }> {
    const url = `${this.getBaseUrl()}/api/agent/disconnect`;
    try {
      const response = await this.fetchWithTimeout(
        url,
        {
          method: 'POST',
          headers: this.getHeaders()
        },
        8_000
      );
      const data = (await response.json().catch(() => ({}))) as { success?: boolean; error?: string };
      return { success: response.ok && Boolean(data.success), error: data.error };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Disconnect timed out' };
    }
  }

  /**
   * Notifies the backend that this agent is going OFFLINE during normal app shutdown
   * without revoking stored credentials so reopening reconnects seamlessly.
   */
  public async notifyOffline(timeoutMs = 1500): Promise<{ success: boolean }> {
    if (!this.config.agentId || !this.config.authToken) {
      return { success: false };
    }
    const url = `${this.getBaseUrl()}/api/agent/offline`;
    try {
      const response = await this.fetchWithTimeout(
        url,
        {
          method: 'POST',
          headers: {
            ...this.getHeaders(),
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ shopId: this.config.shopId })
        },
        timeoutMs
      );
      return { success: response.ok };
    } catch {
      return { success: false };
    }
  }

  /**
   * Sends heartbeat ping to maintain online status and acknowledge connectivity
   */
  public async sendHeartbeat(metricsPayload?: any): Promise<{
    success: boolean;
    status?: string;
    httpStatus?: number;
    error?: string;
    code?: string;
    sessionReplaced?: boolean;
    authInvalid?: boolean;
  }> {
    const url = `${this.getBaseUrl()}/api/agent/heartbeat`;

    try {
      const headers = this.getHeaders();
      const options: RequestInit = {
        method: 'POST',
        headers
      };

      if (metricsPayload) {
        options.headers = {
          ...headers,
          'Content-Type': 'application/json'
        };
        options.body = JSON.stringify(metricsPayload);
      }

      const response = await this.fetchWithTimeout(url, options, TIMEOUT_HEARTBEAT_MS);

      const data = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        status?: string;
        error?: string;
        code?: string;
      };

      if (!response.ok || !data.success) {
        const sessionReplaced =
          data.code === 'SESSION_REPLACED' || Boolean(data.error?.includes('replaced by another device'));
        const authInvalid =
          response.status === 401 ||
          (response.status === 403 &&
            ['INVALID_AGENT_TOKEN', 'UNAUTHORIZED', 'REVOKED', 'SESSION_REPLACED', 'MISSING_CREDENTIALS'].includes(
              String(data.code || '')
            ));

        return {
          success: false,
          httpStatus: response.status,
          code: data.code,
          sessionReplaced,
          authInvalid,
          error: data.error || `HTTP ${response.status}`
        };
      }

      return { success: Boolean(data.success), status: data.status, httpStatus: response.status };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Heartbeat network error' };
    }
  }

  /**
   * Reports detailed resource metrics to the backend
   */
  public async sendHealthReport(metricsPayload: any): Promise<{ success: boolean; error?: string }> {
    const url = `${this.getBaseUrl()}/api/agent/health-report`;
    try {
      const response = await this.fetchWithTimeout(
        url,
        {
          method: 'POST',
          headers: {
            ...this.getHeaders(),
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(metricsPayload)
        },
        TIMEOUT_HEARTBEAT_MS
      );
      const data = (await response.json().catch(() => ({}))) as { success?: boolean; error?: string };
      return { success: response.ok && Boolean(data.success), error: data.error };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Health report error' };
    }
  }

  /**
   * Fetches shop, plan, subscription, and entitlement details
   */
  public async getShopInfo(): Promise<{
    success: boolean;
    shopInfo?: import('../../renderer/types/agent.js').ShopDetails;
    error?: string;
  }> {
    try {
      const response = await this.fetchWithRetry(
        `${this.getBaseUrl()}/api/agent/info`,
        {
          method: 'GET',
          headers: this.getHeaders()
        },
        TIMEOUT_DEFAULT_MS,
        1
      );
      const data = (await response.json().catch(() => ({}))) as any;
      if (!response.ok || !data.success) {
        return { success: false, error: data.error || `HTTP ${response.status}: Failed to retrieve shop details.` };
      }
      return {
        success: true,
        shopInfo: {
          shopId: data.shopId,
          shopName: data.shopName,
          shopSlug: data.shopSlug,
          shopStatus: data.shopStatus,
          agentId: data.agentId,
          deviceName: data.deviceName,
          planName: data.planName,
          planStatus: data.planStatus,
          subscriptionPeriodStart: data.subscriptionPeriodStart,
          subscriptionPeriodEnd: data.subscriptionPeriodEnd,
          printerLimit: data.printerLimit,
          registeredCount: data.registeredCount,
          agentRegisteredCount: data.agentRegisteredCount,
          isOperational: data.isOperational,
          restrictionReason: data.restrictionReason,
          permissions: data.permissions || []
        }
      };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to retrieve shop details.' };
    }
  }

  /**
   * Fetches printer subscription limits from backend
   */
  public async getPrinterEntitlements(): Promise<{
    success: boolean;
    printerLimit?: number;
    planName?: string;
    registeredCount?: number;
    agentRegisteredCount?: number;
    error?: string;
  }> {
    try {
      const response = await this.fetchWithRetry(
        `${this.getBaseUrl()}/api/agent/printer-entitlements`,
        {
          method: 'GET',
          headers: this.getHeaders()
        },
        TIMEOUT_DEFAULT_MS,
        1
      );
      const data = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        printerLimit?: number;
        planName?: string;
        registeredCount?: number;
        agentRegisteredCount?: number;
        error?: string;
      };
      if (!response.ok || !data.success || !Number.isInteger(data.printerLimit) || (data.printerLimit as number) < 0) {
        return { success: false, error: data.error || `HTTP ${response.status}: could not read printer plan.` };
      }
      return {
        success: true,
        printerLimit: data.printerLimit,
        planName: data.planName,
        registeredCount: data.registeredCount,
        agentRegisteredCount: data.agentRegisteredCount
      };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to read printer plan.' };
    }
  }

  public async fetchEntitlements(): Promise<{
    success: boolean;
    entitlements?: PlanEntitlements;
    error?: string;
  }> {
    try {
      const response = await this.fetchWithRetry(
        `${this.getBaseUrl()}/api/agent/entitlements`,
        {
          method: 'GET',
          headers: this.getHeaders()
        },
        TIMEOUT_DEFAULT_MS,
        1
      );
      const data = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        entitlements?: PlanEntitlements;
        error?: string;
      };
      if (!response.ok || !data.success || !data.entitlements) {
        return { success: false, error: data.error || `HTTP ${response.status}: could not read subscription entitlements.` };
      }
      return {
        success: true,
        entitlements: data.entitlements
      };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to read subscription entitlements.' };
    }
  }

  public async syncPrinters(printers: DiscoveredPrinter[]): Promise<{ success: boolean; error?: string }> {
    const url = `${this.getBaseUrl()}/api/agent/printers/sync`;
    try {
      const response = await this.fetchWithTimeout(
        url,
        {
          method: 'POST',
          headers: this.getHeaders(),
          body: JSON.stringify({ printers })
        },
        TIMEOUT_MUTATION_MS
      );

      const data = (await response.json().catch(() => ({}))) as { success?: boolean; error?: string };
      return {
        success: response.ok && Boolean(data.success),
        error: data.error || (!response.ok ? `HTTP ${response.status}` : undefined)
      };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Printer sync failed' };
    }
  }

  public async registerPrinter(
    printerName: string,
    registered: boolean
  ): Promise<{ success: boolean; error?: string; code?: string }> {
    const url = `${this.getBaseUrl()}/api/agent/printers/register`;
    try {
      const response = await this.fetchWithTimeout(
        url,
        {
          method: 'POST',
          headers: this.getHeaders(),
          body: JSON.stringify({ printerName, registered })
        },
        TIMEOUT_MUTATION_MS
      );

      const data = (await response.json().catch(() => ({}))) as { success?: boolean; error?: string; code?: string };
      return {
        success: response.ok && Boolean(data.success),
        error: data.error || (!response.ok ? `HTTP ${response.status}` : undefined),
        code: data.code
      };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Printer registration failed' };
    }
  }

  public async updatePrinterOwnerConfig(
    printerName: string,
    ownerConfig: Record<string, any>,
    effectiveCapabilities?: Record<string, any>
  ): Promise<{ success: boolean; error?: string }> {
    const url = `${this.getBaseUrl()}/api/agent/printers/${encodeURIComponent(printerName)}/owner-config`;
    try {
      const response = await this.fetchWithTimeout(
        url,
        {
          method: 'PUT',
          headers: this.getHeaders(),
          body: JSON.stringify({ ownerConfig, effectiveCapabilities })
        },
        TIMEOUT_MUTATION_MS
      );
      const data = (await response.json().catch(() => ({}))) as { success?: boolean; error?: string };
      return { success: response.ok && Boolean(data.success), error: data.error };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Owner config update failed' };
    }
  }

  /**
   * Fetches queued print jobs authorized for this shop
   */
  public async fetchPendingJobs(): Promise<{
    success: boolean;
    jobs: PrintJobItem[];
    httpStatus?: number;
    error?: string;
    code?: string;
    sessionReplaced?: boolean;
    authInvalid?: boolean;
  }> {
    const url = `${this.getBaseUrl()}/api/agent/jobs?shopId=${encodeURIComponent(this.config.shopId)}`;

    try {
      const response = await this.fetchWithRetry(
        url,
        {
          method: 'GET',
          headers: this.getHeaders()
        },
        TIMEOUT_DEFAULT_MS,
        1
      );

      const data = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        jobs?: PrintJobItem[];
        error?: string;
        code?: string;
      };

      if (!response.ok || !data.success) {
        const sessionReplaced =
          data.code === 'SESSION_REPLACED' || Boolean(data.error?.includes('replaced by another device'));
        const authInvalid =
          response.status === 401 ||
          (response.status === 403 &&
            ['INVALID_AGENT_TOKEN', 'UNAUTHORIZED', 'REVOKED', 'SESSION_REPLACED', 'MISSING_CREDENTIALS'].includes(
              String(data.code || '')
            ));

        return {
          success: false,
          jobs: [],
          httpStatus: response.status,
          code: data.code,
          sessionReplaced,
          authInvalid,
          error: data.error || `HTTP ${response.status}`
        };
      }

      return { success: true, jobs: data.jobs || [], httpStatus: response.status };
    } catch (err: any) {
      return { success: false, jobs: [], error: err?.message || 'Job poll network error' };
    }
  }

  /**
   * Claims a print job to lock it exclusively for this desktop agent
   */
  public async claimJob(jobId: string): Promise<{ success: boolean; job?: PrintJobItem; httpStatus?: number; error?: string }> {
    const url = `${this.getBaseUrl()}/api/agent/jobs/${encodeURIComponent(jobId)}/claim`;

    try {
      const response = await this.fetchWithTimeout(
        url,
        {
          method: 'POST',
          headers: this.getHeaders()
        },
        TIMEOUT_MUTATION_MS
      );

      const data = (await response.json().catch(() => ({}))) as { success?: boolean; error?: string; job?: PrintJobItem };
      if (!response.ok || !data.success) {
        return {
          success: false,
          httpStatus: response.status,
          error: data.error || `Failed to claim job (HTTP ${response.status})`
        };
      }

      return { success: true, job: data.job, httpStatus: response.status };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Claim request timed out' };
    }
  }

  /**
   * Updates job status on the authoritative backend database.
   * Clamps optional string/numeric fields to match strict backend validation bounds.
   */
  public async updateJobStatus(
    jobId: string,
    status:
      | 'QUEUED'
      | 'ASSIGNED'
      | 'DOWNLOADING'
      | 'PRINTING'
      | 'SUBMITTED_TO_SPOOLER'
      | 'COMPLETED'
      | 'FAILED'
      | 'REQUIRES_ATTENTION'
      | 'AWAITING_RECONCILIATION',
    errorMessage?: string,
    printerName?: string,
    retrySafe?: boolean,
    pagesPrinted?: number,
    spoolerJobId?: string | number
  ): Promise<{ success: boolean; httpStatus?: number; error?: string }> {
    const url = `${this.getBaseUrl()}/api/agent/jobs/${encodeURIComponent(jobId)}/status`;
    const correlationId = `corr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    const clampedError = typeof errorMessage === 'string' && errorMessage.length > 0 ? errorMessage.slice(0, 1000) : undefined;
    const clampedPrinter = typeof printerName === 'string' && printerName.trim().length > 0 ? printerName.trim().slice(0, 200) : undefined;
    const safePagesPrinted =
      typeof pagesPrinted === 'number' && Number.isFinite(pagesPrinted) && pagesPrinted >= 0
        ? Math.floor(pagesPrinted)
        : undefined;

    logger.info('NETWORK', `[Sync] Updating job status (Correlation: ${correlationId})`, {
      jobId,
      status,
      spoolerJobId: spoolerJobId || null,
      printerName: clampedPrinter || null,
      operationName: 'UPDATE_JOB_STATUS'
    });

    try {
      const response = await this.fetchWithTimeout(
        url,
        {
          method: 'POST',
          headers: {
            ...this.getHeaders(),
            'x-correlation-id': correlationId
          },
          body: JSON.stringify({
            status,
            errorMessage: clampedError,
            printerName: clampedPrinter,
            retrySafe,
            pagesPrinted: safePagesPrinted,
            spoolerJobId
          })
        },
        TIMEOUT_MUTATION_MS
      );

      const data = (await response.json().catch(() => ({}))) as { success?: boolean; error?: string };

      if (!response.ok || !data.success) {
        logger.warn('NETWORK', `[Sync] Status update rejected (HTTP ${response.status}) for job ${jobId}`, {
          correlationId,
          status,
          httpStatus: response.status,
          error: data.error
        });
        return { success: false, httpStatus: response.status, error: data.error || `HTTP ${response.status}` };
      }

      logger.info('NETWORK', `[Sync] Status ${status} synced successfully for job ${jobId} (Correlation: ${correlationId})`);
      return { success: true, httpStatus: response.status };
    } catch (err: any) {
      const errMsg = err?.message || String(err);
      logger.error('NETWORK', `[Sync] Network exception while syncing status for job ${jobId}`, {
        correlationId,
        status,
        error: errMsg
      });
      return { success: false, error: errMsg };
    }
  }

  /**
   * Validates that a backend-issued signed storage URL uses HTTPS and belongs to
   * an approved private object storage domain (Cloudflare R2, Supabase Storage, or configured backend).
   */
  public isAllowedSignedStorageUrl(rawUrl: string): URL | null {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.username || parsed.password) {
        return null;
      }
      const backendOrigin = new URL(this.getBaseUrl()).origin;
      if (parsed.origin === backendOrigin) {
        return parsed;
      }
      if (parsed.protocol !== 'https:') {
        return null;
      }
      const host = parsed.hostname.toLowerCase();
      const isCloudflareR2 = host.endsWith('.r2.cloudflarestorage.com') || host.endsWith('.r2.dev');
      const isSupabaseStorage = host.endsWith('.supabase.co') && parsed.pathname.includes('/storage/v1/object/sign/');
      if (!isCloudflareR2 && !isSupabaseStorage) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  /**
   * Requests a fresh, short-lived signed download URL from the EasyToPrint backend
   * using M2M agent authentication. Never stores or logs the signed URL.
   */
  public async requestSignedDownloadUrl(
    jobId: string,
    fileId?: string
  ): Promise<{
    success: boolean;
    signedUrl?: string;
    expectedSha256?: string | null;
    expectedSizeBytes?: number | null;
    storageProvider?: string;
    fallbackToStream?: boolean;
    httpStatus?: number;
    error?: string;
  }> {
    const query = fileId ? `?fileId=${encodeURIComponent(fileId)}` : '';
    const url = `${this.getBaseUrl()}/api/agent/jobs/${encodeURIComponent(jobId)}/download-url${query}`;
    try {
      const res = await this.fetchWithTimeout(
        url,
        {
          method: 'GET',
          headers: this.getHeaders(),
          redirect: 'error'
        },
        TIMEOUT_DEFAULT_MS
      );

      if (res.status === 404) {
        return { success: false, httpStatus: 404, fallbackToStream: true };
      }

      if (!res.ok) {
        let errMsg = `Signed download request rejected with HTTP ${res.status}`;
        try {
          const body = (await res.json()) as any;
          if (body?.code === 'DIRECT_SIGNED_URL_UNAVAILABLE') {
            return { success: false, httpStatus: res.status, fallbackToStream: true };
          }
          if (body?.error) errMsg = String(body.error);
        } catch {}
        return { success: false, httpStatus: res.status, error: errMsg };
      }

      const data = (await res.json()) as any;
      if (!data?.success || typeof data?.signedUrl !== 'string') {
        return { success: false, httpStatus: res.status, fallbackToStream: true };
      }

      return {
        success: true,
        httpStatus: res.status,
        signedUrl: data.signedUrl,
        expectedSha256: typeof data.sha256 === 'string' && data.sha256.length === 64 ? data.sha256.toLowerCase() : null,
        expectedSizeBytes: typeof data.sizeBytes === 'number' && data.sizeBytes > 0 ? data.sizeBytes : null,
        storageProvider: typeof data.storageProvider === 'string' ? data.storageProvider : undefined
      };
    } catch (err: any) {
      logger.warn('NETWORK', `Signed download URL request fell back to backend stream for ${jobId}: ${err?.message || err}`);
      return { success: false, fallbackToStream: true };
    }
  }

  /**
   * Streams a single download target directly to a temporary `.part` file on disk
   * while computing incremental SHA-256 and inspecting binary magic numbers.
   */
  private async streamToVerifiedFile(params: {
    jobId: string;
    targetUrl: URL;
    sendAgentAuthHeaders: boolean;
    sourceLabel: string;
    expectedSha256: string | null;
    expectedSizeBytes: number | null;
  }): Promise<{ success: boolean; filePath?: string; httpStatus?: number; error?: string }> {
    const tempDir = getTempSpoolDir();
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true, mode: 0o700 });
    }

    const baseName = `${M2MCrypto.sanitizeFilename(params.jobId)}_${crypto.randomUUID()}`;
    const partPath = M2MCrypto.assertPathWithinBase(tempDir, path.join(tempDir, `${baseName}.part`));
    let fd: number | null = null;
    let partCleanedUp = false;

    const cleanupPart = () => {
      if (fd !== null) {
        try {
          fs.closeSync(fd);
        } catch {}
        fd = null;
      }
      if (!partCleanedUp) {
        partCleanedUp = true;
        try {
          if (fs.existsSync(partPath)) {
            fs.unlinkSync(partPath);
          }
        } catch {}
      }
    };

    try {
      const response = await this.fetchWithTimeout(
        params.targetUrl,
        {
          method: 'GET',
          headers: params.sendAgentAuthHeaders ? this.getHeaders() : { Accept: '*/*' },
          redirect: 'error'
        },
        TIMEOUT_DOWNLOAD_MS
      );

      if (!response.ok) {
        const ct = response.headers.get('content-type')?.toLowerCase() || '';
        if (ct.includes('application/json')) {
          try {
            const errData = (await response.json()) as any;
            return {
              success: false,
              httpStatus: response.status,
              error: errData?.error || `Server rejected document download with HTTP ${response.status}`
            };
          } catch {}
        }
        if (ct.includes('text/html') || ct.includes('application/xml') || ct.includes('text/xml')) {
          return {
            success: false,
            httpStatus: response.status,
            error: `Document download failed with HTTP ${response.status}`
          };
        }
        return {
          success: false,
          httpStatus: response.status,
          error: `Document download failed with HTTP ${response.status}`
        };
      }

      const contentLength = Number(response.headers.get('content-length'));
      if (Number.isFinite(contentLength) && contentLength > MAX_DOCUMENT_BYTES) {
        return { success: false, error: 'Downloaded document exceeds the 100 MB limit.' };
      }

      const reader = response.body?.getReader();
      if (!reader) {
        return { success: false, error: 'Storage returned an empty document response.' };
      }

      fd = fs.openSync(partPath, 'wx', 0o600);
      const hash = crypto.createHash('sha256');
      const headerChunks: Buffer[] = [];
      let headerBytes = 0;
      let totalBytes = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;

        totalBytes += value.byteLength;
        if (totalBytes > MAX_DOCUMENT_BYTES) {
          try {
            await reader.cancel();
          } catch {}
          cleanupPart();
          return { success: false, error: 'Downloaded document exceeds the 100 MB limit.' };
        }

        const buf = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
        fs.writeSync(fd, buf);
        hash.update(buf);

        if (headerBytes < 256) {
          const needed = Math.min(buf.length, 256 - headerBytes);
          headerChunks.push(buf.subarray(0, needed));
          headerBytes += needed;
        }
      }

      fs.closeSync(fd);
      fd = null;

      if (totalBytes === 0) {
        cleanupPart();
        return { success: false, error: 'Downloaded document is empty.' };
      }

      if (params.expectedSizeBytes !== null && totalBytes !== params.expectedSizeBytes) {
        cleanupPart();
        return {
          success: false,
          error: `Downloaded file size mismatch (expected ${params.expectedSizeBytes} bytes, received ${totalBytes} bytes).`
        };
      }

      if (params.expectedSha256 && params.expectedSha256 !== '0'.repeat(64)) {
        const actualSha256 = hash.digest('hex');
        if (actualSha256 !== params.expectedSha256) {
          cleanupPart();
          return {
            success: false,
            error: 'Downloaded file failed cryptographic SHA-256 integrity verification.'
          };
        }
      }

      const headerBuffer = Buffer.concat(headerChunks);
      const detectedFormat = detectMagicFormat(headerBuffer);
      if (!detectedFormat) {
        const preview = headerBuffer.toString('utf8').trim().toLowerCase();
        cleanupPart();
        if (preview.startsWith('<!doctype') || preview.includes('<html')) {
          return { success: false, error: 'Downloaded file is an HTML web page rather than a printable document.' };
        }
        if (preview.startsWith('{') || preview.startsWith('[')) {
          return { success: false, error: 'Downloaded file is a JSON payload rather than a printable document.' };
        }
        return {
          success: false,
          error: 'Downloaded file content does not match genuine document/image binary signatures (expected PDF, PNG, JPEG, or WEBP).'
        };
      }

      const extensionByFormat: Record<'pdf' | 'jpeg' | 'png' | 'webp', string> = {
        pdf: '.pdf',
        jpeg: '.jpg',
        png: '.png',
        webp: '.webp'
      };

      const finalPath = M2MCrypto.assertPathWithinBase(
        tempDir,
        path.join(tempDir, `${baseName}${extensionByFormat[detectedFormat]}`)
      );
      fs.renameSync(partPath, finalPath);
      partCleanedUp = true;

      const diskFileSize = fs.existsSync(finalPath) ? fs.statSync(finalPath).size : 0;
      logger.info('NETWORK', `Document stream & verification complete for ${params.jobId}`, {
        source: params.sourceLabel,
        targetFilePath: finalPath,
        diskFileSize,
        detectedFormat,
        integrityVerified: Boolean(params.expectedSha256)
      });

      return { success: true, filePath: finalPath };
    } catch (err: any) {
      cleanupPart();
      logger.error('NETWORK', `Error streaming document for ${params.jobId}: ${err?.message || err}`);
      return { success: false, error: err?.message || 'Document download failed.' };
    } finally {
      if (!partCleanedUp) {
        cleanupPart();
      }
    }
  }

  /**
   * Downloads print document safely into temporary local storage for printing.
   * Streams directly to disk via `.part` temp files (preventing large RAM allocations),
   * verifies SHA-256 + binary magic bytes, automatically refreshes expired R2 signed URLs once,
   * and falls back cleanly to authenticated backend streaming when needed.
   */
  public async downloadDocument(
    jobId: string,
    downloadPathOrUrl?: string,
    fileId?: string
  ): Promise<{ success: boolean; filePath?: string; error?: string }> {
    let resolvedFileId = fileId;
    if (!resolvedFileId && downloadPathOrUrl) {
      try {
        const parsedHint = new URL(downloadPathOrUrl, `${this.getBaseUrl()}/`);
        resolvedFileId = parsedHint.searchParams.get('fileId') || undefined;
      } catch {}
    }

    const backendOrigin = new URL(this.getBaseUrl()).origin;

    // Step 1: Request a fresh signed URL from the backend (M2M authenticated)
    const signedRes = await this.requestSignedDownloadUrl(jobId, resolvedFileId);
    if (signedRes.success && signedRes.signedUrl) {
      const validatedSignedUrl = this.isAllowedSignedStorageUrl(signedRes.signedUrl);
      if (validatedSignedUrl) {
        const sendAuth = validatedSignedUrl.origin === backendOrigin;
        const sourceLabel =
          signedRes.storageProvider === 'r2' ? 'Cloudflare R2 signed URL' : 'private cloud storage signed URL';
        logger.info('NETWORK', `Downloading document for job ${jobId} via ${sourceLabel}.`);

        const firstAttempt = await this.streamToVerifiedFile({
          jobId,
          targetUrl: validatedSignedUrl,
          sendAgentAuthHeaders: sendAuth,
          sourceLabel,
          expectedSha256: signedRes.expectedSha256 ?? null,
          expectedSizeBytes: signedRes.expectedSizeBytes ?? null
        });

        if (firstAttempt.success) {
          return firstAttempt;
        }

        // If signed URL expired / clock-skew rejected (HTTP 400 or 403), request one fresh URL and retry once
        if (firstAttempt.httpStatus === 400 || firstAttempt.httpStatus === 403) {
          logger.warn('NETWORK', `Signed storage URL returned HTTP ${firstAttempt.httpStatus} for ${jobId}; requesting fresh signed URL...`);
          const refreshRes = await this.requestSignedDownloadUrl(jobId, resolvedFileId);
          if (refreshRes.success && refreshRes.signedUrl) {
            const refreshedUrl = this.isAllowedSignedStorageUrl(refreshRes.signedUrl);
            if (refreshedUrl) {
              const secondAttempt = await this.streamToVerifiedFile({
                jobId,
                targetUrl: refreshedUrl,
                sendAgentAuthHeaders: refreshedUrl.origin === backendOrigin,
                sourceLabel: `${sourceLabel} (refreshed)`,
                expectedSha256: refreshRes.expectedSha256 ?? null,
                expectedSizeBytes: refreshRes.expectedSizeBytes ?? null
              });
              if (secondAttempt.success) {
                return secondAttempt;
              }
            }
          }
          // Fall through to authenticated backend stream fallback below
        } else {
          return firstAttempt;
        }
      }
    } else if (!signedRes.fallbackToStream && signedRes.error) {
      // Hard authorization/payment denial (e.g. 401/403 unpaid or cross-shop) — do not bypass
      return { success: false, error: signedRes.error };
    }

    // Step 2: Authenticated backend stream fallback
    let fallbackTarget: URL;
    try {
      fallbackTarget = new URL(
        downloadPathOrUrl ||
          `/api/agent/jobs/${encodeURIComponent(jobId)}/file${resolvedFileId ? `?fileId=${encodeURIComponent(resolvedFileId)}` : ''}`,
        `${this.getBaseUrl()}/`
      );
      if (fallbackTarget.origin !== backendOrigin) {
        return { success: false, error: 'Document URL must use the configured EasyToPrint backend.' };
      }
    } catch {
      return { success: false, error: 'Invalid document download URL.' };
    }

    logger.info('NETWORK', `Downloading document for job ${jobId} via authenticated backend stream.`);
    return this.streamToVerifiedFile({
      jobId,
      targetUrl: fallbackTarget,
      sendAgentAuthHeaders: true,
      sourceLabel: 'configured backend stream',
      expectedSha256: null,
      expectedSizeBytes: null
    });
  }
}
