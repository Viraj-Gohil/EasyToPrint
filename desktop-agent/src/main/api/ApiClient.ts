import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { AgentConfig, DiscoveredPrinter, PrintJobItem, PlanEntitlements } from '../../renderer/types/agent.js';
import { M2MCrypto } from '../security/M2MCrypto.js';
import { getTempSpoolDir } from '../storage/AppPaths.js';
import { logger } from '../logger/AgentLogger.js';
import { normalizeAgentServerUrl } from '../../shared/agentDomainConfig.js';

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

  /**
   * Pairs the agent device with the shop cloud backend
   */
  public async pairDevice(pairingData: {
    serverUrl: string;
    shopId: string;
    authToken: string;
    deviceName?: string;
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
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'EasyToPrint-Agent-Win64/v1.4.2'
        },
        body: JSON.stringify({
          shopId: pairingData.shopId,
          authToken: pairingData.authToken,
          deviceName: pairingData.deviceName || this.config.deviceName
        })
      });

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
      logger.error('AUTH', `Network error during pairing: ${err.message}`);
      return { success: false, error: `Connection failed: ${err.message}` };
    }
  }

  /**
   * Securely disconnects this desktop agent from the backend shop
   */
  public async disconnectDevice(): Promise<{ success: boolean; error?: string }> {
    const url = `${this.getBaseUrl()}/api/agent/disconnect`;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: this.getHeaders()
      });
      const data = (await response.json().catch(() => ({}))) as { success?: boolean; error?: string };
      return { success: response.ok && Boolean(data.success), error: data.error };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Sends heartbeat ping to maintain online status and acknowledge connectivity
   */
  public async sendHeartbeat(metricsPayload?: any): Promise<{
    success: boolean;
    status?: string;
    error?: string;
    code?: string;
    sessionReplaced?: boolean;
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

      const response = await fetch(url, options);

      const data = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        status?: string;
        error?: string;
        code?: string;
      };

      if (!response.ok || !data.success) {
        return {
          success: false,
          code: data.code,
          sessionReplaced: data.code === 'SESSION_REPLACED' || data.error?.includes('replaced by another device'),
          error: data.error || `HTTP ${response.status}`
        };
      }

      return { success: Boolean(data.success), status: data.status };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Reports detailed resource metrics and telemetry to the backend
   */
  public async sendHealthReport(metricsPayload: any): Promise<{ success: boolean; error?: string }> {
    const url = `${this.getBaseUrl()}/api/agent/health-report`;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          ...this.getHeaders(),
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(metricsPayload)
      });
      const data = (await response.json().catch(() => ({}))) as { success?: boolean; error?: string };
      return { success: response.ok && Boolean(data.success), error: data.error };
    } catch (err: any) {
      return { success: false, error: err.message };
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
      const response = await fetch(`${this.getBaseUrl()}/api/agent/info`, {
        method: 'GET',
        headers: this.getHeaders()
      });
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
      return { success: false, error: err.message };
    }
  }

  /**
   * Pushes discovered Windows printers to shop inventory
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
      const response = await fetch(`${this.getBaseUrl()}/api/agent/printer-entitlements`, {
        method: 'GET',
        headers: this.getHeaders()
      });
      const data = (await response.json()) as {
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
      return { success: false, error: err.message };
    }
  }

  public async fetchEntitlements(): Promise<{
    success: boolean;
    entitlements?: PlanEntitlements;
    error?: string;
  }> {
    try {
      const response = await fetch(`${this.getBaseUrl()}/api/agent/entitlements`, {
        method: 'GET',
        headers: this.getHeaders()
      });
      const data = (await response.json()) as {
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
      return { success: false, error: err.message };
    }
  }

  public async syncPrinters(printers: DiscoveredPrinter[]): Promise<{ success: boolean; error?: string }> {
    const url = `${this.getBaseUrl()}/api/agent/printers/sync`;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify({ printers })
      });

      const data = (await response.json()) as { success?: boolean; error?: string };
      return { success: response.ok && Boolean(data.success), error: data.error || (!response.ok ? `HTTP ${response.status}` : undefined) };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  public async registerPrinter(
    printerName: string,
    registered: boolean
  ): Promise<{ success: boolean; error?: string; code?: string }> {
    const url = `${this.getBaseUrl()}/api/agent/printers/register`;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify({ printerName, registered })
      });

      const data = (await response.json().catch(() => ({}))) as { success?: boolean; error?: string; code?: string };
      return {
        success: response.ok && Boolean(data.success),
        error: data.error || (!response.ok ? `HTTP ${response.status}` : undefined),
        code: data.code
      };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  public async updatePrinterOwnerConfig(
    printerName: string,
    ownerConfig: Record<string, any>,
    effectiveCapabilities?: Record<string, any>
  ): Promise<{ success: boolean; error?: string }> {
    const url = `${this.getBaseUrl()}/api/agent/printers/${encodeURIComponent(printerName)}/owner-config`;
    try {
      const response = await fetch(url, {
        method: 'PUT',
        headers: this.getHeaders(),
        body: JSON.stringify({ ownerConfig, effectiveCapabilities })
      });
      const data = (await response.json().catch(() => ({}))) as { success?: boolean; error?: string };
      return { success: response.ok && Boolean(data.success), error: data.error };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Fetches queued print jobs authorized for this shop
   */
  public async fetchPendingJobs(): Promise<{
    success: boolean;
    jobs: PrintJobItem[];
    error?: string;
    code?: string;
    sessionReplaced?: boolean;
  }> {
    const url = `${this.getBaseUrl()}/api/agent/jobs?shopId=${encodeURIComponent(this.config.shopId)}`;

    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: this.getHeaders()
      });

      const data = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        jobs?: PrintJobItem[];
        error?: string;
        code?: string;
      };

      if (!response.ok || !data.success) {
        return {
          success: false,
          jobs: [],
          code: data.code,
          sessionReplaced: data.code === 'SESSION_REPLACED' || data.error?.includes('replaced by another device'),
          error: data.error || `HTTP ${response.status}`
        };
      }

      return { success: true, jobs: data.jobs || [] };
    } catch (err: any) {
      return { success: false, jobs: [], error: err.message };
    }
  }

  /**
   * Claims a print job to lock it exclusively for this desktop agent
   */
  public async claimJob(jobId: string): Promise<{ success: boolean; job?: PrintJobItem; error?: string }> {
    const url = `${this.getBaseUrl()}/api/agent/jobs/${encodeURIComponent(jobId)}/claim`;

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: this.getHeaders()
      });

      const data = (await response.json()) as { success?: boolean; error?: string; job?: PrintJobItem };
      if (!response.ok || !data.success) {
        return { success: false, error: data.error || 'Failed to claim job' };
      }

      return { success: true, job: data.job };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Updates job status (DOWNLOADING | PRINTING | SUBMITTED_TO_SPOOLER | COMPLETED | FAILED | REQUIRES_ATTENTION | AWAITING_RECONCILIATION)
   */
  public async updateJobStatus(
    jobId: string,
    status: 'QUEUED' | 'ASSIGNED' | 'DOWNLOADING' | 'PRINTING' | 'SUBMITTED_TO_SPOOLER' | 'COMPLETED' | 'FAILED' | 'REQUIRES_ATTENTION' | 'AWAITING_RECONCILIATION',
    errorMessage?: string,
    printerName?: string,
    retrySafe?: boolean,
    pagesPrinted?: number,
    spoolerJobId?: string | number
  ): Promise<{ success: boolean; error?: string }> {
    const url = `${this.getBaseUrl()}/api/agent/jobs/${encodeURIComponent(jobId)}/status`;
    const correlationId = `corr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    logger.info('NETWORK', `[Sync] Updating job status (Correlation: ${correlationId})`, {
      jobId,
      status,
      spoolerJobId: spoolerJobId || null,
      printerName: printerName || null,
      operationName: 'UPDATE_JOB_STATUS'
    });

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          ...this.getHeaders(),
          'x-correlation-id': correlationId
        },
        body: JSON.stringify({
          status,
          errorMessage,
          printerName,
          retrySafe,
          pagesPrinted,
          spoolerJobId
        })
      });

      const data = (await response.json().catch(() => ({}))) as { success?: boolean; error?: string };

      if (!response.ok || !data.success) {
        logger.warn('NETWORK', `[Sync] Status update rejected (HTTP ${response.status}) for job ${jobId}`, {
          correlationId,
          status,
          httpStatus: response.status,
          error: data.error
        });
        return { success: false, error: data.error || `HTTP ${response.status}` };
      }

      logger.info('NETWORK', `[Sync] Status ${status} synced successfully for job ${jobId} (Correlation: ${correlationId})`);
      return { success: true };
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
  private isAllowedSignedStorageUrl(rawUrl: string): URL | null {
    try {
      const parsed = new URL(rawUrl);
      const backendOrigin = new URL(this.getBaseUrl()).origin;
      if (parsed.origin === backendOrigin) {
        return parsed;
      }
      if (parsed.protocol !== 'https:') {
        return null;
      }
      const host = parsed.hostname.toLowerCase();
      const isCloudflareR2 = host.endsWith('.r2.cloudflarestorage.com');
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
    error?: string;
  }> {
    const query = fileId ? `?fileId=${encodeURIComponent(fileId)}` : '';
    const url = `${this.getBaseUrl()}/api/agent/jobs/${encodeURIComponent(jobId)}/download-url${query}`;
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: this.getHeaders(),
        redirect: 'error'
      });

      if (res.status === 404) {
        return { success: false, fallbackToStream: true };
      }

      if (!res.ok) {
        let errMsg = `Signed download request rejected with HTTP ${res.status}`;
        try {
          const body = (await res.json()) as any;
          if (body?.code === 'DIRECT_SIGNED_URL_UNAVAILABLE') {
            return { success: false, fallbackToStream: true };
          }
          if (body?.error) errMsg = String(body.error);
        } catch {}
        return { success: false, error: errMsg };
      }

      const data = (await res.json()) as any;
      if (!data?.success || typeof data?.signedUrl !== 'string') {
        return { success: false, fallbackToStream: true };
      }

      return {
        success: true,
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
   * Downloads print document safely into temporary local storage for printing.
   * Prefers fresh short-lived signed R2 download URLs (verifying SHA-256 + binary magic bytes)
   * and falls back cleanly to authenticated backend streaming for legacy documents.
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

    let downloadTarget: URL | null = null;
    let sendAgentAuthHeaders = true;
    let expectedSha256: string | null = null;
    let expectedSizeBytes: number | null = null;
    let sourceLabel = 'configured backend';

    // Step 1: Request a fresh signed URL from the backend (M2M authenticated)
    const signedRes = await this.requestSignedDownloadUrl(jobId, resolvedFileId);
    if (signedRes.success && signedRes.signedUrl) {
      const validatedSignedUrl = this.isAllowedSignedStorageUrl(signedRes.signedUrl);
      if (validatedSignedUrl) {
        downloadTarget = validatedSignedUrl;
        // Never send M2M agent credentials to external R2/Supabase storage endpoints
        sendAgentAuthHeaders = validatedSignedUrl.origin === new URL(this.getBaseUrl()).origin;
        expectedSha256 = signedRes.expectedSha256 ?? null;
        expectedSizeBytes = signedRes.expectedSizeBytes ?? null;
        sourceLabel = signedRes.storageProvider === 'r2' ? 'Cloudflare R2 signed URL' : 'private cloud storage signed URL';
      }
    } else if (!signedRes.fallbackToStream && signedRes.error) {
      // Hard authorization/payment denial (e.g. 403 unpaid or cross-shop) — do not bypass
      return { success: false, error: signedRes.error };
    }

    // Step 2: Legacy backend stream fallback if signed URL was unavailable
    if (!downloadTarget) {
      try {
        const fallbackTarget = new URL(
          downloadPathOrUrl ||
            `/api/agent/jobs/${encodeURIComponent(jobId)}/file${resolvedFileId ? `?fileId=${encodeURIComponent(resolvedFileId)}` : ''}`,
          `${this.getBaseUrl()}/`
        );
        if (fallbackTarget.origin !== new URL(this.getBaseUrl()).origin) {
          return { success: false, error: 'Document URL must use the configured EasyToPrint backend.' };
        }
        downloadTarget = fallbackTarget;
        sendAgentAuthHeaders = true;
      } catch {
        return { success: false, error: 'Invalid document download URL.' };
      }
    }

    logger.info('NETWORK', `Downloading document for job ${jobId} via ${sourceLabel}.`);

    try {
      const response = await fetch(downloadTarget, {
        method: 'GET',
        headers: sendAgentAuthHeaders ? this.getHeaders() : { Accept: '*/*' },
        redirect: 'error'
      });

      if (!response.ok) {
        const ct = response.headers.get('content-type')?.toLowerCase() || '';
        if (ct.includes('application/json')) {
          try {
            const errData = (await response.json()) as any;
            return { success: false, error: errData?.error || `Server rejected document download with HTTP ${response.status}` };
          } catch {}
        }
        if (ct.includes('text/html')) {
          return { success: false, error: `Document download failed: Server returned an HTML error page (HTTP ${response.status}).` };
        }
        return { success: false, error: `Document download failed with HTTP ${response.status}` };
      }

      const contentLength = Number(response.headers.get('content-length'));
      if (Number.isFinite(contentLength) && contentLength > 100 * 1024 * 1024) {
        return { success: false, error: 'Downloaded document exceeds the 100 MB limit.' };
      }
      const reader = response.body?.getReader();
      if (!reader) return { success: false, error: 'Storage returned an empty document response.' };
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > 100 * 1024 * 1024) {
          await reader.cancel();
          return { success: false, error: 'Downloaded document exceeds the 100 MB limit.' };
        }
        chunks.push(value);
      }
      if (totalBytes === 0) return { success: false, error: 'Downloaded document is empty.' };
      const buffer = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));

      // Verify byte size & SHA-256 download integrity when authoritative metadata is provided
      if (expectedSizeBytes !== null && buffer.length !== expectedSizeBytes) {
        return {
          success: false,
          error: `Downloaded file size mismatch (expected ${expectedSizeBytes} bytes, received ${buffer.length} bytes).`
        };
      }
      if (expectedSha256 && expectedSha256 !== '0'.repeat(64)) {
        const actualSha256 = crypto.createHash('sha256').update(buffer).digest('hex');
        if (actualSha256 !== expectedSha256) {
          return {
            success: false,
            error: 'Downloaded file failed cryptographic SHA-256 integrity verification.'
          };
        }
      }

      // Inspect binary magic numbers directly from the downloaded buffer
      let detectedFormat: 'pdf' | 'png' | 'jpeg' | 'webp' | null = null;
      if (buffer.length >= 5 && buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
        detectedFormat = 'pdf';
      } else if (
        buffer.length >= 8 &&
        buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      ) {
        detectedFormat = 'png';
      } else if (
        buffer.length >= 3 &&
        buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
      ) {
        detectedFormat = 'jpeg';
      } else if (
        buffer.length >= 12 &&
        buffer.toString('ascii', 0, 4) === 'RIFF' &&
        buffer.toString('ascii', 8, 12) === 'WEBP'
      ) {
        detectedFormat = 'webp';
      }

      if (!detectedFormat) {
        const preview = buffer.toString('utf8', 0, Math.min(256, buffer.length)).trim().toLowerCase();
        if (preview.startsWith('<!doctype') || preview.includes('<html')) {
          return { success: false, error: 'Downloaded file is an HTML web page rather than a printable document.' };
        }
        if (preview.startsWith('{') || preview.startsWith('[')) {
          return { success: false, error: 'Downloaded file is a JSON payload rather than a printable document.' };
        }
        return { success: false, error: 'Downloaded file content does not match genuine document/image binary signatures (expected PDF, PNG, JPEG, or WEBP).' };
      }

      const extensionByFormat: Record<string, string> = {
        pdf: '.pdf',
        jpeg: '.jpg',
        png: '.png',
        webp: '.webp'
      };

      const formatByMime: Record<string, 'pdf' | 'jpeg' | 'png' | 'webp'> = {
        'application/pdf': 'pdf',
        'image/jpeg': 'jpeg',
        'image/png': 'png',
        'image/webp': 'webp'
      };

      const contentType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() || '';
      if (contentType && formatByMime[contentType] && formatByMime[contentType] !== detectedFormat) {
        logger.warn('NETWORK', `Declared Content-Type (${contentType}) differed from binary payload signature (${detectedFormat}). Using verified binary payload.`);
      }

      const tempDir = getTempSpoolDir();
      if (!fs.existsSync(tempDir)) {
        fs.mkdirSync(tempDir, { recursive: true, mode: 0o700 });
      }
      logger.info('NETWORK', `Spool directory status for ${jobId}:`, {
        resolvedTempDir: tempDir,
        existsNow: fs.existsSync(tempDir)
      });

      const filePath = path.join(
        tempDir,
        `${M2MCrypto.sanitizeFilename(jobId)}_${crypto.randomUUID()}${extensionByFormat[detectedFormat]}`
      );
      fs.writeFileSync(filePath, buffer, { flag: 'wx', mode: 0o600 });
      const fileSavedSuccessfully = fs.existsSync(filePath);
      const actualSize = fileSavedSuccessfully ? fs.statSync(filePath).size : 0;

      logger.info('NETWORK', `Document download & local disk write complete for ${jobId}:`, {
        source: sourceLabel,
        targetFilePath: filePath,
        bufferSize: buffer.length,
        diskFileSize: actualSize,
        detectedFormat,
        integrityVerified: Boolean(expectedSha256),
        fileExistsOnDisk: fileSavedSuccessfully
      });

      return { success: true, filePath };
    } catch (err: any) {
      logger.error('NETWORK', `Error downloading document for ${jobId}: ${err.message}`);
      return { success: false, error: err.message };
    }
  }
}
