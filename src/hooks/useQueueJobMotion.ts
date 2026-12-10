import { useEffect, useRef, useState } from 'react';
import { PrintJob } from '../types';

export interface QueueJobMotionState {
  /** Job IDs that arrived dynamically after initial mount (stable so arrival animation plays once) */
  newlyArrivedIds: ReadonlySet<string>;
  /** Job IDs whose printStatus or paymentStatus just transitioned */
  statusChangedIds: ReadonlySet<string>;
}

const STATUS_CHANGE_MS = 950;

/**
 * Tracks newly arriving print jobs and live status transitions so the queue UI
 * can play subtle slide-in arrival and status confirmation animations without
 * re-animating unchanged rows on polling ticks.
 */
export function useQueueJobMotion(jobs: PrintJob[]): QueueJobMotionState {
  const initializedRef = useRef(false);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const prevStatusMapRef = useRef<Map<string, string>>(new Map());
  const timersRef = useRef<number[]>([]);

  const [newlyArrivedIds, setNewlyArrivedIds] = useState<Set<string>>(() => new Set());
  const [statusChangedIds, setStatusChangedIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    const statusKey = (job: PrintJob) => `${job.printStatus}:${job.paymentStatus || ''}`;

    if (!initializedRef.current) {
      initializedRef.current = true;
      for (const job of jobs) {
        seenIdsRef.current.add(job.id);
        prevStatusMapRef.current.set(job.id, statusKey(job));
      }
      return;
    }

    const arrived: string[] = [];
    const transitioned: string[] = [];

    for (const job of jobs) {
      const nextKey = statusKey(job);
      if (!seenIdsRef.current.has(job.id)) {
        seenIdsRef.current.add(job.id);
        prevStatusMapRef.current.set(job.id, nextKey);
        arrived.push(job.id);
      } else {
        const prevKey = prevStatusMapRef.current.get(job.id);
        if (prevKey && prevKey !== nextKey) {
          prevStatusMapRef.current.set(job.id, nextKey);
          transitioned.push(job.id);
        }
      }
    }

    if (arrived.length > 0) {
      setNewlyArrivedIds((prev) => {
        const next = new Set(prev);
        arrived.forEach((id) => next.add(id));
        return next;
      });
    }

    if (transitioned.length > 0) {
      setStatusChangedIds((prev) => {
        const next = new Set(prev);
        transitioned.forEach((id) => next.add(id));
        return next;
      });
      const timer = window.setTimeout(() => {
        setStatusChangedIds((prev) => {
          const next = new Set(prev);
          transitioned.forEach((id) => next.delete(id));
          return next;
        });
      }, STATUS_CHANGE_MS);
      timersRef.current.push(timer);
    }
  }, [jobs]);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((t) => window.clearTimeout(t));
      timersRef.current = [];
    };
  }, []);

  return { newlyArrivedIds, statusChangedIds };
}
