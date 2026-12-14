/**
 * One-Time Safe Migration Tool for Merchant & Platform Payment Credentials (P0-04)
 *
 * Re-encrypts existing AES-256-GCM rows in `platform_payment_configs` and
 * `shop_payment_integrations` from legacy encryption key material to the dedicated
 * production `PAYMENT_CREDENTIAL_ENCRYPTION_KEY` (v2 envelope).
 *
 * Safety Guarantees:
 * - Never prints or logs decrypted credentials or raw secrets.
 * - Creates a transactional backup table (`payment_credential_migration_backups`) BEFORE modifying any row.
 * - Verifies every single re-encrypted ciphertext round-trips cleanly BEFORE committing.
 * - Supports --dry-run, --apply, --verify, and --rollback --batch-id <id>.
 *
 * Usage:
 *   # 1. Dry-run verification (read-only):
 *   DATABASE_URL=... PAYMENT_CREDENTIAL_ENCRYPTION_KEY=<new_64hex> LEGACY_PAYMENT_ENCRYPTION_KEY=<old_key> \
 *     npx tsx scripts/migrate-payment-credentials.ts --dry-run
 *
 *   # 2. Apply atomic re-encryption with backup:
 *   DATABASE_URL=... PAYMENT_CREDENTIAL_ENCRYPTION_KEY=<new_64hex> LEGACY_PAYMENT_ENCRYPTION_KEY=<old_key> \
 *     npx tsx scripts/migrate-payment-credentials.ts --apply
 *
 *   # 3. Verify strictly with ONLY the new key (omit LEGACY_PAYMENT_ENCRYPTION_KEY):
 *   DATABASE_URL=... PAYMENT_CREDENTIAL_ENCRYPTION_KEY=<new_64hex> \
 *     npx tsx scripts/migrate-payment-credentials.ts --verify
 *
 *   # 4. Rollback if ever needed:
 *   DATABASE_URL=... npx tsx scripts/migrate-payment-credentials.ts --rollback --batch-id <batch_id>
 */
import crypto from 'crypto';
import dotenv from 'dotenv';
import { Pool } from 'pg';
import {
  decryptSecret,
  isLegacyCiphertextFormat,
  reencryptSecret
} from '../src/utils/crypto/credentialCrypto';

dotenv.config({ override: true });

interface CredentialRow {
  tableName: 'platform_payment_configs' | 'shop_payment_integrations';
  id: string;
  encryptedKeySecret: string;
}

function getArgFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

function getArgValue(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx === -1 || idx + 1 >= process.argv.length) return undefined;
  return process.argv[idx + 1];
}

function createMigrationPool(): Pool {
  const dbUrl = (process.env.DATABASE_URL || '').trim();
  if (!dbUrl) {
    throw new Error('DATABASE_URL environment variable is required.');
  }
  return new Pool({
    connectionString: dbUrl,
    max: 3,
    ssl: dbUrl.includes('localhost') || dbUrl.includes('127.0.0.1') ? false : { rejectUnauthorized: false }
  });
}

