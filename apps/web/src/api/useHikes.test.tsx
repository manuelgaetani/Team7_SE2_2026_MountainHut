import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HikeEmergency, RegisteredHike } from '@mountain-hut/shared';
import { useCheckInHike, useHikeEmergency, useUpdateHikeParty } from './useHikes.ts';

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
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function setup() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useCheckInHike(), { wrapper });
  return { result, invalidate };
}

// MH-21 (R3): a check-in changes the state of the hike in the hiker's and the staff's lists.
describe('useCheckInHike', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('checks in the hike and refreshes both lists of hikes', async () => {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() =>
      Promise.resolve(json(hike)),
    );
    vi.stubGlobal('fetch', fetchMock);
    const { result, invalidate } = setup();

    await act(async () => {
      await expect(result.current.mutateAsync(12)).resolves.toEqual(hike);
    });

    expect(fetchMock.mock.calls[0][0]).toBe('/api/hikes/12/check-in');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['hikes', 'mine'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['hikes', 'staff'] });
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: ['hikes', 'predefined'] });
  });

  it('refreshes nothing when the check-in fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(json({ message: 'The hike is already over' }, 409))),
    );
    const { result, invalidate } = setup();

    await act(async () => {
      await expect(result.current.mutateAsync(12)).rejects.toMatchObject({ status: 409 });
    });
    expect(invalidate).not.toHaveBeenCalled();
  });
});

// MH-23 R5: a change of the party replaces the hike in the hiker's list and reads both lists again.
describe('useUpdateHikeParty', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function setupParty(cached?: RegisteredHike[]) {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    if (cached) queryClient.setQueryData(['hikes', 'mine'], cached);
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useUpdateHikeParty(), { wrapper });
    return { result, invalidate, queryClient };
  }

  const changed = { ...hike, partySize: 2, partyMembers: [] };

  it('puts the changed hike in the cached list at once, leaving the others', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(json(changed))),
    );
    const other = { ...hike, id: 13 };
    const { result, invalidate, queryClient } = setupParty([hike, other]);

    await act(async () => {
      await result.current.mutateAsync({ id: 12, input: { partySize: 2 } });
    });

    expect(queryClient.getQueryData(['hikes', 'mine'])).toEqual([changed, other]);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['hikes', 'mine'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['hikes', 'staff'] });
  });

  it('creates no list when none is cached yet', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(json(changed))),
    );
    const { result, queryClient } = setupParty();

    await act(async () => {
      await result.current.mutateAsync({ id: 12, input: { partySize: 2 } });
    });

    expect(queryClient.getQueryData(['hikes', 'mine'])).toBeUndefined();
  });

  it('reads both lists again after a refusal too', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(json({ message: 'Started' }, 422))),
    );
    const { result, invalidate } = setupParty([hike]);

    await act(async () => {
      await expect(
        result.current.mutateAsync({ id: 12, input: { partySize: 2 } }),
      ).rejects.toMatchObject({ status: 422 });
    });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['hikes', 'mine'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['hikes', 'staff'] });
  });
});

// MH-25: the emergency details of one hike, for the warden.
describe('useHikeEmergency', () => {
  const details: HikeEmergency = {
    ...hike,
    partySize: null,
    partyMembers: [],
    hiker: {
      id: 15,
      fullName: 'Mario Rossi',
      email: null,
      phone: null,
      emergencyContact: null,
      notes: null,
    },
    expectedReturnAt: '2026-11-26T16:00:00.000Z',
  };

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  // The client retries failed queries, as in the real app: the hook has to opt out.
  function setupEmergency(answer: (url: string) => Response, id = 12) {
    const fetchMock = vi.fn<(url: string) => Promise<Response>>((url) =>
      Promise.resolve(answer(url)),
    );
    vi.stubGlobal('fetch', fetchMock);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: 3, retryDelay: 1 } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const hook = renderHook((hikeId: number) => useHikeEmergency(hikeId), {
      wrapper,
      initialProps: id,
    });
    return { ...hook, fetchMock };
  }

  it.each([404, 409, 422])('takes a %i as the answer, without asking again', async (status) => {
    const { result, fetchMock } = setupEmergency(() => json({ message: 'No' }, status));
    await waitFor(() => expect(result.current.isError).toBe(true));
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(result.current.error).toMatchObject({ status, message: 'No' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reads the details again every minute', async () => {
    const { result, fetchMock } = setupEmergency(() => json(details));
    await waitFor(() => expect(result.current.data).toEqual(details));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(() => vi.advanceTimersByTimeAsync(61_000));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps the details of each hike apart', async () => {
    const { result, rerender } = setupEmergency((url) =>
      json({ ...details, id: url === '/api/staff/hikes/12/emergency' ? 12 : 13 }),
    );
    await waitFor(() => expect(result.current.data?.id).toBe(12));

    rerender(13);
    // Never the details of the other hike while the new ones are read.
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(result.current.data?.id).toBe(13));
  });
});
