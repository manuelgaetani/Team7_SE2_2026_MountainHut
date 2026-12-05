import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  apiDelete,
  apiGet,
  apiPatch,
  apiPost,
  apiPut,
  renewSession,
  shouldRetry,
} from './client.ts';

describe('API client', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const answer = (response: Response) => {
    const fetchMock = vi.fn(() => Promise.resolve(response));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };

  it('returns the JSON body', async () => {
    answer(new Response('{"a":1}'));
    await expect(apiGet('/x')).resolves.toEqual({ a: 1 });
  });

  it('sends no body when there is nothing to send', async () => {
    const fetchMock = answer(new Response('{}'));
    await apiPost('/x');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/x',
      expect.objectContaining({ method: 'POST', body: undefined }),
    );
  });

  it('supports PATCH requests with a JSON body', async () => {
    const fetchMock = answer(new Response('{"id":3}'));
    await expect(apiPatch('/x/3', { partySize: 4 })).resolves.toEqual({ id: 3 });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/x/3',
      expect.objectContaining({ method: 'PATCH', body: '{"partySize":4}' }),
    );
  });

  it('throws ApiError on failed PATCH request', async () => {
    answer(new Response('{"message":"Booking not found"}', { status: 404 }));
    await expect(apiPatch('/x/3', {})).rejects.toMatchObject({
      status: 404,
      message: 'Booking not found',
    });
  });

  it('supports PUT requests with a JSON body', async () => {
    const fetchMock = answer(new Response('{"updated":true}'));
    const result = await apiPut('/x/1', { name: 'test' });
    expect(result).toEqual({ updated: true });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/x/1',
      expect.objectContaining({
        method: 'PUT',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'test' }),
      }),
    );
  });

  it('supports PUT requests without a body', async () => {
    const fetchMock = answer(new Response('{}'));
    await apiPut('/x/1');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/x/1',
      expect.objectContaining({ method: 'PUT', body: undefined }),
    );
  });

  it('throws ApiError on failed PUT request', async () => {
    answer(new Response('{"message":"Conflict"}', { status: 409 }));
    await expect(apiPut('/x/1', {})).rejects.toThrow('Conflict');
    answer(new Response('{"message":"msg"}', { status: 409 }));
    const error = await apiPut('/x/1', {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, message: 'msg' });
  });

  it('uses the message of the API in the error', async () => {
    answer(new Response('{"message":"Nope"}', { status: 409 }));
    const error = await apiPost('/x', {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, message: 'Nope' });
  });

  it('keeps a generic error when the message is not a string', async () => {
    answer(new Response('{"message":["a"]}', { status: 400 }));
    await expect(apiGet('/x')).rejects.toThrow('GET /x failed with status 400');
  });

  it('keeps a generic error when the body is not JSON', async () => {
    answer(new Response('oops', { status: 502 }));
    await expect(apiPost('/x')).rejects.toThrow('POST /x failed with status 502');
  });

  it('sends DELETE requests and reads nothing from a 204 answer', async () => {
    const fetchMock = answer(new Response(null, { status: 204 }));
    await expect(apiDelete('/x/1')).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/x/1',
      expect.objectContaining({ method: 'DELETE', body: undefined }),
    );
  });

  it('throws ApiError on failed DELETE request', async () => {
    answer(new Response('{"message":"Gone"}', { status: 422 }));
    await expect(apiDelete('/x/1')).rejects.toMatchObject({ status: 422, message: 'Gone' });
  });
});

