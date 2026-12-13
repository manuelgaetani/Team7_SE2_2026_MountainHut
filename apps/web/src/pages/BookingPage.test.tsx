import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBookingSchema, MAX_REQUIREMENTS_LENGTH } from '@mountain-hut/shared';
import type { SlotSummary } from '@mountain-hut/shared';
import { routes } from '../router.tsx';

// All the texts of the page used by the tests live here: if a label changes in
// BookingPage.tsx, this is the only place to update.
// "confirmed" = taken from the rendered DOM; "check" = verify against BookingPage.tsx.
const TEXT = {
  submit: 'Book your table', // confirmed
  moreGuests: 'More guests', // check: the aria-label of the "+" button must be changed to this
  fewerGuests: 'Fewer guests', // confirmed
  signInPrompt: /to book a table/, // check
  signInLink: 'Sign in', // check
  bookingFailed: 'Booking failed', // check
  noSlots: 'At the moment there are no available time slots.',
  sessionExpired: 'The session has expired. Please sign in again.',
  summary: 'Tue 15 Jan · 19:00 · 3 people',
  tables: 'Table 1 (2 seats), Table 2 (1 seat)', // check
  oneSeat: 'Table 1 (1 seat)', // check
} as const;

const user = { id: 1, email: 'hiker@example.test', role: 'HIKER' };
const slot: SlotSummary = {
  id: 1,
  date: '2030-01-15',
  startTime: '19:00',
  endTime: '21:00',
  freeSeats: 6,
  availability: 'AVAILABLE',
};
// A new booking is created as PENDING: it is confirmed later.
const booking = {
  id: 9,
  slotId: 1,
  partySize: 3,
  status: 'PENDING',
  tables: [
    { tableNumber: 1, assignedSeats: 2 },
    { tableNumber: 2, assignedSeats: 1 },
  ],
};

const DEFAULT_GUESTS = 2;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

interface Api {
  me?: () => Response;
  slots?: () => Response;
  book?: () => Response;
  menu?: () => Response;
}

