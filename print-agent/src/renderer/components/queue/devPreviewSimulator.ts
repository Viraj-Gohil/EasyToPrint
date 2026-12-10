import { DiscoveredPrinter, PrintJobItem, PrinterQueueState } from '../../types/agent';
import {
  MultiPrinterQueueStoreState,
  applyRealtimeEvent,
  createInitialQueueStoreState,
  reconcileQueueSnapshot
} from '../../state/multiPrinterQueueStore';

/**
 * DEVELOPMENT-ONLY PREVIEW SIMULATOR
 *
 * Strictly gated behind `import.meta.env.DEV` in MultiPrinterQueueDashboard.
 * Never loaded or activated in production agent builds — production always renders
 * authoritative real Windows printers and real print jobs from Electron IPC.
 */

const SAMPLE_FILENAMES = [
  'BTech_Semester_Notes.pdf',
  'Aadhaar_Address_Proof.pdf',
  'Invoice_April_2026.pdf',
  'Passport_Photo_Sheet.png',
  'Physics_Lab_Manual.docx',
  'Rental_Agreement_Final.pdf',
  'Resume_Ananya_Verma.pdf',
  'Board_Exam_Admit_Card.pdf',
  'Presentation_Deck_Q2.pdf',
  'GST_Return_Summary.pdf'
];

const SAMPLE_CUSTOMERS = [
  'Aarav Sharma',
  'Priya Patel',
  'Rohan Verma',
  'Sneha Iyer',
  'Kabir Nair',
  'Meera Joshi'
];

let previewCounter = 100;

export function createPreviewPrinters(): DiscoveredPrinter[] {
  return [
    {
      name: 'HP LaserJet Pro M404dn',
      displayName: 'HP LaserJet Pro M404dn',
      isDefault: true,
      status: 'READY',
      isOnline: true,
      portName: 'USB001',
      capabilities: {
        paperSizes: ['A4', 'Legal'],
        supportsColor: false,
        supportsDuplex: true
      }
    },
    {
      name: 'Canon PIXMA G3010 Color',
      displayName: 'Canon PIXMA G3010 Color',
      isDefault: false,
      status: 'READY',
      isOnline: true,
      portName: 'USB002',
      capabilities: {
        paperSizes: ['A4', 'A5', 'Letter'],
        supportsColor: true,
        supportsDuplex: false
      }
    },
    {
      name: 'Epson EcoTank L3250',
      displayName: 'Epson EcoTank L3250',
      isDefault: false,
      status: 'READY',
      isOnline: true,
      portName: 'WSD-003',
      capabilities: {
        paperSizes: ['A4', 'A3'],
        supportsColor: true,
        supportsDuplex: true
      }
    }
  ];
}

export function createPreviewJob(
  printerName: string,
  status: PrintJobItem['printStatus'],
  offsetMs = 0
): PrintJobItem {
  previewCounter += 1;
  const now = Date.now() + offsetMs;
  const fileName = SAMPLE_FILENAMES[previewCounter % SAMPLE_FILENAMES.length];
  const customerName = SAMPLE_CUSTOMERS[previewCounter % SAMPLE_CUSTOMERS.length];
  const isColor = printerName.toLowerCase().includes('color') || printerName.toLowerCase().includes('epson');
  const pageCount = (previewCounter % 12) + 1;
  const copies = (previewCounter % 3) + 1;

  return {
    id: `PREV-${previewCounter}`,
    orderCode: `ETP-${previewCounter}`,
    shopId: 'dev-preview-shop',
    customerName,
    files: [
      {
        id: `file-${previewCounter}`,
        fileName,
        pageCount,
        copies,
        colorMode: isColor ? 'COLOR' : 'BW',
        paperSize: 'A4',
        duplex: previewCounter % 2 === 0
      }
    ],
    totalAmount: pageCount * copies * (isColor ? 5 : 2),
    paymentStatus: 'SUCCESS',
    printStatus: status,
    printerName,
    spoolerJobId: status === 'PRINTING' ? 400 + previewCounter : undefined,
    retrySafe: status === 'FAILED',
    errorMessage: status === 'FAILED' ? 'Paper tray empty on printer.' : undefined,
    createdAt: new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString()
  };
}

