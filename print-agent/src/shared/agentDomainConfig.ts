/**
 * Centralized Domain & Backend URL Configuration for EasyToPrint Windows Electron Agent.
 *
 * Shared between Electron main process and React renderer.
 * - Defaults new installs to `https://easytoprint.app` (reads existing AGENT_DEFAULT_SERVER_URL or APP_BASE_URL).
 * - Preserves existing shop configs pointing to `https://easytoprint.devpixel.space` during migration
 *   so currently installed Windows Agents keep working without forced reconfiguration.
 * - Automatically upgrades retired `printflow.devpixel.space` URLs to the active default.
 */

export const OFFICIAL_AGENT_SERVER_URL = 'https://easytoprint.app';
export const PREVIOUS_AGENT_SERVER_URL = 'https://easytoprint.devpixel.space';

const RETIRED_AGENT_HOST_PATTERN = /^https?:\/\/(www\.)?printflow\.devpixel\.space$/i;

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
    readAgentEnv('APP_BASE_URL');

  const candidate = (configured || OFFICIAL_AGENT_SERVER_URL).trim().replace(/\/+$/, '');
  if (!candidate) return OFFICIAL_AGENT_SERVER_URL;

  if (RETIRED_AGENT_HOST_PATTERN.test(candidate)) {
    return OFFICIAL_AGENT_SERVER_URL;
  }

  return candidate;
}

/**
 * Normalizes a configured agent server URL safely.
 * Preserves custom URLs, localhost dev URLs, and existing `easytoprint.devpixel.space`
 * installations while falling back to the official default when blank or retired.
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

  if (RETIRED_AGENT_HOST_PATTERN.test(trimmed)) {
    return fallback;
  }

  return trimmed;
}

/**
 * Builds an external EasyToPrint web portal URL from the agent's active server URL
 * (falling back to the official web domain).
 */
export function buildAgentPortalUrl(serverUrl: string | undefined, path: string): string {
  const base = normalizeAgentServerUrl(serverUrl);
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${base}${cleanPath}`;
}
