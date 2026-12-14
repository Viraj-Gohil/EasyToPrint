import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  buildR2ObjectKey,
  validateR2DocumentUpload,
  assertShopOwnsObjectKey,
  isObjectEligibleForCleanup,
  R2StorageService,
  DEFAULT_R2_SIGNED_URL_TTL_SECONDS,
} from '../src/storage/r2Storage';
import { MockStorageService } from '../src/storage/supabaseStorage';
import {
  executeMidnightStorageCleanup,
  MIDNIGHT_CLEANUP_CRON_EXPRESSION,
  MIDNIGHT_CLEANUP_TIMEZONE,
  type ProtectedPrintJobContext,
} from '../src/storage/midnightCleanupJob';
import {
  createPendingStagedUploadRecord,
  markStagedCheckoutFileVerified,
} from '../src/database/paymentStorage';
import { deepRedact } from '../src/utils/logger';
import { onRequest } from '../../frontend/functions/api/payment/webhook';

async function runTests() {
  console.log('Running Cloudflare R2 Storage, Security, Midnight Cleanup & Webhook Proxy Tests...');

  // 1. Canonical R2 object key format: shops/{shopId}/jobs/{jobId}/{uuid}.{ext}
  const pdfKey = buildR2ObjectKey('shop_101', 'job_999', 'pdf');
  assert.match(pdfKey, /^shops\/shop_101\/jobs\/job_999\/[0-9a-f-]{36}\.pdf$/i);

  const jpgKey = buildR2ObjectKey('shop_101', 'job_999', '.JPG');
  assert.match(jpgKey, /^shops\/shop_101\/jobs\/job_999\/[0-9a-f-]{36}\.jpg$/i);

  const pngKey = buildR2ObjectKey('shop_101', 'job_999', 'png');
  assert.match(pngKey, /^shops\/shop_101\/jobs\/job_999\/[0-9a-f-]{36}\.png$/i);

  // Never uses original filenames as storage keys
  assert.ok(!pdfKey.includes('invoice_secret_name'));

  // 2. Supported format & size validation (PDF, JPG, JPEG, PNG only)
  const validPdf = validateR2DocumentUpload('pdf', 'application/pdf', 1024 * 500);
  assert.equal(validPdf.normalizedExt, 'pdf');
  assert.equal(validPdf.normalizedContentType, 'application/pdf');

  const validJpeg = validateR2DocumentUpload('jpeg', 'image/jpeg', 1024 * 250);
  assert.equal(validJpeg.normalizedExt, 'jpeg');
  assert.equal(validJpeg.normalizedContentType, 'image/jpeg');

  assert.throws(
    () => validateR2DocumentUpload('exe', 'application/octet-stream', 1000),
    /Unsupported document format/
  );
  assert.throws(
    () => validateR2DocumentUpload('svg', 'image/svg+xml', 1000),
    /Unsupported document format/
  );
  assert.throws(
    () => validateR2DocumentUpload('pdf', 'image/png', 1000),
    /does not match extension/
  );
  assert.throws(
    () => validateR2DocumentUpload('pdf', 'application/pdf', 0),
    /greater than zero/
  );
  assert.throws(
    () => validateR2DocumentUpload('pdf', 'application/pdf', 60 * 1024 * 1024, 25 * 1024 * 1024),
    /exceeds maximum allowed file size/
  );

  // 3. Cross-shop isolation & path traversal protection
  assert.doesNotThrow(() => assertShopOwnsObjectKey('shop_101', pdfKey));
  assert.throws(() => assertShopOwnsObjectKey('shop_202', pdfKey), /Forbidden/);
  assert.throws(
    () => assertShopOwnsObjectKey('shop_101', 'shops/shop_101/../shop_202/jobs/1/a.pdf'),
    /Invalid storage object key/
  );

  // 4. Signed upload & download URL generation (AWS S3v4 presigned URLs, 300s TTL, private bucket)
  assert.equal(DEFAULT_R2_SIGNED_URL_TTL_SECONDS, 300);
  const testR2 = new R2StorageService({
    accountId: 'testaccount123',
    accessKeyId: 'test_access_key_id',
    secretAccessKey: 'test_secret_access_key_value',
    bucket: 'easytoprint-files',
    region: 'auto',
    signedUrlExpirySeconds: 300,
  });
  assert.equal(testR2.isConfigured(), true);
  assert.equal(testR2.getPrimaryBucket(), 'easytoprint-files');
  assert.equal(testR2.getDefaultSignedUrlExpiry(), 300);

  const signedUpload = await testR2.generateUploadUrl({
    shopId: 'shop_101',
    jobId: 'job_999',
    extension: 'pdf',
    contentType: 'application/pdf',
    sizeBytes: 2048,
  });
  assert.equal(signedUpload.bucket, 'easytoprint-files');
  assert.equal(signedUpload.expiresInSeconds, 300);
  assert.match(signedUpload.objectKey, /^shops\/shop_101\/jobs\/job_999\/[0-9a-f-]{36}\.pdf$/i);
  const uploadParsed = new URL(signedUpload.uploadUrl);
  assert.equal(uploadParsed.protocol, 'https:');
  assert.equal(uploadParsed.hostname, 'testaccount123.r2.cloudflarestorage.com');
  assert.equal(uploadParsed.searchParams.get('X-Amz-Expires'), '300');
  assert.ok(uploadParsed.searchParams.get('X-Amz-Signature'));

  const signedDownload = await testR2.generateDownloadUrl('shop_101', signedUpload.objectKey);
  const downloadParsed = new URL(signedDownload.signedUrl);
  assert.equal(downloadParsed.searchParams.get('X-Amz-Expires'), '300');
  assert.ok(downloadParsed.searchParams.get('X-Amz-Signature'));

  // Cross-shop signed download rejected
  await assert.rejects(
    () => testR2.generateDownloadUrl('shop_202', signedUpload.objectKey),
    /Forbidden/
  );

  // Unconfigured service fails closed & checkStorageConnection never leaks credentials
  const unconfiguredR2 = new R2StorageService({
    accountId: '',
    endpoint: '',
    accessKeyId: '',
    secretAccessKey: '',
  });
  assert.equal(unconfiguredR2.isConfigured(), false);
  const connCheck = await unconfiguredR2.checkStorageConnection();
  assert.equal(connCheck.configured, false);
  assert.equal(connCheck.connected, false);
  assert.equal(connCheck.bucket, 'easytoprint-files');
  assert.equal(connCheck.region, 'auto');

  // 5. Log redaction strips R2 secrets and presigned URL signatures
  const redacted = deepRedact({
    r2SecretAccessKey: 'super_secret_r2_key',
    uploadUrl: signedUpload.uploadUrl,
    note: `url=${signedDownload.signedUrl}`,
  });
  assert.equal(redacted.r2SecretAccessKey, '[REDACTED]');
  assert.equal(redacted.uploadUrl, '[REDACTED]');
  assert.ok(!String(redacted.note).includes(downloadParsed.searchParams.get('X-Amz-Signature')!));
  assert.match(String(redacted.note), /X-Amz-Signature=\[REDACTED\]/);

  // 6. Anti-overwrite / single-finalization guarantee for staged R2 uploads
  const stagedId = `stf_test_${crypto.randomBytes(6).toString('hex')}`;
  await createPendingStagedUploadRecord({
    id: stagedId,
    checkoutSessionId: 'sess_r2_test',
    shopId: 'shop_101',
    originalFilename: 'document.pdf',
    mimeType: 'application/pdf',
    expectedSizeBytes: 2048,
    storageBucket: 'easytoprint-files',
    storageProvider: 'r2',
    objectPath: signedUpload.objectKey,
  });

  const firstVerify = await markStagedCheckoutFileVerified({
    id: stagedId,
    shopId: 'shop_101',
    checkoutSessionId: 'sess_r2_test',
    mimeType: 'application/pdf',
    sizeBytes: 2048,
    sha256: 'a'.repeat(64),
    verifiedPageCount: 3,
  });
  assert.ok(firstVerify);
  assert.equal(firstVerify?.storageProvider, 'r2');
  assert.equal(firstVerify?.storageVerified, true);
  assert.equal(firstVerify?.uploadStatus, 'UPLOADED');

  // Second verification / overwrite attempt MUST be rejected
  const secondVerify = await markStagedCheckoutFileVerified({
    id: stagedId,
    shopId: 'shop_101',
    checkoutSessionId: 'sess_r2_test',
    mimeType: 'application/pdf',
    sizeBytes: 9999,
    sha256: 'b'.repeat(64),
    verifiedPageCount: 1,
  });
  assert.equal(secondVerify, null);

  // 7. Active/paid/processing/retryable/unresolved-payment cleanup safety + midnight cron schedule
  assert.equal(MIDNIGHT_CLEANUP_CRON_EXPRESSION, '0 0 * * *');
  assert.equal(MIDNIGHT_CLEANUP_TIMEZONE, 'Asia/Kolkata');

  assert.equal(isObjectEligibleForCleanup('PAID', 'PAID'), false);
  assert.equal(isObjectEligibleForCleanup('PENDING', 'PAID'), false);
  assert.equal(isObjectEligibleForCleanup('QUEUED', 'PAID'), false);
  assert.equal(isObjectEligibleForCleanup('PROCESSING', 'PAID'), false);
  assert.equal(isObjectEligibleForCleanup('PRINTING', 'PAID'), false);
  assert.equal(isObjectEligibleForCleanup('RETRYABLE', 'PAID'), false);
  assert.equal(isObjectEligibleForCleanup('FAILED', 'PAID', { retrySafe: true }), false);
  assert.equal(isObjectEligibleForCleanup('CANCELLED', 'PENDING', { hasUnresolvedPayment: true }), false);
  assert.equal(isObjectEligibleForCleanup('COMPLETED', 'PAID'), true);
  assert.equal(isObjectEligibleForCleanup('EXPIRED', 'UNPAID'), true);

  const mockR2Bucket = new MockStorageService('easytoprint-files');
  const completedPath = buildR2ObjectKey('shop_101', 'job_completed', 'pdf');
  const unpaidExpiredPath = buildR2ObjectKey('shop_101', 'sess_abandoned', 'png');
  const queuedPaidPath = buildR2ObjectKey('shop_101', 'job_queued_paid', 'pdf');
  const logoAssetPath = 'logos/shop_101_brand.png';
  const failedDeletePath = buildR2ObjectKey('shop_101', 'job_delete_err', 'jpg');

  mockR2Bucket.putRawObject('easytoprint-files', completedPath, Buffer.from('%PDF-1.4 done'), 'application/pdf');
  mockR2Bucket.putRawObject('easytoprint-files', unpaidExpiredPath, Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'image/png');
  mockR2Bucket.putRawObject('easytoprint-files', queuedPaidPath, Buffer.from('%PDF-1.4 queued'), 'application/pdf');
  mockR2Bucket.putRawObject('easytoprint-files', logoAssetPath, Buffer.from('logo'), 'image/png');
  mockR2Bucket.putRawObject('easytoprint-files', failedDeletePath, Buffer.from([0xff, 0xd8, 0xff]), 'image/jpeg');
  mockR2Bucket.simulateDeleteFailure(failedDeletePath, 'Simulated transient R2 error');

  const protectedCtx: ProtectedPrintJobContext = {
    protectedPaths: new Map([[queuedPaidPath, 'ACTIVE_PRINT_JOB_QUEUED']]),
    protectedJobIds: new Set(['job_queued_paid']),
    protectedJobReasons: new Map([['job_queued_paid', 'ACTIVE_PRINT_JOB_QUEUED']]),
    protectedFileIds: new Set(),
    protectedFileReasons: new Map(),
  };

  const cleanupResult = await executeMidnightStorageCleanup({
    triggerSource: 'TEST',
    storageProvider: mockR2Bucket,
    buckets: ['easytoprint-files'],
    protectedContextOverride: protectedCtx,
    allowNoDatabase: true,
  });

  assert.equal(cleanupResult.status, 'COMPLETED_WITH_ERRORS');
  assert.equal(cleanupResult.totalDeleted, 2);
  assert.equal(cleanupResult.totalSkipped, 2);
  assert.equal(cleanupResult.totalFailed, 1);
  assert.equal(mockR2Bucket.has(completedPath), false);
  assert.equal(mockR2Bucket.has(unpaidExpiredPath), false);
  assert.equal(mockR2Bucket.has(queuedPaidPath), true);
  assert.equal(mockR2Bucket.has(logoAssetPath), true);
  assert.equal(mockR2Bucket.has(failedDeletePath), true);

  // 8. Cloudflare Pages webhook function rejects non-POST with 405 & prevents proxy loops with 508
  const getRes = await onRequest({
    request: new Request('https://easytoprint.app/api/payment/webhook', { method: 'GET' }),
  });
  assert.equal(getRes.status, 405);
  assert.equal(getRes.headers.get('allow'), 'POST');
  assert.match(getRes.headers.get('cache-control') || '', /no-store/);

  const loopRes = await onRequest({
    request: new Request('https://easytoprint.app/api/payment/webhook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-easytoprint-webhook-proxy': 'cloudflare-pages-v1',
      },
      body: '{"event":"payment.captured"}',
    }),
  });
  assert.equal(loopRes.status, 508);

  console.log('ALL CLOUDFLARE R2, CLEANUP, SECURITY & WEBHOOK PROXY TESTS PASSED.');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
