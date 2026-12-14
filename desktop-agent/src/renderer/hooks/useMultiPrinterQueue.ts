import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DiscoveredPrinter,
  PrintJobItem,
  PrinterQueueState
} from '../types/agent';
import {
  MultiPrinterQueueStoreState,
  PrinterQueueViewModel,
  applyRealtimeEvent,
  createInitialQueueStoreState,
  expireVisualHighlights,
  mapJobUpdateToRealtimeEvent,
  reconcileQueueSnapshot
} from '../state/multiPrinterQueueStore';

interface UseMultiPrinterQueueOptions {
  printers: DiscoveredPrinter[];
  jobs: PrintJobItem[];
  refreshKey?: string;
}

export interface UseMultiPrinterQueueResult {
  printerQueues: PrinterQueueViewModel[];
  newlyArrivedJobIds: Record<string, number>;
  isLoading: boolean;
  error: string | null;
  refreshQueues: () => Promise<void>;
  pausePrinter: (printerName: string) => Promise<void>;
  resumePrinter: (printerName: string) => Promise<void>;
}

/**
 * Real-time visualization hook over Electron main-process queue IPC.
 * Keeps Electron's JobQueueManager as the sole authoritative source of truth while
 * reconciling snapshots and incremental events with zero cross-printer re-renders.
 */
export function useMultiPrinterQueue({
  printers,
  jobs,
  refreshKey
}: UseMultiPrinterQueueOptions): UseMultiPrinterQueueResult {
  const [store, setStore] = useState<MultiPrinterQueueStoreState>(() =>
    createInitialQueueStoreState()
  );
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const printersRef = useRef(printers);
  const jobsRef = useRef(jobs);
  printersRef.current = printers;
  jobsRef.current = jobs;

  const refreshQueues = useCallback(async () => {
    if (!window.electronAgentAPI?.getPrinterQueues) {
      // Fallback when renderer runs outside Electron (e.g., dev preview)
      setStore((prev) =>
        reconcileQueueSnapshot(prev, [], printersRef.current, jobsRef.current)
      );
      setIsLoading(false);
      return;
    }

    try {
      const [queues, latestJobs] = await Promise.all([
        window.electronAgentAPI.getPrinterQueues(),
        window.electronAgentAPI.getJobs
          ? window.electronAgentAPI.getJobs()
          : Promise.resolve(jobsRef.current)
      ]);
      setStore((prev) =>
        reconcileQueueSnapshot(
          prev,
          queues || [],
          printersRef.current,
          latestJobs || jobsRef.current
        )
      );
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Unable to read printer queue state.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Initial load + Electron IPC subscriptions (cleaned up strictly on unmount)
  useEffect(() => {
    let mounted = true;
    void refreshQueues();

    const cleanups: Array<() => void> = [];

    if (window.electronAgentAPI?.onQueueStateChanged) {
      const unsubQueue = window.electronAgentAPI.onQueueStateChanged(
        (queues: PrinterQueueState[]) => {
          if (!mounted) return;
          setStore((prev) =>
            reconcileQueueSnapshot(
              prev,
              queues || [],
              printersRef.current,
              jobsRef.current
            )
          );
          setIsLoading(false);
          setError(null);
        }
      );
      cleanups.push(unsubQueue);
    }

    if (window.electronAgentAPI?.onJobUpdated) {
      const unsubJob = window.electronAgentAPI.onJobUpdated((job: PrintJobItem) => {
        if (!mounted || !job) return;
        setStore((prev) =>
          applyRealtimeEvent(prev, mapJobUpdateToRealtimeEvent(job))
        );
      });
      cleanups.push(unsubJob);
    }

    if (window.electronAgentAPI?.onPrintersUpdated) {
      const unsubPrinters = window.electronAgentAPI.onPrintersUpdated(
        (updatedPrinters: DiscoveredPrinter[]) => {
          if (!mounted) return;
          printersRef.current = updatedPrinters || [];
          setStore((prev) => {
            let next = prev;
            for (const printer of updatedPrinters || []) {
              next = applyRealtimeEvent(
                next,
                printer.isOnline
                  ? { type: 'printer_connected', printer }
                  : { type: 'printer_disconnected', printerName: printer.name }
              );
            }
            return next;
          });
        }
      );
      cleanups.push(unsubPrinters);
    }

    return () => {
      mounted = false;
      for (const cleanup of cleanups) {
        try {
          cleanup();
        } catch {
          // Ignore teardown race conditions
        }
      }
    };
  }, [refreshQueues]);

  // Re-fetch authoritative queue snapshot when printer list or registration config changes
  useEffect(() => {
    void refreshQueues();
  }, [printers, refreshKey, refreshQueues]);

  // Reconcile incoming job prop updates when running without push snapshots
  useEffect(() => {
    if (!window.electronAgentAPI?.getPrinterQueues) {
      setStore((prev) =>
        reconcileQueueSnapshot(prev, [], printersRef.current, jobs)
      );
    }
  }, [jobs]);

  // Expire transient visual highlight flags cleanly on a lightweight interval only when active
  const hasTransientHighlights =
    Object.keys(store.newlyArrivedJobIds).length > 0 ||
    Object.keys(store.recentlyCompletedByPrinter).length > 0;

  useEffect(() => {
    if (!hasTransientHighlights) return;
    const timer = window.setInterval(() => {
      setStore((prev) => expireVisualHighlights(prev));
    }, 500);
    return () => window.clearInterval(timer);
  }, [hasTransientHighlights]);

  const pausePrinter = useCallback(
    async (printerName: string) => {
      if (!window.electronAgentAPI?.pausePrinterQueue) return;
      await window.electronAgentAPI.pausePrinterQueue(printerName);
      await refreshQueues();
    },
    [refreshQueues]
  );

  const resumePrinter = useCallback(
    async (printerName: string) => {
      if (!window.electronAgentAPI?.resumePrinterQueue) return;
      await window.electronAgentAPI.resumePrinterQueue(printerName);
      await refreshQueues();
    },
    [refreshQueues]
  );

  const printerQueues = useMemo(
    () =>
      store.printerOrder
        .map((id) => store.printersById[id])
        .filter((p): p is PrinterQueueViewModel => Boolean(p)),
    [store.printerOrder, store.printersById]
  );

  return {
    printerQueues,
    newlyArrivedJobIds: store.newlyArrivedJobIds,
    isLoading,
    error,
    refreshQueues,
    pausePrinter,
    resumePrinter
  };
}
