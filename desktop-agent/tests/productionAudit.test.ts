import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

// Isolate appData, temp spool, and logs completely before importing singletons
const TEST_SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'etp-agent-audit-'));
const TEST_APPDATA = path.join(TEST_SANDBOX, 'AppData');
const TEST_TMP = path.join(TEST_SANDBOX, 'Temp');
fs.mkdirSync(TEST_APPDATA, { recursive: true });
fs.mkdirSync(TEST_TMP, { recursive: true });

process.env.APPDATA = TEST_APPDATA;
process.env.TMPDIR = TEST_TMP;
process.env.TEMP = TEST_TMP;
process.env.TMP = TEST_TMP;
process.env.NODE_ENV = 'test';

const {
  OFFICIAL_AGENT_SERVER_URL,
  normalizeAgentServerUrl,
  buildAgentPortalUrl
} = await import('../src/shared/agentDomainConfig.js');
const { M2MCrypto, getAgentUserAgent } = await import('../src/main/security/M2MCrypto.js');
const {
  redactSensitiveText,
  redactLogDetails,
  logger
} = await import('../src/main/logger/AgentLogger.js');
const { ApiClient } = await import('../src/main/api/ApiClient.js');
const { LocalDataVault } = await import('../src/main/storage/LocalDataVault.js');
const { classifyWin32PrinterStatus } = await import('../src/main/printer/WindowsPrinterManager.js');
const { EscPosAdapter } = await import('../src/main/printer/adapters/EscPosAdapter.js');
const { PDFPrintEngine } = await import('../src/main/printer/engine/PDFPrintEngine.js');
const { classifySpoolerOutcome } = await import('../src/main/printer/engine/SpoolerMonitor.js');
const { CrashRecoveryManager } = await import('../src/main/recovery/CrashRecoveryManager.js');
const { getTempSpoolDir, getLogsDir } = await import('../src/main/storage/AppPaths.js');
const { localVault } = await import('../src/main/storage/LocalDataVault.js');
const { outboxManager } = await import('../src/main/storage/OutboxManager.js');
const { JobQueueManager } = await import('../src/main/queue/JobQueueManager.js');
const {
  createInitialQueueStoreState,
  applyRealtimeEvent,
  isNewerJobState
} = await import('../src/renderer/state/multiPrinterQueueStore.js');

after(() => {
  try {
    outboxManager.stopWorker();
  } catch {}
  try {
    fs.rmSync(TEST_SANDBOX, { recursive: true, force: true });
  } catch {}
});

test('agentDomainConfig normalizes production domains and rejects invalid schemes', () => {
  assert.equal(normalizeAgentServerUrl(''), OFFICIAL_AGENT_SERVER_URL);
  assert.equal(normalizeAgentServerUrl('https://easytoprint.app/api/'), 'https://api.easytoprint.app');
  assert.equal(normalizeAgentServerUrl('printflow.devpixel.space'), 'https://api.easytoprint.app');
  assert.equal(normalizeAgentServerUrl('easytoprint.devpixel.space'), 'https://api.easytoprint.app');
  assert.equal(normalizeAgentServerUrl('http://localhost:3001/api'), 'http://localhost:3001');
  assert.equal(normalizeAgentServerUrl('javascript:alert(1)'), OFFICIAL_AGENT_SERVER_URL);
  assert.equal(normalizeAgentServerUrl('file:///C:/Windows/System32'), OFFICIAL_AGENT_SERVER_URL);
  assert.equal(
    buildAgentPortalUrl('https://api.easytoprint.app', '/shop/subscription'),
    'https://easytoprint.app/shop/subscription'
  );
  assert.equal(normalizeAgentServerUrl('https://api.easytoprint.app/api'), 'https://api.easytoprint.app');
});

