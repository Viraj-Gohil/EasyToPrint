/**
 * Centralized EasyToPrint Backend Environment Configuration
 *
 * Supports both the standard production architecture variables (AWS Lightsail + Supabase + R2)
 * and existing production environment variables for zero-downtime backward compatibility.
 */

import dotenv from 'dotenv';

dotenv.config();

export interface BackendEnvironment {
  nodeEnv: string;
  isProduction: boolean;
  port: number;
  timezone: string;
  appUrl: string;
  frontendUrl: string;
  apiUrl: string;
  allowedOrigins: string[];
  databaseUrl: string;
  supabaseUrl: string;
  supabaseServiceRoleKey: string;
  supabaseStorageBucket: string;
  storageProvider: 'r2' | 'supabase';
  r2AccountId: string;
  r2AccessKeyId: string;
  r2SecretAccessKey: string;
  r2BucketName: string;
  r2Endpoint: string;
  r2Region: string;
  r2SignedUrlExpiry: number;
  razorpayKeyId: string;
  razorpayKeySecret: string;
  razorpayWebhookSecret: string;
  razorpayWebhookUrl: string;
  trustProxy: boolean;
}

function normalizeOrigin(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export function loadBackendEnvironment(): BackendEnvironment {
  const nodeEnv = (process.env.NODE_ENV || 'development').trim();
  const isProduction = nodeEnv === 'production';
  const parsedPort = parseInt(process.env.PORT || '5000', 10);
  const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 5000;

  const appUrl = normalizeOrigin(
    process.env.APP_URL || process.env.APP_BASE_URL || 'https://easytoprint.app'
  );
  const frontendUrl = normalizeOrigin(
    process.env.FRONTEND_URL || appUrl || 'https://easytoprint.app'
  );
  const apiUrl = normalizeOrigin(process.env.API_URL || 'https://api.easytoprint.app');

  const rawOrigins = [
    ...(process.env.ALLOWED_ORIGINS || '').split(','),
    ...(process.env.CORS_ALLOWED_ORIGINS || '').split(','),
    appUrl,
    frontendUrl,
    apiUrl,
    'https://easytoprint.app',
    'https://www.easytoprint.app',
    'https://api.easytoprint.app',
    ...(isProduction ? [] : ['http://localhost:5173', 'http://localhost:3000', 'http://127.0.0.1:5173']),
  ]
    .map(normalizeOrigin)
    .filter(Boolean);

  const r2AccountId = (process.env.R2_ACCOUNT_ID || '').trim();
  const r2AccessKeyId = (process.env.R2_ACCESS_KEY_ID || '').trim();
  const r2SecretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const r2BucketName = (process.env.R2_BUCKET_NAME || 'easytoprint-files').trim();
  const r2Region = (process.env.R2_REGION || 'auto').trim() || 'auto';
  const parsedR2Expiry = parseInt(process.env.R2_SIGNED_URL_EXPIRY || '300', 10);
  const r2SignedUrlExpiry = Number.isFinite(parsedR2Expiry)
    ? Math.max(60, Math.min(900, parsedR2Expiry))
    : 300;
  const r2Endpoint = normalizeOrigin(
    process.env.R2_ENDPOINT ||
      (r2AccountId ? `https://${r2AccountId}.r2.cloudflarestorage.com` : '')
  );

  const explicitProvider = (process.env.STORAGE_PROVIDER || '').trim().toLowerCase();
  const hasR2Creds = Boolean(r2Endpoint && r2AccessKeyId && r2SecretAccessKey);
  const storageProvider: 'r2' | 'supabase' =
    explicitProvider === 'r2'
      ? 'r2'
      : explicitProvider === 'supabase'
      ? 'supabase'
      : hasR2Creds
      ? 'r2'
      : 'supabase';

  return {
    nodeEnv,
    isProduction,
    port,
    timezone: (process.env.TZ || 'Asia/Kolkata').trim(),
    appUrl,
    frontendUrl,
    apiUrl,
    allowedOrigins: Array.from(new Set(rawOrigins)),
    databaseUrl: (process.env.DATABASE_URL || '').trim(),
    supabaseUrl: (process.env.SUPABASE_URL || '').trim(),
    supabaseServiceRoleKey: (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
    supabaseStorageBucket: (process.env.SUPABASE_STORAGE_BUCKET || 'print-documents').trim(),
    storageProvider,
    r2AccountId,
    r2AccessKeyId,
    r2SecretAccessKey,
    r2BucketName,
    r2Endpoint,
    r2Region,
    r2SignedUrlExpiry,
    razorpayKeyId: (process.env.RAZORPAY_KEY_ID || '').trim(),
    razorpayKeySecret: (process.env.RAZORPAY_KEY_SECRET || '').trim(),
    razorpayWebhookSecret: (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim(),
    razorpayWebhookUrl: normalizeOrigin(
      process.env.RAZORPAY_WEBHOOK_URL || 'https://easytoprint.app/api/payment/webhook'
    ),
    trustProxy: process.env.TRUST_PROXY === 'true' || isProduction,
  };
}

export const backendEnv = loadBackendEnvironment();
