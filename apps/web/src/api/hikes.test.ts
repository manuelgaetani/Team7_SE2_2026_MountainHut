import type { RegisteredHike } from '@mountain-hut/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './client.ts';
import { checkInHike } from './hikes.ts';

const hike: RegisteredHike = {
  id: 12,
  destination: 'Monte Vettore',
  route: 'From Forca di Presta',
  passagePoints: [],
  departureDate: '2026-11-26',
  departureTime: '07:00',
  returnDate: '2026-11-26',
  returnTime: '17:00',
  predefinedHikeId: null,
  checkedInAt: '2026-11-26T09:00:00.000Z',
  completedAt: null,
  cancelled: false,
};

// MH-21 (R3): the check-in of a hike, by the hiker or the staff.
describe('checkInHike', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const answer = (response: Response) => {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() =>
      Promise.resolve(response),
    );
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };

  it('posts to the check-in of the hike, without a body, and returns the hike', async () => {
    const fetchMock = answer(new Response(JSON.stringify(hike)));
    await expect(checkInHike(12)).resolves.toEqual(hike);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/hikes/12/check-in');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBeUndefined();
  });

  it.each([
    [403, 'You can check in only your own hikes'],
    [404, 'Hike not found'],
    [409, 'The hike has not started yet'],
  ])('rejects a %i with the message of the API', async (status, message) => {
    answer(new Response(JSON.stringify({ message }), { status }));
    const error = await checkInHike(12).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status, message });
  });
});
