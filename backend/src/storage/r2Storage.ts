/**
 * Cloudflare R2 Private Document Storage Service (S3-Compatible API)
 *
 * Security & Architecture Guarantees:
 * - Private bucket access only (`easytoprint-files` by default) — NEVER exposes permanent public URLs.
 * - Object key convention: `shops/{shopId}/jobs/{jobId}/{uuid}.{ext}` (PDF, JPG, JPEG, PNG only).
 * - Never uses original filenames as storage keys.
 * - Presigned PUT upload URLs and presigned GET download URLs default to R2_SIGNED_URL_EXPIRY (300s).
 * - Cross-shop isolation enforced via `assertShopOwnsObjectKey(shopId, objectKey)`.
 * - Server-side upload completion verification via `HeadObjectCommand` + binary signature check.
 * - Implements the shared `StorageProvider` interface so existing Supabase Storage remains
 *   fully supported for legacy documents during zero-downtime migration.
 */

import crypto from 'node:crypto';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  ListObjectsV2Command,
  HeadBucketCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type {
  StorageProvider,
  StorageUploadInput,
  StorageUploadResult,
  SignedUrlResult,
  BucketListResult,
  BucketRemoveResult,
  BucketMetadataResult,
  StorageListEntry,
} from './supabaseStorage';

export const DEFAULT_R2_BUCKET = (process.env.R2_BUCKET_NAME || 'easytoprint-files').trim();
export const DEFAULT_R2_REGION = (process.env.R2_REGION || 'auto').trim() || 'auto';
export const DEFAULT_R2_SIGNED_URL_TTL_SECONDS = (() => {
  const parsed = parseInt(process.env.R2_SIGNED_URL_EXPIRY || '300', 10);
  return Number.isFinite(parsed) ? Math.max(60, Math.min(900, parsed)) : 300;
})();
export const MAX_R2_DOCUMENT_BYTES = 50 * 1024 * 1024; // 50 MB hard ceiling

export const ALLOWED_R2_CONTENT_TYPES: ReadonlyMap<string, readonly string[]> = new Map([
  ['pdf', ['application/pdf']],
  ['jpg', ['image/jpeg', 'image/jpg']],
  ['jpeg', ['image/jpeg', 'image/jpg']],
  ['png', ['image/png']],
]);

export const PROTECTED_PRINT_JOB_STATUSES: ReadonlySet<string> = new Set([
  'ACTIVE',
  'PAID',
  'PENDING',
  'QUEUED',
  'ASSIGNED',
  'DOWNLOADING',
  'PROCESSING',
  'PRINTING',
  'SUBMITTED_TO_SPOOLER',
  'AWAITING_RECONCILIATION',
  'REQUIRES_ATTENTION',
  'PRINT_INTERRUPTED',
  'PAUSED',
  'DISPATCHED',
  'RETRYABLE',
  'RETRYING',
]);

export interface R2SignedUploadInput {
  shopId: string;
  jobId: string;
  extension: string;
  contentType: string;
  sizeBytes: number;
  maxSizeBytes?: number;
  expiresInSeconds?: number;
  fileUuid?: string;
}

export interface R2SignedUploadResult {
  bucket: string;
  objectKey: string;
  uploadUrl: string;
  expiresAt: Date;
  expiresInSeconds: number;
  maxSizeBytes: number;
  contentType: string;
  extension: string;
}

export interface R2ObjectMetadata {
  exists: boolean;
  bucket: string;
  objectKey: string;
  contentLength: number | null;
  contentType: string | null;
  etag: string | null;
  lastModified: Date | null;
  metadata?: Record<string, string>;
}

export interface R2VerifyUploadedFileInput {
  shopId: string;
  objectKey: string;
  expectedExtension?: string;
  expectedContentType?: string;
  expectedMinBytes?: number;
  maxSizeBytes?: number;
  /** When true, fetches file bytes from R2 so caller can run binary magic-byte and PDF/image structural inspection. */
  fetchContentBuffer?: boolean;
}

export interface R2VerifyUploadedFileResult {
  valid: boolean;
  exists: boolean;
  objectKey: string;
  bucket: string;
  contentLength: number | null;
  contentType: string | null;
  etag: string | null;
  sha256?: string;
  buffer?: Buffer;
  error?: string;
  code?: string;
}