async function ensureBackupTable(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.payment_credential_migration_backups (
      backup_id SERIAL PRIMARY KEY,
      batch_id VARCHAR(64) NOT NULL,
      table_name VARCHAR(64) NOT NULL,
      row_id VARCHAR(255) NOT NULL,
      previous_encrypted_key_secret TEXT NOT NULL,
      migrated_encrypted_key_secret TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      restored_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_payment_cred_backup_batch
      ON public.payment_credential_migration_backups (batch_id);
  `);
}

async function loadAllCredentialRows(pool: Pool): Promise<CredentialRow[]> {
  const rows: CredentialRow[] = [];

  try {
    const platRes = await pool.query(
      `SELECT id::text AS id, encrypted_key_secret FROM public.platform_payment_configs WHERE encrypted_key_secret IS NOT NULL`
    );
    for (const r of platRes.rows) {
      rows.push({
        tableName: 'platform_payment_configs',
        id: r.id,
        encryptedKeySecret: r.encrypted_key_secret
      });
    }
  } catch (err: any) {
    if (err?.code !== '42P01') throw err;
  }

  try {
    const shopRes = await pool.query(
      `SELECT id::text AS id, encrypted_key_secret FROM public.shop_payment_integrations WHERE encrypted_key_secret IS NOT NULL`
    );
    for (const r of shopRes.rows) {
      rows.push({
        tableName: 'shop_payment_integrations',
        id: r.id,
        encryptedKeySecret: r.encrypted_key_secret
      });
    }
  } catch (err: any) {
    if (err?.code !== '42P01') throw err;
  }

  return rows;
}

async function runDryRun(pool: Pool, targetKey: string, legacyKey?: string): Promise<void> {
  const rows = await loadAllCredentialRows(pool);
  console.log(`[DRY-RUN] Found ${rows.length} encrypted credential record(s).`);

  let legacyCount = 0;
  let v2Count = 0;
  let failureCount = 0;

  for (const row of rows) {
    try {
      const result = reencryptSecret(row.encryptedKeySecret, { targetKey, legacyKey });
      if (result.wasLegacy) legacyCount++;
      else v2Count++;
      console.log(`  OK  ${row.tableName}#${row.id} (${result.wasLegacy ? 'legacy v1 -> v2 ready' : 'already v2 -> re-key ready'})`);
    } catch (err: any) {
      failureCount++;
      console.error(`  ERR ${row.tableName}#${row.id}: ${err?.message || 'Decryption failed'}`);
    }
  }

  console.log(`[DRY-RUN] Summary: total=${rows.length}, legacyV1=${legacyCount}, v2=${v2Count}, failures=${failureCount}`);
  if (failureCount > 0) {
    process.exitCode = 1;
  }
}

async function runVerify(pool: Pool, targetKey: string): Promise<void> {
  const rows = await loadAllCredentialRows(pool);
  console.log(`[VERIFY] Checking ${rows.length} record(s) strictly against PAYMENT_CREDENTIAL_ENCRYPTION_KEY...`);

  let okCount = 0;
  let legacyRemaining = 0;
  let failureCount = 0;

  for (const row of rows) {
    try {
      const isLegacy = isLegacyCiphertextFormat(row.encryptedKeySecret);
      if (isLegacy) legacyRemaining++;
      const decrypted = decryptSecret(row.encryptedKeySecret, { explicitKey: targetKey });
      if (!decrypted || decrypted.length < 4) {
        throw new Error('Decrypted payload unexpectedly empty.');
      }
      okCount++;
      console.log(`  OK  ${row.tableName}#${row.id} (format=${isLegacy ? 'legacy-v1' : 'v2'})`);
    } catch (err: any) {
      failureCount++;
      console.error(`  ERR ${row.tableName}#${row.id}: ${err?.message || 'Verification failed'}`);
    }
  }

  console.log(`[VERIFY] Summary: verified=${okCount}/${rows.length}, legacyRemaining=${legacyRemaining}, failures=${failureCount}`);
  if (failureCount > 0 || legacyRemaining > 0) {
    process.exitCode = 1;
  }
}

