import assert from 'node:assert/strict';
import {
  COMPLETION_BADGE_MS,
  NEW_JOB_HIGHLIGHT_MS,
  applyRealtimeEvent,
  createInitialQueueStoreState,
  expireVisualHighlights,
  reconcileQueueSnapshot
} from '../../desktop-agent/src/renderer/state/multiPrinterQueueStore';
import type {
  DiscoveredPrinter,
  PrintJobItem,
  PrinterQueueState
} from '../../desktop-agent/src/renderer/types/agent';

function makePrinter(
  name: string,
  isOnline = true,
  status: DiscoveredPrinter['status'] = 'READY'
): DiscoveredPrinter {
  return {
    name,
    displayName: name,
    isDefault: false,
    status: isOnline ? status : 'OFFLINE',
    isOnline,
    portName: `USB-${name.slice(0, 4)}`,
    capabilities: {
      paperSizes: ['A4'],
      supportsColor: false,
      supportsDuplex: false
    }
  };
}

function makeJob(
  id: string,
  printerName: string,
  printStatus: PrintJobItem['printStatus'],
  createdOffsetMs: number,
  updatedOffsetMs = createdOffsetMs,
  overrides: Partial<PrintJobItem> = {}
): PrintJobItem {
  const base = Date.parse('2026-04-01T10:00:00.000Z');
  return {
    id,
    orderCode: `ORD-${id}`,
    shopId: 'shop-1',
    customerName: 'Customer',
    files: [
      {
        id: `file-${id}`,
        fileName: `${id}.pdf`,
        pageCount: 2,
        copies: 1,
        colorMode: 'BW',
        paperSize: 'A4',
        duplex: false
      }
    ],
    totalAmount: 4,
    paymentStatus: 'SUCCESS',
    printStatus,
    printerName,
    createdAt: new Date(base + createdOffsetMs).toISOString(),
    updatedAt: new Date(base + updatedOffsetMs).toISOString(),
    ...overrides
  };
}

function makeQueueSnapshot(
  printer: DiscoveredPrinter,
  currentJob: PrintJobItem | undefined,
  waiting: PrintJobItem[],
  snapshotVersion = 1,
  overrides: Partial<PrinterQueueState> = {}
): PrinterQueueState {
  return {
    printerName: printer.name,
    displayName: printer.displayName,
    isOnline: printer.isOnline,
    status: !printer.isOnline ? 'OFFLINE' : currentJob ? 'PRINTING' : 'READY',
    isQueuePaused: false,
    physicalDeviceId: printer.portName || printer.name,
    capabilities: printer.capabilities,
    currentJob: printer.isOnline ? currentJob : undefined,
    waitingQueue: waiting.map((job, idx) => ({ queuePosition: idx + 1, job })),
    completedCount: 0,
    failedCount: 0,
    completedJobs: [],
    failedJobs: [],
    snapshotVersion,
    updatedAt: new Date().toISOString(),
    ...overrides
  };
}

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    throw err;
  }
}

// 1. One printer with multiple queued files
test('1. One printer with multiple queued files preserves FIFO order', () => {
  const p1 = makePrinter('HP LaserJet M404dn');
  const j1 = makeJob('J1', p1.name, 'QUEUED', 1000);
  const j2 = makeJob('J2', p1.name, 'QUEUED', 2000);
  const j3 = makeJob('J3', p1.name, 'QUEUED', 3000);

  const state = reconcileQueueSnapshot(
    createInitialQueueStoreState(),
    [makeQueueSnapshot(p1, undefined, [j3, j1, j2], 1)],
    [p1]
  );

  assert.deepEqual(state.printerOrder, [p1.name]);
  const vm = state.printersById[p1.name];
  assert.deepEqual(
    vm.waitingJobs.map((w) => [w.queuePosition, w.job.id]),
    [
      [1, 'J1'],
      [2, 'J2'],
      [3, 'J3']
    ]
  );
});

// 2. Multiple printers with independent queues + structural sharing
test('2. Multiple printers maintain independent queues without cross-re-renders', () => {
  const p1 = makePrinter('HP LaserJet M404dn');
  const p2 = makePrinter('Canon PIXMA G3010');
  const j1 = makeJob('J1', p1.name, 'QUEUED', 1000);
  const j2 = makeJob('J2', p2.name, 'QUEUED', 1500);

  const s1 = reconcileQueueSnapshot(
    createInitialQueueStoreState(),
    [makeQueueSnapshot(p1, undefined, [j1], 1), makeQueueSnapshot(p2, undefined, [j2], 1)],
    [p1, p2]
  );
  const p2RefBefore = s1.printersById[p2.name];

  const j3 = makeJob('J3', p1.name, 'QUEUED', 2500);
  const s2 = applyRealtimeEvent(s1, { type: 'job_received', job: j3 }, 5000);

  assert.deepEqual(
    s2.printersById[p1.name].waitingJobs.map((w) => w.job.id),
    ['J1', 'J3']
  );
  assert.deepEqual(
    s2.printersById[p2.name].waitingJobs.map((w) => w.job.id),
    ['J2']
  );
  // Untouched printer container preserves exact object reference for React.memo
  assert.strictEqual(s2.printersById[p2.name], p2RefBefore);
});

