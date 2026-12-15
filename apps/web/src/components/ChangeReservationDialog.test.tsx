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
  tables: 'Tables',
  choose: 'Choose the tables',
  keepAuto: 'Keep or assign automatically',
  save: 'Save changes',
  close: 'Close',
  discardTitle: 'Discard your changes?',
  discardText: 'The changes you made to this reservation will be lost.',
  keepEditing: 'Keep editing',
  discard: 'Discard',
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

async function openDialog(onClose: () => void = vi.fn()) {
  const fetchMock = stubApi({ '/api/staff/bookings/1': () => json(reservation) });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ToastProvider>
        <ChangeReservationDialog
          bookingId={1}
          tables={[table(1, 4, 2), table(2, 4, 4)]}
          onClose={onClose}
        />
      </ToastProvider>
    </QueryClientProvider>,
  );
  await screen.findByRole('button', { name: TEXT.save });
  return fetchMock;
}

const button = (name: string) => screen.getByRole('button', { name });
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

// The footer Close button, not the × of the dialogs (also named Close).
const footerClose = () => screen.getByText(TEXT.close, { selector: 'button' });
const question = () => screen.queryByRole('alertdialog', { name: TEXT.discardTitle });
const dialog = () => screen.getByRole('dialog', { name: 'Change reservation', hidden: true });

describe('ChangeReservationDialog, leaving with changes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('closes at once when nothing has changed', async () => {
    const onClose = vi.fn();
    await openDialog(onClose);
    fireEvent.click(footerClose());
    expect(question()).toBeNull();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('asks in a popup above the dialog, which cannot be used until it is answered', async () => {
    const onClose = vi.fn();
    await openDialog(onClose);
    fireEvent.click(button(TEXT.morePeople));
    fireEvent.click(footerClose());

    expect(question()).toHaveTextContent(TEXT.discardText);
    expect(dialog().parentElement?.inert).toBe(true);
    expect(screen.getByRole('button', { name: TEXT.keepEditing })).toHaveFocus();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('goes back to the changes with Keep editing, Escape or a click outside the popup', async () => {
    const onClose = vi.fn();
    await openDialog(onClose);
    fireEvent.click(button(TEXT.morePeople));

    const answers = [
      () => fireEvent.click(screen.getByRole('button', { name: TEXT.keepEditing })),
      () => fireEvent.keyDown(document, { key: 'Escape' }),
      () => fireEvent.click(question()!.parentElement!),
    ];
    for (const answer of answers) {
      fireEvent.click(footerClose());
      answer();
      expect(question()).toBeNull();
      expect(dialog().parentElement?.inert).toBe(false);
      expect(seatsInput(TEXT.people)).toHaveValue('3');
    }
    expect(onClose).not.toHaveBeenCalled();
  });

  it('asks also on Escape and on a click outside the dialog', async () => {
    await openDialog();
    fireEvent.click(button(TEXT.morePeople));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(question()).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: TEXT.keepEditing }));

    fireEvent.click(dialog().parentElement!);
    expect(question()).not.toBeNull();
  });

  it('closes the dialog with Discard', async () => {
    const onClose = vi.fn();
    await openDialog(onClose);
    fireEvent.click(button(TEXT.morePeople));
    fireEvent.click(footerClose());
    fireEvent.click(screen.getByRole('button', { name: TEXT.discard }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
