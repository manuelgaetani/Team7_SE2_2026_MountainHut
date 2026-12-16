import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChangeStaffBookingInput, StaffReservation } from '@mountain-hut/shared';
import { json } from '../test/app.tsx';
import { ApiError } from './client.ts';
import { changeStaffBooking, fetchStaffReservation } from './staffBookings.ts';
import { useChangeStaffBooking, useStaffReservation } from './useStaffBookings.ts';

// MH-13: a reservation read and changed by the staff.

const reservation: StaffReservation = {
  id: 42,
  slotId: 3,
  date: '2026-12-20',
  startTime: '12:00',
  endTime: '13:30',
  partySize: 4,
  status: 'CONFIRMED',
  requirements: [{ restrictions: [], allergies: true, description: 'nuts' }],
  tables: [{ tableNumber: 2, assignedSeats: 4 }],
  hiker: { id: 7, fullName: 'Mario Rossi', email: 'mario@example.test', phone: null },
};

const answer = (body: unknown, status = 200) => {
  const fetchMock = vi.fn(() => Promise.resolve(json(body, status)));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Staff bookings API client (MH-13)', () => {
  it('reads a reservation', async () => {
    const fetchMock = answer(reservation);
    await expect(fetchStaffReservation(42)).resolves.toEqual(reservation);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/staff/bookings/42',
      expect.objectContaining({ headers: { Accept: 'application/json' } }),
    );
  });

  it.each<[string, ChangeStaffBookingInput]>([
    ['the slot', { slotId: 9 }],
    ['the people', { partySize: 6 }],
    ['the removal of the requirements', { requirements: [] }],
    ['all of them', { slotId: 9, partySize: 6, requirements: reservation.requirements }],
  ])('sends %s', async (_case, input) => {
    const fetchMock = answer({});
    await changeStaffBooking(42, input);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/staff/bookings/42',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify(input) }),
    );
  });

  it.each([400, 403, 404, 409, 422])(
    'passes on the status and the message of a %i',
    async (status) => {
      answer({ message: `Refused ${status}` }, status);
      const failure = await changeStaffBooking(42, { partySize: 6 }).catch((e: unknown) => e);
      expect(failure).toBeInstanceOf(ApiError);
      expect(failure).toMatchObject({ status, message: `Refused ${status}` });
    },
  );
});

describe('Staff bookings hooks (MH-13)', () => {
  function setup() {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return { client, wrapper };
  }

  it('reads the reservation again each time the dialog opens', async () => {
    const fetchMock = answer(reservation);
    const { client, wrapper } = setup();

    const first = renderHook(() => useStaffReservation(42), { wrapper });
    await waitFor(() => expect(first.result.current.data).toEqual(reservation));
    first.unmount();
    await waitFor(() => expect(client.getQueryData(['staff-bookings', 42])).toBeUndefined());

    const second = renderHook(() => useStaffReservation(42), { wrapper });
    expect(second.result.current.data).toBeUndefined();
    await waitFor(() => expect(second.result.current.isSuccess).toBe(true));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not read it again while the dialog is open', async () => {
    const fetchMock = answer(reservation);
    const { wrapper } = setup();
    const { result } = renderHook(() => useStaffReservation(42), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.isStale).toBe(false);

    act(() => {
      window.dispatchEvent(new Event('visibilitychange'));
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  // After a refusal too: the free seats on the floor plan may be out of date.
  it.each([
    ['a change', 200],
    ['a refusal', 409],
  ])('refreshes the slots and their floor plans after %s', async (_case, status) => {
    answer({ message: 'Answer' }, status);
    const { client, wrapper } = setup();
    client.setQueryData(['slots'], []);
    client.setQueryData(['slots', 3, 'floor'], {});
    const { result } = renderHook(() => useChangeStaffBooking(), { wrapper });

    act(() => result.current.mutate({ id: 42, input: { partySize: 6 } }));
    await waitFor(() => expect(result.current.status).toBe(status === 200 ? 'success' : 'error'));

    expect(client.getQueryState(['slots'])?.isInvalidated).toBe(true);
    expect(client.getQueryState(['slots', 3, 'floor'])?.isInvalidated).toBe(true);
  });
});
