import crypto from 'crypto';

const LEGACY_KDF_SALT = Buffer.from('printflow-payment-vault-salt-2026-v1', 'utf8');
const V2_KDF_SALT = Buffer.from('easytoprint-payment-vault-salt-2026-v2', 'utf8');
const MIN_KEY_MATERIAL_LENGTH = 32;

// Ephemeral per-process key used ONLY in non-production dev/test environments when no env key is set.
// Never hardcoded and never permitted in NODE_ENV === 'production'.
let ephemeralDevKey: Buffer | null = null;
const derivedKeyCache = new Map<string, Buffer>();

function getPrimaryKeyMaterial(): string | null {
  const candidates = [
    process.env.PAYMENT_CREDENTIAL_ENCRYPTION_KEY,
    process.env.MASTER_ENCRYPTION_KEY,
    process.env.ENCRYPTION_SECRET
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim().length > 0) {
      return candidate.trim();
    }
  }
  return null;
}

function getLegacyMigrationKeyMaterial(): string | null {
  const candidate = process.env.LEGACY_PAYMENT_ENCRYPTION_KEY;
  if (typeof candidate === 'string' && candidate.trim().length > 0) {
    return candidate.trim();
  }
  return null;
}

function deriveAes256Key(rawKey: string, salt: Buffer, cachePrefix: string): Buffer {
  const cacheKey = `${cachePrefix}:${crypto.createHash('sha256').update(rawKey).digest('hex')}`;
  const cached = derivedKeyCache.get(cacheKey);
  if (cached) return cached;

  let derived: Buffer;
  if (/^[0-9a-fA-F]{64}$/.test(rawKey)) {
    derived = Buffer.from(rawKey, 'hex');
  } else {
    derived = crypto.scryptSync(rawKey, salt, 32);
  }
  derivedKeyCache.set(cacheKey, derived);
  return derived;
}

export function isProductionEncryptionKeyConfigured(): boolean {
  const raw = getPrimaryKeyMaterial();
  return Boolean(raw && raw.length >= MIN_KEY_MATERIAL_LENGTH);
}

/**
 * Fails fast in production when PAYMENT_CREDENTIAL_ENCRYPTION_KEY is missing or weak.
 * Never falls back to any hardcoded static string.
 */
export function assertProductionEncryptionKeyConfigured(): void {
  if (process.env.NODE_ENV !== 'production') return;
  const raw = getPrimaryKeyMaterial();
  if (!raw || raw.length < MIN_KEY_MATERIAL_LENGTH) {
    throw new Error(
      'FATAL: PAYMENT_CREDENTIAL_ENCRYPTION_KEY (minimum 32 characters or 64-char hex key) is required in production to protect merchant payment credentials.'
    );
  }
}

function resolveActivePrimaryKey(explicitKey?: string): Buffer {
  const raw = (explicitKey && explicitKey.trim()) || getPrimaryKeyMaterial();
  if (raw) {
    if (process.env.NODE_ENV === 'production' && raw.length < MIN_KEY_MATERIAL_LENGTH) {
      throw new Error(
        'PAYMENT_CREDENTIAL_ENCRYPTION_KEY must be at least 32 characters (or 64 hex characters) in production.'
      );
    }
    return deriveAes256Key(raw, V2_KDF_SALT, 'v2');
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'PAYMENT_CREDENTIAL_ENCRYPTION_KEY is not configured. Refusing to encrypt or decrypt merchant credentials without a dedicated key in production.'
    );
  }

  if (!ephemeralDevKey) {
    ephemeralDevKey = crypto.randomBytes(32);
  }
  return ephemeralDevKey;
}