export interface R2ConnectionCheckResult {
  configured: boolean;
  connected: boolean;
  bucket: string;
  region: string;
  endpointHost: string | null;
  latencyMs: number;
  error?: string;
}

export interface R2StorageConfig {
  accountId?: string;
  endpoint?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  bucket?: string;
  region?: string;
  signedUrlExpirySeconds?: number;
}

function sanitizeSegment(raw: string, label: string): string {
  const clean = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '');
  if (!clean || clean.length > 128) {
    throw new Error(`Invalid ${label} for R2 object key.`);
  }
  return clean;
}

/**
 * Validates supported print document format (PDF, JPG, JPEG, PNG) and file size.
 */
export function validateR2DocumentUpload(
  extension: string,
  contentType: string,
  sizeBytes: number,
  maxBytes = MAX_R2_DOCUMENT_BYTES
): { normalizedExt: string; normalizedContentType: string } {
  const normalizedExt = String(extension || '')
    .replace(/^\./, '')
    .trim()
    .toLowerCase();
  const allowedMimes = ALLOWED_R2_CONTENT_TYPES.get(normalizedExt);
  if (!allowedMimes) {
    throw new Error('Unsupported document format. Allowed formats: PDF, JPG, JPEG, PNG.');
  }

  const normalizedContentType = String(contentType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (!allowedMimes.includes(normalizedContentType)) {
    throw new Error(`MIME type '${normalizedContentType}' does not match extension '.${normalizedExt}'.`);
  }

  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    throw new Error('Document file size must be greater than zero.');
  }
  if (sizeBytes > maxBytes) {
    throw new Error(`Document exceeds maximum allowed file size of ${Math.round(maxBytes / (1024 * 1024))} MB.`);
  }

  return { normalizedExt, normalizedContentType };
}

/**
 * Builds the canonical Cloudflare R2 object key:
 * `shops/{shopId}/jobs/{jobId}/{uuid}.{ext}`
 * Never uses original customer filenames as storage keys.
 */
export function buildR2ObjectKey(
  shopId: string,
  jobId: string,
  extension: string,
  fileUuid?: string
): string {
  const safeShop = sanitizeSegment(shopId, 'shopId');
  const safeJob = sanitizeSegment(jobId, 'jobId');
  const safeExt = String(extension || '')
    .replace(/^\./, '')
    .trim()
    .toLowerCase();

  if (!ALLOWED_R2_CONTENT_TYPES.has(safeExt)) {
    throw new Error('Unsupported document extension. Allowed: pdf, jpg, jpeg, png.');
  }

  const safeUuid = fileUuid ? sanitizeSegment(fileUuid, 'fileUuid') : crypto.randomUUID();
  return `shops/${safeShop}/jobs/${safeJob}/${safeUuid}.${safeExt}`;
}

/**
 * Prevents cross-tenant document access by verifying the object key is strictly scoped to `shopId`.
 */
export function assertShopOwnsObjectKey(shopId: string, objectKey: string): void {
  const safeShop = sanitizeSegment(shopId, 'shopId');
  const normalizedKey = String(objectKey || '').replace(/^\/+/, '');
  if (!normalizedKey || normalizedKey.includes('..') || normalizedKey.includes('\\')) {
    throw new Error('Invalid storage object key.');
  }
  const expectedPrefix = `shops/${safeShop}/`;
  if (!normalizedKey.startsWith(expectedPrefix)) {
    throw new Error('Forbidden: Storage document does not belong to this shop.');
  }
}

/**
 * Safety guard ensuring cleanup routines never delete files belonging to active,
 * paid, pending, queued, processing, printing, retryable, or unresolved-payment jobs.
 */
export function isObjectEligibleForCleanup(
  jobStatus: string | null | undefined,
  paymentStatus?: string | null,
  options?: { retrySafe?: boolean; hasUnresolvedPayment?: boolean }
): boolean {
  const normJob = String(jobStatus || '').trim().toUpperCase();
  const normPay = String(paymentStatus || '').trim().toUpperCase();
  if (options?.hasUnresolvedPayment) {
    return false;
  }
  if (PROTECTED_PRINT_JOB_STATUSES.has(normJob)) {
    return false;
  }
  if (normJob === 'FAILED' && options?.retrySafe) {
    return false;
  }
  if (
    (normPay === 'PAID' || normPay === 'SUCCESS' || normPay === 'PENDING' || normPay === 'AUTHORIZED') &&
    normJob !== 'COMPLETED' &&
    normJob !== 'PRINTED' &&
    normJob !== 'CANCELLED'
  ) {
    return false;
  }
  return true;
}