// 3. New file inserted at bottom
test('3. New incoming file inserts at bottom and receives arrival highlight', () => {
  const p1 = makePrinter('HP LaserJet M404dn');
  const j1 = makeJob('J1', p1.name, 'QUEUED', 1000);
  const j2 = makeJob('J2', p1.name, 'QUEUED', 2000);

  const hydrated = reconcileQueueSnapshot(
    createInitialQueueStoreState(),
    [makeQueueSnapshot(p1, undefined, [j1, j2], 1)],
    [p1],
    [],
    10_000
  );
  assert.equal(hydrated.newlyArrivedJobIds['J1'], undefined);

  const jNew = makeJob('J3', p1.name, 'QUEUED', 3000);
  const afterArrival = applyRealtimeEvent(hydrated, { type: 'job_received', job: jNew }, 12_000);

  const ids = afterArrival.printersById[p1.name].waitingJobs.map((w) => w.job.id);
  assert.deepEqual(ids, ['J1', 'J2', 'J3']);
  assert.equal(afterArrival.newlyArrivedJobIds['J3'], 12_000);

  // Highlight expires cleanly after NEW_JOB_HIGHLIGHT_MS
  const afterExpire = expireVisualHighlights(afterArrival, 12_000 + NEW_JOB_HIGHLIGHT_MS + 10);
  assert.equal(afterExpire.newlyArrivedJobIds['J3'], undefined);
});

// 4 & 5. Active file entering printer + upward movement after earlier job completes
test('4 & 5. Active job enters printer, completes, and next file moves upward automatically', () => {
  const p1 = makePrinter('HP LaserJet M404dn');
  const j1 = makeJob('J1', p1.name, 'QUEUED', 1000);
  const j2 = makeJob('J2', p1.name, 'QUEUED', 2000);
  const j3 = makeJob('J3', p1.name, 'QUEUED', 3000);

  let s = reconcileQueueSnapshot(
    createInitialQueueStoreState(),
    [makeQueueSnapshot(p1, undefined, [j1, j2, j3], 1)],
    [p1],
    [],
    10_000
  );

  // J1 enters printer
  s = applyRealtimeEvent(
    s,
    { type: 'job_started', job: makeJob('J1', p1.name, 'PRINTING', 1000, 4000, { spoolerJobId: 42 }) },
    11_000
  );
  assert.equal(s.printersById[p1.name].activeJob?.id, 'J1');
  assert.equal(s.printersById[p1.name].status, 'PRINTING');
  assert.deepEqual(
    s.printersById[p1.name].waitingJobs.map((w) => [w.queuePosition, w.job.id]),
    [
      [1, 'J2'],
      [2, 'J3']
    ]
  );

  // J1 completes
  s = applyRealtimeEvent(
    s,
    { type: 'job_completed', job: makeJob('J1', p1.name, 'COMPLETED', 1000, 5000) },
    12_000
  );
  assert.equal(s.printersById[p1.name].activeJob, undefined);
  assert.equal(s.printersById[p1.name].completedCount, 1);
  assert.equal(s.printersById[p1.name].recentlyCompletedJob?.job.id, 'J1');

  // J2 enters printer and J3 shifts to position #1 (NEXT)
  s = applyRealtimeEvent(
    s,
    { type: 'job_started', job: makeJob('J2', p1.name, 'PRINTING', 2000, 6000) },
    12_500
  );
  assert.equal(s.printersById[p1.name].activeJob?.id, 'J2');
  assert.deepEqual(
    s.printersById[p1.name].waitingJobs.map((w) => [w.queuePosition, w.job.id]),
    [[1, 'J3']]
  );

  // Completion badge clears cleanly after COMPLETION_BADGE_MS
  const cleaned = expireVisualHighlights(s, 12_000 + COMPLETION_BADGE_MS + 10);
  assert.equal(cleaned.printersById[p1.name].recentlyCompletedJob, undefined);
});

