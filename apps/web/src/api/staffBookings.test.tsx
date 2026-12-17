import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StaffReservation } from '@mountain-hut/shared';
import { json, stubApi } from '../test/app.tsx';
import { changeStaffBooking, fetchStaffReservation } from './staffBookings.ts';
import { useChangeStaffBooking, useStaffReservation } from './useStaffBookings.ts';

// MH-13: reading and changing a reservation from the staff pages.

const URL = '/api/staff/bookings/42';

const reservation: StaffReservation = {
  id: 42,
  slotId: 3,
  date: '2026-12-20',
  startTime: '19:00',
  endTime: '21:00',
  partySize: 4,
  status: 'CONFIRMED',
  requirements: [],
  tables: [{ tableNumber: 2, assignedSeats: 4 }],
  hiker: { id: 7, fullName: 'Mario Rossi', email: null, phone: null },
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('staff bookings API client (MH-13)', () => {
  it('reads a reservation', async () => {
    const fetchMock = stubApi({ [URL]: () => json(reservation) });
    await expect(fetchStaffReservation(42)).resolves.toEqual(reservation);
    expect(fetchMock.mock.calls[0]![1]?.method ?? 'GET').toBe('GET');
  });

  it('changes a reservation with the given fields only', async () => {
    const fetchMock = stubApi({ [URL]: () => json({ id: 42 }) });
    await changeStaffBooking(42, { partySize: 5 });
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      URL,
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ partySize: 5 }) }),
    );
  });

  it('rejects with the status and the message of a refusal', async () => {
    stubApi({ [URL]: () => json({ message: 'The slot has already started' }, 422) });
    await expect(changeStaffBooking(42, { partySize: 5 })).rejects.toMatchObject({
      status: 422,
      message: 'The slot has already started',
    });
  });
});

describe('staff bookings hooks (MH-13)', () => {
  function setup() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return { invalidate, wrapper };
  }

  it('reads the reservation again each time the dialog opens', async () => {
    const { wrapper } = setup();
    const fetchMock = stubApi({ [URL]: () => json(reservation) });
    for (const reads of [1, 2]) {
      const { result, unmount } = renderHook(() => useStaffReservation(42), { wrapper });
      await waitFor(() => expect(result.current.data).toEqual(reservation));
      expect(fetchMock).toHaveBeenCalledTimes(reads);
      unmount();
      // The cache entry is dropped on the next tick.
      await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    }
  });

  it.each([
    ['a change', 200, 'isSuccess' as const],
    ['a refusal, as the free seats shown may be old', 409, 'isError' as const],
  ])('reloads the slots and their floor plans after %s', async (_case, status, outcome) => {
    const { invalidate, wrapper } = setup();
    stubApi({ [URL]: () => json({ message: 'x' }, status) });
    const { result } = renderHook(() => useChangeStaffBooking(), { wrapper });
    act(() => result.current.mutate({ id: 42, input: { partySize: 5 } }));
    await waitFor(() => expect(result.current[outcome]).toBe(true));
    expect(invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: ['slots'] });
  });
});