export class R2StorageService implements StorageProvider {
  private readonly client: S3Client | null;
  private readonly bucket: string;
  private readonly endpoint: string;
  private readonly region: string;
  private readonly defaultSignedUrlExpirySeconds: number;

  constructor(config: R2StorageConfig = {}) {
    const accountId = (config.accountId ?? process.env.R2_ACCOUNT_ID ?? '').trim();
    const accessKeyId = (config.accessKeyId ?? process.env.R2_ACCESS_KEY_ID ?? '').trim();
    const secretAccessKey = (config.secretAccessKey ?? process.env.R2_SECRET_ACCESS_KEY ?? '').trim();
    this.bucket = (config.bucket ?? process.env.R2_BUCKET_NAME ?? DEFAULT_R2_BUCKET).trim() || 'easytoprint-files';
    this.region = (config.region ?? process.env.R2_REGION ?? DEFAULT_R2_REGION).trim() || 'auto';
    const rawExpiry = config.signedUrlExpirySeconds ?? parseInt(process.env.R2_SIGNED_URL_EXPIRY || String(DEFAULT_R2_SIGNED_URL_TTL_SECONDS), 10);
    this.defaultSignedUrlExpirySeconds = Number.isFinite(rawExpiry)
      ? Math.max(60, Math.min(900, rawExpiry))
      : 300;
    this.endpoint = (
      config.endpoint ??
      process.env.R2_ENDPOINT ??
      (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '')
    )
      .trim()
      .replace(/\/+$/, '');

    if (this.endpoint && accessKeyId && secretAccessKey) {
      this.client = new S3Client({
        region: this.region,
        endpoint: this.endpoint,
        credentials: {
          accessKeyId,
          secretAccessKey,
        },
        forcePathStyle: true,
      });
    } else {
      this.client = null;
    }
  }

  isConfigured(): boolean {
    return this.client !== null;
  }

  getPrimaryBucket(): string {
    return this.bucket;
  }

  getDefaultSignedUrlExpiry(): number {
    return this.defaultSignedUrlExpirySeconds;
  }

  private requireClient(): S3Client {
    if (!this.client) {
      throw new Error(
        'Cloudflare R2 storage is not configured. Set R2_ACCOUNT_ID (or R2_ENDPOINT), R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY.'
      );
    }
    return this.client;
  }