function stubApi({
  me = () => json(user),
  slots = () => json([slot]),
  book = () => json(booking, 201),
  menu = () => json({ message: 'This slot has no menu' }, 404),
}: Api) {
  const fetchMock = vi.fn((url: string) => {
    if (url === '/api/auth/me') return Promise.resolve(me());
    if (url === '/api/auth/refresh') return Promise.resolve(json({}, 401));
    if (url === '/api/slots') return Promise.resolve(slots());
    if (url === '/api/bookings') return Promise.resolve(book());
    // MH-10: the menu of the chosen slot; empty by default.
    if (/^\/api\/slots\/\d+\/menu$/.test(url)) {
      return Promise.resolve(menu());
    }
    return Promise.reject(new Error(`Unexpected request ${url}`));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderPage(path = '/book') {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const clickGuests = (name: typeof TEXT.moreGuests | typeof TEXT.fewerGuests) =>
  fireEvent.click(screen.getByRole('button', { name }));

// The first day is already selected: only guests and time need to be chosen.
async function fillForm(guests = 3) {
  await screen.findByRole('radio', { name: /^19:00–/ });
  for (let n = DEFAULT_GUESTS; n < guests; n++) clickGuests(TEXT.moreGuests);
  for (let n = DEFAULT_GUESTS; n > guests; n--) clickGuests(TEXT.fewerGuests);
  fireEvent.click(screen.getByRole('radio', { name: /^19:00–/ }));
}

const submit = () => fireEvent.click(screen.getByRole('button', { name: TEXT.submit }));

// Each requirement is a group named "Requirement n": one checkbox per need of the hut, and
// "Other", which shows an "Other need" field with an "Allergy or intolerance" checkbox.
const requirementRow = (n: number) =>
  within(screen.getByRole('group', { name: `Requirement ${n}` }));
const pickNeed = (n: number, name: string) =>
  fireEvent.click(requirementRow(n).getByRole('checkbox', { name }));
const typeRequirement = (n: number, value: string) => {
  if (!requirementRow(n).queryByRole('textbox', { name: 'Other need' })) pickNeed(n, 'Other');
  fireEvent.change(requirementRow(n).getByRole('textbox', { name: 'Other need' }), {
    target: { value },
  });
};
const tickAllergies = (n: number) => pickNeed(n, 'Allergy or intolerance');

describe('BookingPage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('asks to sign in when there is no session', async () => {
    stubApi({ me: () => json({}, 401) });
    renderPage();
    expect(await screen.findByText(TEXT.signInPrompt)).toBeInTheDocument();
    const guest = screen.getByRole('region', { name: 'Sign in to reserve your table' });
    expect(guest).toHaveTextContent('Sign in to book a table.');
    // Signing in and registering come back to the booking page.
    expect(within(guest).getByRole('link', { name: /Sign in/ })).toHaveAttribute(
      'href',
      '/login?next=%2Fbook',
    );
    expect(within(guest).getByRole('link', { name: 'Register' })).toHaveAttribute(
      'href',
      '/register?next=%2Fbook',
    );
    expect(within(guest).getByRole('link', { name: 'Check availability' })).toHaveAttribute(
      'href',
      '/availability',
    );
    expect(within(guest).getByRole('link', { name: 'Meal times & menu' })).toHaveAttribute(
      'href',
      '/meals',
    );
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
  });

  it('keeps the date, time and party of the address through sign in', async () => {
    stubApi({ me: () => json({}, 401) });
    const booking = '/book?date=2026-11-28&time=12%3A00&partySize=2';
    renderPage(booking);
    const guest = await screen.findByRole('region', { name: 'Sign in to reserve your table' });
    const next = new URLSearchParams({ next: booking }).toString();
    expect(within(guest).getByRole('link', { name: /Sign in/ })).toHaveAttribute(
      'href',
      `/login?${next}`,
    );
    expect(within(guest).getByRole('link', { name: 'Register' })).toHaveAttribute(
      'href',
      `/register?${next}`,
    );
  });

  it.each(['EMPLOYEE', 'WARDEN'] as const)(
    'tells a %s that staff accounts cannot book a table',
    async (role) => {
      const fetchMock = stubApi({ me: () => json({ ...user, role }) });
      renderPage();
      expect(await screen.findByText('Staff accounts cannot book a table.')).toBeVisible();
      expect(fetchMock).not.toHaveBeenCalledWith('/api/slots', expect.anything());
      expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    },
  );

  it('says so when there are no slots', async () => {
    stubApi({ slots: () => json([]) });
    renderPage();
    expect(await screen.findByText(TEXT.noSlots)).toBeInTheDocument();
  });

  it('shows an error when the slots cannot be loaded', async () => {
    stubApi({ slots: () => json({}, 500) });
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.bookingFailed);
  });

  it('disables the slots that cannot be booked', async () => {
    stubApi({
      slots: () =>
        json([
          { ...slot, freeSeats: 1 },
          { ...slot, id: 2, startTime: '12:00', endTime: '14:00', availability: 'FULL' },
          { ...slot, id: 3, startTime: '08:00', endTime: '09:00', availability: 'TOO_LATE' },
        ]),
    });
    renderPage();
    expect(await screen.findByRole('radio', { name: /^19:00–/ })).toBeEnabled();
    expect(screen.getByRole('radio', { name: /^12:00–/ })).toBeDisabled();
    expect(screen.getByRole('radio', { name: /^08:00–/ })).toBeDisabled();
  });

  it('disables the slots with fewer free seats than guests', async () => {
    stubApi({
      slots: () =>
        json([slot, { ...slot, id: 2, startTime: '20:00', endTime: '22:00', freeSeats: 2 }]),
    });
    renderPage();
    expect(await screen.findByRole('radio', { name: /^20:00–/ })).toBeEnabled();
    clickGuests(TEXT.moreGuests);
    expect(screen.getByRole('radio', { name: /^20:00–/ })).toBeDisabled();
    expect(screen.getByRole('radio', { name: /^19:00–/ })).toBeEnabled();
  });

  it('keeps the booking button disabled until a time is chosen', async () => {
    const fetchMock = stubApi({});
    renderPage();
    const button = await screen.findByRole('button', { name: TEXT.submit });
    expect(button).toBeDisabled();
    const reactPropsKey = Object.keys(button).find((k) => k.startsWith('__reactProps$'));
    if (reactPropsKey) {
      (button as unknown as Record<string, { onClick?: () => void }>)[reactPropsKey]?.onClick?.();
    }
    expect(fetchMock).not.toHaveBeenCalledWith('/api/bookings', expect.anything());
    fireEvent.click(screen.getByRole('radio', { name: /^19:00–/ }));
    expect(button).toBeEnabled();
    expect(fetchMock).not.toHaveBeenCalledWith('/api/bookings', expect.anything());
  });

  it('sends the booking request and shows that it is waiting for confirmation', async () => {
    const fetchMock = stubApi({});
    renderPage();
    await fillForm();
    submit();
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Booking request sent');
    expect(dialog).toHaveTextContent('Awaiting confirmation');
    expect(dialog).toHaveTextContent(TEXT.summary);
    expect(screen.getByText(TEXT.tables)).toBeInTheDocument();
    const call = fetchMock.mock.calls.find(([url]) => url === '/api/bookings') as unknown as [
      string,
      { body: string },
    ];
    expect(JSON.parse(call[1].body)).toEqual({ slotId: 1, partySize: 3 });

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: TEXT.submit })).toBeDisabled();
  });

  it('uses the singular for one seat', async () => {
    stubApi({
      book: () =>
        json({ ...booking, partySize: 1, tables: [{ tableNumber: 1, assignedSeats: 1 }] }, 201),
    });
    renderPage();
    await fillForm(1);
    submit();
    expect(await screen.findByText(TEXT.oneSeat)).toBeInTheDocument();
  });

  it('shows the reason given by the API', async () => {
    const message = 'You already have a booking for this slot';
    stubApi({ book: () => json({ message }, 409) });
    renderPage();
    await fillForm();
    submit();
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('asks to sign in again when the session has expired', async () => {
    stubApi({ book: () => json({ message: 'Not authenticated' }, 401) });
    renderPage();
    await fillForm();
    submit();
    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.sessionExpired);
  });

  it('shows a generic error for an unexpected failure', async () => {
    stubApi({ book: () => json({ message: 'boom' }, 500) });
    renderPage();
    await fillForm();
    submit();
    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.bookingFailed);
  });

  it('shows a validation error if booking payload fails schema validation', async () => {
    stubApi({});
    renderPage();
    await fillForm();
    const parseSpy = vi.spyOn(createBookingSchema, 'safeParse').mockReturnValueOnce({
      success: false,
      error: { issues: [], name: 'ZodError' } as unknown as ReturnType<
        typeof createBookingSchema.safeParse
      > extends { success: false; error: infer E }
        ? E
        : never,
    });

    submit();
    expect(
      await screen.findByText('Choose a date, time, and number of people.'),
    ).toBeInTheDocument();
    parseSpy.mockRestore();
  });

  it('shows the confirmation once, with no duplicated recap or promo aside', async () => {
    stubApi({});
    renderPage();
    await fillForm();
    expect(screen.getAllByText(/A table is waiting for you at/)).toHaveLength(1);
    expect(screen.queryByText('An Alpine Experience')).not.toBeInTheDocument();
  });

  it('titles the summary "Your booking" and words the policy in terms of the slot', async () => {
    stubApi({});
    renderPage();
    await fillForm();
    const summary = within(screen.getByRole('complementary', { name: 'Booking Summary' }));
    expect(summary.getByRole('heading', { name: 'Your booking' })).toBeInTheDocument();
    expect(
      summary.getByText('You can book up to 2 hours before the slot starts'),
    ).toBeInTheDocument();
  });

  it('renders the form error before the booking button', async () => {
    stubApi({ book: () => json({ message: 'Slot is full' }, 409) });
    renderPage();
    await fillForm();
    submit();
    const alert = await screen.findByRole('alert');
    const cta = screen.getByRole('button', { name: TEXT.submit });
    expect(alert.compareDocumentPosition(cta) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('allows switching between available dates', async () => {
    const slotDay2: SlotSummary = {
      ...slot,
      id: 2,
      date: '2030-01-16',
      startTime: '12:00',
      endTime: '14:00',
    };
    stubApi({ slots: () => json([slot, slotDay2]) });
    renderPage();

    expect(await screen.findByRole('radio', { name: /^19:00–/ })).toBeInTheDocument();

    const day2Radio = screen.getByRole('radio', { name: /16/ });
    fireEvent.click(day2Radio);

    expect(await screen.findByRole('radio', { name: /^12:00–/ })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /^19:00–/ })).not.toBeInTheDocument();
  });

  it.each(['EMPLOYEE', 'WARDEN'])('tells a %s that staff accounts cannot book', async (role) => {
    const fetchMock = stubApi({ me: () => json({ ...user, role }) });
    renderPage();
    expect(await screen.findByText('Staff accounts cannot book a table.')).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith('/api/slots', expect.anything());
  });

  it('shows no requirements by default and sends none', async () => {
    const fetchMock = stubApi({});
    renderPage();
    await fillForm();
    expect(screen.queryByRole('textbox', { name: 'Other need' })).not.toBeInTheDocument();
    submit();
    await screen.findByRole('dialog');
    const call = fetchMock.mock.calls.find(([url]) => url === '/api/bookings') as unknown as [
      string,
      { body: string },
    ];
    expect(JSON.parse(call[1].body)).toEqual({ slotId: 1, partySize: 3 });
  });

  it('sends every requirement with its allergies flag', async () => {
    const fetchMock = stubApi({});
    renderPage();
    await fillForm();

    fireEvent.click(screen.getByRole('button', { name: 'Add a requirement' }));
    typeRequirement(1, '  1 vegan, peanut allergy ');
    tickAllergies(1);

    fireEvent.click(screen.getByRole('button', { name: 'Add another requirement' }));
    typeRequirement(2, '2 vegetarians');

    submit();
    await screen.findByRole('dialog');
    const call = fetchMock.mock.calls.find(([url]) => url === '/api/bookings') as unknown as [
      string,
      { body: string },
    ];
    expect(JSON.parse(call[1].body)).toEqual({
      slotId: 1,
      partySize: 3,
      requirements: [
        { restrictions: [], allergies: true, description: '1 vegan, peanut allergy' },
        { restrictions: [], allergies: false, description: '2 vegetarians' },
      ],
    });
  });

  it('sends the needs picked from the list, with no free text', async () => {
    const fetchMock = stubApi({});
    renderPage();
    await fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Add a requirement' }));
    pickNeed(1, 'Vegan');
    pickNeed(1, 'Gluten-free');
    submit();
    const dialog = await screen.findByRole('dialog');
    const call = fetchMock.mock.calls.find(([url]) => url === '/api/bookings') as unknown as [
      string,
      { body: string },
    ];
    expect(JSON.parse(call[1].body).requirements).toEqual([
      { restrictions: ['GLUTEN_FREE', 'VEGAN'], allergies: false, description: '' },
    ]);
    // Gluten-free is an allergen: the kitchen sees its tag marked with allergy colours.
    expect(
      within(dialog)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Gluten-freeVegan']);
    expect(within(dialog).getByText('Gluten-free').closest('span')).toHaveClass(
      'diet-tag--without',
    );
  });

  it('summarises the requirements in the side panel', async () => {
    stubApi({});
    renderPage();
    await fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Add a requirement' }));
    typeRequirement(1, '1 shellfish allergy');
    tickAllergies(1);
    const summary = within(screen.getByRole('complementary', { name: 'Booking Summary' }));
    expect(summary.getByText('Requirements:')).toBeInTheDocument();
    const tag = summary.getByText('1 shellfish allergy').closest('span');
    expect(tag).toHaveClass('diet-tag', 'diet-tag--without');
  });

  it('does not send the booking when a requirement is empty', async () => {
    const fetchMock = stubApi({});
    renderPage();
    await fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Add a requirement' }));
    submit();
    const row = within(screen.getByTestId('requirement-row'));
    expect(await row.findByRole('alert')).toHaveTextContent(
      'Choose at least one need, or remove this requirement.',
    );
    expect(screen.getByRole('group', { name: 'Requirement 1' })).toHaveAccessibleDescription(
      'Choose at least one need, or remove this requirement.',
    );
    // Only the row shows the error: no second, form-level alert.
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalledWith('/api/bookings', expect.anything());
  });

  it('clears the requirements after the confirmation dialog is closed', async () => {
    stubApi({});
    renderPage();
    await fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Add a requirement' }));
    typeRequirement(1, 'vegan');
    submit();
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('textbox', { name: 'Other need' })).not.toBeInTheDocument();
  });
  it('lists the requirements in the confirmation dialog, marking the allergies', async () => {
    stubApi({});
    renderPage();
    await fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Add a requirement' }));
    typeRequirement(1, ' 1 shellfish allergy ');
    tickAllergies(1);
    fireEvent.click(screen.getByRole('button', { name: 'Add another requirement' }));
    typeRequirement(2, '2 vegetarians');
    submit();
    const dialog = await screen.findByRole('dialog');
    const items = within(dialog).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(['1 shellfish allergy', '2 vegetarians']);
    expect(items[0].querySelector('.diet-tag--without')).toHaveTextContent('1 shellfish allergy');
    expect(items[1].querySelector('.diet-tag--without')).toBeNull();
  });

  it('does not send the booking when a requirement is too long', async () => {
    const fetchMock = stubApi({});
    renderPage();
    await fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Add a requirement' }));
    typeRequirement(1, 'a'.repeat(MAX_REQUIREMENTS_LENGTH + 1));
    submit();
    const row = within(screen.getByTestId('requirement-row'));
    expect(await row.findByRole('alert')).toHaveTextContent(
      `A requirement can be at most ${MAX_REQUIREMENTS_LENGTH} characters.`,
    );
    expect(fetchMock).not.toHaveBeenCalledWith('/api/bookings', expect.anything());
  });

  it('accepts a requirement of exactly the maximum length', async () => {
    const fetchMock = stubApi({});
    renderPage();
    await fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Add a requirement' }));
    typeRequirement(1, 'a'.repeat(MAX_REQUIREMENTS_LENGTH));
    submit();
    await screen.findByRole('dialog');
    expect(fetchMock).toHaveBeenCalledWith('/api/bookings', expect.anything());
  });

  it('prefills date, slot, and guests from the availability link query params', async () => {
    const fetchMock = stubApi({});
    renderPage('/book?date=2030-01-15&time=19:00&partySize=3');

    const slotRadio = await screen.findByRole('radio', { name: /^19:00–/ });
    expect(slotRadio).toBeChecked();
    expect(screen.getByText('A table is waiting for you at 19:00')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: TEXT.submit })).toBeEnabled();

    submit();
    await screen.findByRole('dialog');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/bookings',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ slotId: 1, partySize: 3 }),
      }),
    );
  });

  it('leaves the slot unselected when the query draft time does not match any slot', async () => {
    stubApi({});
    renderPage('/book?date=2030-01-15&time=22:00&partySize=3');

    const slotRadio = await screen.findByRole('radio', { name: /^19:00–/ });
    expect(slotRadio).not.toBeChecked();
    expect(screen.getByRole('button', { name: TEXT.submit })).toBeDisabled();
  });

  it('takes a typed number of people, up to the free seats of the day', async () => {
    stubApi({});
    renderPage();
    const people = await screen.findByRole('textbox', {
      name: 'How many people are in your party?',
    });

    fireEvent.change(people, { target: { value: '999' } });

    expect(people).toHaveValue(String(slot.freeSeats));
  });

  it('opens the slot menu in a modal from the See the menu button once a slot is chosen', async () => {
    stubApi({
      menu: () =>
        json({
          slotId: 1,
          text: '## Primi\n\n### Polenta concia · € 12\n*Polenta with cheese*\nMarks: Dairy',
          updatedAt: '2030-01-10T09:00:00.000Z',
        }),
    });
    renderPage();
    await screen.findByRole('radio', { name: /^19:00–/ });

    // No slot chosen yet: the button is not shown.
    expect(screen.queryByRole('button', { name: 'See the menu' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: /^19:00–/ }));
    fireEvent.click(screen.getByRole('button', { name: 'See the menu' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Time slot menu')).toBeVisible();
    expect(await within(dialog).findByText('Polenta concia')).toBeVisible();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
