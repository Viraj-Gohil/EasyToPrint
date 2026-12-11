/**
 * Shared singleton instances of the Neon business and payment repositories.
 *
 * These are initialized lazily using the same PostgreSQL pool as paymentStorage.ts
 * so there is exactly one connection pool for the entire server process.
 *
 * All consumers must handle the case where DATABASE_URL is not set:
 * - isNeonDatabaseConfigured() returns false
 * - Calling any repository method throws because the underlying pool is null
 */
import { Pool } from 'pg';
import dotenv from 'dotenv';
import dns from 'dns';

try {
  dns.setDefaultResultOrder('ipv4first');
} catch {}

import { NeonBusinessRepository } from './neonRepositories';
import { DurableCheckoutRepository } from './durableCheckoutRepository';
import { DurableGuestCheckoutRepository } from './guestCheckoutRepository';
import { DurablePaymentRepository } from './durablePaymentRepository';

export function isValidDatabaseUrl(rawUrl?: string): boolean {
  if (!rawUrl) return false;
  const url = rawUrl.replace(/^['"]|['"]$/g, '').trim();
  if (!url) return false;

  if (
    url.includes('@HOST/') ||
    url.includes('@HOST:') ||
    url.endsWith('@HOST') ||
    url.includes('USER:PASSWORD') ||
    url.includes('YOUR_DATABASE_URL') ||
    url.includes('your-database-url') ||
    url.includes('placeholder') ||
    url.includes('HOST')
  ) {
    return false;
  }

  try {
    const parsed = new URL(url);
    if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'host' ||
      host === 'user' ||
      host === 'password' ||
      host === 'dbname' ||
      host === 'your_host' ||
      host === 'your-host'
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

dotenv.config({ override: true });

// Never hardcode database credentials. Always read DATABASE_URL strictly from environment.
function resolveConfiguredDatabaseUrl(): string | null {
  const raw = (process.env.DATABASE_URL || '').trim().replace(/^['"]|['"]$/g, '').trim();
  if (!raw || !isValidDatabaseUrl(raw)) {
    return null;
  }
  return raw;
}

export function sanitizeDbErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Unknown database error');
  return raw.replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://[REDACTED]');
}

let _sharedPool: Pool | null = null;
let _overridePoolConfigured: boolean | null = null;
let _loggedInsecureSslWarning = false;

export interface EasyToPrintPgPoolConfig {
  connectionString: string;
  max: number;
  idleTimeoutMillis: number;
  connectionTimeoutMillis: number;
  statement_timeout: number;
  query_timeout: number;
  keepAlive: boolean;
  ssl: false | { rejectUnauthorized: boolean; ca?: string };
  lookup: (hostname: string, options: any, callback: any) => void;
}

function decodeCaCertificate(rawCert?: string): string | undefined {
  const trimmed = (rawCert || '').trim();
  if (!trimmed) return undefined;
  if (trimmed.includes('-----BEGIN CERTIFICATE-----')) {
    return trimmed.replace(/\\n/g, '\n');
  }
  try {
    const decoded = Buffer.from(trimmed, 'base64').toString('utf8');
    if (decoded.includes('-----BEGIN CERTIFICATE-----')) {
      return decoded;
    }
  } catch {}
  return trimmed;
}

/**
 * Builds a hardened, single-process PostgreSQL pool configuration:
 * - Enforces TLS certificate verification (`rejectUnauthorized: true`) for all non-localhost hosts.
 * - Supports custom CA bundle via DATABASE_CA_CERT or PG_CA_CERT.
 * - Configures conservative pool size (default max: 10) and statement/query timeouts (15s) to prevent hung queries.
 */
export function buildPgPoolConfig(
  connectionString: string,
  env: NodeJS.ProcessEnv = process.env
): EasyToPrintPgPoolConfig {
  let isLocalhost = false;
  let explicitSslMode = '';
  try {
    const parsed = new URL(connectionString);
    const host = parsed.hostname.toLowerCase();
    isLocalhost = host === 'localhost' || host === '127.0.0.1' || host === '::1';
    explicitSslMode = (parsed.searchParams.get('sslmode') || '').toLowerCase();
  } catch {
    isLocalhost = connectionString.includes('localhost') || connectionString.includes('127.0.0.1');
  }

  const parsedMax = Number(env.DB_POOL_MAX);
  const max = Number.isFinite(parsedMax) && parsedMax > 0
    ? Math.min(20, Math.max(2, Math.floor(parsedMax)))
    : 10;

  const parsedIdle = Number(env.DB_IDLE_TIMEOUT_MS);
  const idleTimeoutMillis = Number.isFinite(parsedIdle) && parsedIdle >= 5_000
    ? Math.floor(parsedIdle)
    : 30_000;

  const parsedConnTimeout = Number(env.DB_CONNECTION_TIMEOUT_MS);
  const connectionTimeoutMillis = Number.isFinite(parsedConnTimeout) && parsedConnTimeout >= 2_000
    ? Math.floor(parsedConnTimeout)
    : 8_000;

  const parsedStatementTimeout = Number(env.DB_STATEMENT_TIMEOUT_MS);
  const statement_timeout = Number.isFinite(parsedStatementTimeout) && parsedStatementTimeout >= 2_000
    ? Math.floor(parsedStatementTimeout)
    : 15_000;

  const parsedQueryTimeout = Number(env.DB_QUERY_TIMEOUT_MS);
  const query_timeout = Number.isFinite(parsedQueryTimeout) && parsedQueryTimeout >= 2_000
    ? Math.floor(parsedQueryTimeout)
    : 15_000;

  let ssl: false | { rejectUnauthorized: boolean; ca?: string };
  if (isLocalhost && !['require', 'verify-ca', 'verify-full'].includes(explicitSslMode)) {
    ssl = false;
  } else {
    const allowSelfSigned = String(env.DB_SSL_ALLOW_SELF_SIGNED || '').toLowerCase() === 'true';
    const ca = decodeCaCertificate(env.DATABASE_CA_CERT || env.PG_CA_CERT);
    if (allowSelfSigned) {
      if (!_loggedInsecureSslWarning) {
        _loggedInsecureSslWarning = true;
        console.warn('[PostgreSQL] WARNING: DB_SSL_ALLOW_SELF_SIGNED=true disables TLS certificate verification. Set DATABASE_CA_CERT instead.');
      }
      ssl = ca ? { rejectUnauthorized: false, ca } : { rejectUnauthorized: false };
    } else {
      ssl = ca ? { rejectUnauthorized: true, ca } : { rejectUnauthorized: true };
    }
  }

  return {
    connectionString,
    max,
    idleTimeoutMillis,
    connectionTimeoutMillis,
    statement_timeout,
    query_timeout,
    keepAlive: true,
    ssl,
    lookup: (hostname: string, options: any, callback: any) => {
      dns.lookup(hostname, { ...options, family: 4 }, callback);
    }
  };
}

/**
 * Returns the single shared PostgreSQL Pool for the entire Node.js server process,
 * initializing it lazily when DATABASE_URL is configured.
 */
export function getOrCreateSharedPool(): Pool | null {
  if (_overridePoolConfigured === false) return null;
  if (_sharedPool) return _sharedPool;
  const activeUrl = resolveConfiguredDatabaseUrl();
  if (!activeUrl) {
    return null;
  }
  try {
    const config = buildPgPoolConfig(activeUrl);
    _sharedPool = new Pool(config as any);
    _sharedPool.on('error', (err) => {
      console.warn('[repositoryFactory] Idle PostgreSQL client warning (handled):', sanitizeDbErrorMessage(err));
    });
  } catch (err) {
    console.warn('[repositoryFactory] Failed to initialize shared PostgreSQL pool:', sanitizeDbErrorMessage(err));
  }
  return _sharedPool;
}

export function getSharedPoolStats(): { totalCount: number; idleCount: number; waitingCount: number } | null {
  if (!_sharedPool) return null;
  return {
    totalCount: _sharedPool.totalCount,
    idleCount: _sharedPool.idleCount,
    waitingCount: _sharedPool.waitingCount
  };
}

/**
 * Returns true when DATABASE_URL is validly configured and the shared PostgreSQL pool is available.
 * Never falls back to hardcoded credentials.
 */
export const isSharedPoolConfigured = (): boolean => {
  if (_overridePoolConfigured !== null) return _overridePoolConfigured;
  return getOrCreateSharedPool() !== null;
};

export function assertProductionSharedPoolConfigured(): void {
  if (process.env.NODE_ENV === 'production' && !resolveConfiguredDatabaseUrl()) {
    throw new Error('FATAL: DATABASE_URL environment variable is required in production and must be a valid PostgreSQL connection URI.');
  }
}

export function setPoolConfiguredForTest(val: boolean | null): void {
  _overridePoolConfigured = val;
}

/**
 * Returns the shared pool, or throws a descriptive error for fail-closed behavior.
 */
export function requireSharedPool(): Pool {
  if (!isSharedPoolConfigured()) {
    throw new Error('DATABASE_URL is required. Configure PostgreSQL via environment variables and restart the server.');
  }
  const pool = getOrCreateSharedPool();
  if (!pool) {
    throw new Error('DATABASE_URL is required. Configure PostgreSQL via environment variables and restart the server.');
  }
  return pool;
}

/**
 * Lazily-created singleton NeonBusinessRepository.
 */
let _businessRepo: NeonBusinessRepository | null = null;
export function getBusinessRepository(): NeonBusinessRepository {
  if (!_businessRepo) {
    _businessRepo = new NeonBusinessRepository(requireSharedPool());
  }
  return _businessRepo;
}
export function setBusinessRepository(repo: NeonBusinessRepository | null): void {
  _businessRepo = repo;
}

/**
 * Lazily-created singleton DurableCheckoutRepository.
 */
let _checkoutRepo: DurableCheckoutRepository | null = null;
export function getCheckoutRepository(): DurableCheckoutRepository {
  if (!_checkoutRepo) {
    _checkoutRepo = new DurableCheckoutRepository(requireSharedPool());
  }
  return _checkoutRepo;
}
export function setCheckoutRepository(repo: DurableCheckoutRepository | null): void {
  _checkoutRepo = repo;
}

/**
 * Lazily-created singleton DurableGuestCheckoutRepository.
 */
let _guestCheckoutRepo: DurableGuestCheckoutRepository | null = null;
export function getGuestCheckoutRepository(): DurableGuestCheckoutRepository {
  if (!_guestCheckoutRepo) {
    _guestCheckoutRepo = new DurableGuestCheckoutRepository(requireSharedPool());
  }
  return _guestCheckoutRepo;
}
export function setGuestCheckoutRepository(repo: DurableGuestCheckoutRepository | null): void {
  _guestCheckoutRepo = repo;
}

/**
 * Lazily-created singleton DurablePaymentRepository for Phase 4.
 */
let _paymentRepo: DurablePaymentRepository | null = null;
export function getPaymentRepository(): DurablePaymentRepository {
  if (!_paymentRepo) {
    _paymentRepo = new DurablePaymentRepository(requireSharedPool());
  }
  return _paymentRepo;
}
export function setPaymentRepository(repo: DurablePaymentRepository | null): void {
  _paymentRepo = repo;
}

/**
 * Gracefully drains and closes the shared Neon PostgreSQL pool.
 * Used during server shutdown (SIGTERM / SIGINT).
 */
export async function closeSharedPool(): Promise<void> {
  if (_sharedPool) {
    await _sharedPool.end();
    _sharedPool = null;
  }
}