  /**
   * Generates a temporary presigned PUT URL for direct browser-to-R2 document uploads.
   */
  async generateUploadUrl(input: R2SignedUploadInput): Promise<R2SignedUploadResult> {
    const client = this.requireClient();
    const maxAllowedBytes = input.maxSizeBytes ?? MAX_R2_DOCUMENT_BYTES;
    const { normalizedExt, normalizedContentType } = validateR2DocumentUpload(
      input.extension,
      input.contentType,
      input.sizeBytes,
      maxAllowedBytes
    );
    const objectKey = buildR2ObjectKey(input.shopId, input.jobId, normalizedExt, input.fileUuid);
    const ttl = Math.max(
      60,
      Math.min(900, input.expiresInSeconds ?? this.defaultSignedUrlExpirySeconds)
    );

    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: objectKey,
      ContentType: normalizedContentType,
      ContentLength: input.sizeBytes,
    });

    const uploadUrl = await getSignedUrl(client, command, { expiresIn: ttl });
    return {
      bucket: this.bucket,
      objectKey,
      uploadUrl,
      expiresAt: new Date(Date.now() + ttl * 1000),
      expiresInSeconds: ttl,
      maxSizeBytes: input.sizeBytes,
      contentType: normalizedContentType,
      extension: normalizedExt,
    };
  }

  /** Backward-compatible alias for `generateUploadUrl`. */
  async createSignedUploadUrl(input: R2SignedUploadInput): Promise<R2SignedUploadResult> {
    return this.generateUploadUrl(input);
  }

  /**
   * Generates a fresh short-lived presigned GET URL strictly scoped to `shopId`.
   */
  async generateDownloadUrl(
    shopId: string,
    objectKey: string,
    expiresInSeconds = this.defaultSignedUrlExpirySeconds
  ): Promise<SignedUrlResult> {
    assertShopOwnsObjectKey(shopId, objectKey);
    return this.createSignedUrl(objectKey, expiresInSeconds);
  }

  /** Backward-compatible alias for `generateDownloadUrl`. */
  async createSignedDownloadUrl(
    shopId: string,
    objectKey: string,
    expiresInSeconds = this.defaultSignedUrlExpirySeconds
  ): Promise<SignedUrlResult> {
    return this.generateDownloadUrl(shopId, objectKey, expiresInSeconds);
  }

  async createSignedUrl(
    objectPath: string,
    expiresInSeconds = this.defaultSignedUrlExpirySeconds
  ): Promise<SignedUrlResult> {
    const client = this.requireClient();
    const cleanKey = objectPath.replace(/^\/+/, '');
    const ttl = Math.max(60, Math.min(900, expiresInSeconds));
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: cleanKey,
    });
    const signedUrl = await getSignedUrl(client, command, { expiresIn: ttl });
    return {
      signedUrl,
      expiresAt: new Date(Date.now() + ttl * 1000),
    };
  }

  /**
   * Retrieves object metadata from Cloudflare R2 via `HeadObjectCommand`.
   */
  async getFileMetadata(objectKey: string): Promise<R2ObjectMetadata> {
    const cleanKey = String(objectKey || '').replace(/^\/+/, '');
    if (!this.client || !cleanKey) {
      return {
        exists: false,
        bucket: this.bucket,
        objectKey: cleanKey,
        contentLength: null,
        contentType: null,
        etag: null,
        lastModified: null,
      };
    }
    try {
      const res = await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: cleanKey,
        })
      );
      return {
        exists: true,
        bucket: this.bucket,
        objectKey: cleanKey,
        contentLength: typeof res.ContentLength === 'number' ? res.ContentLength : null,
        contentType: res.ContentType || null,
        etag: res.ETag ? res.ETag.replace(/"/g, '') : null,
        lastModified: res.LastModified || null,
        metadata: res.Metadata,
      };
    } catch {
      return {
        exists: false,
        bucket: this.bucket,
        objectKey: cleanKey,
        contentLength: null,
        contentType: null,
        etag: null,
        lastModified: null,
      };
    }
  }

  /** Backward-compatible alias for `getFileMetadata`. */
  async headObject(objectKey: string): Promise<R2ObjectMetadata> {
    return this.getFileMetadata(objectKey);
  }

  /**
   * Verifies that a directly uploaded file exists in R2, belongs to `shopId`,
   * satisfies size limits, and optionally loads its bytes for signature/PDF verification.
   */
  async verifyUploadedFile(input: R2VerifyUploadedFileInput): Promise<R2VerifyUploadedFileResult> {
    assertShopOwnsObjectKey(input.shopId, input.objectKey);
    const meta = await this.getFileMetadata(input.objectKey);
    if (!meta.exists) {
      return {
        valid: false,
        exists: false,
        objectKey: meta.objectKey,
        bucket: this.bucket,
        contentLength: null,
        contentType: null,
        etag: null,
        code: 'OBJECT_NOT_FOUND',
        error: 'Uploaded file was not found in Cloudflare R2 storage.',
      };
    }

    const sizeBytes = Number(meta.contentLength || 0);
    const maxBytes = input.maxSizeBytes ?? MAX_R2_DOCUMENT_BYTES;
    if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
      return {
        valid: false,
        exists: true,
        objectKey: meta.objectKey,
        bucket: this.bucket,
        contentLength: meta.contentLength,
        contentType: meta.contentType,
        etag: meta.etag,
        code: 'EMPTY_FILE',
        error: 'Uploaded file is empty.',
      };
    }

    if (sizeBytes > maxBytes) {
      return {
        valid: false,
        exists: true,
        objectKey: meta.objectKey,
        bucket: this.bucket,
        contentLength: sizeBytes,
        contentType: meta.contentType,
        etag: meta.etag,
        code: 'FILE_TOO_LARGE',
        error: `Uploaded file exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`,
      };
    }

    let buffer: Buffer | undefined;
    let sha256: string | undefined;
    if (input.fetchContentBuffer) {
      buffer = await this.download(meta.objectKey);
      if (buffer.length > maxBytes) {
        return {
          valid: false,
          exists: true,
          objectKey: meta.objectKey,
          bucket: this.bucket,
          contentLength: buffer.length,
          contentType: meta.contentType,
          etag: meta.etag,
          code: 'FILE_TOO_LARGE',
          error: `Uploaded file exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`,
        };
      }
      sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    }

    return {
      valid: true,
      exists: true,
      objectKey: meta.objectKey,
      bucket: this.bucket,
      contentLength: buffer ? buffer.length : sizeBytes,
      contentType: meta.contentType,
      etag: meta.etag,
      sha256,
      buffer,
    };
  }

  /**
   * Deletes a single object from the private R2 bucket (idempotent if already missing).
   */
  async deleteFile(objectKey: string): Promise<{ deleted: boolean; alreadyMissing?: boolean }> {
    const client = this.requireClient();
    const cleanKey = String(objectKey || '').replace(/^\/+/, '');
    if (!cleanKey) return { deleted: false, alreadyMissing: true };

    try {
      await client.send(
        new DeleteObjectCommand({
          Bucket: this.bucket,
          Key: cleanKey,
        })
      );
      return { deleted: true };
    } catch (err: any) {
      if (err?.name === 'NoSuchKey' || err?.$metadata?.httpStatusCode === 404) {
        return { deleted: false, alreadyMissing: true };
      }
      throw err;
    }
  }

  /**
   * Deletes multiple objects from R2 in batches of 1000 with per-object outcome reporting.
   */
  async deleteMultipleFiles(objectKeys: string[], bucketOverride?: string): Promise<BucketRemoveResult> {
    return this.removeFromBucket(bucketOverride || this.bucket, objectKeys);
  }

  /**
   * Verifies live connectivity and private bucket access via `HeadBucketCommand`.
   * Never exposes R2 credentials in its result.
   */
  async checkStorageConnection(): Promise<R2ConnectionCheckResult> {
    const started = Date.now();
    let endpointHost: string | null = null;
    if (this.endpoint) {
      try {
        endpointHost = new URL(this.endpoint).host;
      } catch {
        endpointHost = null;
      }
    }

    if (!this.client) {
      return {
        configured: false,
        connected: false,
        bucket: this.bucket,
        region: this.region,
        endpointHost,
        latencyMs: 0,
        error: 'Cloudflare R2 credentials are not configured.',
      };
    }

    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
      return {
        configured: true,
        connected: true,
        bucket: this.bucket,
        region: this.region,
        endpointHost,
        latencyMs: Math.max(0, Date.now() - started),
      };
    } catch (err: any) {
      return {
        configured: true,
        connected: false,
        bucket: this.bucket,
        region: this.region,
        endpointHost,
        latencyMs: Math.max(0, Date.now() - started),
        error: err?.name || err?.message || 'Unable to connect to Cloudflare R2 bucket.',
      };
    }
  }

  async verifyObjectExists(objectPath: string): Promise<boolean> {
    const meta = await this.getFileMetadata(objectPath);
    return meta.exists;
  }

  async upload(input: StorageUploadInput): Promise<StorageUploadResult> {
    const client = this.requireClient();
    const { normalizedExt, normalizedContentType } = validateR2DocumentUpload(
      input.extension,
      input.contentType,
      input.buffer.length
    );
    const objectPath = buildR2ObjectKey(input.shopId, input.jobId, normalizedExt, input.fileId);
    const sha256 = crypto.createHash('sha256').update(input.buffer).digest('hex');

    await client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: objectPath,
        Body: input.buffer,
        ContentType: normalizedContentType,
        ContentLength: input.buffer.length,
        Metadata: {
          shop_id: sanitizeSegment(input.shopId, 'shopId'),
          job_id: sanitizeSegment(input.jobId, 'jobId'),
          sha256,
        },
      })
    );

    return {
      bucket: this.bucket,
      objectPath,
      sizeBytes: input.buffer.length,
      sha256,
    };
  }

  async download(objectPath: string): Promise<Buffer> {
    const client = this.requireClient();
    const res = await client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: objectPath.replace(/^\/+/, ''),
      })
    );
    if (!res.Body) {
      throw new Error(`Cloudflare R2 download failed: empty response for ${objectPath}`);
    }
    const bytes = await res.Body.transformToByteArray();
    return Buffer.from(bytes);
  }

  async delete(objectPaths: string[]): Promise<void> {
    if (objectPaths.length === 0) return;
    await this.deleteMultipleFiles(objectPaths);
  }

  async listDirectoryInBucket(
    bucket: string,
    prefix: string,
    options?: { limit?: number; offset?: number }
  ): Promise<BucketListResult> {
    const client = this.requireClient();
    const cleanPrefix = prefix.replace(/^\/+|\/+$/g, '');
    const normalizedPrefix = cleanPrefix ? `${cleanPrefix}/` : '';
    const maxKeys = Math.max(1, Math.min(1000, options?.limit ?? 100));
    const offset = Math.max(0, options?.offset ?? 0);

    try {
      // Collect entries cleanly with continuation tokens so offset-based callers never miss pages
      const entries: StorageListEntry[] = [];
      let continuationToken: string | undefined;
      let seenFolders = new Set<string>();

      do {
        const res = await client.send(
          new ListObjectsV2Command({
            Bucket: bucket || this.bucket,
            Prefix: normalizedPrefix,
            Delimiter: '/',
            MaxKeys: 1000,
            ContinuationToken: continuationToken,
          })
        );

        for (const common of res.CommonPrefixes || []) {
          if (!common.Prefix) continue;
          const folderName = common.Prefix.slice(normalizedPrefix.length).replace(/\/$/, '');
          if (folderName && !seenFolders.has(folderName)) {
            seenFolders.add(folderName);
            entries.push({
              name: folderName,
              id: null,
              isFolder: true,
              sizeBytes: 0,
              createdAt: null,
              updatedAt: null,
            });
          }
        }

        for (const obj of res.Contents || []) {
          if (!obj.Key || obj.Key === normalizedPrefix) continue;
          const name = obj.Key.slice(normalizedPrefix.length);
          if (!name) continue;
          entries.push({
            name,
            id: obj.ETag ? obj.ETag.replace(/"/g, '') : obj.Key,
            isFolder: false,
            sizeBytes: typeof obj.Size === 'number' ? obj.Size : 0,
            createdAt: obj.LastModified ? obj.LastModified.toISOString() : null,
            updatedAt: obj.LastModified ? obj.LastModified.toISOString() : null,
          });
        }

        continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
      } while (continuationToken && entries.length < offset + maxKeys);

      return { bucketExists: true, entries: entries.slice(offset, offset + maxKeys) };
    } catch (err: any) {
      if (err?.name === 'NoSuchBucket' || err?.$metadata?.httpStatusCode === 404) {
        return { bucketExists: false, entries: [] };
      }
      throw err;
    }
  }

  async removeFromBucket(bucket: string, objectPaths: string[]): Promise<BucketRemoveResult> {
    const deletedPaths: string[] = [];
    const alreadyMissingPaths: string[] = [];
    const failedItems: Array<{ objectPath: string; reason: string }> = [];

    if (objectPaths.length === 0) {
      return { deletedPaths, alreadyMissingPaths, failedItems };
    }

    const client = this.requireClient();
    const cleanKeys = objectPaths.map((p) => p.replace(/^\/+/, '')).filter(Boolean);

    // S3/R2 DeleteObjects supports up to 1000 objects per batch
    for (let i = 0; i < cleanKeys.length; i += 1000) {
      const chunk = cleanKeys.slice(i, i + 1000);
      try {
        const res = await client.send(
          new DeleteObjectsCommand({
            Bucket: bucket || this.bucket,
            Delete: {
              Objects: chunk.map((Key) => ({ Key })),
              Quiet: false,
            },
          })
        );
        for (const del of res.Deleted || []) {
          if (del.Key) deletedPaths.push(del.Key);
        }
        for (const err of res.Errors || []) {
          if (!err.Key) continue;
          if (err.Code === 'NoSuchKey') {
            alreadyMissingPaths.push(err.Key);
          } else {
            failedItems.push({ objectPath: err.Key, reason: err.Message || err.Code || 'Delete failed' });
          }
        }
      } catch (err: any) {
        for (const key of chunk) {
          failedItems.push({ objectPath: key, reason: err?.message || 'R2 batch delete error' });
        }
      }
    }

    return { deletedPaths, alreadyMissingPaths, failedItems };
  }

  async getBucketMetadata(bucket: string): Promise<BucketMetadataResult> {
    const targetBucket = bucket || this.bucket;
    const status = await this.checkStorageConnection();
    return {
      exists: status.connected,
      name: targetBucket,
      isPublic: false,
      fileSizeLimitBytes: MAX_R2_DOCUMENT_BYTES,
      allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png'],
      createdAt: null,
      ...(status.error ? { error: status.error } : {}),
    };
  }
}
