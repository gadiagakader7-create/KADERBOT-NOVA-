import { Capacitor } from '@capacitor/core';
import { getMobileApiBaseUrl } from '../otaService';

export function resolveApiUrl(path: string): string {
  if (!path.startsWith('/')) return path;
  const envBase =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL
      ? String(import.meta.env.VITE_API_BASE_URL).trim()
      : '';
  if (Capacitor.isNativePlatform() || Boolean(envBase)) {
    return `${getMobileApiBaseUrl()}${path}`;
  }
  return path;
}

let activeAdminSessionId: string | null = null;

type AdminSessionInvalidatedListener = () => void;
const sessionInvalidatedListeners = new Set<AdminSessionInvalidatedListener>();

export class AdminSessionError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'AdminSessionError';
    this.status = status;
    this.code = code;
  }
}

export function getStoredAdminToken(): string {
  if (typeof window === 'undefined') return '';
  try {
    const raw = window.localStorage.getItem('kaderbot_config');
    const config = raw ? JSON.parse(raw) : null;
    return typeof config?.adminToken === 'string' ? config.adminToken.trim() : '';
  } catch {
    return '';
  }
}

export function getAdminHeaders(tokenOverride?: string, sessionOverride?: string | null): Record<string, string> {
  if (typeof window === 'undefined') return {};
  const headers: Record<string, string> = {};
  const token = tokenOverride !== undefined ? tokenOverride.trim() : getStoredAdminToken();
  const sessionId = sessionOverride !== undefined ? sessionOverride : activeAdminSessionId;
  if (token) {
    headers['X-Admin-Token'] = token;
  }
  if (sessionId) {
    headers['X-Admin-Session'] = sessionId;
  }
  return headers;
}

export function activateAdminSession(sessionId: string): void {
  activeAdminSessionId = sessionId.trim() || null;
}

export function clearAdminSession(): void {
  activeAdminSessionId = null;
}

export function getActiveAdminSessionId(): string | null {
  return activeAdminSessionId;
}

export function hasAdminSession(): boolean {
  return Boolean(activeAdminSessionId);
}

export function onAdminSessionInvalidated(listener: AdminSessionInvalidatedListener): () => void {
  sessionInvalidatedListeners.add(listener);
  return () => {
    sessionInvalidatedListeners.delete(listener);
  };
}

function notifySessionInvalidated(): void {
  activeAdminSessionId = null;
  for (const listener of sessionInvalidatedListeners) {
    try {
      listener();
    } catch {}
  }
}

const ADMIN_LOCK_ERROR_CODES = new Set([
  'ADMIN_SESSION_REQUIRED',
  'ADMIN_TOKEN_INVALID',
  'ADMIN_NOT_CONFIGURED',
]);

export async function adminFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const mergedHeaders: Record<string, string> = {
    ...(init.headers instanceof Headers
      ? Object.fromEntries(init.headers.entries())
      : Array.isArray(init.headers)
      ? Object.fromEntries(init.headers)
      : (init.headers as Record<string, string> | undefined)),
    ...getAdminHeaders(),
  };

  const resolvedInput = typeof input === 'string' ? resolveApiUrl(input) : input;
  const res = await fetch(resolvedInput, {
    ...init,
    headers: mergedHeaders,
  });

  if (res.status === 401 || res.status === 403 || res.status === 503) {
    const errBody = await res.clone().json().catch(() => ({}));
    const code = typeof errBody?.code === 'string' ? errBody.code : undefined;
    if (code && ADMIN_LOCK_ERROR_CODES.has(code)) {
      notifySessionInvalidated();
      throw new AdminSessionError(
        errBody?.error || 'Session administrateur invalide ou expirée.',
        res.status,
        code
      );
    }
  }

  return res;
}
