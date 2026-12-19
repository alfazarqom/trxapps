const DEFAULT_SUPABASE_URL = 'https://yygxrqgqkyngibusdhhz.supabase.co';
const DEFAULT_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_bUL80dyV1rQ9s-LzSsXEuA_uaeGK0AI';

const envUrl =
  typeof import.meta.env?.VITE_SUPABASE_URL === 'string'
    ? import.meta.env.VITE_SUPABASE_URL.trim()
    : '';
const envKey =
  typeof import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY === 'string'
    ? import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY.trim()
    : '';

export const SUPABASE_URL = (envUrl || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
export const SUPABASE_PUBLISHABLE_KEY = envKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY;

/**
 * Custom auth & guest access tokens are kept strictly in JS memory
 * (never persisted to localStorage or sessionStorage).
 */
let sessionToken: string | null = null;
let guestChatToken: string | null = null;
const orderAccessTokens = new Map<string, string>();

export function getSessionToken(): string | null {
  return sessionToken;
}

export function setSessionToken(token: string | null): void {
  sessionToken = token && token.trim().length >= 20 ? token.trim() : null;
}

export function hasActiveSession(): boolean {
  return Boolean(sessionToken);
}

export function getGuestChatToken(): string | null {
  return guestChatToken;
}

export function setGuestChatToken(token: string | null): void {
  guestChatToken = token && token.trim().length >= 20 ? token.trim() : null;
}

export function setOrderAccessToken(orderId: string, token: string | null): void {
  const key = orderId.trim().toUpperCase();
  if (!key) return;
  if (token && token.trim().length >= 20) {
    orderAccessTokens.set(key, token.trim());
  } else {
    orderAccessTokens.delete(key);
  }
}

export function getOrderAccessToken(orderId: string): string | null {
  return orderAccessTokens.get(orderId.trim().toUpperCase()) ?? null;
}

export interface EdgeFunctionOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  query?: Record<string, string | number | boolean | undefined | null>;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  includeSessionToken?: boolean;
  includeChatToken?: boolean;
  orderToken?: string | null;
}

export class EdgeFunctionError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'EdgeFunctionError';
    this.status = status;
    this.code = code;
  }
}

export function buildEdgeFunctionUrl(
  functionName: string,
  query?: EdgeFunctionOptions['query']
): string {
  const base = `${SUPABASE_URL}/functions/v1/${functionName}`;
  if (!query) return base;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && String(v).length > 0) {
      params.set(k, String(v));
    }
  }
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

export async function callEdgeFunction<T>(
  functionName: string,
  options: EdgeFunctionOptions = {}
): Promise<T> {
  const {
    method = 'GET',
    query,
    body,
    headers = {},
    signal,
    includeSessionToken = true,
    includeChatToken = false,
    orderToken,
  } = options;

  const finalHeaders: Record<string, string> = {
    Accept: 'application/json',
    apikey: SUPABASE_PUBLISHABLE_KEY,
    Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
    ...headers,
  };

  if (body !== undefined) {
    finalHeaders['Content-Type'] = 'application/json';
  }
  if (includeSessionToken && sessionToken) {
    finalHeaders['x-session-token'] = sessionToken;
  }
  if (includeChatToken && guestChatToken) {
    finalHeaders['x-chat-token'] = guestChatToken;
  }
  if (orderToken) {
    finalHeaders['x-order-token'] = orderToken;
  }

  const response = await fetch(buildEdgeFunctionUrl(functionName, query), {
    method,
    headers: finalHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  });

  const data = (await response.json().catch(() => ({}))) as T & {
    success?: boolean;
    error?: string;
    code?: string;
  };

  if (!response.ok) {
    throw new EdgeFunctionError(
      data?.error || `Request failed (${response.status})`,
      response.status,
      data?.code
    );
  }

  return data;
}
