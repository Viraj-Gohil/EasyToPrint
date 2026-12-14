/**
 * Centralized EasyToPrint Frontend API Client
 *
 * All production API requests target `https://api.easytoprint.app/api` via `env.apiUrl`.
 * Handles authentication tokens, CSRF headers, request timeouts, cancellation,
 * consistent JSON error normalization, and safe GET-only retries.
 */

import { env } from '../config/environment';
import {
  apiUrl,
  authenticatedFetch,
  fetchWithRetry,
  parseJsonResponse,
  setInMemoryAccessToken,
  getAuthToken,
  onUnauthorizedResponse,
  type ParsedApiResponse,
} from '../lib/apiConfig';

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
  retries?: number;
  authenticated?: boolean;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly payload: unknown;

  constructor(message: string, status: number, payload?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.payload = payload;
  }
}

export async function apiRequest<T = any>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<ParsedApiResponse<T>> {
  const method = options.method || 'GET';
  const authenticated = options.authenticated !== false;
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;

  const init: RequestInit = {
    method,
    headers: options.headers,
    signal: options.signal,
    body:
      options.body === undefined
        ? undefined
        : isFormData
        ? (options.body as FormData)
        : JSON.stringify(options.body),
  };

  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 15000;
  const externalSignal = options.signal;
  const onExternalAbort = () => controller.abort();

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let response: Response;
    if (authenticated) {
      response = await authenticatedFetch(path, { ...init, signal: controller.signal });
    } else {
      const canRetry = method === 'GET' ? Math.max(1, options.retries ?? 2) : 1;
      response = await fetchWithRetry(
        path,
        { ...init, signal: controller.signal },
        { maxAttempts: canRetry, timeoutMs }
      );
    }

    return await parseJsonResponse<T>(response);
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

export const apiClient = {
  baseUrl: env.apiUrl,
  origin: env.apiOrigin,
  resolveUrl: apiUrl,
  setAccessToken: setInMemoryAccessToken,
  getAccessToken: getAuthToken,
  onUnauthorized: onUnauthorizedResponse,
  request: apiRequest,
  get: <T = any>(path: string, opts?: Omit<ApiRequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...opts, method: 'GET' }),
  post: <T = any>(path: string, body?: unknown, opts?: Omit<ApiRequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...opts, method: 'POST', body }),
  put: <T = any>(path: string, body?: unknown, opts?: Omit<ApiRequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...opts, method: 'PUT', body }),
  patch: <T = any>(path: string, body?: unknown, opts?: Omit<ApiRequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...opts, method: 'PATCH', body }),
  delete: <T = any>(path: string, opts?: Omit<ApiRequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...opts, method: 'DELETE' }),
};
