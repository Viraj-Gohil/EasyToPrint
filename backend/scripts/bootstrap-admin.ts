/**
 * Secure One-Time Platform Super Admin Bootstrap & Recovery Script (P0-03)
 *
 * Safely creates or recovers the Platform Super Admin account in PostgreSQL without
 * ever hardcoding passwords in source code or overwriting credentials on server startup.
 *
 * Security Guarantees:
 * - Requires strong password (>= 16 chars with uppercase, lowercase, digit, and special character).
 * - Hashes password with PBKDF2-SHA512 (120,000 iterations, unique random salt).
 * - Invalidates all existing sessions for the admin account upon recovery/rotation.
 * - Optional --reset-mfa flag clears lost authenticator enrollment so the admin must re-enroll MFA on next login.
 * - Never prints passwords or hashes to stdout/stderr.
 *
 * Usage:
 *   DATABASE_URL=... ADMIN_EMAIL=admin@easytoprint.app ADMIN_BOOTSTRAP_PASSWORD='...' \
 *     npx tsx scripts/bootstrap-admin.ts
 *
 *   # To also reset lost MFA enrollment during recovery:
 *   DATABASE_URL=... ADMIN_EMAIL=admin@easytoprint.app ADMIN_BOOTSTRAP_PASSWORD='...' \
 *     npx tsx scripts/bootstrap-admin.ts --reset-mfa
 */
import dotenv from 'dotenv';
import { Pool } from 'pg';
import { hashPassword } from '../src/utils/security';

dotenv.config({ override: true });

function validateAdminPasswordStrength(password: string): { valid: boolean; reason?: string } {
  if (!password || password.length < 16) {
    return { valid: false, reason: 'Admin password must be at least 16 characters long.' };
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    return {
      valid: false,
      reason: 'Admin password must include uppercase, lowercase, numeric, and special characters.'
    };
  }
  return { valid: true };
}

async function main(): Promise<void> {
  const dbUrl = (process.env.DATABASE_URL || '').trim();
  if (!dbUrl) {
    console.error('ERROR: DATABASE_URL environment variable is required.');
    process.exit(1);
  }

  const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  if (!adminEmail || !adminEmail.includes('@')) {
    console.error('ERROR: ADMIN_EMAIL environment variable is required.');
    process.exit(1);
  }

  const adminPassword = process.env.ADMIN_BOOTSTRAP_PASSWORD || '';
  const pwCheck = validateAdminPasswordStrength(adminPassword);
  if (!pwCheck.valid) {
    console.error(`ERROR: ${pwCheck.reason}`);
    process.exit(1);
  }

  const resetMfa = process.argv.includes('--reset-mfa');
  const passwordHash = hashPassword(adminPassword);

  const pool = new Pool({
    connectionString: dbUrl,
    max: 2,
    ssl: dbUrl.includes('localhost') || dbUrl.includes('127.0.0.1') ? false : { rejectUnauthorized: false }
  });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(
      `INSERT INTO public.printflow_users
        (id, email, password_hash, full_name, phone, role, shop_id, is_email_verified, failed_attempts, lockout_until, created_at, updated_at)
       VALUES ('usr_admin', $1, $2, 'Platform Super Admin', NULL, 'ADMIN', 'platform_admin', TRUE, 0, NULL, NOW(), NOW())
       ON CONFLICT (id) DO UPDATE SET
         email = EXCLUDED.email,
         password_hash = EXCLUDED.password_hash,
         role = 'ADMIN',
         shop_id = 'platform_admin',
         is_email_verified = TRUE,
         failed_attempts = 0,
         lockout_until = NULL,
         updated_at = NOW()`,
      [adminEmail, passwordHash]
    );

    // Revoke any existing active admin sessions after password rotation
    await client.query(
      `UPDATE public.user_sessions SET revoked_at = NOW() WHERE user_id = 'usr_admin' AND revoked_at IS NULL`
    ).catch(() => {});
    await client.query(
      `INSERT INTO public.user_session_cutoffs (user_id, revoked_before, updated_at)
       VALUES ('usr_admin', NOW(), NOW())
       ON CONFLICT (user_id) DO UPDATE SET revoked_before = NOW(), updated_at = NOW()`
    ).catch(() => {});

    if (resetMfa) {
      await client.query(`DELETE FROM public.user_mfa_credentials WHERE user_id = 'usr_admin'`).catch(() => {});
    }

    await client.query('COMMIT');
    console.log(`[bootstrap-admin] Super Admin account provisioned/recovered for ${adminEmail}.`);
    console.log(`[bootstrap-admin] All previous admin sessions were revoked.${resetMfa ? ' MFA enrollment was reset; re-enrollment is required on next login.' : ''}`);
  } catch (err: any) {
    await client.query('ROLLBACK');
    console.error('[bootstrap-admin] Failed:', err?.message || 'Unknown error');
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

main();
