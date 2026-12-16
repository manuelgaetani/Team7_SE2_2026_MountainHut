import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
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
  fewerPeople: 'Fewer guests',
  save: 'Save changes',
  saving: 'Saving changes…',
  close: 'Close',
  discardTitle: 'Discard your changes?',
  discardText: 'The changes you made to this reservation will be lost.',
  keepEditing: 'Keep editing',
  discard: 'Discard',
  loading: 'Loading the reservation…',
  loadFailed: 'The reservation could not be loaded. Please try again.',
  saveFailed: 'The reservation could not be changed. Please try again.',
  sessionExpired: 'The session has expired. Please sign in again.',
  nothingChanged: 'Nothing has changed: the reservation is the same as before.',
  updated: 'Reservation updated.',
  updatedWithEmail: 'Reservation updated. The hiker will get an email.',
  addRequirement: 'Add a requirement',
  needMissing: 'Choose at least one need, or remove this requirement.',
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

// Every request on the reservation gets this answer: both the read and the change.
function renderDialog(answer: () => Response, onClose: () => void = vi.fn()) {
  const fetchMock = stubApi({ '/api/staff/bookings/1': answer });
  const view = render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <ToastProvider>
          <ChangeReservationDialog
            bookingId={1}
            tables={[table(1, 4, 2), table(2, 4, 4)]}
            onClose={onClose}
          />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { fetchMock, ...view };
}

async function openDialog(
  onClose: () => void = vi.fn(),
  overrides: Partial<StaffReservation> = {},
) {
  const { fetchMock } = renderDialog(() => json({ ...reservation, ...overrides }), onClose);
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

const VEGAN = { restrictions: ['VEGAN' as const], allergies: false, description: '' };
const NUTS = { restrictions: [], allergies: true, description: 'nuts' };

const save = () => fireEvent.click(button(TEXT.save));
const changes = (fetchMock: ReturnType<typeof stubApi>) =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method === 'PATCH')
    .map(([, init]) => JSON.parse(String(init?.body)) as unknown);

describe('ChangeReservationDialog, reading the reservation (R9)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows a status, and no form, while the reservation is loading', () => {
    renderDialog(() => json(reservation));
    expect(screen.getByRole('status')).toHaveTextContent(TEXT.loading);
    expect(screen.queryByRole('button', { name: TEXT.save })).not.toBeInTheDocument();
  });

  it('shows the hiker, the phone, the slot and the people', async () => {
    await openDialog(vi.fn(), { hiker: { ...reservation.hiker, phone: '3331234567' } });
    expect(dialog()).toHaveTextContent('Mario Rossi · 3331234567');
    expect(dialog()).toHaveTextContent('19:00–21:00');
    expect(seatsInput(TEXT.people)).toHaveValue('2');
    // 2 + 4 free seats, plus the 2 of the reservation itself.
    expect(screen.getByText('Up to 8 in this slot')).toBeInTheDocument();
  });

  it('shows the requirements already stored', async () => {
    await openDialog(vi.fn(), { requirements: [VEGAN, NUTS] });
    const rows = screen.getAllByTestId('requirement-row');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByRole('checkbox', { name: 'Vegan' })).toBeChecked();
    expect(within(rows[1]!).getByRole('textbox', { name: 'Other need' })).toHaveValue('nuts');
  });

  it.each([
    ['the reason of the API', 404, 'Booking not found', 'Booking not found'],
    ['a generic error on a 500', 500, 'boom', TEXT.loadFailed],
    ['the expired session', 401, 'Not authenticated', TEXT.sessionExpired],
  ])('shows %s when it cannot be loaded', async (_case, status, message, shown) => {
    renderDialog(() => json({ message }, status));
    expect(await screen.findByRole('alert')).toHaveTextContent(shown);
    expect(screen.queryByRole('button', { name: TEXT.save })).not.toBeInTheDocument();
  });

  it('takes the focus and gives it back when it closes', async () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const { unmount } = renderDialog(() => json(reservation));
    expect(dialog()).toHaveFocus();
    await screen.findByRole('button', { name: TEXT.save });
    unmount();
    expect(opener).toHaveFocus();
    opener.remove();
  });
});