test('M2MCrypto enforces User-Agent, safe Windows filenames, printer names, and path confinement', () => {
  assert.equal(getAgentUserAgent(), 'EasyToPrint-Agent-Win64/v1.4.3');
  const headers = M2MCrypto.buildAuthHeaders({
    agentId: 'agent_1',
    authToken: 'agt_tok_secret123',
    shopId: 'shop_1'
  });
  assert.equal(headers['User-Agent'], 'EasyToPrint-Agent-Win64/v1.4.3');
  assert.equal(headers['x-agent-id'], 'agent_1');
  assert.equal(headers['x-agent-token'], 'agt_tok_secret123');
  assert.equal(headers['x-shop-id'], 'shop_1');

  assert.equal(M2MCrypto.sanitizeFilename('../../etc/passwd'), 'passwd');
  assert.equal(M2MCrypto.sanitizeFilename('CON.pdf'), 'file_CON.pdf');
  assert.equal(M2MCrypto.sanitizeFilename('NUL'), 'file_NUL');
  assert.equal(M2MCrypto.sanitizeFilename('LPT1.txt'), 'file_LPT1.txt');

  assert.equal(M2MCrypto.sanitizePrinterName('HP LaserJet; rm -rf /'), 'HP LaserJet rm -rf /');

  const safeBase = path.join(TEST_TMP, 'spool');
  assert.equal(
    M2MCrypto.assertPathWithinBase(safeBase, path.join(safeBase, 'job.pdf')),
    path.resolve(safeBase, 'job.pdf')
  );
  assert.throws(() => M2MCrypto.assertPathWithinBase(safeBase, path.join(safeBase, '..', 'escape.pdf')));
});

test('AgentLogger redacts credentials/signed URLs before storing and prunes logs older than 14 days', () => {
  const secretMsg =
    'Authorization Bearer eyJsecretToken x-agent-token: agt_tok_live12345 url=https://easytoprint-files.r2.cloudflarestorage.com/obj.pdf?X-Amz-Signature=deadbeef&X-Amz-Credential=abc';
  const redacted = redactSensitiveText(secretMsg);
  assert.equal(redacted.includes('eyJsecretToken'), false);
  assert.equal(redacted.includes('agt_tok_live12345'), false);
  assert.equal(redacted.includes('deadbeef'), false);

  const redactedDetails = redactLogDetails({
    signedUrl: 'https://easytoprint-files.r2.cloudflarestorage.com/shops/s/jobs/j/f.pdf?X-Amz-Signature=sig123',
    authToken: 'secret-value'
  });
  assert.equal(redactedDetails.authToken, '[REDACTED]');
  assert.equal(redactedDetails.signedUrl.includes('sig123'), false);

  const logsDir = getLogsDir();
  const staleDate = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const stalePath = path.join(logsDir, `agent-${staleDate}.log`);
  const freshDate = new Date().toISOString().split('T')[0];
  const freshPath = path.join(logsDir, `agent-${freshDate}.log`);

  fs.writeFileSync(stalePath, 'old entry\n', 'utf8');
  const twentyDaysAgo = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000);
  fs.utimesSync(stalePath, twentyDaysAgo, twentyDaysAgo);
  fs.writeFileSync(freshPath, 'fresh entry\n', 'utf8');
  logger.pruneOldLogs(14);

  assert.equal(fs.existsSync(stalePath), false);
  assert.equal(fs.existsSync(freshPath), true);
});