async function runApply(pool: Pool, targetKey: string, legacyKey?: string): Promise<void> {
  await ensureBackupTable(pool);
  const rows = await loadAllCredentialRows(pool);
  const batchId = `cred_mig_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

  console.log(`[APPLY] Starting atomic migration batch ${batchId} for ${rows.length} record(s)...`);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    let migratedCount = 0;
    for (const row of rows) {
      const { reencrypted } = reencryptSecret(row.encryptedKeySecret, { targetKey, legacyKey });

      await client.query(
        `INSERT INTO public.payment_credential_migration_backups
          (batch_id, table_name, row_id, previous_encrypted_key_secret, migrated_encrypted_key_secret)
         VALUES ($1, $2, $3, $4, $5)`,
        [batchId, row.tableName, row.id, row.encryptedKeySecret, reencrypted]
      );

      if (row.tableName === 'platform_payment_configs') {
        await client.query(
          `UPDATE public.platform_payment_configs SET encrypted_key_secret = $1, updated_at = NOW() WHERE id = $2`,
          [reencrypted, row.id]
        );
      } else {
        await client.query(
          `UPDATE public.shop_payment_integrations SET encrypted_key_secret = $1, updated_at = NOW() WHERE id = $2`,
          [reencrypted, row.id]
        );
      }

      migratedCount++;
    }

    await client.query('COMMIT');
    console.log(`[APPLY] SUCCESS: Migrated ${migratedCount} record(s). Backup Batch ID: ${batchId}`);
    console.log(`[APPLY] Next Step: Run --verify without LEGACY_PAYMENT_ENCRYPTION_KEY, then remove LEGACY_PAYMENT_ENCRYPTION_KEY from your host.`);
  } catch (err: any) {
    await client.query('ROLLBACK');
    console.error(`[APPLY] ROLLED BACK — no rows were modified. Reason: ${err?.message || 'Migration failed'}`);
    process.exitCode = 1;
  } finally {
    client.release();
  }
}

async function runRollback(pool: Pool, batchId: string): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const backups = await client.query(
      `SELECT backup_id, table_name, row_id, previous_encrypted_key_secret
       FROM public.payment_credential_migration_backups
       WHERE batch_id = $1 AND restored_at IS NULL
       ORDER BY backup_id DESC`,
      [batchId]
    );

    if (backups.rowCount === 0) {
      throw new Error(`No unrestored backup records found for batch_id=${batchId}`);
    }

    for (const b of backups.rows) {
      if (b.table_name === 'platform_payment_configs') {
        await client.query(
          `UPDATE public.platform_payment_configs SET encrypted_key_secret = $1, updated_at = NOW() WHERE id = $2`,
          [b.previous_encrypted_key_secret, b.row_id]
        );
      } else if (b.table_name === 'shop_payment_integrations') {
        await client.query(
          `UPDATE public.shop_payment_integrations SET encrypted_key_secret = $1, updated_at = NOW() WHERE id = $2`,
          [b.previous_encrypted_key_secret, b.row_id]
        );
      }

      await client.query(
        `UPDATE public.payment_credential_migration_backups SET restored_at = NOW() WHERE backup_id = $1`,
        [b.backup_id]
      );
    }

    await client.query('COMMIT');
    console.log(`[ROLLBACK] SUCCESS: Restored ${backups.rowCount} record(s) from batch ${batchId}.`);
  } catch (err: any) {
    await client.query('ROLLBACK');
    console.error(`[ROLLBACK] FAILED: ${err?.message || 'Rollback error'}`);
    process.exitCode = 1;
  } finally {
    client.release();
  }
}

async function main(): Promise<void> {
  const isDryRun = getArgFlag('--dry-run');
  const isApply = getArgFlag('--apply');
  const isVerify = getArgFlag('--verify');
  const isRollback = getArgFlag('--rollback');
  const batchId = getArgValue('--batch-id');

  const modesSelected = [isDryRun, isApply, isVerify, isRollback].filter(Boolean).length;
  if (modesSelected !== 1) {
    console.error('Specify exactly one mode: --dry-run | --apply | --verify | --rollback --batch-id <id>');
    process.exit(1);
  }

  const pool = createMigrationPool();
  try {
    if (isRollback) {
      if (!batchId) {
        throw new Error('--rollback requires --batch-id <batch_id>');
      }
      await runRollback(pool, batchId);
      return;
    }

    const targetKey = (process.env.PAYMENT_CREDENTIAL_ENCRYPTION_KEY || '').trim();
    if (!targetKey || targetKey.length < 32) {
      throw new Error('PAYMENT_CREDENTIAL_ENCRYPTION_KEY (minimum 32 chars or 64-char hex) is required.');
    }
    const legacyKey = (process.env.LEGACY_PAYMENT_ENCRYPTION_KEY || '').trim() || undefined;

    if (isDryRun) {
      await runDryRun(pool, targetKey, legacyKey);
    } else if (isApply) {
      await runApply(pool, targetKey, legacyKey);
    } else if (isVerify) {
      await runVerify(pool, targetKey);
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[migrate-payment-credentials] Fatal error:', err?.message || err);
  process.exit(1);
});
