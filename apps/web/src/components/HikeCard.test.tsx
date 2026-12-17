import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HikeHiker, RegisteredHike } from '@mountain-hut/shared';
import type { HikeState } from '../lib/hikeState.ts';
import { HikeCard } from './HikeCard.tsx';
import { ToastProvider } from './Toast.tsx';

const TEXT = {
  checkIn: 'Check in',
  checkingIn: 'Checking in…',
  recorded: 'Check-in recorded: Monte Vettore.',
  checkedIn: 'Checked in',
  failed: 'The check-in could not be recorded. Please try again.',
  sessionExpired: 'The session has expired. Please sign in again.',
} as const;

// A hike out on Thursday 26 November 2026, 07:00 to 17:00 hut time.
const hike = (patch: Partial<RegisteredHike> = {}): RegisteredHike => ({
  id: 12,
  destination: 'Monte Vettore',
  route: 'From Forca di Presta',
  passagePoints: [],
  departureDate: '2026-11-26',
  departureTime: '07:00',
  returnDate: '2026-11-26',
  returnTime: '17:00',
  predefinedHikeId: null,
  checkedInAt: null,
  completedAt: null,
  cancelled: false,
  ...patch,
});
// 10:00 local time: 7 hours before the expected return.
const NOW = new Date(2026, 10, 26, 10, 0);

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

// A response the test releases when it wants, to see the card while the request is pending.
function held() {
  let release: (response: Response) => void = () => undefined;
  const answer = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return { answer, release };
}

