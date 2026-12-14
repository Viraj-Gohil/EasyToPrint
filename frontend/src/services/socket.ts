/**
 * Centralized Real-Time Communication Client
 *
 * Connects to the EasyToPrint backend real-time queue stream (`env.socketUrl` -> `https://api.easytoprint.app`)
 * using SSE (`/api/shop/:shopId/queue/stream`) with bounded exponential backoff reconnection.
 */

import { env } from '../config/environment';
import { apiUrl } from '../lib/apiConfig';

export interface QueueStreamSubscriptionOptions {
  shopId: string;
  onEvent: (eventType: string, payload: unknown) => void;
  onStatusChange?: (status: 'connecting' | 'connected' | 'reconnecting' | 'closed') => void;
}

export function getRealtimeBaseUrl(): string {
  return env.socketUrl;
}

export function subscribeToShopQueueStream(options: QueueStreamSubscriptionOptions): () => void {
  const { shopId, onEvent, onStatusChange } = options;
  let closed = false;
  let eventSource: EventSource | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;

  const connect = () => {
    if (closed || typeof EventSource === 'undefined') return;
    onStatusChange?.(attempt === 0 ? 'connecting' : 'reconnecting');

    const streamUrl = apiUrl(`/api/shop/${encodeURIComponent(shopId)}/queue/stream`);
    eventSource = new EventSource(streamUrl, { withCredentials: true });

    eventSource.onopen = () => {
      attempt = 0;
      onStatusChange?.('connected');
    };

    eventSource.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(evt.data);
        onEvent(parsed?.type || 'message', parsed);
      } catch {
        onEvent('message', evt.data);
      }
    };

    eventSource.onerror = () => {
      eventSource?.close();
      eventSource = null;
      if (closed) return;
      attempt += 1;
      const delayMs = Math.min(30000, 1000 * Math.pow(2, Math.min(attempt, 5)));
      onStatusChange?.('reconnecting');
      reconnectTimer = setTimeout(connect, delayMs);
    };
  };

  connect();

  return () => {
    closed = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
    onStatusChange?.('closed');
  };
}
