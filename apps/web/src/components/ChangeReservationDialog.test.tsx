import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  FloorTable,
  PartyRequirement,
  SlotSummary,
  StaffReservation,
} from '@mountain-hut/shared';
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
  loadingSlots: 'Loading time slots…',
  slotsError: 'Time slots could not be loaded. Please try again.',
  nothingChanged: 'Nothing has changed: the reservation is the same as before.',
  loadError: 'Booking not found',
  addNeed: 'Add a requirement',
  addAnotherNeed: 'Add another requirement',
  remove: 'Remove',
  updated: 'Reservation updated.',
  updatedWithEmail: 'Reservation updated. The hiker will get an email.',
  saving: 'Saving changes…',
  saveError: 'The reservation could not be changed. Please try again.',
  readError: 'The reservation could not be loaded. Please try again.',
  sessionExpired: 'The session has expired. Please sign in again.',
  moved: 'Reservation moved to Monday 21 December 2026, 12:00.',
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

const slot = (
  id: number,
  date: string,
  startTime: string,
  endTime: string,
  freeSeats: number,
  availability: SlotSummary['availability'] = 'AVAILABLE',
): SlotSummary => ({ id, date, startTime, endTime, freeSeats, availability });

// Slot 10 is the one of the reservation.
const slots: SlotSummary[] = [
  slot(10, '2026-12-20', '19:00', '21:00', 6),
  slot(11, '2026-12-20', '12:00', '14:00', 0, 'FULL'),
  // Too late for the hikers, not for the staff.
  slot(12, '2026-12-20', '14:30', '16:00', 4, 'TOO_LATE'),
  slot(14, '2026-12-21', '19:00', '21:00', 1),
  slot(13, '2026-12-21', '12:00', '14:00', 5),
  slot(15, '2026-12-22', '12:00', '14:00', 0, 'FULL'),
];