function stubFetch(handler: (url: string) => Promise<Response>) {
  const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>((url) =>
    handler(url),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderCards(children: ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>,
  );
}

const card = (name = 'Monte Vettore') => within(screen.getByRole('article', { name }));
const checkInButton = (name?: string) => card(name).queryByRole('button', { name: /^Check/ });

describe('HikeCard (MH-21)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('state and time left', () => {
    it.each<[HikeState, string]>([
      ['PLANNED', 'Planned'],
      ['NO_CHECK_IN', 'No check-in'],
      ['UNDER_WAY', 'Under way'],
      ['PAST', 'Past'],
    ])('shows the %s badge as "%s"', (state, label) => {
      renderCards(<HikeCard hike={hike()} state={state} />);
      expect(card().getByText(label)).toHaveClass(`hike-badge--${state.toLowerCase()}`);
    });

    it.each<HikeState>(['NO_CHECK_IN', 'UNDER_WAY'])(
      'shows the time left until the return on an active hike (%s)',
      (state) => {
        renderCards(<HikeCard hike={hike()} state={state} now={NOW} />);
        expect(card().getByText('Due back in 7h')).toBeVisible();
      },
    );

    it.each<HikeState>(['PLANNED', 'PAST'])('shows no time left on a %s hike', (state) => {
      renderCards(<HikeCard hike={hike()} state={state} now={NOW} />);
      expect(card().queryByText(/Due back/)).not.toBeInTheDocument();
    });

    it('shows no time left without the current time', () => {
      renderCards(<HikeCard hike={hike()} state="UNDER_WAY" />);
      expect(card().queryByText(/Due back/)).not.toBeInTheDocument();
    });
  });

  describe('check-in time', () => {
    it('shows the local time of the check-in', () => {
      const checkedInAt = new Date(2026, 10, 26, 7, 5).toISOString();
      renderCards(<HikeCard hike={hike({ checkedInAt })} state="UNDER_WAY" />);
      const time = card().getByText(TEXT.checkedIn);
      expect(time.nextElementSibling).toHaveTextContent('07:05');
    });

    it.each([
      ['null', null],
      ['missing', undefined],
    ])('shows no check-in time when it is %s', (_case, checkedInAt) => {
      renderCards(<HikeCard hike={hike({ checkedInAt })} state="NO_CHECK_IN" />);
      expect(card().queryByText(TEXT.checkedIn)).not.toBeInTheDocument();
    });
  });

  describe('Check in button', () => {
    it('is offered on a hike started without a check-in, when the list allows it', () => {
      renderCards(<HikeCard hike={hike()} state="NO_CHECK_IN" canCheckIn />);
      const button = card().getByRole('button', { name: TEXT.checkIn });
      expect(button).toBeEnabled();
      expect(button).toHaveAttribute('type', 'button');
    });

    it('is not offered when the list does not allow it', () => {
      renderCards(<HikeCard hike={hike()} state="NO_CHECK_IN" />);
      expect(checkInButton()).not.toBeInTheDocument();
    });

    it.each<HikeState>(['PLANNED', 'UNDER_WAY', 'PAST'])('is not offered on a %s hike', (state) => {
      renderCards(<HikeCard hike={hike()} state={state} canCheckIn />);
      expect(checkInButton()).not.toBeInTheDocument();
    });
  });

  describe('checking in', () => {
    it('sends the check-in, says it is sending, then confirms with a toast', async () => {
      const response = held();
      const fetchMock = stubFetch(() => response.answer);
      renderCards(<HikeCard hike={hike()} state="NO_CHECK_IN" canCheckIn />);

      fireEvent.click(card().getByRole('button', { name: TEXT.checkIn }));

      const pending = await card().findByRole('button', { name: TEXT.checkingIn });
      expect(pending).toBeDisabled();
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('/api/hikes/12/check-in');
      expect(init?.method).toBe('POST');

      response.release(json(hike({ checkedInAt: NOW.toISOString() })));
      expect(await screen.findByRole('status')).toHaveTextContent(TEXT.recorded);
      expect(card().getByRole('button', { name: TEXT.checkIn })).toBeEnabled();
    });

    it.each([
      [403, 'You can check in only your own hikes'],
      [404, 'Hike not found'],
      [409, 'The hike has not started yet'],
      [409, 'The hike is already over'],
    ])('shows the message of the API in an error toast on %i', async (status, message) => {
      stubFetch(() => Promise.resolve(json({ message }, status)));
      renderCards(<HikeCard hike={hike()} state="NO_CHECK_IN" canCheckIn />);
      fireEvent.click(card().getByRole('button', { name: TEXT.checkIn }));
      expect(await screen.findByRole('alert')).toHaveTextContent(message);
      expect(screen.queryByText(TEXT.recorded)).not.toBeInTheDocument();
    });

    it('asks to sign in again on 401', async () => {
      stubFetch(() => Promise.resolve(json({ message: 'Not authenticated' }, 401)));
      renderCards(<HikeCard hike={hike()} state="NO_CHECK_IN" canCheckIn />);
      fireEvent.click(card().getByRole('button', { name: TEXT.checkIn }));
      expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.sessionExpired);
    });

    it.each([
      ['an unexpected status', () => Promise.resolve(json({ message: 'Boom' }, 500))],
      ['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
    ])('shows a generic message on %s', async (_case, handler) => {
      stubFetch(handler);
      renderCards(<HikeCard hike={hike()} state="NO_CHECK_IN" canCheckIn />);
      fireEvent.click(card().getByRole('button', { name: TEXT.checkIn }));
      expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.failed);
      expect(card().getByRole('button', { name: TEXT.checkIn })).toBeEnabled();
    });

    it('keeps each card on its own request: a pending check-in does not lock the others', async () => {
      const response = held();
      stubFetch(() => response.answer);
      renderCards(
        <>
          <HikeCard hike={hike()} state="NO_CHECK_IN" canCheckIn />
          <HikeCard
            hike={hike({ id: 13, destination: 'Lago di Pilato' })}
            state="NO_CHECK_IN"
            canCheckIn
          />
        </>,
      );

      fireEvent.click(card().getByRole('button', { name: TEXT.checkIn }));
      expect(await card().findByRole('button', { name: TEXT.checkingIn })).toBeDisabled();
      expect(card('Lago di Pilato').getByRole('button', { name: TEXT.checkIn })).toBeEnabled();

      response.release(json(hike()));
      expect(await screen.findByRole('status')).toHaveTextContent(TEXT.recorded);
    });
  });

  // MH-23 R3: the party of the hike, on the cards of the hiker and of the staff.
  describe('party (MH-23)', () => {
    // The members under "Party members"; the size with the times, as "Party size".
    const members = () => card().queryByRole('group', { name: 'Party members' });
    const size = () => card().queryByText('Party size', { selector: 'dt' })?.closest('div') ?? null;
    const marco = { firstName: 'Marco', lastName: 'Bianchi', phone: '+39 333 999 8888' };
    const luca = { firstName: 'Luca', lastName: 'Verdi', phone: null };

    it.each([
      ['null and empty', { partySize: null, partyMembers: [] }],
      ['missing', {}],
    ])('is hidden when the size and the members are %s', (_c, patch) => {
      renderCards(<HikeCard hike={hike(patch)} state="PLANNED" />);
      expect(size()).not.toBeInTheDocument();
      expect(members()).not.toBeInTheDocument();
    });

    it('shows the party size with the times, without a list of members', () => {
      renderCards(<HikeCard hike={hike({ partySize: 4, partyMembers: [] })} state="PLANNED" />);
      expect(size()).toHaveTextContent(/^Party size4 people$/);
      expect(size()!.closest('dl')).toHaveClass('hike-card__times');
      expect(members()).not.toBeInTheDocument();
    });

    it('says one person in the singular', () => {
      renderCards(<HikeCard hike={hike({ partySize: 1 })} state="PLANNED" />);
      expect(size()).toHaveTextContent(/^Party size1 person$/);
    });

    it('shows the members under Party members, in their order, without the size', () => {
      renderCards(<HikeCard hike={hike({ partyMembers: [marco, luca] })} state="PLANNED" />);
      expect(size()).not.toBeInTheDocument();
      expect(within(members()!).getByText('Party members')).toBeInTheDocument();
      const items = within(members()!).getAllByRole('listitem');
      expect(items.map((i) => i.textContent)).toEqual([
        'Marco Bianchi+39 333 999 8888',
        'Luca Verdi',
      ]);
    });

    it('shows both the size and the members', () => {
      renderCards(
        <HikeCard hike={hike({ partySize: 3, partyMembers: [marco, luca] })} state="PLANNED" />,
      );
      expect(size()).toHaveTextContent('3 people');
      expect(within(members()!).getAllByRole('listitem')).toHaveLength(2);
    });

    it('names the members of each card apart', () => {
      renderCards(
        <>
          <HikeCard hike={hike({ partyMembers: [marco] })} state="PLANNED" />
          <HikeCard
            hike={hike({ id: 13, destination: 'Lago di Pilato', partyMembers: [luca] })}
            state="PLANNED"
          />
        </>,
      );
      expect(within(members()!).getByText('Marco Bianchi')).toBeInTheDocument();
      const other = card('Lago di Pilato').getByRole('group', { name: 'Party members' });
      expect(within(other).getByText('Luca Verdi')).toBeInTheDocument();
    });

    it('links each phone to a call, next to the full name', () => {
      const giulia = { firstName: 'Giulia', lastName: 'Neri', phone: '3470001111' };
      renderCards(
        <HikeCard hike={hike({ partySize: 3, partyMembers: [marco, giulia] })} state="UNDER_WAY" />,
      );
      const list = within(members()!);
      expect(list.getByRole('link', { name: '+39 333 999 8888' })).toHaveAttribute(
        'href',
        'tel:+39 333 999 8888',
      );
      expect(list.getByText('Giulia Neri')).toBeInTheDocument();
      expect(list.getByRole('link', { name: '3470001111' })).toHaveAttribute(
        'href',
        'tel:3470001111',
      );
    });

    it('shows no link for a member without a phone', () => {
      renderCards(<HikeCard hike={hike({ partyMembers: [luca] })} state="PAST" />);
      expect(within(members()!).queryByRole('link')).not.toBeInTheDocument();
    });
  });
  // MH-23 R5: the hiker changes the party until the departure.
  describe('modify party (MH-23 R5)', () => {
    const modify = () => card().queryByRole('button', { name: 'Modify party' });

    it('offers it on a planned hike of the hiker, read with the title of the card', () => {
      renderCards(<HikeCard hike={hike()} state="PLANNED" canChangeParty />);
      expect(modify()).toHaveAttribute('type', 'button');
      expect(modify()).toHaveAccessibleDescription('Monte Vettore');
    });

    it('is not offered without canChangeParty (the staff list)', () => {
      renderCards(<HikeCard hike={hike()} state="PLANNED" />);
      expect(modify()).not.toBeInTheDocument();
    });

    it.each(['UNDER_WAY', 'NO_CHECK_IN', 'PAST', 'COMPLETED', 'CANCELLED'] as const)(
      'is not offered once the hike is %s',
      (state) => {
        renderCards(<HikeCard hike={hike()} state={state} canChangeParty />);
        expect(modify()).not.toBeInTheDocument();
      },
    );

    it('comes before Cancel hike, in the same row', () => {
      renderCards(<HikeCard hike={hike()} state="PLANNED" canChangeParty canComplete />);
      const actions = card()
        .getAllByRole('button')
        .map((b) => b.textContent);
      expect(actions).toEqual(['Modify party', 'Cancel hike']);
      expect(modify()!.parentElement).toHaveClass('hike-card__actions');
    });

    it('opens the dialog with the party, and gives the focus back when it closes', () => {
      renderCards(
        <HikeCard
          hike={hike({
            partySize: 2,
            partyMembers: [{ firstName: 'Luca', lastName: 'Verdi', phone: null }],
          })}
          state="PLANNED"
          canChangeParty
        />,
      );
      fireEvent.click(modify()!);

      const dialog = screen.getByRole('dialog', { name: 'Modify party' });
      expect(within(dialog).getByLabelText('Member 1 first name')).toHaveValue('Luca');

      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(modify()).toHaveFocus();
    });
  });

  describe('emergency details (MH-25)', () => {
    const link = () => card().queryByRole('link', { name: 'Emergency details' });
    const renderCard = (children: ReactNode) =>
      renderCards(<MemoryRouter>{children}</MemoryRouter>);

    it('links an overdue hike to its emergency page, when the list allows it', () => {
      renderCard(<HikeCard hike={hike()} state="OVERDUE" canAccessEmergency />);
      expect(link()).toHaveAttribute('href', '/staff/hikes/12/emergency');
    });

    it('is not offered when the list does not allow it', () => {
      renderCard(<HikeCard hike={hike()} state="OVERDUE" />);
      expect(link()).not.toBeInTheDocument();
    });

    it.each([
      'PLANNED',
      'UNDER_WAY',
      'NO_CHECK_IN',
      'LATE',
      'PAST',
      'COMPLETED',
      'CANCELLED',
    ] as const)('is not offered on a %s hike', (state) => {
      renderCard(<HikeCard hike={hike()} state={state} canAccessEmergency canCheckIn />);
      expect(link()).not.toBeInTheDocument();
    });
  });

  describe('emergency contact of the hiker', () => {
    const hiker = (emergencyContact: string): HikeHiker => ({
      id: 7,
      fullName: 'Anna Bianchi',
      email: null,
      phone: null,
      emergencyContact,
    });
    const contact = () => card().getByText('Emergency contact').nextElementSibling as HTMLElement;

    it('shows a contact without a number as it was written, with nothing to call', () => {
      renderCards(<HikeCard hike={hike()} state="OVERDUE" hiker={hiker('Marco, my brother')} />);
      expect(contact()).toHaveTextContent('Marco, my brother');
      expect(within(contact()).queryByRole('link')).not.toBeInTheDocument();
    });

    it('shows a number alone as a link to call, without an empty name', () => {
      renderCards(<HikeCard hike={hike()} state="OVERDUE" hiker={hiker('+39 333 999 8888')} />);
      expect(within(contact()).getByRole('link', { name: '+39 333 999 8888' })).toHaveAttribute(
        'href',
        'tel:+393339998888',
      );
      expect(contact().querySelector('.hike-card__contact-name')).toBeNull();
    });
  });
});
