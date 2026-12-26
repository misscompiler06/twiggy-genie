// Centralized API client: VITE_API_URL base, token in memory + sessionStorage, 401 redirect.

const envBase = (import.meta.env.VITE_API_URL as string | undefined) || '';
export const API_BASE = envBase.replace(/\/$/, '');

const SESSION_KEY = 'twiggy_genie_token';

// In-memory primary token store backed by sessionStorage (never localStorage).
let memoryToken: string | null = (() => {
  try {
    return sessionStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
})();

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(fn: () => void) {
  unauthorizedHandler = fn;
}

export function getToken(): string | null {
  return memoryToken;
}

export function setToken(token: string | null) {
  memoryToken = token;
  try {
    if (token) {
      sessionStorage.setItem(SESSION_KEY, token);
    } else {
      sessionStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // sessionStorage unavailable
  }
}

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest<T = any>(
  path: string,
  options: RequestInit = {},
  { auth = true }: { auth?: boolean } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined)
  };

  if (auth && memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));

  if (res.status === 401 && auth && memoryToken) {
    setToken(null);
    unauthorizedHandler?.();
    throw new ApiError(data.message || 'Session expired. Please log in again.', 401, 'UNAUTHORIZED');
  }

  if (!res.ok || data.success === false) {
    throw new ApiError(
      data.message || `Request failed (${res.status})`,
      res.status,
      data.code
    );
  }

  return data as T;
}