async function openDialog(
  onClose: () => void = vi.fn(),
  slotsAnswer: () => Response = () => json(slots),
  booked: StaffReservation = reservation,
) {
  const fetchMock = stubApi({
    '/api/staff/bookings/1': () => json(booked),
    '/api/slots': slotsAnswer,
  });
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
    { wrapper: MemoryRouter },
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

const sentChange = (fetchMock: ReturnType<typeof stubApi>): unknown => {
  const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH');
  return patch && JSON.parse(String(patch[1]?.body));
};
const radio = (name: string | RegExp) => screen.findByRole('radio', { name });

describe('ChangeReservationDialog, date and time', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('starts from the date and time of the reservation', async () => {
    await openDialog();
    expect(await radio('Sun 20 Dec')).toBeChecked();
    expect(await radio(/19:00/)).toBeChecked();
  });

  it('offers the slots closed for the hikers, not the full ones nor the days without seats', async () => {
    await openDialog();
    expect(await radio(/14:30/)).toBeEnabled();
    expect(await radio(/12:00.*Full/)).toBeDisabled();
    expect(screen.queryByRole('radio', { name: 'Tue 22 Dec' })).not.toBeInTheDocument();
  });

  it('moves to the first slot of another day, sends only the slot and says where', async () => {
    const onClose = vi.fn();
    const fetchMock = await openDialog(onClose);
    fireEvent.click(await radio('Mon 21 Dec'));
    expect(await radio(/12:00/)).toBeChecked();
    fireEvent.click(button(TEXT.save));
    await waitFor(() => expect(sentChange(fetchMock)).toEqual({ slotId: 13 }));
  });

  it('closes with a message that names the new date and time', async () => {
    const onClose = vi.fn();
    const fetchMock = await openDialog(onClose);
    const answer = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url, init) =>
      init?.method === 'PATCH' ? Promise.resolve(json({})) : answer(url, init),
    );
    fireEvent.click(await radio('Mon 21 Dec'));
    fireEvent.click(button(TEXT.save));
    expect(await screen.findByText(TEXT.moved)).toBeVisible();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('lowers the party to a smaller slot, and restores it when going back', async () => {
    const fetchMock = await openDialog();
    fireEvent.click(await radio('Mon 21 Dec'));
    expect(await radio(/19:00.*Only 1 seat/)).toBeEnabled();
    fireEvent.click(await radio(/19:00/));
    expect(seatsInput(TEXT.people)).toHaveValue('1');

    fireEvent.click(await radio('Sun 20 Dec'));
    expect(await radio(/19:00/)).toBeChecked();
    expect(seatsInput(TEXT.people)).toHaveValue('2');

    fireEvent.click(await radio('Mon 21 Dec'));
    fireEvent.click(await radio(/19:00/));
    fireEvent.click(button(TEXT.save));
    await waitFor(() => expect(sentChange(fetchMock)).toEqual({ slotId: 14, partySize: 1 }));
  });

  it('asks before discarding a new slot, not one that was put back', async () => {
    const onClose = vi.fn();
    await openDialog(onClose);
    fireEvent.click(await radio(/14:30/));
    fireEvent.click(footerClose());
    expect(question()).not.toBeNull();
    fireEvent.click(button(TEXT.keepEditing));

    fireEvent.click(await radio(/19:00/));
    fireEvent.click(footerClose());
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('still changes the people when the slots cannot be loaded', async () => {
    const fetchMock = await openDialog(vi.fn(), () => json({}, 500));
    expect(await screen.findByText(TEXT.slotsError)).toBeVisible();
    expect(screen.queryByText(TEXT.loadingSlots)).not.toBeInTheDocument();
    fireEvent.click(button(TEXT.morePeople));
    fireEvent.click(button(TEXT.save));
    await waitFor(() => expect(sentChange(fetchMock)).toEqual({ partySize: 3 }));
  });
});

describe('ChangeReservationDialog, saving and errors', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends nothing when nothing has changed', async () => {
    const fetchMock = await openDialog();
    fireEvent.click(button(TEXT.save));
    expect(await screen.findByText(TEXT.nothingChanged)).toBeVisible();
    expect(sentChange(fetchMock)).toBeUndefined();
  });

  it('sends nothing while a requirement is empty', async () => {
    const fetchMock = await openDialog();
    fireEvent.click(button(TEXT.addNeed));
    fireEvent.click(button(TEXT.save));
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(sentChange(fetchMock)).toBeUndefined();
  });

  it('shows the refusal of the API, with the new slot still chosen', async () => {
    const onClose = vi.fn();
    const fetchMock = await openDialog(onClose);
    const answer = fetchMock.getMockImplementation()!;
    const message = 'The hiker already has a booking for this slot';
    fetchMock.mockImplementation((url, init) =>
      init?.method === 'PATCH' ? Promise.resolve(json({ message }, 409)) : answer(url, init),
    );
    fireEvent.click(await radio(/14:30/));
    fireEvent.click(button(TEXT.save));
    expect(await screen.findByText(message)).toBeVisible();
    expect(await radio(/14:30/)).toBeChecked();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('says why the reservation cannot be loaded', async () => {
    stubApi({
      '/api/staff/bookings/1': () => json({ message: TEXT.loadError }, 404),
      '/api/slots': () => json(slots),
    });
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ToastProvider>
          <ChangeReservationDialog bookingId={1} tables={[]} onClose={vi.fn()} />
        </ToastProvider>
      </QueryClientProvider>,
      { wrapper: MemoryRouter },
    );
    expect(await screen.findByText(TEXT.loadError)).toBeVisible();
    expect(screen.queryByRole('button', { name: TEXT.save })).not.toBeInTheDocument();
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

// Answers the change; every other request keeps its answer.
const answerChange = (
  fetchMock: ReturnType<typeof stubApi>,
  response: () => Response | Promise<Response>,
) => {
  const answer = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation((url, init) =>
    init?.method === 'PATCH' ? Promise.resolve(response()) : answer(url, init),
  );
};
const nuts = { restrictions: [], allergies: true, description: 'nuts' };
const vegan: PartyRequirement = { restrictions: ['VEGAN'], allergies: false, description: '' };

describe('ChangeReservationDialog, dietary requirements', () => {
  const openWithNuts = () =>
    openDialog(vi.fn(), undefined, { ...reservation, requirements: [nuts] });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('starts from the requirements of the reservation', async () => {
    await openWithNuts();
    expect(screen.getByRole('textbox', { name: 'Other need' })).toHaveValue('nuts');
    expect(screen.getByRole('checkbox', { name: 'Allergy or intolerance' })).toBeChecked();
  });

  it('adds a requirement and sends the whole new list, without the people', async () => {
    const fetchMock = await openWithNuts();
    fireEvent.click(button(TEXT.addAnotherNeed));
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Vegan' })[1]!);
    fireEvent.click(button(TEXT.save));
    await waitFor(() => expect(sentChange(fetchMock)).toEqual({ requirements: [nuts, vegan] }));
  });

  it('changes a requirement', async () => {
    const fetchMock = await openWithNuts();
    type('Other need', 'shellfish');
    fireEvent.click(button(TEXT.save));
    await waitFor(() =>
      expect(sentChange(fetchMock)).toEqual({
        requirements: [{ ...nuts, description: 'shellfish' }],
      }),
    );
  });

  it('removes them all with an empty list', async () => {
    const fetchMock = await openWithNuts();
    fireEvent.click(button(TEXT.remove));
    fireEvent.click(button(TEXT.save));
    await waitFor(() => expect(sentChange(fetchMock)).toEqual({ requirements: [] }));
  });

  it('does not count a requirement that was put back as a change', async () => {
    const fetchMock = await openWithNuts();
    type('Other need', 'shellfish');
    type('Other need', 'nuts');
    fireEvent.click(button(TEXT.save));
    expect(await screen.findByText(TEXT.nothingChanged)).toBeVisible();
    expect(sentChange(fetchMock)).toBeUndefined();
  });
});

describe('ChangeReservationDialog, outcome of the change', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ['says that a hiker with an email will get one', 'mario@example.test', TEXT.updatedWithEmail],
    ['promises no email to a temporary hiker', null, TEXT.updated],
  ])('%s', async (_case, email, message) => {
    const onClose = vi.fn();
    const fetchMock = await openDialog(onClose, undefined, {
      ...reservation,
      hiker: { ...reservation.hiker, email },
    });
    answerChange(fetchMock, () => json({}));
    fireEvent.click(button(TEXT.morePeople));
    fireEvent.click(button(TEXT.save));
    expect(await screen.findByText(message)).toBeVisible();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('stays open while the change is being saved, and cannot send it twice', async () => {
    const onClose = vi.fn();
    const fetchMock = await openDialog(onClose);
    let finish!: (response: Response) => void;
    answerChange(
      fetchMock,
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
    );
    fireEvent.click(button(TEXT.morePeople));
    fireEvent.click(button(TEXT.save));

    expect(await screen.findByRole('button', { name: TEXT.saving })).toBeDisabled();
    // Checked one by one: Escape would also close a popup opened by the click.
    fireEvent.click(footerClose());
    expect(question()).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(question()).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    finish(json({}));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  it.each([
    ['the session has expired', 401, TEXT.sessionExpired],
    ['the server fails', 500, TEXT.saveError],
    ['the slot has started meanwhile', 422, 'The slot has already started'],
  ])('keeps the changes and says why when %s', async (_case, status, message) => {
    const onClose = vi.fn();
    const fetchMock = await openDialog(onClose);
    answerChange(fetchMock, () => json({ message: 'The slot has already started' }, status));
    fireEvent.click(button(TEXT.morePeople));
    fireEvent.click(button(TEXT.save));
    // The whole alert: "sign in" is a link inside the message of an expired session.
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(seatsInput(TEXT.people)).toHaveValue('3');
    expect(onClose).not.toHaveBeenCalled();

    // The message is about the old try: it goes at the next edit.
    fireEvent.click(button(TEXT.morePeople));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('hides the technical message when the reservation cannot be read (500)', async () => {
    stubApi({
      '/api/staff/bookings/1': () => json({ message: 'database down' }, 500),
      '/api/slots': () => json(slots),
    });
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ToastProvider>
          <ChangeReservationDialog bookingId={1} tables={[]} onClose={vi.fn()} />
        </ToastProvider>
      </QueryClientProvider>,
      { wrapper: MemoryRouter },
    );
    expect(await screen.findByText(TEXT.readError)).toBeVisible();
    expect(screen.queryByText('database down')).not.toBeInTheDocument();
  });
});

describe('ChangeReservationDialog, who and when', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows the hiker with the phone, the day and the time', async () => {
    await openDialog(vi.fn(), undefined, {
      ...reservation,
      hiker: { ...reservation.hiker, phone: '+39 333 1234567' },
    });
    expect(dialog()).toHaveTextContent('Mario Rossi · +39 333 1234567');
    expect(dialog()).toHaveTextContent('Sunday 20 December 2026, 19:00–21:00');
  });

  it('takes the focus and gives it back when it closes', async () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    try {
      opener.focus();
      await openDialog();
      expect(dialog()).toHaveFocus();
      cleanup();
      expect(opener).toHaveFocus();
    } finally {
      opener.remove();
    }
  });
});