test('ApiClient validates signed storage domains, streams R2 PDF to verified file, refreshes on 403, and rejects HTML', async () => {
  const client = new ApiClient({
    serverUrl: 'https://api.easytoprint.app',
    shopId: 'shop_1',
    agentId: 'agent_1',
    authToken: 'agt_tok_test',
    deviceName: 'Test Counter',
    pollIntervalMs: 5000,
    autoStartOnBoot: false
  });

  assert.ok(client.isAllowedSignedStorageUrl('https://easytoprint.r2.cloudflarestorage.com/file.pdf?X-Amz-Signature=1'));
  assert.ok(client.isAllowedSignedStorageUrl('https://pub-123.r2.dev/file.pdf'));
  assert.ok(client.isAllowedSignedStorageUrl('https://proj.supabase.co/storage/v1/object/sign/bucket/file.pdf?token=x'));
  assert.equal(client.isAllowedSignedStorageUrl('http://easytoprint.r2.cloudflarestorage.com/file.pdf'), null);
  assert.equal(client.isAllowedSignedStorageUrl('https://user:pass@easytoprint.r2.cloudflarestorage.com/file.pdf'), null);
  assert.equal(client.isAllowedSignedStorageUrl('https://untrusted.example.com/file.pdf'), null);

  const validPdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
  const validSha = crypto.createHash('sha256').update(validPdf).digest('hex');

  const originalFetch = globalThis.fetch;
  try {
    // 1) Simulate 403 expired R2 signed URL -> refresh -> 200 valid streamed PDF
    let signedCalls = 0;
    let r2Calls = 0;
    globalThis.fetch = (async (input: string | URL) => {
      const u = String(input);
      if (u.includes('/api/agent/jobs/job-r2-ok/download-url')) {
        signedCalls++;
        return new Response(
          JSON.stringify({
            success: true,
            storageProvider: 'r2',
            sha256: validSha,
            sizeBytes: validPdf.length,
            signedUrl: `https://easytoprint.r2.cloudflarestorage.com/shops/shop_1/jobs/job-r2-ok/doc.pdf?X-Amz-Signature=sig${signedCalls}`
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.includes('easytoprint.r2.cloudflarestorage.com')) {
        r2Calls++;
        if (r2Calls === 1) {
          return new Response('AccessDenied / Expired', { status: 403 });
        }
        return new Response(validPdf, {
          status: 200,
          headers: { 'Content-Type': 'application/pdf', 'Content-Length': String(validPdf.length) }
        });
      }
      throw new Error(`Unexpected URL: ${u}`);
    }) as typeof fetch;

    const dlOk = await client.downloadDocument('job-r2-ok');
    assert.equal(dlOk.success, true);
    assert.ok(dlOk.filePath && fs.existsSync(dlOk.filePath));
    assert.equal(dlOk.filePath!.endsWith('.pdf'), true);
    assert.equal(signedCalls, 2);
    assert.equal(r2Calls, 2);
    const leftoverPart = fs.readdirSync(getTempSpoolDir()).filter((f) => f.endsWith('.part'));
    assert.equal(leftoverPart.length, 0);

    // 2) Reject HTML error masquerading as 200 OK
    globalThis.fetch = (async (input: string | URL) => {
      const u = String(input);
      if (u.includes('/download-url')) {
        return new Response(JSON.stringify({ success: false, code: 'DIRECT_SIGNED_URL_UNAVAILABLE' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      return new Response('<!DOCTYPE html><html><body>502 Bad Gateway</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'application/octet-stream' }
      });
    }) as typeof fetch;

    const dlHtml = await client.downloadDocument('job-html');
    assert.equal(dlHtml.success, false);
    assert.match(dlHtml.error || '', /HTML web page/i);
    assert.equal(fs.readdirSync(getTempSpoolDir()).filter((f) => f.endsWith('.part')).length, 0);

    // 3) 401 Heartbeat sets authInvalid=true cleanly
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: 'Token revoked' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' }
      })) as typeof fetch;

    const hb = await client.sendHeartbeat({ printers: [], status: 'ONLINE' });
    assert.equal(hb.success, false);
    assert.equal(hb.httpStatus, 401);
    assert.equal(hb.authInvalid, true);

    // 4) fetchPendingJobs retries transient 503 and returns parsed jobs
    let pollAttempts = 0;
    globalThis.fetch = (async () => {
      pollAttempts++;
      if (pollAttempts === 1) {
        return new Response('Service Unavailable', { status: 503 });
      }
      return new Response(JSON.stringify({ success: true, jobs: [{ id: 'j1', printStatus: 'QUEUED', files: [], createdAt: new Date().toISOString() }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }) as typeof fetch;

    const jobsRes = await client.fetchPendingJobs();
    assert.equal(jobsRes.success, true);
    assert.equal(jobsRes.jobs.length, 1);
    assert.equal(pollAttempts, 2);

    // 5) updateJobStatus clamps oversized errorMessage & printerName
    let capturedBody: any = null;
    globalThis.fetch = (async (_u: string | URL, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body || '{}'));
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    }) as typeof fetch;

    const statusRes = await client.updateJobStatus(
      'job_1',
      'FAILED',
      'E'.repeat(1500),
      'P'.repeat(300),
      true
    );
    assert.equal(statusRes.success, true);
    assert.equal(capturedBody.errorMessage.length, 1000);
    assert.equal(capturedBody.printerName.length, 200);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('WindowsPrinterManager classifies Win32_Printer WMI states accurately including UNKNOWN', () => {
  assert.deepEqual(classifyWin32PrinterStatus({ WorkOffline: false, PrinterStatus: 3, DetectedErrorState: 0 }), {
    status: 'READY',
    isOnline: true
  });
  assert.deepEqual(classifyWin32PrinterStatus({ WorkOffline: false, PrinterStatus: 0, DetectedErrorState: 0 }), {
    status: 'UNKNOWN',
    isOnline: true
  });
  assert.deepEqual(classifyWin32PrinterStatus({ WorkOffline: false, PrinterStatus: 2, DetectedErrorState: 0 }), {
    status: 'UNKNOWN',
    isOnline: true
  });
  assert.deepEqual(classifyWin32PrinterStatus({ WorkOffline: true, PrinterStatus: 3, DetectedErrorState: 0 }), {
    status: 'OFFLINE',
    isOnline: false
  });
  assert.deepEqual(classifyWin32PrinterStatus({ WorkOffline: false, PrinterStatus: 3, DetectedErrorState: 5 }), {
    status: 'ERROR',
    isOnline: false
  });
  assert.deepEqual(classifyWin32PrinterStatus({ WorkOffline: false, PrinterStatus: 4, DetectedErrorState: 0 }), {
    status: 'PRINTING',
    isOnline: true
  });
});

test('EscPosAdapter enforces thermal constraints and delegates print execution instead of faking success', async () => {
  const esc = new EscPosAdapter();
  assert.equal(
    esc.validateJob('POS-80', { id: 'f1', fileName: 'a.pdf', mimeType: 'application/pdf', copies: 1, colorMode: 'COLOR', duplex: false }).isValid,
    false
  );
  assert.equal(
    esc.validateJob('POS-80', { id: 'f1', fileName: 'a.pdf', mimeType: 'application/pdf', copies: 1, colorMode: 'BW', duplex: true }).isValid,
    false
  );
  assert.equal(
    esc.validateJob('POS-80', { id: 'f1', fileName: 'a.pdf', mimeType: 'application/pdf', copies: 1, colorMode: 'BW', duplex: false }).isValid,
    true
  );

  // Non-existent temp file passed to delegated raster spooler must fail honestly rather than returning stub success
  const printRes = await esc.print({
    printerName: 'POS-80',
    tempFilePath: path.join(TEST_TMP, 'nonexistent.pdf'),
    fileItem: { id: 'f1', fileName: 'receipt.pdf', mimeType: 'application/pdf', copies: 1, colorMode: 'BW', duplex: false }
  });
  assert.equal(printRes.success, false);
  assert.equal(printRes.submitted, false);
  assert.equal(printRes.adapterName, 'EscPosAdapter');
});

test('PDFPrintEngine.parsePageRange and SpoolerMonitor.classifySpoolerOutcome work deterministically', () => {
  const pdfEngine = PDFPrintEngine.getInstance();
  assert.deepEqual(pdfEngine.parsePageRange('1-2, 4, 4, 99', 5), [1, 2, 4]);
  assert.deepEqual(pdfEngine.parsePageRange('ALL', 3), [1, 2, 3]);

  const fastUsb = classifySpoolerOutcome({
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
  assert.equal(fastUsb.completed, false);
  assert.equal(fastUsb.outcome, 'NEEDS_CONFIRMATION');

  const confirmed = classifySpoolerOutcome({
    submitted: true,
    observedSpoolerJob: true,
    observedPrintingState: true,
    maxPagesPrintedObserved: 4,
    stillInQueueAtTimeout: false
  });
  assert.equal(confirmed.completed, true);
  assert.equal(confirmed.outcome, 'COMPLETED');

  const paperOut = classifySpoolerOutcome({
    submitted: true,
    observedSpoolerJob: true,
    observedPrintingState: false,
    maxPagesPrintedObserved: 0,
    stillInQueueAtTimeout: false,
    printerHardware: {
      found: true,
      isOffline: false,
      printerStatus: 5,
      detectedErrorState: 5,
      errorReason: 'Paper Out'
    }
  });
  assert.equal(paperOut.completed, false);
  assert.equal(paperOut.outcome, 'FAILED');
});

test('CrashRecoveryManager purges leftover .part files immediately while preserving fresh PDFs', () => {
  const spoolDir = getTempSpoolDir();
  const partFile = path.join(spoolDir, 'abandoned_download.part');
  const freshPdf = path.join(spoolDir, 'active_job.pdf');
  fs.writeFileSync(partFile, 'partial', 'utf8');
  fs.writeFileSync(freshPdf, '%PDF-1.4\n', 'utf8');

  const cleanup = CrashRecoveryManager.cleanStaleSpoolFiles(Date.now());
  assert.ok(cleanup.removedPartFiles >= 1);
  assert.equal(fs.existsSync(partFile), false);
  assert.equal(fs.existsSync(freshPdf), true);
  fs.unlinkSync(freshPdf);
});

test('JobQueueManager prevents duplicate enqueue of submitted/completed jobs and propagates UNKNOWN printer status', () => {
  const mockPrinterManager = {
    getCachedPrinters: () => [
      {
        name: 'HP LaserJet P1007',
        displayName: 'HP LaserJet P1007',
        isDefault: true,
        isOnline: true,
        status: 'UNKNOWN',
        driverName: 'HP LaserJet P1007',
        portName: 'USB001',
        capabilities: { paperSizes: ['A4'], supportsColor: false, supportsDuplex: false }
      }
    ]
  } as any;

  const mockClient = new ApiClient({
    serverUrl: 'https://api.easytoprint.app',
    shopId: 'shop_1',
    agentId: 'agent_1',
    authToken: 'agt_tok_test',
    deviceName: 'Counter 1',
    pollIntervalMs: 5000,
    autoStartOnBoot: false
  });

  const qm = new JobQueueManager(mockClient, mockPrinterManager);
  const completedJob = {
    id: 'job_protected_1',
    customerName: 'Test Customer',
    files: [],
    printStatus: 'COMPLETED' as const,
    printerName: 'HP LaserJet P1007',
    spoolSubmittedAt: new Date().toISOString(),
    createdAt: new Date().toISOString()
  };
  localVault.saveJob(completedJob);

  // Attempting to re-enqueue an already COMPLETED job as QUEUED must be ignored safely
  qm.enqueueJob({ ...completedJob, printStatus: 'QUEUED' });
  assert.equal(localVault.getJob('job_protected_1')?.printStatus, 'COMPLETED');

  const queues = qm.getPrinterQueues();
  assert.equal(queues.length, 1);
  assert.equal(queues[0].status, 'UNKNOWN');
});

test('JobQueueManager clears stale QUEUED job on HTTP 409 claim conflict and never re-spools submitted jobs', async () => {
  let spoolCalls = 0;
  let claimCalls = 0;
  const mockPrinterManager = {
    getCachedPrinters: () => [
      {
        name: 'HP LaserJet P1007',
        displayName: 'HP LaserJet P1007',
        isDefault: true,
        isOnline: true,
        status: 'READY',
        driverName: 'HP LaserJet P1007',
        portName: 'USB001',
        capabilities: { paperSizes: ['A4'], supportsColor: false, supportsDuplex: false }
      }
    ],
    spoolJob: async () => {
      spoolCalls++;
      return { success: true, submitted: true, pagesPrinted: 1, spoolerJobId: 101 };
    }
  } as any;

  const mockClient = {
    claimJob: async () => {
      claimCalls++;
      return { success: false, httpStatus: 409, error: 'Already claimed by another agent' };
    },
    updateJobStatus: async () => ({ success: true })
  } as any;

  const qm = new JobQueueManager(mockClient, mockPrinterManager);
  const staleQueuedJob = {
    id: 'job_claim_409',
    customerName: 'Claim Race Customer',
    files: [{ id: 'f1', fileName: 'doc.pdf', mimeType: 'application/pdf', copies: 1, pageCount: 1, colorMode: 'BW' as const, duplex: false }],
    printStatus: 'QUEUED' as const,
    printerName: 'HP LaserJet P1007',
    createdAt: new Date().toISOString()
  };

  await (qm as any).executeJobProcessing(staleQueuedJob, 'HP LaserJet P1007');
  assert.equal(claimCalls, 1);
  assert.equal(spoolCalls, 0);
  assert.equal(localVault.getJob('job_claim_409')?.printStatus, 'CANCELLED');

  // Pre-spooled job must short-circuit before calling claimJob or spoolJob
  claimCalls = 0;
  spoolCalls = 0;
  const alreadySpooled = {
    ...staleQueuedJob,
    id: 'job_already_spooled',
    printStatus: 'QUEUED' as const,
    spoolSubmittedAt: new Date().toISOString()
  };
  localVault.saveJob(alreadySpooled);
  await (qm as any).executeJobProcessing({ ...alreadySpooled }, 'HP LaserJet P1007');
  assert.equal(claimCalls, 0);
  assert.equal(spoolCalls, 0);
});

test('OutboxManager preserves critical 400/404/409 events in unresolved reconciliation ledger, drops superseded 409 progress, and keeps 503 retries', async () => {
  const mockClient = {
    updateJobStatus: async (jobId: string) => {
      if (jobId === 'outbox_crit_409') {
        return { success: false, httpStatus: 409, error: 'Already completed on server' };
      }
      if (jobId === 'outbox_crit_404') {
        return { success: false, httpStatus: 404, error: 'Job missing on backend' };
      }
      if (jobId === 'outbox_inter_409') {
        return { success: false, httpStatus: 409, error: 'State already advanced' };
      }
      return { success: false, httpStatus: 503, error: 'Gateway busy' };
    }
  } as any;

  outboxManager.setNetworkAvailable(false);
  outboxManager.setApiClient(mockClient);

  const crit409 = outboxManager.enqueue({
    jobId: 'outbox_crit_409',
    eventType: 'status_sync',
    status: 'COMPLETED',
    printerName: 'HP LaserJet'
  });
  const crit404 = outboxManager.enqueue({
    jobId: 'outbox_crit_404',
    eventType: 'spooler_submission_accepted',
    status: 'AWAITING_RECONCILIATION',
    printerName: 'HP LaserJet'
  });
  outboxManager.enqueue({
    jobId: 'outbox_inter_409',
    eventType: 'document_download_started',
    status: 'DOWNLOADING'
  });
  outboxManager.enqueue({
    jobId: 'outbox_temp_503',
    eventType: 'status_sync',
    status: 'COMPLETED'
  });

  outboxManager.setNetworkAvailable(true);
  await outboxManager.flush();

  // Critical terminal/reconciliation statuses are never silently lost on 409/404
  assert.equal(outboxManager.hasPendingJobSync('outbox_crit_409'), false);
  assert.equal(outboxManager.hasUnresolvedJobSync('outbox_crit_409'), true);
  assert.equal(outboxManager.hasUnresolvedJobSync('outbox_crit_404'), true);

  // Superseded intermediate progress update (DOWNLOADING + 409) is safely discarded
  assert.equal(outboxManager.hasPendingJobSync('outbox_inter_409'), false);
  assert.equal(outboxManager.hasUnresolvedJobSync('outbox_inter_409'), false);

  // Transient 503 remains in active retry queue
  assert.equal(outboxManager.hasPendingJobSync('outbox_temp_503'), true);

  // Operator resolution clears ledger entry cleanly
  assert.equal(outboxManager.clearUnresolvedItem(crit409.id), true);
  assert.equal(outboxManager.clearUnresolvedItem(crit404.id), true);
  assert.equal(outboxManager.hasUnresolvedJobSync('outbox_crit_409'), false);
});

test('OutboxManager enforces strict per-job FIFO so COMPLETED never leapfrogs backed-off DOWNLOADING', async () => {
  const dispatchedStatuses: string[] = [];
  const mockClient = {
    updateJobStatus: async (jobId: string, status: string) => {
      dispatchedStatuses.push(`${jobId}:${status}`);
      if (jobId === 'fifo_job_1' && status === 'DOWNLOADING') {
        return { success: false, httpStatus: 503, error: 'Temporary timeout' };
      }
      return { success: true };
    }
  } as any;

  outboxManager.setNetworkAvailable(false);
  outboxManager.setApiClient(mockClient);

  outboxManager.enqueue({
    jobId: 'fifo_job_1',
    eventType: 'document_download_started',
    status: 'DOWNLOADING'
  });
  outboxManager.enqueue({
    jobId: 'fifo_job_1',
    eventType: 'spooler_job_completed',
    status: 'COMPLETED'
  });
  outboxManager.enqueue({
    jobId: 'fifo_job_2',
    eventType: 'spooler_job_completed',
    status: 'COMPLETED'
  });

  outboxManager.setNetworkAvailable(true);
  await outboxManager.flush();

  assert.equal(dispatchedStatuses.includes('fifo_job_1:DOWNLOADING'), true);
  assert.equal(dispatchedStatuses.includes('fifo_job_1:COMPLETED'), false);
  assert.equal(dispatchedStatuses.includes('fifo_job_2:COMPLETED'), true);
  assert.equal(outboxManager.hasPendingJobSync('fifo_job_1'), true);
});

test('PrinterCapabilityDetector disables simulated capabilities when NODE_ENV=production', async () => {
  const { printerCapabilityDetector } = await import('../src/main/printer/engine/PrinterCapabilityDetector.js');
  const prevNodeEnv = process.env.NODE_ENV;
  const prevAllowSim = process.env.EASYTOPRINT_ALLOW_SIMULATED_PRINTERS;

  try {
    process.env.NODE_ENV = 'production';
    process.env.EASYTOPRINT_ALLOW_SIMULATED_PRINTERS = 'true';

    // Run on non-win32 CI/sandbox verifies conservative non-simulated capabilities only
    if (process.platform !== 'win32') {
      const caps = await printerCapabilityDetector.detectCapabilities(
        'HP LaserJet Pro MFP',
        'HP Universal Printing PCL 6',
        'USB001'
      );
      assert.equal(caps.detectionSource, 'CONSERVATIVE_FALLBACK');
    }
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
    if (prevAllowSim === undefined) {
      delete process.env.EASYTOPRINT_ALLOW_SIMULATED_PRINTERS;
    } else {
      process.env.EASYTOPRINT_ALLOW_SIMULATED_PRINTERS = prevAllowSim;
    }
  }
});

test('LocalDataVault preserves Local State, credentials, printer configs, and unresolved events across legacy folder migration', async () => {
  const { LocalDataVault } = await import('../src/main/storage/LocalDataVault.js');
  const migrationRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'etp-mig-'));
  const legacyDir = path.join(migrationRoot, 'EasyToPrint Agent');
  const targetDir = path.join(migrationRoot, 'EasyToPrint');
  fs.mkdirSync(legacyDir, { recursive: true });
  fs.mkdirSync(targetDir, { recursive: true });

  fs.writeFileSync(path.join(legacyDir, 'Local State'), JSON.stringify({ os_crypt: { encrypted_key: 'DPAPI_MOCK' } }));
  fs.writeFileSync(path.join(legacyDir, 'config.json'), JSON.stringify({ shopId: 'shop_mig', agentId: 'agent_mig', selectedPrinterName: 'Canon G3010' }));
  fs.writeFileSync(path.join(legacyDir, 'printer_configs.json'), JSON.stringify({ 'Canon G3010': { printerName: 'Canon G3010' } }));
  fs.writeFileSync(path.join(legacyDir, 'status_outbox_unresolved.json'), JSON.stringify([{ id: 'u1', jobId: 'j1', status: 'COMPLETED' }]));

  const prevAppData = process.env.APPDATA;
  try {
    process.env.APPDATA = migrationRoot;
    // Construct fresh isolated instance via prototype/private constructor escape to verify migration logic
    const vault = new (LocalDataVault as any)();
    assert.ok(vault);
    assert.equal(fs.existsSync(path.join(targetDir, 'Local State')), true);
    assert.equal(fs.existsSync(path.join(targetDir, 'config.json')), true);
    assert.equal(fs.existsSync(path.join(targetDir, 'printer_configs.json')), true);
    assert.equal(fs.existsSync(path.join(targetDir, 'status_outbox_unresolved.json')), true);
  } finally {
    process.env.APPDATA = prevAppData;
    fs.rmSync(migrationRoot, { recursive: true, force: true });
  }
});

test('multiPrinterQueueStore preserves UNKNOWN status and blocks stale out-of-order job events', () => {
  let state = createInitialQueueStoreState();
  state = applyRealtimeEvent(state, {
    type: 'printer_connected',
    printer: {
      name: 'Canon LBP2900',
      displayName: 'Canon LBP2900',
      isDefault: true,
      isOnline: true,
      status: 'UNKNOWN',
      capabilities: { paperSizes: ['A4'], supportsColor: false, supportsDuplex: false }
    }
  });
  assert.equal(state.printersById['Canon LBP2900'].status, 'UNKNOWN');

  const newerJob = {
    id: 'rt_job_1',
    files: [],
    printStatus: 'COMPLETED' as const,
    printerName: 'Canon LBP2900',
    createdAt: '2026-12-16T10:00:00.000Z',
    updatedAt: '2026-12-16T10:05:00.000Z'
  };
  const olderStaleJob = {
    ...newerJob,
    printStatus: 'PRINTING' as const,
    updatedAt: '2026-12-16T10:02:00.000Z'
  };

  assert.equal(isNewerJobState(newerJob, olderStaleJob), false);
});

test('ConnectivityService distinguishes internet failure from backend unavailability and upgrades legacy server URLs', async () => {
  const { ConnectivityService } = await import('../src/main/network/ConnectivityService.js');

  let backendHealthy = false;
  const service = new ConnectivityService({
    getBackendBaseUrl: () => 'https://easytoprint.devpixel.space',
    onlineMonitorIntervalMs: 60_000,
    offlineRetryIntervalMs: 60_000,
    internetProbe: async () => ({ ok: true, statusCode: 204 }),
    backendProbe: async (healthUrl) => {
      assert.equal(healthUrl, 'https://api.easytoprint.app/api/health');
      return backendHealthy
        ? { ok: true, statusCode: 200 }
        : { ok: false, errorCode: 'BACKEND_UNREACHABLE', errorMessage: 'Server returned status 502.' };
    }
  });

  const unavailableSnap = await service.startStartupSequence();
  assert.equal(unavailableSnap.phase, 'OFFLINE_BLOCKING_SCREEN');
  assert.equal(unavailableSnap.internetVerified, true);
  assert.equal(unavailableSnap.backendVerified, false);
  assert.equal(unavailableSnap.errorCode, 'BACKEND_UNREACHABLE');
  assert.equal(unavailableSnap.statusMessage, 'EasyToPrint server unavailable');

  backendHealthy = true;
  const recoveredSnap = await service.verifyConnectivity('network_event');
  service.stop();

  assert.equal(recoveredSnap.phase, 'DASHBOARD');
  assert.equal(recoveredSnap.isOnline, true);
  assert.equal(recoveredSnap.internetVerified, true);
  assert.equal(recoveredSnap.backendVerified, true);
});

test('LocalDataVault.clearCredentials clears auth session while preserving device identity, printers, and theme', () => {
  const vault = LocalDataVault.getInstance();
  const prev = vault.getConfig();
  try {
    vault.saveConfig({
      shopId: 'shop_logout_test',
      agentId: 'agent_persistent_123',
      deviceName: 'COUNTER-PC-PERSIST',
      authToken: 'agt_tok_secret_logout_test',
      selectedPrinterName: 'HP LaserJet P1007',
      registeredPrinterNames: ['HP LaserJet P1007'],
      themePreference: 'dark'
    });
    assert.equal(vault.getPublicConfig().hasStoredCredentials, true);

    vault.clearCredentials();
    const afterClear = vault.getConfig();
    const afterPublic = vault.getPublicConfig();

    assert.equal(afterClear.authToken, '');
    assert.equal(afterClear.shopId, '');
    assert.equal(afterPublic.hasStoredCredentials, false);
    assert.equal(afterClear.agentId, 'agent_persistent_123');
    assert.equal(afterClear.deviceName, 'COUNTER-PC-PERSIST');
    assert.equal(afterClear.selectedPrinterName, 'HP LaserJet P1007');
    assert.deepEqual(afterClear.registeredPrinterNames, ['HP LaserJet P1007']);
    assert.equal(afterClear.themePreference, 'dark');
  } finally {
    vault.saveConfig(prev);
  }
});