// 6. Multiple printers printing concurrently
test('6. Multiple printers print concurrently without interference', () => {
  const p1 = makePrinter('HP LaserJet M404dn');
  const p2 = makePrinter('Canon PIXMA G3010');
  const p3 = makePrinter('Epson EcoTank L3250');

  const s = reconcileQueueSnapshot(
    createInitialQueueStoreState(),
    [
      makeQueueSnapshot(p1, makeJob('A1', p1.name, 'PRINTING', 1000), [makeJob('A2', p1.name, 'QUEUED', 2000)], 1),
      makeQueueSnapshot(p2, makeJob('B1', p2.name, 'PRINTING', 1000), [], 1),
      makeQueueSnapshot(p3, undefined, [], 1)
    ],
    [p1, p2, p3]
  );

  assert.equal(s.printersById[p1.name].status, 'PRINTING');
  assert.equal(s.printersById[p2.name].status, 'PRINTING');
  assert.equal(s.printersById[p3.name].status, 'READY');
  assert.equal(s.printersById[p1.name].activeJob?.id, 'A1');
  assert.equal(s.printersById[p2.name].activeJob?.id, 'B1');
  assert.equal(s.printersById[p3.name].activeJob, undefined);
});

// 7 & 8. Printer disconnected during printing, then reconnects with pending jobs
test('7 & 8. Disconnected printer stops active visual, preserves pending queue, and resumes on reconnect', () => {
  const p1 = makePrinter('HP LaserJet M404dn');
  const j1 = makeJob('J1', p1.name, 'PRINTING', 1000);
  const j2 = makeJob('J2', p1.name, 'QUEUED', 2000);

  let s = reconcileQueueSnapshot(
    createInitialQueueStoreState(),
    [makeQueueSnapshot(p1, j1, [j2], 1)],
    [p1]
  );

  // Printer disconnects mid-print
  s = applyRealtimeEvent(s, { type: 'printer_disconnected', printerName: p1.name }, 20_000);
  assert.equal(s.printersById[p1.name].isOnline, false);
  assert.equal(s.printersById[p1.name].status, 'OFFLINE');
  assert.equal(s.printersById[p1.name].activeJob, undefined);
  assert.deepEqual(
    s.printersById[p1.name].waitingJobs.map((w) => w.job.id),
    ['J2']
  );

  // Printer reconnects
  s = applyRealtimeEvent(s, { type: 'printer_connected', printer: makePrinter(p1.name, true, 'READY') }, 25_000);
  assert.equal(s.printersById[p1.name].isOnline, true);
  assert.equal(s.printersById[p1.name].status, 'READY');
  assert.deepEqual(
    s.printersById[p1.name].waitingJobs.map((w) => w.job.id),
    ['J2']
  );

  // Pending job J2 resumes printing
  s = applyRealtimeEvent(
    s,
    { type: 'job_started', job: makeJob('J2', p1.name, 'PRINTING', 2000, 26_000) },
    26_000
  );
  assert.equal(s.printersById[p1.name].status, 'PRINTING');
  assert.equal(s.printersById[p1.name].activeJob?.id, 'J2');
});

// 9. Job failure and safe retry
test('9. Failed job moves to failedJobs and safe retry re-enqueues it cleanly', () => {
  const p1 = makePrinter('HP LaserJet M404dn');
  const j1 = makeJob('J1', p1.name, 'PRINTING', 1000, 1500);

  let s = reconcileQueueSnapshot(
    createInitialQueueStoreState(),
    [makeQueueSnapshot(p1, j1, [], 1)],
    [p1]
  );

  s = applyRealtimeEvent(
    s,
    {
      type: 'job_failed',
      job: makeJob('J1', p1.name, 'FAILED', 1000, 2500, {
        retrySafe: true,
        errorMessage: 'Out of paper'
      })
    },
    30_000
  );
  assert.equal(s.printersById[p1.name].activeJob, undefined);
  assert.equal(s.printersById[p1.name].failedCount, 1);
  assert.equal(s.printersById[p1.name].failedJobs[0]?.id, 'J1');

  // Operator triggers safe retry (retryCount increments, status -> QUEUED)
  s = applyRealtimeEvent(
    s,
    {
      type: 'job_queued',
      job: makeJob('J1', p1.name, 'QUEUED', 1000, 3500, {
        retryCount: 1,
        retrySafe: false,
        errorMessage: undefined
      })
    },
    31_000
  );
  assert.equal(s.printersById[p1.name].failedJobs.length, 0);
  assert.equal(s.printersById[p1.name].waitingJobs.length, 1);
  assert.equal(s.printersById[p1.name].waitingJobs[0].job.id, 'J1');
});

// 10. Agent restart while jobs are queued
test('10. Agent restart restores persisted active & waiting jobs cleanly without false arrival flashes', () => {
  const p1 = makePrinter('HP LaserJet M404dn');
  const active = makeJob('J1', p1.name, 'PRINTING', 1000);
  const w1 = makeJob('J2', p1.name, 'QUEUED', 2000);
  const w2 = makeJob('J3', p1.name, 'QUEUED', 3000);

  const freshRestartState = reconcileQueueSnapshot(
    createInitialQueueStoreState(),
    [makeQueueSnapshot(p1, active, [w1, w2], 12)],
    [p1],
    [active, w1, w2],
    40_000
  );

  assert.equal(freshRestartState.hasHydrated, true);
  assert.equal(freshRestartState.printersById[p1.name].activeJob?.id, 'J1');
  assert.deepEqual(
    freshRestartState.printersById[p1.name].waitingJobs.map((w) => w.job.id),
    ['J2', 'J3']
  );
  assert.deepEqual(Object.keys(freshRestartState.newlyArrivedJobIds), []);
});

