import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FloorTable, StaffReservation } from '@mountain-hut/shared';
import { json, stubApi } from '../test/app.tsx';
import { ChangeReservationDialog } from './ChangeReservationDialog.tsx';
import { ToastProvider } from './Toast.tsx';

const TEXT = {
  choose: 'Choose the tables',
  people: 'Number of people',
  morePeople: 'More guests',
  fewer1: 'Fewer seats at table 1',
  more1: 'More seats at table 1',
  more2: 'More seats at table 2',
  table1: 'Table 1',
  table2: 'Table 2',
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

async function openTables() {
  stubApi({ '/api/staff/bookings/1': () => json(reservation) });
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
  fireEvent.click(await screen.findByRole('radio', { name: TEXT.choose }));
}

const button = (name: string) => screen.getByRole('button', { name });
const seatsInput = (name: string) => screen.getByRole('textbox', { name });
const type = (name: string, value: string) =>
  fireEvent.change(seatsInput(name), { target: { value } });

describe('ChangeReservationDialog, tables chosen by hand', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('adds no seat while the whole party is seated', async () => {
    await openTables();
    expect(button(TEXT.more1)).toBeDisabled();
    expect(button(TEXT.more2)).toBeDisabled();
  });

  it('adds only the people left without a seat', async () => {
    await openTables();
    fireEvent.click(button(TEXT.fewer1));
    fireEvent.click(button(TEXT.more2));
    expect(button(TEXT.more1)).toBeDisabled();
    expect(button(TEXT.more2)).toBeDisabled();
  });

  it('lets a new person be seated', async () => {
    await openTables();
    fireEvent.click(button(TEXT.morePeople));
    expect(button(TEXT.more2)).toBeEnabled();
  });

  it('limits a typed number to the people left without a seat', async () => {
    await openTables();
    type(TEXT.table2, '3');
    expect(seatsInput(TEXT.table2)).toHaveValue('0');
    type(TEXT.table1, '1');
    type(TEXT.table2, '3');
    expect(seatsInput(TEXT.table2)).toHaveValue('1');
  });

  it('limits a typed number to the free seats of the table', async () => {
    await openTables();
    for (let i = 0; i < 5; i += 1) fireEvent.click(button(TEXT.morePeople));
    type(TEXT.table2, '7');
    expect(seatsInput(TEXT.table2)).toHaveValue('4');
  });

  it('ignores what is not a digit and shows 0 again when left empty', async () => {
    await openTables();
    type(TEXT.table1, 'a');
    type(TEXT.table1, '');
    expect(seatsInput(TEXT.table1)).toHaveValue('');
    fireEvent.blur(seatsInput(TEXT.table1));
    expect(seatsInput(TEXT.table1)).toHaveValue('0');
  });

  it('takes a typed number of people, up to the seats of the slot', async () => {
    await openTables();
    type(TEXT.people, '5');
    expect(seatsInput(TEXT.people)).toHaveValue('5');
    type(TEXT.people, '99');
    expect(seatsInput(TEXT.people)).toHaveValue('8');
  });
});
