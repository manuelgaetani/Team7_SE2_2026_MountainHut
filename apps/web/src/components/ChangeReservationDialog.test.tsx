import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FloorTable, StaffReservation } from '@mountain-hut/shared';
import { json, stubApi } from '../test/app.tsx';
import { ChangeReservationDialog } from './ChangeReservationDialog.tsx';
import { ToastProvider } from './Toast.tsx';

const TEXT = {
  people: 'Number of people',
  morePeople: 'More guests',
  save: 'Save changes',
  tables: 'Tables',
  choose: 'Choose the tables',
  keepAuto: 'Keep or assign automatically',
} as const;

const reservation: StaffReservation = {
  id: 1,
  slotId: 10,
  date: '2026-12-20',
  startTime: '19:00',
  endTime: '21:00',
  partySize: 2,
  status: 'CONFIRMED',
  requirements: [],
  tables: [{ tableNumber: 1, assignedSeats: 2 }],
  hiker: { id: 5, fullName: 'Mario Rossi', email: null, phone: null },
};

const table = (tableNumber: number, capacity: number, freeSeats: number): FloorTable => ({
  tableNumber,
  capacity,
  freeSeats,
  occupiedSeats: capacity - freeSeats,
  groups: [],
});

async function openDialog() {
  const fetchMock = stubApi({ '/api/staff/bookings/1': () => json(reservation) });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ToastProvider>
        <ChangeReservationDialog
          bookingId={1}
          tables={[table(1, 4, 2), table(2, 4, 4)]}
          onClose={vi.fn()}
        />
      </ToastProvider>
    </QueryClientProvider>,
  );
  await screen.findByRole('textbox', { name: TEXT.people });
  return fetchMock;
}

const seatsInput = (name: string) => screen.getByRole('textbox', { name });
const type = (name: string, value: string) =>
  fireEvent.change(seatsInput(name), { target: { value } });

describe('ChangeReservationDialog, tables left to the system', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('offers no choice of the tables', async () => {
    await openDialog();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.queryByText(TEXT.tables)).not.toBeInTheDocument();
    expect(screen.queryByText(TEXT.choose)).not.toBeInTheDocument();
    expect(screen.queryByText(TEXT.keepAuto)).not.toBeInTheDocument();
  });

  it('sends only the new number of people, with no tables', async () => {
    const fetchMock = await openDialog();
    fireEvent.click(screen.getByRole('button', { name: TEXT.morePeople }));
    fireEvent.click(screen.getByRole('button', { name: TEXT.save }));
    await waitFor(() => {
      const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH');
      expect(patch).toBeDefined();
      expect(JSON.parse(String(patch?.[1]?.body))).toEqual({ partySize: 3 });
    });
  });

  it('takes a typed number of people, up to the seats of the slot', async () => {
    await openDialog();
    type(TEXT.people, '5');
    expect(seatsInput(TEXT.people)).toHaveValue('5');
    type(TEXT.people, '99');
    expect(seatsInput(TEXT.people)).toHaveValue('8');
  });
});
