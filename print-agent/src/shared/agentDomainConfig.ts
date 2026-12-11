/**
 * Centralized Domain & Backend URL Configuration for EasyToPrint Windows Electron Agent.
 *
 * Shared between Electron main process and React renderer.
 * - Defaults new installs to `https://api.easytoprint.app` (dedicated Express backend).
 * - Preserves existing shop configs pointing to `https://easytoprint.devpixel.space` during migration
 *   so currently installed Windows Agents keep working without forced reconfiguration.
 * - Routes user-facing web portal links (e.g. `/shop/subscription`) to `https://easytoprint.app`.
 * - Automatically upgrades retired `printflow.devpixel.space` URLs to the active default.
 */

export const OFFICIAL_AGENT_SERVER_URL = 'https://api.easytoprint.app';
export const OFFICIAL_AGENT_PORTAL_URL = 'https://easytoprint.app';
export const PREVIOUS_AGENT_SERVER_URL = 'https://easytoprint.devpixel.space';

const RETIRED_AGENT_HOST_PATTERN = /^https?:\/\/(www\.)?printflow\.devpixel\.space$/i;
const STATIC_FRONTEND_API_PATTERN = /^https?:\/\/(www\.)?easytoprint\.app$/i;

function readAgentEnv(key: string): string {
  try {
    const proc = (globalThis as any)?.process;
    if (proc && proc.env && typeof proc.env[key] === 'string') {
      return proc.env[key].trim();
    }
  } catch {
    // Renderer without process.env
  }

  return '';
}

export function getDefaultAgentServerUrl(): string {
  const configured =
    readAgentEnv('AGENT_DEFAULT_SERVER_URL') ||
    readAgentEnv('API_BASE_URL');

  const candidate = (configured || OFFICIAL_AGENT_SERVER_URL).trim().replace(/\/+$/, '');
  if (!candidate) return OFFICIAL_AGENT_SERVER_URL;

  if (RETIRED_AGENT_HOST_PATTERN.test(candidate) || STATIC_FRONTEND_API_PATTERN.test(candidate)) {
    return OFFICIAL_AGENT_SERVER_URL;
  }

  return candidate;
}

/**
 * Normalizes a configured agent server URL safely.
 * Preserves custom URLs, localhost dev URLs, and existing `easytoprint.devpixel.space`
 * installations while routing static `easytoprint.app` or retired domains to `https://api.easytoprint.app`.
 */
export function normalizeAgentServerUrl(rawUrl: unknown): string {
  const fallback = getDefaultAgentServerUrl();
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return fallback;
  }

  let trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
    trimmed = `https://${trimmed}`;
  }

  if (RETIRED_AGENT_HOST_PATTERN.test(trimmed) || STATIC_FRONTEND_API_PATTERN.test(trimmed)) {
    return fallback;
  }

  return trimmed;
}

/**
 * Builds an external EasyToPrint web portal URL (e.g. `/shop/subscription`).
 * Maps `https://api.easytoprint.app` back to the web portal origin `https://easytoprint.app`.
 */
export function buildAgentPortalUrl(serverUrl: string | undefined, path: string): string {
  const base = normalizeAgentServerUrl(serverUrl);
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  if (/^https?:\/\/api\.easytoprint\.app$/i.test(base)) {
    return `${OFFICIAL_AGENT_PORTAL_URL}${cleanPath}`;
  }
  return `${base}${cleanPath}`;
}