describe('session renewal', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const unauthorized = () => json({ message: 'Not authenticated' }, 401);
  const key = (url: string, init?: RequestInit) => `${init?.method ?? 'GET'} ${url}`;

  // Answers every request by its method and path from its own queue of answers; the last answer
  // of a queue is repeated, so a replayed request gets a fresh Response.
  function routes(handlers: Record<string, (() => Response)[]>) {
    const queues = new Map(Object.entries(handlers).map(([k, v]) => [k, [...v]]));
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      const queue = queues.get(key(url, init));
      if (!queue) return Promise.reject(new Error(`Unexpected request ${key(url, init)}`));
      const next = queue.length > 1 ? queue.shift() : queue[0];
      return Promise.resolve(next!());
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  const sent = (fetchMock: ReturnType<typeof routes>, wanted: string) =>
    fetchMock.mock.calls.filter(([url, init]) => key(url, init) === wanted);

  it('renews the session once and replays the request', async () => {
    const fetchMock = routes({
      'GET /api/slots/1/menu': [unauthorized, () => json({ slotId: 1 })],
      'POST /api/auth/refresh': [() => json({ id: 1, role: 'EMPLOYEE' })],
    });

    await expect(apiGet('/slots/1/menu')).resolves.toEqual({ slotId: 1 });
    expect(sent(fetchMock, 'POST /api/auth/refresh')).toHaveLength(1);
    expect(sent(fetchMock, 'GET /api/slots/1/menu')).toHaveLength(2);
  });

  it('sends one renewal for requests that fail together', async () => {
    const fetchMock = routes({
      'GET /api/slots/1/menu': [unauthorized, () => json({ slotId: 1 })],
      'GET /api/menus': [unauthorized, () => json([])],
      'POST /api/auth/refresh': [() => json({ id: 1, role: 'EMPLOYEE' })],
    });

    await expect(Promise.all([apiGet('/slots/1/menu'), apiGet('/menus')])).resolves.toEqual([
      { slotId: 1 },
      [],
    ]);
    expect(sent(fetchMock, 'POST /api/auth/refresh')).toHaveLength(1);
  });

  it('replays a write with its method and body', async () => {
    const fetchMock = routes({
      'PUT /api/slots/1/menu': [unauthorized, () => json({ slotId: 1 })],
      'POST /api/auth/refresh': [() => json({ id: 1, role: 'EMPLOYEE' })],
    });

    await expect(apiPut('/slots/1/menu', { text: 'Polenta' })).resolves.toEqual({ slotId: 1 });
    const writes = sent(fetchMock, 'PUT /api/slots/1/menu');
    expect(writes).toHaveLength(2);
    expect(JSON.parse(writes[1][1]?.body as string)).toEqual({ text: 'Polenta' });
  });

  it('throws the first 401 when the renewal fails', async () => {
    const fetchMock = routes({
      'GET /api/menus': [unauthorized],
      'POST /api/auth/refresh': [() => json({ message: 'Session expired' }, 401)],
    });

    await expect(apiGet('/menus')).rejects.toMatchObject({
      status: 401,
      message: 'Not authenticated',
    });
    expect(sent(fetchMock, 'POST /api/auth/refresh')).toHaveLength(1);
    expect(sent(fetchMock, 'GET /api/menus')).toHaveLength(1);
  });

  it('throws the 401 of the replay without renewing again', async () => {
    const fetchMock = routes({
      'GET /api/menus': [unauthorized, () => json({ message: 'Not authenticated' }, 401)],
      'POST /api/auth/refresh': [() => json({ id: 1, role: 'EMPLOYEE' })],
    });

    await expect(apiGet('/menus')).rejects.toMatchObject({ status: 401 });
    expect(sent(fetchMock, 'POST /api/auth/refresh')).toHaveLength(1);
    expect(sent(fetchMock, 'GET /api/menus')).toHaveLength(2);
  });

  it('shares one renewal with the reader of the current user', async () => {
    const fetchMock = routes({
      'GET /api/menus': [unauthorized, () => json([])],
      'POST /api/auth/refresh': [() => json({ id: 1, role: 'EMPLOYEE' })],
    });

    const [menus, renewed] = await Promise.all([
      apiGet('/menus'),
      renewSession<{ id: number; role: string }>(),
    ]);

    expect(menus).toEqual([]);
    expect(renewed).toEqual({ id: 1, role: 'EMPLOYEE' });
    // A second refresh with the same single-use cookie would look like a stolen token to the API,
    // which closes every session of the user.
    expect(sent(fetchMock, 'POST /api/auth/refresh')).toHaveLength(1);
  });

  it('answers the reader of the current user with null when the renewal fails', async () => {
    routes({ 'POST /api/auth/refresh': [() => json({ message: 'Invalid session' }, 401)] });

    await expect(renewSession()).resolves.toBeNull();
  });

  it('throws the first 401 when the renewal cannot even be sent', async () => {
    const fetchMock = vi.fn((url: string, init?: RequestInit) =>
      key(url, init) === 'POST /api/auth/refresh'
        ? Promise.reject(new TypeError('Failed to fetch'))
        : Promise.resolve(unauthorized()),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiGet('/menus')).rejects.toMatchObject({
      status: 401,
      message: 'Not authenticated',
    });
  });

  it('never renews the session for the authentication routes themselves', async () => {
    const fetchMock = routes({ 'POST /api/auth/refresh': [unauthorized] });

    await expect(apiPost('/auth/refresh')).rejects.toMatchObject({ status: 401 });
    expect(sent(fetchMock, 'POST /api/auth/refresh')).toHaveLength(1);
  });

  it('does not retry a 4xx and retries anything else once', () => {
    expect(shouldRetry(0, new ApiError(404, 'Slot not found'))).toBe(false);
    expect(shouldRetry(0, new ApiError(401, 'Not authenticated'))).toBe(false);
    expect(shouldRetry(0, new ApiError(500, 'Boom'))).toBe(true);
    expect(shouldRetry(1, new ApiError(500, 'Boom'))).toBe(false);
    expect(shouldRetry(0, new TypeError('Failed to fetch'))).toBe(true);
  });
});
