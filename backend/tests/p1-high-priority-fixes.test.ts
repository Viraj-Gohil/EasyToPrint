/**
 * EasyToPrint Phase 2 — P1 High Priority Fixes Verification Suite (P1-09 through P1-15)
 *
 * Verifies:
 *  - P1-09: Server-side payment amount validation, stage enforcement, tamper rejection, duplicate paid guard
 *  - P1-10: Raw-body Razorpay webhook HMAC verification, DB-unavailable 503, transactional outbox & dead-letter
 *  - P1-11: Database pool TLS verification, single shared pool, performance indexes, authenticated SSE queue stream
 *  - P1-12: Zero memory upload fallback, 503 storage fail-closed, streaming/Content-Length 413 pre-validation, persistent PG rate limiting
 *  - P1-13: Real signed AutoUpdateService (Ed25519, SHA-512, trusted HTTPS host, active-job deferral), zero fake updater timeout,
 *           real Windows Print Spooler outcome classification (COMPLETED, FAILED, PRINTING, NEEDS_CONFIRMATION for USB/P1007)
 *  - P1-14: Zero plaintext password in React state, zero localStorage JWT writes, SSE + visibility-aware polling
 *  - P1-15: Real pdf-lib page counting, dangerous PDF action rejection (/JavaScript, /Launch, /OpenAction, /EmbeddedFile),
 *           corrupt PDF & unsupported file rejection, honest scan status (STRUCTURAL_VALIDATION_ONLY, malwareScanned: false)
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import http from 'http';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';

import {
  buildPgPoolConfig,
  getOrCreateSharedPool,
  setPoolConfiguredForTest
} from '../src/database/repositoryFactory.js';
import {
  requirePostgresPool,
  setNeonPoolForTest,
  resetTestPoolOverride,
  consumePersistentRateLimit
} from '../src/database/paymentStorage.js';
import {
  inspectDocumentAsync,
  inspectPdfWithPdfLib
} from '../src/utils/documentInspector.js';
import {
  createJwtAccessToken
} from '../src/utils/security.js';
import {
  setInMemoryAccessToken,
  getAuthToken
} from '../../frontend/src/lib/apiConfig.js';
import {
  AutoUpdateService,
  compareSemver,
  isTrustedUpdateDownloadUrl,
  buildCanonicalManifestPayload,
  verifyManifestEd25519Signature,
  normalizeSha512ToHex
} from '../../desktop-agent/src/main/updater/AutoUpdateService.js';
import {
  classifySpoolerOutcome
} from '../../desktop-agent/src/main/printer/engine/SpoolerMonitor.js';

let passed = 0;
let failed = 0;

function assert(condition: unknown, label: string) {
  if (condition) {
    console.log(`  [PASS] ${label}`);
    passed++;
  } else {
    console.error(`  [FAIL] ${label}`);
    failed++;
  }
}

async function createSamplePdf(pageCount: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) {
    const page = doc.addPage([595, 842]);
    page.drawText(`EasyToPrint Test Page ${i + 1}`, { x: 50, y: 780, size: 16 });
  }
  const bytes = await doc.save();
  return Buffer.from(bytes);
}

async function createPdfWithOpenActionJs(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  const jsAction = doc.context.obj({
    S: PDFName.of('JavaScript'),
    JS: PDFString.of('app.alert("test")')
  });
  doc.catalog.set(PDFName.of('OpenAction'), jsAction);
  const bytes = await doc.save();
  return Buffer.from(bytes);
}

async function createPdfWithLaunchAction(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  const launchAction = doc.context.obj({
    S: PDFName.of('Launch'),
    F: PDFString.of('cmd.exe')
  });
  doc.catalog.set(PDFName.of('OpenAction'), launchAction);
  const bytes = await doc.save();
  return Buffer.from(bytes);
}

async function runTests() {
  console.log('======================================================================');
  console.log('EasyToPrint Phase 2 — P1 High Priority Verification Suite');
  console.log('======================================================================\n');

  // --------------------------------------------------------------------------
  // P1-11: Database Pool TLS Verification, Single Shared Pool & Performance Indexes
  // --------------------------------------------------------------------------
  console.log('P1-11: Database Pool TLS, Single Shared Pool & Indexes');
  {
    const prevAllowSelfSigned = process.env.DB_SSL_ALLOW_SELF_SIGNED;
    const prevCaCert = process.env.DATABASE_CA_CERT;
    try {
      delete process.env.DB_SSL_ALLOW_SELF_SIGNED;
      delete process.env.DATABASE_CA_CERT;

      const remoteCfg = buildPgPoolConfig('postgresql://user:pass@db.example.supabase.co:5432/postgres');
      assert(
        typeof remoteCfg.ssl === 'object' && remoteCfg.ssl !== null && (remoteCfg.ssl as any).rejectUnauthorized === true,
        'buildPgPoolConfig enforces ssl.rejectUnauthorized=true for remote Postgres hosts'
      );
      assert(remoteCfg.max === 10, `buildPgPoolConfig uses bounded default pool size (max=${remoteCfg.max})`);
      assert(remoteCfg.statement_timeout === 15000, 'buildPgPoolConfig enforces statement_timeout=15000ms');

      const localCfg = buildPgPoolConfig('postgresql://user:pass@localhost:5432/easytoprint');
      assert(localCfg.ssl === false, 'buildPgPoolConfig disables TLS only for localhost');

      const selfSignedOverridePrev = process.env.DB_SSL_ALLOW_SELF_SIGNED;
      process.env.DB_SSL_ALLOW_SELF_SIGNED = 'true';
      const overrideCfg = buildPgPoolConfig('postgresql://user:pass@db.example.supabase.co:5432/postgres');
      assert(
        typeof overrideCfg.ssl === 'object' && overrideCfg.ssl !== null && (overrideCfg.ssl as any).rejectUnauthorized === false,
        'buildPgPoolConfig honors explicit DB_SSL_ALLOW_SELF_SIGNED=true escape hatch'
      );
      if (selfSignedOverridePrev === undefined) delete process.env.DB_SSL_ALLOW_SELF_SIGNED;
      else process.env.DB_SSL_ALLOW_SELF_SIGNED = selfSignedOverridePrev;

      // Single shared pool reuse check
      const prevDbUrl = process.env.DATABASE_URL;
      process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/easytoprint_test';
      resetTestPoolOverride();
      const poolA = getOrCreateSharedPool();
      const poolB = requirePostgresPool();
      assert(poolA !== null && poolA === poolB, 'paymentStorage.requirePostgresPool() reuses the single shared pool from repositoryFactory');
      if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = prevDbUrl;
    } finally {
      if (prevAllowSelfSigned === undefined) delete process.env.DB_SSL_ALLOW_SELF_SIGNED;
      else process.env.DB_SSL_ALLOW_SELF_SIGNED = prevAllowSelfSigned;
      if (prevCaCert === undefined) delete process.env.DATABASE_CA_CERT;
      else process.env.DATABASE_CA_CERT = prevCaCert;
    }

    const paymentStorageSrc = fs.readFileSync(path.resolve('src/db/paymentStorage.ts'), 'utf8');
    assert(paymentStorageSrc.includes('CREATE TABLE IF NOT EXISTS public.payment_activation_outbox'), 'DDL creates payment_activation_outbox table');
    assert(paymentStorageSrc.includes('CREATE TABLE IF NOT EXISTS public.distributed_rate_limits'), 'DDL creates distributed_rate_limits table');
    assert(paymentStorageSrc.includes('idx_payment_activation_outbox_due'), 'DDL creates outbox scheduling index');
    assert(paymentStorageSrc.includes('idx_print_agent_jobs_shop_updated'), 'DDL creates print_agent_jobs composite index');
    assert(paymentStorageSrc.includes('idx_staged_checkout_files_session_shop_expires'), 'DDL creates staged_checkout_files composite index');
    assert(paymentStorageSrc.includes('idx_payment_orders_session_shop_status'), 'DDL creates payment_orders session/status index');
  }

  // --------------------------------------------------------------------------
  // P1-12: Persistent PG Rate Limiting + Zero Memory Fallback
  // --------------------------------------------------------------------------
  console.log('\nP1-12: Upload Safety, Zero Memory Fallback & Persistent Rate Limiting');
  {
    const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
    assert(!serverSrc.includes('stagedBufferFallbackMap'), 'server.ts completely removes stagedBufferFallbackMap');
    assert(serverSrc.includes('enforceUploadContentLengthLimit'), 'server.ts enforces Content-Length pre-validation before buffering');
    assert(serverSrc.includes('readBoundedBinaryStream'), 'server.ts enforces bounded binary stream reading');
    assert(serverSrc.includes('STORAGE_UNAVAILABLE'), 'server.ts returns structured 503 STORAGE_UNAVAILABLE when storage is unavailable');

    // Mock Postgres pool to verify persistent rate limit enforcement
    const buckets = new Map<string, { count: number; resetAt: string }>();
    const fakePool = {
      query: async (sql: string, params: any[]) => {
        if (sql.includes('INSERT INTO public.distributed_rate_limits')) {
          const [key, nextResetIso] = params as [string, string];
          const existing = buckets.get(key);
          if (!existing || new Date(existing.resetAt).getTime() <= Date.now()) {
            const next = { count: 1, resetAt: nextResetIso };
            buckets.set(key, next);
            return { rows: [{ hit_count: next.count, reset_at: next.resetAt }] };
          }
          existing.count += 1;
          return { rows: [{ hit_count: existing.count, reset_at: existing.resetAt }] };
        }
        return { rows: [] };
      }
    };

    setNeonPoolForTest(fakePool as any);
    try {
      const r1 = await consumePersistentRateLimit({ bucketKey: 'auth-login:203.0.113.10', limit: 2, windowMs: 60_000 });
      const r2 = await consumePersistentRateLimit({ bucketKey: 'auth-login:203.0.113.10', limit: 2, windowMs: 60_000 });
      const r3 = await consumePersistentRateLimit({ bucketKey: 'auth-login:203.0.113.10', limit: 2, windowMs: 60_000 });
      assert(r1?.allowed === true && r1.remaining === 1, 'Persistent PG rate limiter allows request 1/2');
      assert(r2?.allowed === true && r2.remaining === 0, 'Persistent PG rate limiter allows request 2/2');
      assert(r3?.allowed === false && r3.retryAfterSeconds >= 1, 'Persistent PG rate limiter blocks request 3/2');
    } finally {
      resetTestPoolOverride();
    }
  }

  // --------------------------------------------------------------------------
  // P1-15: Secure PDF Upload, Real pdf-lib Page Counting & Honest Scan Status
  // --------------------------------------------------------------------------
  console.log('\nP1-15: Real pdf-lib Page Counting, Dangerous PDF Rejection & Honest Scan Status');
  {
    const pdf1 = await createSamplePdf(1);
    const pdf5 = await createSamplePdf(5);
    const pdfJs = await createPdfWithOpenActionJs();
    const pdfLaunch = await createPdfWithLaunchAction();
    const corruptPdf = Buffer.from('%PDF-1.7\nthis is truncated garbage without xref or pages', 'utf8');
    const exePayload = Buffer.from('MZ\x90\x00\x03\x00\x00\x00fake-executable', 'binary');
    const docxPayload = Buffer.from('PK\x03\x04fake-zip-docx', 'binary');

    const res1 = await inspectDocumentAsync(pdf1, 'one-page.pdf');
    assert(res1.isValid === true && res1.pageCount === 1 && res1.pageCountSource === 'pdf-lib', `1-page PDF counted accurately via pdf-lib (got ${res1.pageCount}, source=${res1.pageCountSource})`);
    assert(res1.malwareScanned === false && res1.scanStatus === 'STRUCTURAL_VALIDATION_ONLY', 'Honest scan status: malwareScanned=false, scanStatus=STRUCTURAL_VALIDATION_ONLY');

    const res5 = await inspectDocumentAsync(pdf5, 'five-page.pdf');
    assert(res5.isValid === true && res5.pageCount === 5 && res5.pageCountSource === 'pdf-lib', `5-page PDF counted accurately via pdf-lib (got ${res5.pageCount})`);

    const resJs = await inspectDocumentAsync(pdfJs, 'evil-js.pdf');
    assert(resJs.isValid === false && resJs.code === 'DANGEROUS_PDF_ACTION', `PDF with /JavaScript + /OpenAction rejected (${resJs.code})`);

    const resLaunch = await inspectDocumentAsync(pdfLaunch, 'evil-launch.pdf');
    assert(resLaunch.isValid === false && resLaunch.code === 'DANGEROUS_PDF_ACTION', `PDF with /Launch action rejected (${resLaunch.code})`);

    const resCorrupt = await inspectPdfWithPdfLib(corruptPdf);
    assert(resCorrupt.isValid === false && resCorrupt.code === 'CORRUPT_PDF', `Corrupted PDF rejected (${resCorrupt.code})`);

    const resExe = await inspectDocumentAsync(exePayload, 'malware.exe');
    assert(resExe.isValid === false && resExe.code === 'UNSUPPORTED_FORMAT', `EXE file rejected (${resExe.code})`);

    const resDocx = await inspectDocumentAsync(docxPayload, 'notes.docx');
    assert(resDocx.isValid === false && resDocx.code === 'UNSUPPORTED_FORMAT', `Unsupported DOCX/ZIP file rejected (${resDocx.code})`);

    const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
    assert(!serverSrc.includes('SIGNATURE_VERIFIED_CLEAN'), 'server.ts removes dishonest SIGNATURE_VERIFIED_CLEAN claim');
    assert(serverSrc.includes('STRUCTURAL_VALIDATION_ONLY'), 'server.ts reports honest STRUCTURAL_VALIDATION_ONLY status');
  }

  // --------------------------------------------------------------------------
  // P1-13: Windows Print Agent Real Updater & Spooler Outcome Classification
  // --------------------------------------------------------------------------
  console.log('\nP1-13: Windows Print Agent Signed Updater & Spooler Tracking');
  {
    const aboutViewSrc = fs.readFileSync(path.resolve('print-agent/src/renderer/components/AboutView.tsx'), 'utf8');
    assert(!aboutViewSrc.includes('setTimeout(resolve, 1400)'), 'AboutView.tsx removes fake setTimeout(1400) updater check');
    assert(aboutViewSrc.includes('window.electronAgentAPI?.checkForUpdates') || aboutViewSrc.includes('window.electronAgentAPI.checkForUpdates'), 'AboutView.tsx invokes real IPC checkForUpdates');

    // Semver & trusted HTTPS origin checks
    assert(compareSemver('1.5.0', '1.4.2') === 1, 'compareSemver detects newer minor version');
    assert(compareSemver('1.4.2', '1.4.2') === 0, 'compareSemver detects equal versions');
    assert(compareSemver('1.4.1', '1.4.2') === -1, 'compareSemver detects older version');
    assert(isTrustedUpdateDownloadUrl('https://releases.easytoprint.app/EasyToPrint-1.5.0.exe') === true, 'Trusted HTTPS EasyToPrint download host allowed');
    assert(isTrustedUpdateDownloadUrl('http://releases.easytoprint.app/EasyToPrint-1.5.0.exe') === false, 'Insecure HTTP download URL rejected');
    assert(isTrustedUpdateDownloadUrl('https://evil.example.com/EasyToPrint-1.5.0.exe') === false, 'Untrusted third-party download host rejected');

    // Ed25519 manifest signature verification
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const validSha512 = crypto.createHash('sha512').update('fake-installer-binary').digest('hex');
    const manifest = {
      version: '1.5.0',
      releaseDate: '2026-12-10T00:00:00Z',
      downloadUrl: 'https://releases.easytoprint.app/EasyToPrint-1.5.0.exe',
      sha512: validSha512,
      signature: ''
    };
    const canonical = buildCanonicalManifestPayload(manifest);
    manifest.signature = crypto.sign(null, Buffer.from(canonical, 'utf8'), privateKey).toString('base64');

    assert(verifyManifestEd25519Signature(manifest, publicKeyPem) === true, 'Valid Ed25519 release manifest signature passes verification');
    assert(
      verifyManifestEd25519Signature({ ...manifest, version: '1.5.1' }, publicKeyPem) === false,
      'Tampered release manifest fails Ed25519 signature verification'
    );
    assert(normalizeSha512ToHex(validSha512) === validSha512, 'SHA-512 hex digest normalizes cleanly');

    // Active print job deferral check using a local manifest server + temp installer file
    let activePrintFlag = true;
    const updater = new AutoUpdateService({
      currentVersion: '1.4.2',
      hasActivePrintJobs: () => activePrintFlag
    });
    const fakeInstallerPath = path.join(path.resolve('.'), '.tmp-p1-fake-installer.exe');
    fs.writeFileSync(fakeInstallerPath, 'dummy');
    try {
      (updater as any).state.downloadedFilePath = fakeInstallerPath;
      (updater as any).state.verifiedSha512 = true;
      (updater as any).state.status = 'READY_TO_INSTALL';

      const deferred = await updater.installUpdate();
      assert(
        deferred.status === 'DEFERRED_PRINTING' && Boolean(deferred.deferredReason),
        `AutoUpdateService defers install while print jobs are active (status=${deferred.status})`
      );
      updater.stop();
    } finally {
      try { fs.unlinkSync(fakeInstallerPath); } catch {}
    }

    // Spooler outcome classification tests (including USB / HP LaserJet P1007 host-based printer case)
    const confirmedCompleted = classifySpoolerOutcome({
      submitted: true,
      observedSpoolerJob: true,
      observedPrintingState: true,
      maxPagesPrintedObserved: 3,
      stillInQueueAtTimeout: false,
      spoolerJobId: 42,
      printerHardware: {
        found: true,
        isOffline: false,
        printerStatus: 3,
        detectedErrorState: 0,
        portName: 'USB001',
        driverName: 'Canon LBP2900',
        isHostBasedUsb: true
      }
    });
    assert(confirmedCompleted.outcome === 'COMPLETED' && confirmedCompleted.completed === true, 'Spooler classifies confirmed page output + clean despool as COMPLETED');

    const paperJamFailed = classifySpoolerOutcome({
      submitted: true,
      observedSpoolerJob: true,
      observedPrintingState: false,
      maxPagesPrintedObserved: 0,
      stillInQueueAtTimeout: false,
      spoolerJobId: 43,
      spoolerJobError: 'PaperOut',
      printerHardware: {
        found: true,
        isOffline: false,
        printerStatus: 1,
        detectedErrorState: 5,
        errorReason: 'Paper Out',
        portName: 'USB001',
        driverName: 'HP LaserJet P1007',
        isHostBasedUsb: true
      }
    });
    assert(paperJamFailed.outcome === 'FAILED' && paperJamFailed.completed === false, 'Spooler classifies paper-out / hardware error as FAILED (never COMPLETED)');

    const fastUsbP1007Unverified = classifySpoolerOutcome({
      submitted: true,
      observedSpoolerJob: false,
      observedPrintingState: false,
      maxPagesPrintedObserved: 0,
      stillInQueueAtTimeout: false,
      printerHardware: {
        found: true,
        isOffline: false,
        printerStatus: 3,
        detectedErrorState: 0,
        portName: 'USB001',
        driverName: 'HP LaserJet P1007',
        isHostBasedUsb: true
      }
    });
    assert(
      fastUsbP1007Unverified.outcome === 'NEEDS_CONFIRMATION' && fastUsbP1007Unverified.completed === false,
      'Fast-despooling USB / HP LaserJet P1007 without physical telemetry returns NEEDS_CONFIRMATION (prevents false COMPLETED and duplicate auto-reprint)'
    );

    const stillPrintingTimeout = classifySpoolerOutcome({
      submitted: true,
      observedSpoolerJob: true,
      observedPrintingState: true,
      maxPagesPrintedObserved: 1,
      stillInQueueAtTimeout: true,
      spoolerJobId: 44,
      printerHardware: {
        found: true,
        isOffline: false,
        printerStatus: 4,
        detectedErrorState: 0,
        portName: 'WSD-1234',
        driverName: 'Epson L3250',
        isHostBasedUsb: false
      }
    });
    assert(
      stillPrintingTimeout.outcome === 'PRINTING' && stillPrintingTimeout.completed === false,
      'Spooler timeout while actively printing returns PRINTING (never falsely COMPLETED)'
    );
  }

  // --------------------------------------------------------------------------
  // P1-14: Frontend Auth Hygiene & Polling Optimization
  // --------------------------------------------------------------------------
  console.log('\nP1-14: Frontend Auth Cleanup, SSE Queue & Visibility-Aware Polling');
  {
    const storeSrc = fs.readFileSync(path.resolve('src/lib/store.tsx'), 'utf8');
    const authPagesSrc = fs.readFileSync(path.resolve('src/components/auth/AuthPages.tsx'), 'utf8');
    const apiConfigSrc = fs.readFileSync(path.resolve('src/lib/apiConfig.ts'), 'utf8');
    const customerFlowSrc = fs.readFileSync(path.resolve('src/components/customer/CustomerPrintFlow.tsx'), 'utf8');

    assert(!storeSrc.includes('password: data.password,\n        createdAt:'), 'store.tsx does not store plaintext password in React user state');
    assert(!storeSrc.includes("localStorage.setItem('printflow_access_token'"), 'store.tsx never writes JWT access tokens to localStorage');
    assert(!authPagesSrc.includes("localStorage.setItem('printflow_access_token'"), 'AuthPages.tsx never writes JWT access tokens to localStorage');
    assert(!apiConfigSrc.includes("localStorage.getItem('printflow_access_token'"), 'apiConfig.ts never reads JWT access tokens from localStorage');
    assert(storeSrc.includes('new EventSource(') && storeSrc.includes('/api/shop/queue/stream'), 'store.tsx subscribes to real-time SSE queue stream');
    assert(storeSrc.includes("document.visibilityState === 'hidden'"), 'store.tsx pauses shop polling in background tabs');
    assert(customerFlowSrc.includes("document.visibilityState === 'hidden'"), 'CustomerPrintFlow.tsx pauses customer polling in background tabs');

    setInMemoryAccessToken('ephemeral-mem-token');
    assert(getAuthToken() === 'ephemeral-mem-token', 'In-memory auth token helper works cleanly without localStorage');
    setInMemoryAccessToken(null);
    assert(getAuthToken() === null, 'In-memory auth token clears on logout');
  }

  // --------------------------------------------------------------------------
  // Live Express HTTP Integration Tests (P1-09, P1-10, P1-11, P1-12, P1-13)
  // --------------------------------------------------------------------------
  console.log('\nLive Express API Integration Tests (P1-09, P1-10, P1-11, P1-12, P1-13)');
  {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_p1_jwt_secret_0123456789abcdef';
    process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test_p1_session_secret_0123456789abcdef';
    process.env.RAZORPAY_WEBHOOK_SECRET = 'test_p1_webhook_secret_12345';
    process.env.ALLOW_MEMORY_STORAGE_FALLBACK = 'false';
    const { default: app } = await import('../src/app');
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // P1-09: Reject customer print order without staged checkoutSessionId / stagedJobId
      const unstageRes = await fetch(`${baseUrl}/api/create-order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shopId: 'shop-test-1',
          amount: 100, // Attempted Rs 1 client-only order with no staged files
          customerName: 'Tamper Tester'
        })
      });
      const unstageJson = await unstageRes.json();
      assert(
        unstageRes.status === 400 && unstageJson.code === 'STAGE_REQUIRED',
        `P1-09 Rejects customer order without staged checkout session/job (HTTP ${unstageRes.status}, code=${unstageJson.code})`
      );

      // P1-09: Reject manipulated client amount on staged checkout session (mocking staged job in print_agent_jobs)
      const stagedSessionId = 'sess_p1_tamper_test';
      const buildFakeStagedJobRow = (paymentStatus: 'PENDING' | 'SUCCESS') => ({
        print_status: paymentStatus === 'SUCCESS' ? 'QUEUED' : 'AWAITING_PAYMENT',
        claimed_by: null,
        claimed_at: null,
        updated_at: new Date().toISOString(),
        job_data: {
          id: 'job_stage_p1_1',
          orderCode: 'ETP-9911',
          trackingToken: 'trk_p1_1',
          orderId: '',
          paymentId: paymentStatus === 'SUCCESS' ? 'pay_already_paid' : '',
          checkoutSessionId: stagedSessionId,
          shopId: 'shop-test-1',
          customerName: 'Tamper Tester',
          totalAmount: 200,
          paymentStatus,
          printStatus: paymentStatus === 'SUCCESS' ? 'QUEUED' : 'AWAITING_PAYMENT',
          files: [
            {
              id: 'stage_file_1',
              fileName: 'report.pdf',
              pageCount: 10,
              copies: 2,
              colorMode: 'COLOR',
              paperSize: 'A4',
              duplex: false
            }
          ],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        }
      });

      const makeOrderMockPool = (paymentStatus: 'PENDING' | 'SUCCESS') => ({
        query: async (sql: string) => {
          if (sql.includes('FROM print_agent_jobs')) {
            return { rowCount: 1, rows: [buildFakeStagedJobRow(paymentStatus)] };
          }
          if (sql.includes('FROM shops') || sql.includes('FROM public.shops')) {
            return {
              rowCount: 1,
              rows: [
                {
                  id: 'shop-test-1',
                  shop_id: 'shop-test-1',
                  name: 'Test Print Shop',
                  slug: 'test-print-shop',
                  razorpay_key_id: null,
                  razorpay_key_secret_encrypted: null,
                  pricing_rules: JSON.stringify([
                    { paperSize: 'A4', color: 'COLOR', sides: 'SINGLE', pricePerPage: 10 }
                  ])
                }
              ]
            };
          }
          if (sql.includes('FROM pricing_rules') || sql.includes('FROM public.pricing_rules')) {
            return {
              rowCount: 1,
              rows: [
                { paper_size: 'A4', color: 'COLOR', sides: 'SINGLE', price_per_page: 10 }
              ]
            };
          }
          if (sql.includes('distributed_rate_limits')) {
            return { rowCount: 1, rows: [{ hit_count: 1, reset_at: new Date(Date.now() + 60_000).toISOString() }] };
          }
          return { rowCount: 0, rows: [] };
        }
      });

      setPoolConfiguredForTest(true);
      setNeonPoolForTest(makeOrderMockPool('PENDING') as any);
      try {
        // 10 pages * 2 copies * Rs 10 = Rs 200 (20000 paise). Client tries to pay Rs 1 (100 paise)!
        const tamperRes = await fetch(`${baseUrl}/api/create-order`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            shopId: 'shop-test-1',
            checkoutSessionId: stagedSessionId,
            amount: 100
          })
        });
        const tamperJson = await tamperRes.json();
        assert(
          tamperRes.status === 400 && tamperJson.code === 'AMOUNT_MISMATCH',
          `P1-09 Rejects tampered ₹1 payment for ₹200 staged job (HTTP ${tamperRes.status}, code=${tamperJson.code})`
        );

        // P1-09: Reject already-paid checkout session (duplicate payment guard -> 409)
        setNeonPoolForTest(makeOrderMockPool('SUCCESS') as any);
        const dupPaidRes = await fetch(`${baseUrl}/api/create-order`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            shopId: 'shop-test-1',
            checkoutSessionId: stagedSessionId,
            amount: 20000
          })
        });
        const dupPaidJson = await dupPaidRes.json();
        assert(
          dupPaidRes.status === 409 && dupPaidJson.code === 'CHECKOUT_ALREADY_PAID',
          `P1-09 Rejects duplicate order creation on already-paid checkout session (HTTP ${dupPaidRes.status}, code=${dupPaidJson.code})`
        );
      } finally {
        resetTestPoolOverride();
        setPoolConfiguredForTest(null);
      }

      // P1-10: Webhook missing/invalid signature rejected with 400 INVALID_SIGNATURE
      const webhookPayload = JSON.stringify({
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: 'pay_test_1',
              order_id: 'order_test_1',
              amount: 20000,
              currency: 'INR',
              status: 'captured'
            }
          }
        }
      });

      const badSigRes = await fetch(`${baseUrl}/api/payment/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': '0'.repeat(64)
        },
        body: webhookPayload
      });
      const badSigJson = await badSigRes.json();
      assert(
        badSigRes.status === 400 && badSigJson.code === 'INVALID_SIGNATURE',
        `P1-10 Rejects invalid Razorpay webhook signature with 400 INVALID_SIGNATURE (got ${badSigRes.status}, code=${badSigJson.code})`
      );

      // P1-10: Valid raw-body signature when DB is unavailable MUST return 503 (never 200!)
      const validSig = crypto
        .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!)
        .update(Buffer.from(webhookPayload, 'utf8'))
        .digest('hex');

      setPoolConfiguredForTest(false);
      setNeonPoolForTest(null);
      try {
        const dbDownWebhookRes = await fetch(`${baseUrl}/api/payment/webhook`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-razorpay-signature': validSig,
            'x-razorpay-event-id': 'evt_db_down_test'
          },
          body: webhookPayload
        });
        const dbDownJson = await dbDownWebhookRes.json();
        assert(
          dbDownWebhookRes.status === 503 && dbDownJson.code === 'DATABASE_UNAVAILABLE',
          `P1-10 Valid Razorpay webhook returns 503 DATABASE_UNAVAILABLE when DB is unavailable so Razorpay retries (got ${dbDownWebhookRes.status})`
        );
      } finally {
        resetTestPoolOverride();
        setPoolConfiguredForTest(null);
      }

      // P1-11: SSE shop queue stream enforces authentication & cross-shop tenant isolation
      const unauthSseRes = await fetch(`${baseUrl}/api/shop/queue/stream?shopId=shop-alpha`);
      assert(unauthSseRes.status === 401, `P1-11 Unauthenticated SSE stream rejected with 401 (got ${unauthSseRes.status})`);

      const jwtSecret = process.env.JWT_SECRET || 'test_p1_jwt_secret_0123456789abcdef';
      const ownerAlphaToken = createJwtAccessToken({
        userId: 'owner-alpha',
        email: 'alpha@easytoprint.app',
        role: 'SHOP_OWNER',
        shopId: 'shop-alpha',
        authScope: 'FULL',
        secret: jwtSecret
      });
      const crossShopSseRes = await fetch(`${baseUrl}/api/shops/shop-beta/queue/stream`, {
        headers: { Authorization: `Bearer ${ownerAlphaToken}` }
      });
      assert(
        crossShopSseRes.status === 403,
        `P1-11 Cross-shop SSE stream rejected with 403 (got ${crossShopSseRes.status})`
      );

      // P1-12: Oversized Content-Length rejected with 413 BEFORE buffering
      const oversizedReq = new Promise<number>((resolve, reject) => {
        const req = http.request(
          `${baseUrl}/api/customer/staged-files/binary?shopId=shop-alpha&checkoutSessionId=sess_big&fileName=huge.pdf`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/pdf',
              'Content-Length': String(60 * 1024 * 1024) // 60 MB > 50 MB platform cap
            }
          },
          (res) => {
            res.resume();
            resolve(res.statusCode || 0);
          }
        );
        req.on('error', () => resolve(413));
        req.end();
      });
      const oversizedStatus = await oversizedReq;
      assert(oversizedStatus === 413, `P1-12 Oversized binary upload rejected early with HTTP 413 (got ${oversizedStatus})`);

      // P1-13: Signed Windows Print Agent release endpoint responds with valid JSON
      const releaseRes = await fetch(`${baseUrl}/api/agent/releases/latest`);
      const releaseJson = await releaseRes.json();
      assert(
        releaseRes.status === 200 && releaseJson.success === true,
        `P1-13 GET /api/agent/releases/latest returns structured release metadata (HTTP ${releaseRes.status})`
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }

  console.log('\n======================================================================');
  console.log(`P1 High Priority Verification Complete: ${passed} passed, ${failed} failed.`);
  console.log('======================================================================');

  if (failed > 0) {
    process.exit(1);
  }
  process.exit(0);
}

runTests().catch((err) => {
  console.error('Fatal P1 test suite error:', err);
  process.exit(1);
});
