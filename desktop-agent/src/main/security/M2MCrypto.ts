import crypto from 'crypto';
import path from 'path';

export const EASYTOPRINT_AGENT_VERSION = '1.4.2';

export function getAgentUserAgent(version = EASYTOPRINT_AGENT_VERSION): string {
  return `EasyToPrint-Agent-Win64/v${version}`;
}

const WINDOWS_RESERVED_BASENAMES = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9'
]);

export class M2MCrypto {
  /**
   * Constructs standard headers for EasyToPrint Cloud Machine-to-Machine requests
   */
  public static buildAuthHeaders(params: {
    agentId: string;
    authToken: string;
    shopId?: string;
    version?: string;
  }): Record<string, string> {
    const headers: Record<string, string> = {
      'x-agent-id': params.agentId,
      'x-agent-token': params.authToken,
      'Content-Type': 'application/json',
      'User-Agent': getAgentUserAgent(params.version)
    };

    if (params.shopId) {
      headers['x-shop-id'] = params.shopId;
    }

    return headers;
  }

  /**
   * Generates HMAC SHA256 signature for signed payloads
   */
  public static signPayload(payload: string, secretKey: string): string {
    return crypto.createHmac('sha256', secretKey).update(payload).digest('hex');
  }

  /**
   * Sanitizes Windows filenames to prevent shell injection, reserved device names, or path traversal
   */
  public static sanitizeFilename(filename: string): string {
    const rawBase = path.basename(String(filename || 'document').replace(/\0/g, ''));
    let clean = rawBase.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
    if (!clean) {
      clean = 'document';
    }
    const dotIndex = clean.indexOf('.');
    const stem = (dotIndex >= 0 ? clean.slice(0, dotIndex) : clean).toUpperCase();
    if (WINDOWS_RESERVED_BASENAMES.has(stem)) {
      clean = `file_${clean}`;
    }
    return clean.slice(0, 120);
  }

  /**
   * Sanitizes printer names for safe use in Windows PowerShell / CLI commands
   */
  public static sanitizePrinterName(printerName: string): string {
    return String(printerName || '')
      .replace(/[\0\r\n\t"';`$|<>&]/g, '')
      .trim()
      .slice(0, 200);
  }

  /**
   * Resolves a target path and guarantees it stays strictly confined within baseDir.
   */
  public static assertPathWithinBase(baseDir: string, targetPath: string): string {
    const resolvedBase = path.resolve(baseDir);
    const resolvedTarget = path.resolve(targetPath);
    if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(resolvedBase + path.sep)) {
      throw new Error('Resolved path escapes the authorized storage directory.');
    }
    return resolvedTarget;
  }
}
