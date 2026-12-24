import type { Role } from '@cleartrail/core';

export interface FieldProblem {
  field: string;
  message: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: FieldProblem[] = [],
    readonly requestId?: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }

  /** The message for one form field, if the API reported one. */
  fieldMessage(field: string): string | undefined {
    return this.details.find((d) => d.field === field)?.message;
  }
}

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  mustChangePassword: boolean;
  /** Staff only: the bank made two-step sign-in compulsory and this person has none yet. */
  mustSetUpTwoStep: boolean;
}

export interface SessionResponse {
  accessToken: string;
  expiresIn: number;
  user: SessionUser;
}

/** The password was right, but the code from the phone is still missing. */
export interface CodeNeeded {
  codeNeeded: true;
  ticket: string;
}

/** Times that somebody typed the right password, but no right code, since the last sign-in. */
export interface UnfinishedSignIns {
  count: number;
  lastAt: string;
}

// The access token lives only in memory. The refresh token is an HttpOnly cookie the
// browser sends to /api/v1/auth automatically; scripts cannot read it.
let accessToken: string | null = null;
let refreshing: Promise<SessionResponse | null> | null = null;
let signingOut: Promise<void> | null = null;
let sessionListener: ((user: SessionUser | null) => void) | null = null;

/** Registers the callback told about sign-in, refresh and sign-out. */
export function onSessionChange(listener: ((user: SessionUser | null) => void) | null) {
  sessionListener = listener;
}

function applySession(session: SessionResponse | null) {
  accessToken = session?.accessToken ?? null;
  sessionListener?.(session?.user ?? null);
}

async function toError(res: Response): Promise<ApiError> {
  let body: {
    error?: { code?: string; message?: string; details?: FieldProblem[]; requestId?: string };
  } = {};
  try {
    body = (await res.json()) as typeof body;
  } catch {
    // Not JSON; use the generic message.
  }
  const e = body.error;
  const retryAfter = Number(res.headers.get('retry-after'));
  return new ApiError(
    res.status,
    e?.code ?? `HTTP_${res.status}`,
    e?.message ?? 'Something went wrong. Please try again.',
    e?.details ?? [],
    e?.requestId,
    res.status === 429 && Number.isSafeInteger(retryAfter) && retryAfter > 0
      ? retryAfter
      : undefined,
  );
}

const renew = () => fetch('/api/v1/auth/refresh', { method: 'POST', credentials: 'same-origin' });

/** Lets the open windows of one browser take turns, so each one sends the newest cookie. */
const renewInTurn = async () =>
  'locks' in navigator ? await navigator.locks.request('cleartrail-refresh', renew) : renew();

/**
 * Exchanges the refresh cookie for a new access token. Concurrent callers share one request,
 * because sending the same refresh token twice would be treated as theft and end the session.
 */
export function refreshSession(): Promise<SessionResponse | null> {
  if (signingOut) return Promise.resolve(null);
  refreshing ??= renewInTurn()
    .then(async (res) => (res.ok ? ((await res.json()) as SessionResponse) : null))
    .catch(() => null)
    .then((session) => {
      applySession(session);
      return session;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  idempotencyKey?: string;
  /** Retry once after refreshing when the access token has expired. */
  retryOnExpiry?: boolean;
}

async function apiResponse(path: string, options: RequestOptions): Promise<Response> {
  const { method = 'GET', body, idempotencyKey, retryOnExpiry = true } = options;
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(
      0,
      'NETWORK',
      'Cannot reach the server. Check your connection and try again.',
    );
  }

  if (res.status === 401 && retryOnExpiry && accessToken) {
    const session = await refreshSession();
    if (session) return apiResponse(path, { ...options, retryOnExpiry: false });
  }
  if (!res.ok) {
    const error = await toError(res);
    // The rule for staff has just changed. The renewed session takes the user to the set-up.
    if (error.code === 'TWO_STEP_REQUIRED') void refreshSession();
    throw error;
  }
  return res;
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const res = await apiResponse(path, options);
  if (res.status === 204 || res.status === 202) {
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }
  return (await res.json()) as T;
}

export async function apiBlob(path: string): Promise<Blob> {
  const res = await apiResponse(path, {});
  return res.blob();
}

export function saveDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export async function signIn(email: string, password: string): Promise<SessionUser | CodeNeeded> {
  const answer = await api<SessionResponse | CodeNeeded>('/auth/login', {
    method: 'POST',
    body: { email, password },
    retryOnExpiry: false,
  });
  if ('codeNeeded' in answer) return answer;
  applySession(answer);
  return answer.user;
}

/** The second step of signing in, with a code from the phone or a recovery code. */
export async function enterCode(ticket: string, code: string) {
  const session = await api<SessionResponse & { unfinished: UnfinishedSignIns | null }>(
    '/auth/login/code',
    { method: 'POST', body: { ticket, code }, retryOnExpiry: false },
  );
  applySession(session);
  return session;
}

export function signOut(): Promise<void> {
  signingOut ??= (async () => {
    try {
      // Let an in-flight refresh settle so its cookie cannot overwrite the logout response.
      await refreshing;
      await api('/auth/logout', { method: 'POST', retryOnExpiry: false });
    } finally {
      applySession(null);
    }
  })().finally(() => {
    signingOut = null;
  });
  return signingOut;
}
