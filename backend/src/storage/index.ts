/**
 * Unified Backend Storage Provider Factory (Cloudflare R2 + Legacy Supabase Support)
 *
 * Strategy:
 * - New customer uploads use Cloudflare R2 (`easytoprint-files`) automatically whenever
 *   R2 credentials are configured (unless explicitly overridden with `STORAGE_PROVIDER=supabase`).
 * - Existing Supabase Storage documents remain readable & downloadable seamlessly until
 *   migration is complete.
 */

import { loadBackendEnvironment } from '../config/environment';
import {
  SupabaseStorageService,
  getStorageProvider as getSupabaseActiveProvider,
  setStorageProvider as setSupabaseActiveProvider,
  type StorageProvider,
} from './supabaseStorage';
import { R2StorageService } from './r2Storage';

let r2Instance: R2StorageService | null = null;
let supabaseInstance: SupabaseStorageService | null = null;

export function getR2StorageService(): R2StorageService {
  if (!r2Instance) {
    r2Instance = new R2StorageService();
  }
  return r2Instance;
}

export function getSupabaseStorageService(): SupabaseStorageService {
  if (!supabaseInstance) {
    supabaseInstance = new SupabaseStorageService();
  }
  return supabaseInstance;
}

/**
 * Returns whether Cloudflare R2 is actively configured and selected for new customer uploads.
 */
export function isR2PrimaryStorageEnabled(): boolean {
  const env = loadBackendEnvironment();
  const r2 = getR2StorageService();
  return env.storageProvider === 'r2' && r2.isConfigured();
}

/**
 * Resolves the active storage provider name for newly uploaded files.
 */
export function getActiveStorageProviderName(): 'r2' | 'supabase' {
  return isR2PrimaryStorageEnabled() ? 'r2' : 'supabase';
}

/**
 * Resolves the appropriate storage provider for a specific persisted file record,
 * enabling seamless dual-read of both Cloudflare R2 files and legacy Supabase files.
 */
export function getStorageProviderForRecord(storageProvider?: string | null): StorageProvider {
  const normalized = String(storageProvider || '').trim().toLowerCase();
  if (normalized === 'r2') {
    return getR2StorageService();
  }
  if (normalized === 'supabase') {
    return getSupabaseStorageService();
  }
  return getSupabaseActiveProvider();
}

export function initializeConfiguredStorageProvider(): StorageProvider {
  r2Instance = new R2StorageService();
  supabaseInstance = new SupabaseStorageService();
  const env = loadBackendEnvironment();
  if (env.storageProvider === 'r2' && r2Instance.isConfigured()) {
    setSupabaseActiveProvider(r2Instance);
    return r2Instance;
  }
  setSupabaseActiveProvider(supabaseInstance);
  return supabaseInstance;
}

export {
  R2StorageService,
  SupabaseStorageService,
  getSupabaseActiveProvider as getStorageProvider,
  setSupabaseActiveProvider as setStorageProvider,
};
export * from './r2Storage';
