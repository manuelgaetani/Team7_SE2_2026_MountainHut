const API_BASE = '/api';

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function toApiError(response: Response, method: string, path: string): Promise<ApiError> {
  let message = `${method} ${path} failed with status ${response.status}`;
  try {
    const body = (await response.json()) as { message?: unknown };
    if (typeof body.message === 'string') message = body.message;
  } catch {
    // non-JSON body: keep the generic message
  }
  return new ApiError(response.status, message);
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

function request(method: Method, path: string, body?: unknown): Promise<Response> {
  const isGet = method === 'GET';
  return fetch(`${API_BASE}${path}`, {
    ...(isGet ? {} : { method }),
    headers: isGet
      ? { Accept: 'application/json' }
      : { Accept: 'application/json', 'Content-Type': 'application/json' },
    ...(isGet ? {} : { body: body === undefined ? undefined : JSON.stringify(body) }),
  });
}

async function read<T>(response: Response): Promise<T> {
  // 204 No Content: nothing to read.
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

// Only one renewal travels at a time, and every caller shares it: the refresh token is single use
// and rotated, so a second refresh with the same cookie looks like a stolen token to the API,
// which then closes every session of the user. The read of the current user renews through this
// same promise (api/useAuth.ts).
let renewal: Promise<unknown> | null = null;

// The user the API answers with, or null when the session could not be renewed.
export function renewSession<T>(): Promise<T | null> {
  renewal ??= request('POST', '/auth/refresh')
    .then((response) => (response.ok ? read<unknown>(response) : null))
    .catch(() => null)
    .finally(() => {
      renewal = null;
    });
  return renewal as Promise<T | null>;
}

// The access token lives 15 minutes (docs/authentication.md): when a protected route answers 401,
// the session is renewed once and the request is sent again, as that document prescribes. The
// authentication routes answer for themselves and are never renewed.
async function send<T>(method: Method, path: string, body?: unknown): Promise<T> {
  const response = await request(method, path, body);
  if (response.ok) return read<T>(response);
  if (response.status !== 401 || path.startsWith('/auth/')) {
    throw await toApiError(response, method, path);
  }

  const expired = await toApiError(response, method, path);
  if ((await renewSession()) === null) throw expired;
  const replay = await request(method, path, body);
  if (!replay.ok) throw await toApiError(replay, method, path);
  return read<T>(replay);
}

// Query retries: an answer in the 4xx range says what is wrong, so asking again changes nothing;
// anything else (a network glitch, a 5xx) is worth one more try and no more, so a failure reaches
// the user next to the action that caused it.
export const shouldRetry = (failureCount: number, error: unknown): boolean => {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
  return failureCount < 1;
};

export const apiGet = <T>(path: string): Promise<T> => send<T>('GET', path);

export const apiPost = <T>(path: string, body?: unknown): Promise<T> => send<T>('POST', path, body);

export const apiPut = <T>(path: string, body?: unknown): Promise<T> => send<T>('PUT', path, body);

export const apiPatch = <T>(path: string, body: unknown): Promise<T> =>
  send<T>('PATCH', path, body);

export const apiDelete = (path: string): Promise<void> => send<void>('DELETE', path);