export function createInitialPreviewStore(): MultiPrinterQueueStoreState {
  const printers = createPreviewPrinters();
  const baseQueues: PrinterQueueState[] = printers.map((p, pIdx) => {
    const active = pIdx < 2 ? createPreviewJob(p.name, 'PRINTING', -15000 + pIdx * 1000) : undefined;
    const waitingCount = pIdx === 0 ? 3 : pIdx === 1 ? 2 : 0;
    const waitingQueue = Array.from({ length: waitingCount }, (_, idx) => ({
      queuePosition: idx + 1,
      job: createPreviewJob(p.name, 'QUEUED', -10000 + idx * 1000)
    }));

    return {
      printerName: p.name,
      displayName: p.displayName,
      isOnline: p.isOnline,
      status: active ? 'PRINTING' : 'READY',
      isQueuePaused: false,
      physicalDeviceId: p.portName || p.name,
      capabilities: p.capabilities,
      currentJob: active,
      waitingQueue,
      completedCount: 4 + pIdx * 2,
      failedCount: 0,
      completedJobs: [],
      failedJobs: [],
      snapshotVersion: 1,
      updatedAt: new Date().toISOString()
    };
  });

  return reconcileQueueSnapshot(createInitialQueueStoreState(), baseQueues, printers, []);
}

export function enqueuePreviewJob(
  store: MultiPrinterQueueStoreState,
  printerName: string
): MultiPrinterQueueStoreState {
  const newJob = createPreviewJob(printerName, 'QUEUED', 0);
  let next = applyRealtimeEvent(store, { type: 'job_received', job: newJob });

  // If printer is online, not paused, and idle, immediately promote to PRINTING
  const printer = next.printersById[printerName];
  if (printer && printer.isOnline && !printer.isQueuePaused && !printer.activeJob && printer.waitingJobs.length > 0) {
    const first = printer.waitingJobs[0].job;
    const started: PrintJobItem = {
      ...first,
      printStatus: 'PRINTING',
      spoolerJobId: 500 + previewCounter,
      updatedAt: new Date(Date.now() + 5).toISOString()
    };
    next = applyRealtimeEvent(next, { type: 'job_started', job: started });
  }
  return next;
}

export function completeActivePreviewJob(
  store: MultiPrinterQueueStoreState,
  printerName: string
): MultiPrinterQueueStoreState {
  const printer = store.printersById[printerName];
  if (!printer?.activeJob) return store;

  const completed: PrintJobItem = {
    ...printer.activeJob,
    printStatus: 'COMPLETED',
    updatedAt: new Date(Date.now() + 10).toISOString()
  };

  let next = applyRealtimeEvent(store, { type: 'job_completed', job: completed });
  const updatedPrinter = next.printersById[printerName];
  if (
    updatedPrinter &&
    updatedPrinter.isOnline &&
    !updatedPrinter.isQueuePaused &&
    updatedPrinter.waitingJobs.length > 0
  ) {
    const nextUp = updatedPrinter.waitingJobs[0].job;
    const promoted: PrintJobItem = {
      ...nextUp,
      printStatus: 'PRINTING',
      spoolerJobId: 600 + previewCounter,
      updatedAt: new Date(Date.now() + 20).toISOString()
    };
    next = applyRealtimeEvent(next, { type: 'job_started', job: promoted });
  }
  return next;
}

export function togglePreviewPrinterOnline(
  store: MultiPrinterQueueStoreState,
  printerName: string
): MultiPrinterQueueStoreState {
  const printer = store.printersById[printerName];
  if (!printer) return store;
  if (printer.isOnline) {
    return applyRealtimeEvent(store, { type: 'printer_disconnected', printerName });
  }
  const reconnected: DiscoveredPrinter = {
    name: printer.printerName,
    displayName: printer.displayName,
    isDefault: false,
    status: 'READY',
    isOnline: true,
    portName: printer.physicalDeviceId,
    capabilities: printer.capabilities
  };
  let next = applyRealtimeEvent(store, { type: 'printer_connected', printer: reconnected });
  const updated = next.printersById[printerName];
  if (updated && !updated.isQueuePaused && !updated.activeJob && updated.waitingJobs.length > 0) {
    const promoted: PrintJobItem = {
      ...updated.waitingJobs[0].job,
      printStatus: 'PRINTING',
      updatedAt: new Date(Date.now() + 30).toISOString()
    };
    next = applyRealtimeEvent(next, { type: 'job_started', job: promoted });
  }
  return next;
}