function decryptWithKey(key: Buffer, ivHex: string, tagHex: string, ciphertextHex: string): string {
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(tagHex, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);

  let decrypted = decipher.update(ciphertextHex, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  return decrypted;
}

export function isLegacyCiphertextFormat(encryptedPayload: string): boolean {
  if (!encryptedPayload || typeof encryptedPayload !== 'string') return false;
  const parts = encryptedPayload.split(':');
  return parts.length === 4 && parts[0] === 'aes-256-gcm';
}

/**
 * Encrypts a secret at the application layer using authenticated AES-256-GCM (v2 versioned envelope).
 * Never stores secrets in plaintext in PostgreSQL or memory.
 */
export function encryptSecret(plaintext: string, explicitKey?: string): string {
  if (!plaintext || typeof plaintext !== 'string') {
    throw new Error('Invalid plaintext secret provided for encryption');
  }

  const key = resolveActivePrimaryKey(explicitKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);

  let ciphertext = cipher.update(plaintext, 'utf8', 'hex');
  ciphertext += cipher.final('hex');

  const authTag = cipher.getAuthTag();

  // Serialization format: aes-256-gcm:v2:iv:tag:ciphertext
  return `aes-256-gcm:v2:${iv.toString('hex')}:${authTag.toString('hex')}:${ciphertext}`;
}

/**
 * Decrypts an authenticated AES-256-GCM secret (supports v2 and legacy v1 envelopes).
 * During key rotation windows, falls back ONLY to explicitly configured LEGACY_PAYMENT_ENCRYPTION_KEY
 * from the environment (never a hardcoded key) so existing merchant Razorpay credentials remain readable.
 */
export function decryptSecret(
  encryptedPayload: string,
  options?: { explicitKey?: string; legacyKey?: string }
): string {
  if (!encryptedPayload || typeof encryptedPayload !== 'string') {
    throw new Error('Invalid encrypted payload provided for decryption');
  }

  const parts = encryptedPayload.split(':');

  // v2 format: aes-256-gcm:v2:iv:tag:ciphertext
  if (parts.length === 5 && parts[0] === 'aes-256-gcm' && parts[1] === 'v2') {
    const [, , ivHex, tagHex, ciphertextHex] = parts;
    const primaryKey = resolveActivePrimaryKey(options?.explicitKey);
    return decryptWithKey(primaryKey, ivHex, tagHex, ciphertextHex);
  }

  // Legacy v1 format: aes-256-gcm:iv:tag:ciphertext
  if (parts.length === 4 && parts[0] === 'aes-256-gcm') {
    const [, ivHex, tagHex, ciphertextHex] = parts;

    // 1. Try primary key derived with legacy salt (in case primary key was used directly with v1 format)
    const rawPrimary = (options?.explicitKey && options.explicitKey.trim()) || getPrimaryKeyMaterial();
    if (rawPrimary) {
      try {
        const primaryV1Key = deriveAes256Key(rawPrimary, LEGACY_KDF_SALT, 'v1');
        return decryptWithKey(primaryV1Key, ivHex, tagHex, ciphertextHex);
      } catch {
        // Continue to try v2 derivation or explicit legacy migration key
      }
      try {
        const primaryV2Key = deriveAes256Key(rawPrimary, V2_KDF_SALT, 'v2');
        return decryptWithKey(primaryV2Key, ivHex, tagHex, ciphertextHex);
      } catch {
        // Continue to explicit legacy migration key
      }
    }

    // 2. Try explicitly supplied LEGACY_PAYMENT_ENCRYPTION_KEY (operator-provided during migration only)
    const rawLegacy = (options?.legacyKey && options.legacyKey.trim()) || getLegacyMigrationKeyMaterial();
    if (rawLegacy) {
      const legacyKey = deriveAes256Key(rawLegacy, LEGACY_KDF_SALT, 'v1-legacy');
      return decryptWithKey(legacyKey, ivHex, tagHex, ciphertextHex);
    }

    // 3. In non-production dev/test mode, try ephemeral dev key
    if (process.env.NODE_ENV !== 'production' && ephemeralDevKey) {
      return decryptWithKey(ephemeralDevKey, ivHex, tagHex, ciphertextHex);
    }

    throw new Error(
      'Unable to decrypt legacy payment credential. Set LEGACY_PAYMENT_ENCRYPTION_KEY during key migration and run scripts/migrate-payment-credentials.ts.'
    );
  }

  throw new Error('Unrecognized ciphertext format; expected aes-256-gcm:v2:iv:tag:ciphertext or legacy aes-256-gcm:iv:tag:ciphertext');
}

/**
 * Safely re-encrypts an existing credential payload into the v2 envelope using the target key,
 * verifying round-trip integrity without ever exposing plaintext.
 */
export function reencryptSecret(
  encryptedPayload: string,
  options?: { legacyKey?: string; targetKey?: string }
): { reencrypted: string; wasLegacy: boolean } {
  const wasLegacy = isLegacyCiphertextFormat(encryptedPayload);
  const plaintext = decryptSecret(encryptedPayload, {
    explicitKey: options?.targetKey,
    legacyKey: options?.legacyKey
  });
  const reencrypted = encryptSecret(plaintext, options?.targetKey);
  const roundTrip = decryptSecret(reencrypted, { explicitKey: options?.targetKey });
  if (roundTrip !== plaintext) {
    throw new Error('Re-encryption integrity verification failed.');
  }
  return { reencrypted, wasLegacy };
}

/**
 * Safely masks a Razorpay Key ID for display in UI or logs.
 * Example: rzp_live_TmtCNk0tJgUAQP -> rzp_live_TmtC••••••••
 */
export function maskKeyId(keyId?: string): string {
  if (!keyId) return 'Not Configured';
  const trimmed = keyId.trim();
  if (trimmed.length <= 13) return trimmed;
  return `${trimmed.slice(0, 13)}${'•'.repeat(8)}`;
}

/**
 * Validates Razorpay Key ID format and verifies consistency with mode.
 */
export function validateKeyFormat(keyId: string, expectedMode?: 'test' | 'live'): { valid: boolean; error?: string } {
  if (!keyId || typeof keyId !== 'string') {
    return { valid: false, error: 'Key ID is required' };
  }

  const trimmed = keyId.trim();
  if (!/^rzp_(test|live)_[a-zA-Z0-9]{10,24}$/.test(trimmed)) {
    return {
      valid: false,
      error: 'Invalid Razorpay Key ID format. Expected "rzp_test_..." or "rzp_live_..."'
    };
  }

  const isTestKey = trimmed.startsWith('rzp_test_');
  const isLiveKey = trimmed.startsWith('rzp_live_');

  if (expectedMode === 'live' && !isLiveKey) {
    return {
      valid: false,
      error: 'Configuration is set to Live Production Mode, but the Key ID is a Test key (rzp_test_...)'
    };
  }

  if (expectedMode === 'test' && !isTestKey) {
    return {
      valid: false,
      error: 'Configuration is set to Test Sandbox Mode, but the Key ID is a Live key (rzp_live_...)'
    };
  }

  return { valid: true };
}
