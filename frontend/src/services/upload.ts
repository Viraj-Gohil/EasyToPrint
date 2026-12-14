/**
 * Centralized Frontend Document Upload Service
 *
 * Implements direct browser-to-Cloudflare R2 uploads using short-lived presigned PUT URLs
 * with real byte-level upload progress (XMLHttpRequest) and server-side verification.
 * Never holds or exposes R2 credentials on the client.
 */

import { apiClient } from './api';

export const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
]);

export const ALLOWED_UPLOAD_EXTENSIONS = new Set(['pdf', 'jpg', 'jpeg', 'png']);

export function resolveUploadContentType(file: File): string {
  const rawType = (file.type || '').split(';')[0].trim().toLowerCase();
  if (rawType === 'image/jpg') return 'image/jpeg';
  if (ALLOWED_UPLOAD_MIME_TYPES.has(rawType)) return rawType;
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  return rawType || 'application/octet-stream';
}

export function validateUploadCandidate(file: File, maxSizeBytes = 25 * 1024 * 1024): string | null {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (!ALLOWED_UPLOAD_EXTENSIONS.has(ext) && !ALLOWED_UPLOAD_MIME_TYPES.has(file.type)) {
    return 'Unsupported file format. Only PDF, JPG, JPEG, and PNG documents are allowed.';
  }
  if (file.size <= 0) {
    return 'Selected file is empty.';
  }
  if (file.size > maxSizeBytes) {
    return `File exceeds maximum allowed size (${Math.round(maxSizeBytes / (1024 * 1024))} MB).`;
  }
  return null;
}

export interface SignedUploadRequest {
  shopId: string;
  checkoutSessionId: string;
  jobId?: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
}

export interface SignedUploadResponse {
  success: boolean;
  stagedFileId?: string;
  shopId?: string;
  checkoutSessionId?: string;
  storageProvider?: string;
  bucket?: string;
  objectKey?: string;
  uploadUrl?: string;
  contentType?: string;
  expiresAt?: string;
  expiresInSeconds?: number;
  maxSizeBytes?: number;
  code?: string;
  error?: string;
}

export interface DirectUploadOptions {
  onProgress?: (percent: number) => void;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export const uploadService = {
  validateUploadCandidate,
  resolveUploadContentType,

  async requestSignedUploadUrl(payload: SignedUploadRequest) {
    return apiClient.post<SignedUploadResponse>('/api/storage/signed-upload', payload, {
      authenticated: false,
    });
  },

  /**
   * Streams the file directly to Cloudflare R2 via a temporary signed PUT URL
   * while emitting real byte-level upload progress (0–100%).
   */
  async uploadToSignedUrl(
    uploadUrl: string,
    file: Blob,
    contentType: string,
    options: DirectUploadOptions = {}
  ): Promise<boolean> {
    const { onProgress, timeoutMs = 90_000, signal } = options;

    if (typeof XMLHttpRequest === 'undefined') {
      const res = await fetch(uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': contentType },
        body: file,
        signal,
      });
      if (!res.ok) {
        throw new Error(`Direct R2 upload failed with HTTP ${res.status}.`);
      }
      onProgress?.(100);
      return true;
    }

    return new Promise<boolean>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      let settled = false;

      const finishReject = (err: Error) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', handleAbort);
        reject(err);
      };

      const finishResolve = () => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', handleAbort);
        onProgress?.(100);
        resolve(true);
      };

      const handleAbort = () => {
        try {
          xhr.abort();
        } catch {}
        finishReject(new Error('Upload was cancelled.'));
      };

      if (signal?.aborted) {
        finishReject(new Error('Upload was cancelled.'));
        return;
      }
      signal?.addEventListener('abort', handleAbort, { once: true });

      xhr.open('PUT', uploadUrl, true);
      xhr.timeout = timeoutMs;
      xhr.setRequestHeader('Content-Type', contentType);

      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && evt.total > 0) {
          const pct = Math.min(99, Math.max(1, Math.round((evt.loaded / evt.total) * 100)));
          onProgress?.(pct);
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          finishResolve();
        } else {
          finishReject(new Error(`Direct storage upload failed with HTTP ${xhr.status}.`));
        }
      };

      xhr.onerror = () => {
        finishReject(new Error('Network error while uploading directly to cloud storage.'));
      };

      xhr.ontimeout = () => {
        finishReject(new Error('Document upload timed out. Please retry.'));
      };

      xhr.send(file);
    });
  },

  async verifyUploadedObject(payload: {
    stagedFileId: string;
    shopId: string;
    checkoutSessionId: string;
    objectKey: string;
  }) {
    return apiClient.post('/api/storage/verify-upload', payload, { authenticated: false });
  },
};
