import fs from 'fs';
import path from 'path';
import { AgentLogEntry } from '../../renderer/types/agent.js';
import { getLogsDir } from '../storage/AppPaths.js';

const MAX_LOG_FILE_BYTES = 5 * 1024 * 1024; // 5 MB per rotated log file
const LOG_RETENTION_DAYS = 14;
const SENSITIVE_KEY_PATTERN = /(token|secret|password|authorization|signature|credential|apikey|api_key|x-agent-token)/i;

export function redactSensitiveText(input: string): string {
  if (!input) return '';
  return String(input)
    .replace(/\bagt_tok_[A-Za-z0-9_-]+\b/g, '[REDACTED_TOKEN]')
    .replace(/(Bearer\s+)[^\s"',}]+/gi, '$1[REDACTED]')
    .replace(/(x-agent-token["']?\s*[:=]\s*["']?)[^"',\s}]+/gi, '$1[REDACTED]')
    .replace(/([?&](?:X-Amz-Signature|X-Amz-Credential|X-Amz-Security-Token|token|sig|signature|auth)=)[^&\s"']+/gi, '$1[REDACTED]')
    .replace(/\bhttps:\/\/[^\s"']+\?(?=[^\s"']*X-Amz-Signature=)[^\s"']+/gi, (match) => {
      const qIdx = match.indexOf('?');
      return qIdx > 0 ? `${match.slice(0, qIdx)}?[REDACTED_SIGNED_QUERY]` : '[REDACTED_SIGNED_URL]';
    });
}

export function redactLogDetails(value: unknown, depth = 0): any {
  if (value === null || value === undefined) return value;
  if (depth > 4) return '[TRUNCATED]';
  if (typeof value === 'string') {
    return redactSensitiveText(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Error) {
    return redactSensitiveText(value.message);
  }
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => redactLogDetails(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = '[REDACTED]';
      } else if (/signedurl/i.test(key) && typeof val === 'string') {
        const qIdx = val.indexOf('?');
        out[key] = qIdx > 0 ? `${val.slice(0, qIdx)}?[REDACTED_SIGNED_QUERY]` : val;
      } else {
        out[key] = redactLogDetails(val, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export class AgentLogger {
  private static instance: AgentLogger;
  private logDirectory: string;
  private currentDateStr: string;
  private currentLogFile: string;
  private memoryLogs: AgentLogEntry[] = [];
  private maxMemoryLogs = 250;
  private broadcastListener?: (entry: AgentLogEntry) => void;
  private lastPruneAt = 0;

  private constructor() {
    this.logDirectory = getLogsDir();
    this.currentDateStr = this.getTodayDateStr();
    this.currentLogFile = path.join(this.logDirectory, `agent_${this.currentDateStr}.log`);
    this.pruneOldLogs();
  }

  public static getInstance(): AgentLogger {
    if (!AgentLogger.instance) {
      AgentLogger.instance = new AgentLogger();
    }
    return AgentLogger.instance;
  }

  private getTodayDateStr(): string {
    return new Date().toISOString().split('T')[0];
  }

  private ensureCurrentLogFile(): void {
    const today = this.getTodayDateStr();
    if (today !== this.currentDateStr) {
      this.currentDateStr = today;
      this.currentLogFile = path.join(this.logDirectory, `agent_${today}.log`);
      this.pruneOldLogs();
      return;
    }

    try {
      if (fs.existsSync(this.currentLogFile)) {
        const stat = fs.statSync(this.currentLogFile);
        if (stat.size >= MAX_LOG_FILE_BYTES) {
          const rotated = path.join(
            this.logDirectory,
            `agent_${today}_${Date.now()}.log`
          );
          fs.renameSync(this.currentLogFile, rotated);
          this.pruneOldLogs();
        }
      }
    } catch {
      // Non-fatal rotation notice
    }

    if (Date.now() - this.lastPruneAt > 6 * 60 * 60 * 1000) {
      this.pruneOldLogs();
    }
  }

  public pruneOldLogs(maxDays = LOG_RETENTION_DAYS): number {
    this.lastPruneAt = Date.now();
    let deleted = 0;
    try {
      if (!fs.existsSync(this.logDirectory)) return 0;
      const cutoff = Date.now() - maxDays * 24 * 60 * 60 * 1000;
      for (const file of fs.readdirSync(this.logDirectory)) {
        if (!file.endsWith('.log')) continue;
        const fullPath = path.join(this.logDirectory, file);
        if (fullPath === this.currentLogFile) continue;
        try {
          const stat = fs.statSync(fullPath);
          if (stat.isFile() && stat.mtimeMs < cutoff) {
            fs.unlinkSync(fullPath);
            deleted++;
          }
        } catch {
          // Ignore locked files
        }
      }
    } catch {
      // Ignore directory read error
    }
    return deleted;
  }

  public setBroadcastListener(listener: (entry: AgentLogEntry) => void): void {
    this.broadcastListener = listener;
  }

  private append(
    level: AgentLogEntry['level'],
    category: AgentLogEntry['category'],
    message: string,
    details?: Record<string, any>
  ): void {
    const safeMessage = redactSensitiveText(message);
    const safeDetails = details !== undefined ? (redactLogDetails(details) as Record<string, any>) : undefined;

    const entry: AgentLogEntry = {
      id: `log_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      timestamp: new Date().toISOString(),
      level,
      category,
      message: safeMessage,
      details: safeDetails
    };

    this.memoryLogs.unshift(entry);
    if (this.memoryLogs.length > this.maxMemoryLogs) {
      this.memoryLogs.pop();
    }

    const logLine = `[${entry.timestamp}] [${entry.level}] [${entry.category}] ${entry.message}${
      safeDetails ? ' ' + JSON.stringify(safeDetails) : ''
    }\n`;

    try {
      this.ensureCurrentLogFile();
      fs.appendFileSync(this.currentLogFile, logLine, 'utf8');
    } catch {
      // Ignore disk write failure
    }

    console.log(`[${entry.level}] [${entry.category}] ${entry.message}`);

    if (this.broadcastListener) {
      try {
        this.broadcastListener(entry);
      } catch {
        // Ignore IPC broadcast error
      }
    }
  }

  public info(category: AgentLogEntry['category'], message: string, details?: Record<string, any>): void {
    this.append('INFO', category, message, details);
  }

  public warn(category: AgentLogEntry['category'], message: string, details?: Record<string, any>): void {
    this.append('WARN', category, message, details);
  }

  public error(category: AgentLogEntry['category'], message: string, details?: Record<string, any>): void {
    this.append('ERROR', category, message, details);
  }

  public debug(category: AgentLogEntry['category'], message: string, details?: Record<string, any>): void {
    this.append('DEBUG', category, message, details);
  }

  public getRecentLogs(): AgentLogEntry[] {
    return [...this.memoryLogs];
  }

  public clear(): void {
    this.memoryLogs = [];
  }

  public getLogFilePath(): string {
    return this.currentLogFile;
  }

  public getSanitizedExport(): string {
    const entries = this.memoryLogs.map(({ timestamp, level, category, message, details }) => ({
      timestamp,
      level,
      category,
      message: redactSensitiveText(message),
      details: details ? redactLogDetails(details) : undefined
    }));
    return JSON.stringify(entries, null, 2);
  }
}

export const logger = AgentLogger.getInstance();
