import { auth } from './firebase';

const BASE = '';
const TOKEN_KEY = 'sd_auth_token';

export function getAuthToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null) {
  try {
    if (token) {
      window.localStorage.setItem(TOKEN_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export const UNAUTHORIZED_EVENT = 'sd:unauthorized';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

const AUTH_EXEMPT_PATHS = [
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/logout',
  '/api/auth/me',
  '/api/auth/firebase-sync',
];

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getAuthToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'SteamDrop',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }
  const fbUser = auth.currentUser;
  if (fbUser && fbUser.emailVerified && !headers['X-Firebase-Token']) {
    try {
      const fbToken = await fbUser.getIdToken();
      if (fbToken) headers['X-Firebase-Token'] = fbToken;
    } catch {
      // ignore token fetch error; server falls back to existing session
    }
  }

  const res = await fetch(`${BASE}${path}`, {
    ...options,
    credentials: 'include',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = (data as { error?: string }).error || `Request failed (${res.status})`;
    const isAuthRoute = AUTH_EXEMPT_PATHS.some((p) => path.startsWith(p));
    if (res.status === 401 && !isAuthRoute) {
      setAuthToken(null);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
      }
    }
    throw new ApiError(message, res.status);
  }
  return data as T;
}

export const TELEGRAM_URL = 'https://t.me/omarr_rr1';
export const TELEGRAM_HANDLE = '@omarr_rr1';
export const TELEGRAM_GROUP_URL = 'https://t.me/+oTgb1X7u0mU4NDY0';

export function timeAgo(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  const days = Math.floor(diffSec / 86400);
  if (days < 30) return `${days} days ago`;
  return `${Math.floor(days / 30)}mo ago`;
}