// 11. Long queue (50+ files)
test('11. Long queue with 60 files reconciles cleanly in exact FIFO order', () => {
  const p1 = makePrinter('HP LaserJet M404dn');
  const sixtyJobs = Array.from({ length: 60 }, (_, idx) =>
    makeJob(`LONG-${String(idx + 1).padStart(3, '0')}`, p1.name, 'QUEUED', idx * 1000)
  );

  const state = reconcileQueueSnapshot(
    createInitialQueueStoreState(),
    [makeQueueSnapshot(p1, undefined, sixtyJobs, 1)],
    [p1]
  );

  const waiting = state.printersById[p1.name].waitingJobs;
  assert.equal(waiting.length, 60);
  assert.equal(waiting[0].queuePosition, 1);
  assert.equal(waiting[0].job.id, 'LONG-001');
  assert.equal(waiting[59].queuePosition, 60);
  assert.equal(waiting[59].job.id, 'LONG-060');
});

// 12. Duplicate or out-of-order events
test('12. Duplicate events, stale status regressions, and stale snapshots are ignored', () => {
  const p1 = makePrinter('HP LaserJet M404dn');
  const printingJob = makeJob('J1', p1.name, 'PRINTING', 1000, 5000);

  let s = reconcileQueueSnapshot(
    createInitialQueueStoreState(),
    [makeQueueSnapshot(p1, printingJob, [], 5)],
    [p1]
  );

  // Duplicate event returns exact same state
  const afterDup = applyRealtimeEvent(s, { type: 'job_started', job: printingJob });
  assert.strictEqual(afterDup, s);

  // Out-of-order older QUEUED event cannot regress PRINTING back to QUEUED
  const staleQueued = makeJob('J1', p1.name, 'QUEUED', 1000, 2000);
  const afterStaleEvent = applyRealtimeEvent(s, { type: 'job_queued', job: staleQueued });
  assert.strictEqual(afterStaleEvent, s);
  assert.equal(afterStaleEvent.printersById[p1.name].activeJob?.printStatus, 'PRINTING');

  // Out-of-order snapshot with lower snapshotVersion is rejected
  const afterStaleSnap = reconcileQueueSnapshot(
    s,
    [makeQueueSnapshot(p1, undefined, [staleQueued], 3)],
    [p1]
  );
  assert.strictEqual(afterStaleSnap, s);
});

// 13. Rapid arrival of multiple new jobs
test('13. Rapid arrival of 10 jobs preserves strict FIFO order and highlights all arrivals', () => {
  const p1 = makePrinter('HP LaserJet M404dn');
  let s = reconcileQueueSnapshot(
    createInitialQueueStoreState(),
    [makeQueueSnapshot(p1, undefined, [], 1)],
    [p1],
    [],
    50_000
  );

  for (let i = 1; i <= 10; i++) {
    const job = makeJob(`RAPID-${i}`, p1.name, 'QUEUED', i * 50, i * 50);
    s = applyRealtimeEvent(s, { type: 'job_received', job }, 50_000 + i * 50);
  }

  assert.deepEqual(
    s.printersById[p1.name].waitingJobs.map((w) => w.job.id),
    Array.from({ length: 10 }, (_, i) => `RAPID-${i + 1}`)
  );
  assert.equal(Object.keys(s.newlyArrivedJobIds).length, 10);
});

// 14. Empty queue & idle printer + virtual printer filtering
test('14. Idle online printer shows READY with empty queue and virtual printers are excluded', () => {
  const realPrinter = makePrinter('HP LaserJet M404dn', true, 'READY');
  const virtualPrinter = makePrinter('Microsoft Print to PDF', true, 'READY');

  const s = reconcileQueueSnapshot(
    createInitialQueueStoreState(),
    [
      makeQueueSnapshot(realPrinter, undefined, [], 1),
      makeQueueSnapshot(virtualPrinter, undefined, [], 1)
    ],
    [realPrinter, virtualPrinter]
  );

  assert.deepEqual(s.printerOrder, [realPrinter.name]);
  assert.equal(s.printersById[virtualPrinter.name], undefined);
  assert.equal(s.printersById[realPrinter.name].status, 'READY');
  assert.equal(s.printersById[realPrinter.name].activeJob, undefined);
  assert.equal(s.printersById[realPrinter.name].waitingJobs.length, 0);
});

console.log(`\nAll ${passed} multi-printer queue test scenarios passed.`);