describe('ChangeReservationDialog, what is sent (R3, R4)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('removes people', async () => {
    const fetchMock = await openDialog();
    fireEvent.click(button(TEXT.fewerPeople));
    save();
    await waitFor(() => expect(changes(fetchMock)).toEqual([{ partySize: 1 }]));
  });

  it('adds a requirement and leaves the people out', async () => {
    const fetchMock = await openDialog();
    fireEvent.click(button(TEXT.addRequirement));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Vegan' }));
    save();
    await waitFor(() => expect(changes(fetchMock)).toEqual([{ requirements: [VEGAN] }]));
  });

  it('sends the whole new list when one requirement is removed', async () => {
    const fetchMock = await openDialog(vi.fn(), { requirements: [VEGAN, NUTS] });
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]!);
    save();
    await waitFor(() => expect(changes(fetchMock)).toEqual([{ requirements: [NUTS] }]));
  });

  it('sends an empty list when the last requirement is removed', async () => {
    const fetchMock = await openDialog(vi.fn(), { requirements: [VEGAN] });
    fireEvent.click(button('Remove'));
    save();
    await waitFor(() => expect(changes(fetchMock)).toEqual([{ requirements: [] }]));
  });

  it('sends people and requirements together', async () => {
    const fetchMock = await openDialog(vi.fn(), { requirements: [NUTS] });
    type(TEXT.people, '6');
    type('Other need', '  shellfish ');
    save();
    await waitFor(() =>
      expect(changes(fetchMock)).toEqual([
        { partySize: 6, requirements: [{ ...NUTS, description: 'shellfish' }] },
      ]),
    );
  });

  it('sends nothing when the changes were reverted, until something changes again', async () => {
    const onClose = vi.fn();
    const fetchMock = await openDialog(onClose);
    fireEvent.click(button(TEXT.morePeople));
    fireEvent.click(button(TEXT.fewerPeople));
    save();
    expect(screen.getByRole('alert')).toHaveTextContent(TEXT.nothingChanged);
    expect(changes(fetchMock)).toEqual([]);

    fireEvent.click(button(TEXT.morePeople));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(button(TEXT.fewerPeople));
    // Nothing would be lost: no question.
    fireEvent.click(footerClose());
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('sends nothing while a requirement is incomplete, and marks it until it is edited', async () => {
    const fetchMock = await openDialog();
    fireEvent.click(button(TEXT.addRequirement));
    save();
    expect(screen.getByRole('alert')).toHaveTextContent(TEXT.needMissing);
    expect(changes(fetchMock)).toEqual([]);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Vegan' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('ChangeReservationDialog, outcome of the change (R5-R8)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ['tells that the hiker gets an email', 'mario@example.test', TEXT.updatedWithEmail],
    ['promises no email to a hiker without one', null, TEXT.updated],
  ])('%s', async (_case, email, message) => {
    const onClose = vi.fn();
    await openDialog(onClose, { hiker: { ...reservation.hiker, email } });
    fireEvent.click(button(TEXT.morePeople));
    save();
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it.each([
    [403, 'Operation not allowed for your role', 'Operation not allowed for your role'],
    [404, 'Booking not found', 'Booking not found'],
    [409, 'A cancelled booking cannot be changed', 'A cancelled booking cannot be changed'],
    [422, 'The slot has already started', 'The slot has already started'],
    [500, 'boom', TEXT.saveFailed],
    [401, 'Not authenticated', TEXT.sessionExpired],
  ])('stays open with the changes when the API answers %i', async (status, message, shown) => {
    const onClose = vi.fn();
    const fetchMock = await openDialog(onClose);
    fireEvent.click(button(TEXT.morePeople));
    fetchMock.mockImplementationOnce(() => Promise.resolve(json({ message }, status)));
    save();
    expect(await screen.findByRole('alert')).toHaveTextContent(shown);
    expect(seatsInput(TEXT.people)).toHaveValue('3');
    expect(button(TEXT.save)).toBeEnabled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('can be neither closed nor saved twice while the change is being saved', async () => {
    const onClose = vi.fn();
    const fetchMock = await openDialog(onClose);
    fireEvent.click(button(TEXT.morePeople));
    fetchMock.mockImplementationOnce(() => new Promise<Response>(() => {}));
    save();

    expect(await screen.findByRole('button', { name: TEXT.saving })).toBeDisabled();
    fireEvent.click(footerClose());
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(dialog().parentElement!);
    expect(question()).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(changes(fetchMock)).toHaveLength(1);
  });
});
