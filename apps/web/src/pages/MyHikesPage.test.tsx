import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RegisteredHike } from '@mountain-hut/shared';
import { json, renderAt, stubApi, user } from '../test/app.tsx';

const TEXT = {
  title: 'My hikes',
  loading: 'Loading your hikes…',
  staff: 'Staff accounts have no hikes.',
  upcoming: 'Upcoming',
  past: 'Past',
  noUpcoming: /You have no upcoming hikes\./,
  noPast: 'You have no past hikes.',
  register: 'Register a hike',
  loadFailed: 'Your hikes could not be loaded. Please try again.',
  sessionExpired: /The session has expired/,
  noProfile: 'A hiker profile is required to see your hikes',
  planned: 'Planned',
  underWay: 'Under way',
  cancelHike: 'Cancel hike',
  confirmArrival: 'Confirm safe arrival',
  alreadyCompleted: 'This hike is already marked as completed',
  completeFailed: 'Your safe arrival could not be recorded. Please try again.',
  cancelFailed: 'The hike could not be cancelled. Please try again.',
  keepHike: 'Keep hike',
  keepOpen: 'Keep hike open',
  noProfileToComplete: 'A hiker profile is required to complete a hike',
} as const;

const MINE_URL = '/api/hikes/mine';

const hike = (patch: Partial<RegisteredHike>): RegisteredHike => ({
  id: 1,
  destination: 'Monte Vettore',
  route: 'From Forca di Presta via Rifugio Zilioli',
  passagePoints: ['Forca di Presta', 'Rifugio Tito Zilioli'],
  departureDate: '2026-11-28',
  departureTime: '08:00',
  returnDate: '2026-11-28',
  returnTime: '17:00',
  predefinedHikeId: 2,
  completedAt: null,
  cancelled: false,
  ...patch,
});

// The API order: the latest departure first.
const later = hike({
  id: 3,
  destination: 'Monte Sibilla',
  departureDate: '2026-12-05',
  returnDate: '2026-12-06',
  passagePoints: [],
});
const soon = hike({ id: 2 });
const underWay = hike({
  id: 4,
  destination: 'Lago di Pilato',
  departureDate: '2026-11-26',
  departureTime: '07:00',
  returnDate: '2026-11-26',
  returnTime: '18:00',
  checkedInAt: '2026-11-26T06:55:00.000Z',
});
const past = hike({
  id: 1,
  destination: 'Pizzo del Diavolo',
  departureDate: '2026-11-20',
  returnDate: '2026-11-20',
});

const asHiker = (mine: () => Response) =>
  stubApi({ '/api/auth/me': () => json(user), [MINE_URL]: mine });

const card = (name: string) => screen.getByRole('article', { name });
const titles = () =>
  screen.getAllByRole('article').map((a) => within(a).getByRole('heading').textContent);

describe('MyHikesPage (MH-20)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // Thursday 26 November 2026, 10:00 local time.
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('sends a visitor without a session to the unauthorized page', async () => {
    stubApi();
    const router = renderAt('/hikes');
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/unauthorized'));
  });

  it('tells a staff account it has no hikes, without asking for them', async () => {
    const fetchMock = stubApi({ '/api/auth/me': () => json({ ...user, role: 'EMPLOYEE' }) });
    renderAt('/hikes');
    expect(await screen.findByText(TEXT.staff)).toBeInTheDocument();
    expect(fetchMock.mock.calls.map(([url]) => url)).not.toContain(MINE_URL);
    expect(screen.queryByRole('link', { name: TEXT.register })).not.toBeInTheDocument();
  });

  it('shows the loading text while the hikes arrive', async () => {
    stubApi({ '/api/auth/me': () => json(user), [MINE_URL]: () => json([]) });
    renderAt('/hikes');
    expect(await screen.findByText(TEXT.loading)).toBeInTheDocument();
  });

  it('lists the upcoming and under way hikes, the soonest first, with their details', async () => {
    asHiker(() => json([later, soon, underWay, past]));
    renderAt('/hikes');

    await screen.findByRole('article', { name: 'Monte Vettore' });
    expect(titles()).toEqual(['Lago di Pilato', 'Monte Vettore', 'Monte Sibilla']);
    expect(screen.getByRole('tab', { name: TEXT.upcoming })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    const vettore = within(card('Monte Vettore'));
    expect(vettore.getByText(TEXT.planned)).toBeVisible();
    expect(vettore.getByText('From Forca di Presta via Rifugio Zilioli')).toBeVisible();
    expect(vettore.getByText('Via Forca di Presta → Rifugio Tito Zilioli')).toBeVisible();
    expect(vettore.getByText('Saturday 28 November 2026, 08:00')).toBeVisible();
    expect(vettore.getByText('Saturday 28 November 2026, 17:00')).toBeVisible();
    expect(within(card('Lago di Pilato')).getByText(TEXT.underWay)).toBeVisible();
    expect(within(card('Monte Sibilla')).queryByText(/^Via /)).not.toBeInTheDocument();
  });

  it('moves the hikes whose expected return has come to Past', async () => {
    asHiker(() => json([later, soon, underWay, past]));
    renderAt('/hikes');
    fireEvent.click(await screen.findByRole('tab', { name: TEXT.past }));
    expect(titles()).toEqual(['Pizzo del Diavolo']);
    expect(within(card('Pizzo del Diavolo')).getByText('Past')).toBeVisible();
  });

  it('counts a hike as past exactly at its expected return', async () => {
    vi.setSystemTime(new Date(2026, 10, 26, 18, 0));
    asHiker(() => json([underWay]));
    renderAt('/hikes');
    expect(await screen.findByText(TEXT.noUpcoming)).toBeInTheDocument();
  });

  it('invites to register a hike when there is none', async () => {
    asHiker(() => json([]));
    renderAt('/hikes');
    const notice = await screen.findByText(TEXT.noUpcoming);
    expect(within(notice).getByRole('link', { name: TEXT.register })).toHaveAttribute(
      'href',
      '/hikes/new',
    );
    fireEvent.click(screen.getByRole('tab', { name: TEXT.past }));
    expect(screen.getByText(TEXT.noPast)).toBeInTheDocument();
    // Registering a hike is no answer to an empty history, so the Past tab does not invite to it,
    // wherever in the panel the invitation might sit. The link next to the title is outside it.
    expect(
      within(screen.getByRole('tabpanel')).queryByRole('link', { name: TEXT.register }),
    ).not.toBeInTheDocument();
  });

  it('has a link to register a new hike next to the title', async () => {
    asHiker(() => json([soon]));
    renderAt('/hikes');
    await screen.findByRole('article', { name: 'Monte Vettore' });
    expect(
      screen
        .getAllByRole('link', { name: TEXT.register })
        .some((l) => l.classList.contains('my-hikes__new')),
    ).toBe(true);
  });

  it('explains a missing hiker profile (403)', async () => {
    asHiker(() => json({ message: TEXT.noProfile }, 403));
    renderAt('/hikes');
    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.noProfile);
  });

  it('offers to sign in again when the session has expired', async () => {
    asHiker(() => json({ message: 'Not authenticated' }, 401));
    renderAt('/hikes');
    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.sessionExpired);
  });

  // MH-22: a page left open follows the clock, so the hiker is not offered to cancel a hike that
  // has already started (the server would complete it instead).
  it('turns a planned hike into a hike under way at its departure, without a reload', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 10, 26, 6, 59, 30));
    asHiker(() => json([underWay]));
    renderAt('/hikes');

    const lago = within(await screen.findByRole('article', { name: 'Lago di Pilato' }));
    expect(lago.getByText(TEXT.planned)).toBeVisible();
    expect(lago.getByRole('button', { name: TEXT.cancelHike })).toBeVisible();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });

    expect(lago.getByText(TEXT.underWay)).toBeVisible();
    expect(lago.getByRole('button', { name: TEXT.confirmArrival })).toBeVisible();
    expect(lago.queryByRole('button', { name: TEXT.cancelHike })).not.toBeInTheDocument();
  });

  it('moves a hike to Past at its expected return, without a reload', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 10, 26, 17, 59, 30));
    asHiker(() => json([underWay]));
    renderAt('/hikes');
    await screen.findByRole('article', { name: 'Lago di Pilato' });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });

    expect(screen.getByText(TEXT.noUpcoming)).toBeInTheDocument();
  });

  // MH-22: the hike was closed meanwhile (e.g. from another tab). The list comes back without the
  // card, so the reason must still be shown to the hiker.
  it('tells the hiker when the hike was closed meanwhile (409), also after the card has moved', async () => {
    let closed = false;
    const fetchMock = stubApi({
      '/api/auth/me': () => json(user),
      [MINE_URL]: () =>
        json([closed ? { ...underWay, completedAt: '2026-11-26T09:00:00.000Z' } : underWay]),
      '/api/hikes/4/complete': () => {
        closed = true;
        return json({ message: TEXT.alreadyCompleted }, 409);
      },
    });
    renderAt('/hikes');

    const lago = within(await screen.findByRole('article', { name: 'Lago di Pilato' }));
    fireEvent.click(lago.getByRole('button', { name: TEXT.confirmArrival }));
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: TEXT.confirmArrival }),
    );

    expect(await screen.findByText(TEXT.noUpcoming)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(TEXT.alreadyCompleted);
    expect(fetchMock).toHaveBeenCalledWith('/api/hikes/4/complete', expect.anything());
  });

  it('keeps the error in the card when the hike is still open (unexpected error)', async () => {
    stubApi({
      '/api/auth/me': () => json(user),
      [MINE_URL]: () => json([underWay]),
      '/api/hikes/4/complete': () => json({}, 500),
    });
    renderAt('/hikes');

    const lago = within(await screen.findByRole('article', { name: 'Lago di Pilato' }));
    fireEvent.click(lago.getByRole('button', { name: TEXT.confirmArrival }));
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: TEXT.confirmArrival }),
    );

    expect(await lago.findByRole('alert')).toHaveTextContent(TEXT.completeFailed);
    expect(lago.getByRole('button', { name: TEXT.confirmArrival })).toBeVisible();
  });

  it('shows a generic message for an unexpected error', async () => {
    asHiker(() => json({}, 500));
    renderAt('/hikes');
    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.loadFailed);
  });
});

// MH-22: the hiker closes a hike from My hikes: the safe arrival from the departure on, a
// cancellation before it. The server decides, the page follows its answer.
describe('MyHikesPage, closing a hike (MH-22)', () => {
  // An instant written in local time, so the card shows 10:30 whatever the time zone of the run.
  const closedAt = new Date(2026, 10, 26, 10, 30).toISOString();
  const COMPLETE_URL = (id: number) => `/api/hikes/${id}/complete`;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  // The list as the server keeps it: a hike closed by the POST comes back closed.
  function serverWith(hikes: RegisteredHike[], answer?: () => Response) {
    let list = hikes;
    const handlers: Record<string, () => Response> = {
      '/api/auth/me': () => json(user),
      [MINE_URL]: () => json(list),
    };
    for (const h of hikes) {
      handlers[COMPLETE_URL(h.id)] =
        answer ??
        (() => {
          const closed = { ...h, completedAt: closedAt, cancelled: h.departureDate > '2026-11-26' };
          list = list.map((x) => (x.id === h.id ? closed : x));
          return json(closed);
        });
    }
    return stubApi(handlers);
  }

  const dialog = () => within(screen.getByRole('alertdialog'));
  const posts = (fetchMock: ReturnType<typeof stubApi>, id: number) =>
    fetchMock.mock.calls.filter(([url]) => url === COMPLETE_URL(id));

  it('confirms the safe arrival of a hike under way and moves it to Past as Completed', async () => {
    const fetchMock = serverWith([underWay]);
    renderAt('/hikes');

    const lago = within(await screen.findByRole('article', { name: 'Lago di Pilato' }));
    fireEvent.click(lago.getByRole('button', { name: TEXT.confirmArrival }));
    expect(screen.getByRole('alertdialog', { name: 'Confirm your safe arrival?' })).toBeVisible();
    expect(dialog().getByText(/will be marked as completed/)).toBeVisible();
    fireEvent.click(dialog().getByRole('button', { name: TEXT.confirmArrival }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Safe arrival confirmed: Lago di Pilato.',
    );
    expect(await screen.findByText(TEXT.noUpcoming)).toBeInTheDocument();
    expect(posts(fetchMock, 4)).toHaveLength(1);
    expect(posts(fetchMock, 4)[0][1]).toMatchObject({ method: 'POST' });

    fireEvent.click(screen.getByRole('tab', { name: TEXT.past }));
    const closed = within(card('Lago di Pilato'));
    expect(closed.getAllByText('Completed')).toHaveLength(2); // the state and the time
    expect(closed.getByText('Thursday 26 November 2026, 10:30')).toBeVisible();
    expect(closed.queryByRole('button')).not.toBeInTheDocument();
  });

  it('cancels a planned hike once confirmed, and shows it in Past as Cancelled', async () => {
    const fetchMock = serverWith([soon]);
    renderAt('/hikes');

    const vettore = within(await screen.findByRole('article', { name: 'Monte Vettore' }));
    expect(vettore.queryByRole('button', { name: TEXT.confirmArrival })).not.toBeInTheDocument();
    fireEvent.click(vettore.getByRole('button', { name: TEXT.cancelHike }));
    expect(screen.getByRole('alertdialog', { name: 'Cancel this hike?' })).toBeVisible();
    expect(
      dialog().getByText(
        'Your hike to Monte Vettore, leaving Saturday 28 November 2026 at 08:00, will be cancelled. This cannot be undone.',
      ),
    ).toBeVisible();
    fireEvent.click(dialog().getByRole('button', { name: TEXT.cancelHike }));

    expect(await screen.findByRole('status')).toHaveTextContent('Hike cancelled: Monte Vettore.');
    expect(await screen.findByText(TEXT.noUpcoming)).toBeInTheDocument();
    expect(posts(fetchMock, 2)).toHaveLength(1);

    fireEvent.click(screen.getByRole('tab', { name: TEXT.past }));
    const closed = within(card('Monte Vettore'));
    expect(closed.getAllByText('Cancelled')).toHaveLength(2);
    expect(closed.getByText('Thursday 26 November 2026, 10:30')).toBeVisible();
  });

  it.each([
    ['planned', soon, TEXT.cancelHike, TEXT.keepHike],
    ['under way', underWay, TEXT.confirmArrival, TEXT.keepOpen],
  ] as const)(
    'keeps a %s hike open when the hiker changes their mind',
    async (_s, h, act, keep) => {
      const fetchMock = serverWith([h]);
      renderAt('/hikes');

      const article = within(await screen.findByRole('article', { name: h.destination }));
      fireEvent.click(article.getByRole('button', { name: act }));
      fireEvent.click(dialog().getByRole('button', { name: keep }));

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(article.getByRole('button', { name: act })).toBeVisible();
      expect(posts(fetchMock, h.id)).toHaveLength(0);
    },
  );

  it('follows the answer of the server, not the button: a cancel can come back completed', async () => {
    // The page still shows the hike as planned, but the departure has come on the server.
    stubApi({
      '/api/auth/me': () => json(user),
      [MINE_URL]: () => json([soon]),
      [COMPLETE_URL(2)]: () => json({ ...soon, completedAt: closedAt, cancelled: false }),
    });
    renderAt('/hikes');

    const vettore = within(await screen.findByRole('article', { name: 'Monte Vettore' }));
    fireEvent.click(vettore.getByRole('button', { name: TEXT.cancelHike }));
    fireEvent.click(dialog().getByRole('button', { name: TEXT.cancelHike }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Safe arrival confirmed: Monte Vettore.',
    );
  });

  it('lets a late hiker confirm the safe arrival of a hike past its expected return', async () => {
    const fetchMock = serverWith([past]);
    renderAt('/hikes');
    fireEvent.click(await screen.findByRole('tab', { name: TEXT.past }));

    const diavolo = within(card('Pizzo del Diavolo'));
    expect(diavolo.getByText('Past')).toBeVisible();
    fireEvent.click(diavolo.getByRole('button', { name: TEXT.confirmArrival }));
    fireEvent.click(dialog().getByRole('button', { name: TEXT.confirmArrival }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Safe arrival confirmed: Pizzo del Diavolo.',
    );
    expect(posts(fetchMock, 1)).toHaveLength(1);
  });

  it('offers no action on a hike already completed or cancelled', async () => {
    serverWith([
      { ...underWay, completedAt: closedAt },
      { ...soon, completedAt: closedAt, cancelled: true },
    ]);
    renderAt('/hikes');
    fireEvent.click(await screen.findByRole('tab', { name: TEXT.past }));

    expect(titles()).toEqual(['Lago di Pilato', 'Monte Vettore']);
    expect(screen.queryByRole('button', { name: TEXT.confirmArrival })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: TEXT.cancelHike })).not.toBeInTheDocument();
  });

  it('keeps the error in the card when a cancellation fails (unexpected error)', async () => {
    serverWith([soon], () => json({}, 500));
    renderAt('/hikes');

    const vettore = within(await screen.findByRole('article', { name: 'Monte Vettore' }));
    fireEvent.click(vettore.getByRole('button', { name: TEXT.cancelHike }));
    fireEvent.click(dialog().getByRole('button', { name: TEXT.cancelHike }));

    expect(await vettore.findByRole('alert')).toHaveTextContent(TEXT.cancelFailed);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    // Opening the dialog again clears the old error.
    fireEvent.click(vettore.getByRole('button', { name: TEXT.cancelHike }));
    expect(vettore.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the reason of the server in the card for a missing hiker profile (403)', async () => {
    serverWith([underWay], () => json({ message: TEXT.noProfileToComplete }, 403));
    renderAt('/hikes');

    const lago = within(await screen.findByRole('article', { name: 'Lago di Pilato' }));
    fireEvent.click(lago.getByRole('button', { name: TEXT.confirmArrival }));
    fireEvent.click(dialog().getByRole('button', { name: TEXT.confirmArrival }));

    expect(await lago.findByRole('alert')).toHaveTextContent(TEXT.noProfileToComplete);
  });

  it('tells the hiker in a toast when the hike is gone (404)', async () => {
    serverWith([underWay], () => json({ message: 'Hike not found' }, 404));
    renderAt('/hikes');

    const lago = within(await screen.findByRole('article', { name: 'Lago di Pilato' }));
    fireEvent.click(lago.getByRole('button', { name: TEXT.confirmArrival }));
    fireEvent.click(dialog().getByRole('button', { name: TEXT.confirmArrival }));

    const toast = await screen.findByText('Hike not found');
    expect(toast).toHaveAttribute('role', 'alert');
    expect(lago.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('reads the list again after closing a hike', async () => {
    const fetchMock = serverWith([underWay]);
    renderAt('/hikes');

    const lago = within(await screen.findByRole('article', { name: 'Lago di Pilato' }));
    const reads = () => fetchMock.mock.calls.filter(([url]) => url === MINE_URL).length;
    const before = reads();
    fireEvent.click(lago.getByRole('button', { name: TEXT.confirmArrival }));
    fireEvent.click(dialog().getByRole('button', { name: TEXT.confirmArrival }));

    await vi.waitFor(() => expect(reads()).toBe(before + 1));
  });
});

// MH-21 (R3, R4): the hiker's own hike started without a check-in is flagged, and the hiker
// checks it in. "Now" is Thursday 26 November 2026, 10:00.
describe('MyHikesPage (MH-21)', () => {
  const MH21 = {
    noCheckIn: 'No check-in',
    checkIn: 'Check in',
    recorded: 'Check-in recorded: Monte Bove.',
  } as const;

  const bove = hike({
    id: 5,
    destination: 'Monte Bove',
    departureDate: '2026-11-26',
    departureTime: '08:00',
    returnDate: '2026-11-26',
    returnTime: '18:00',
    checkedInAt: null,
  });
  const CHECK_IN_URL = '/api/hikes/5/check-in';
  const checkInOf = (name: string) =>
    within(card(name)).queryByRole('button', { name: MH21.checkIn });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('flags the started hike without a check-in among the upcoming ones, with the button', async () => {
    asHiker(() => json([soon, bove, underWay]));
    renderAt('/hikes');
    await screen.findByRole('article', { name: 'Monte Bove' });
    const flagged = within(card('Monte Bove'));
    expect(flagged.getByText(MH21.noCheckIn)).toBeVisible();
    expect(flagged.getByText('Due back in 8h')).toBeVisible();
    expect(checkInOf('Monte Bove')).toBeEnabled();
    expect(checkInOf('Monte Vettore')).not.toBeInTheDocument();
    expect(checkInOf('Lago di Pilato')).not.toBeInTheDocument();
    expect(within(card('Lago di Pilato')).getByText('Checked in')).toBeVisible();
  });

  it('checks in the hike and shows it Under way once the list is read again', async () => {
    let reads = 0;
    const fetchMock = stubApi({
      '/api/auth/me': () => json(user),
      [MINE_URL]: () => {
        reads += 1;
        return json([reads === 1 ? bove : { ...bove, checkedInAt: '2026-11-26T09:00:00.000Z' }]);
      },
      [CHECK_IN_URL]: () => json({ ...bove, checkedInAt: '2026-11-26T09:00:00.000Z' }),
    });
    renderAt('/hikes');
    await screen.findByRole('article', { name: 'Monte Bove' });
    fireEvent.click(checkInOf('Monte Bove') as HTMLElement);

    expect(await screen.findByText(MH21.recorded)).toBeVisible();
    expect(await within(card('Monte Bove')).findByText(TEXT.underWay)).toBeVisible();
    expect(checkInOf('Monte Bove')).not.toBeInTheDocument();
    const call = fetchMock.mock.calls.find(([url]) => url === CHECK_IN_URL);
    expect(call?.[1]?.method).toBe('POST');
  });

  it('shows the API message when the hike cannot be checked in', async () => {
    stubApi({
      '/api/auth/me': () => json(user),
      [MINE_URL]: () => json([bove]),
      [CHECK_IN_URL]: () => json({ message: 'The hike is already over' }, 409),
    });
    renderAt('/hikes');
    await screen.findByRole('article', { name: 'Monte Bove' });
    fireEvent.click(checkInOf('Monte Bove') as HTMLElement);
    expect(await screen.findByRole('alert')).toHaveTextContent('The hike is already over');
    expect(within(card('Monte Bove')).getByText(MH21.noCheckIn)).toBeVisible();
  });
});

describe('MyHikesPage, changing the party (MH-23 R5)', () => {
  const PARTY_URL = (id: number) => `/api/hikes/${id}/party`;
  const luca = { firstName: 'Luca', lastName: 'Verdi', phone: null };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  // The list as the server keeps it: the PUT replaces the party of the hike with its body.
  function serverWith(hikes: RegisteredHike[], answer?: () => Response) {
    let list = hikes;
    // The mock, known once stubApi has made it: each answer reads the body of the last PUT.
    const server: { fetchMock?: ReturnType<typeof stubApi> } = {};
    const handlers: Record<string, () => Response> = {
      '/api/auth/me': () => json(user),
      [MINE_URL]: () => json(list),
    };
    for (const h of hikes) {
      handlers[PARTY_URL(h.id)] =
        answer ??
        (() => {
          const call = server.fetchMock?.mock.calls.findLast(([url]) => url === PARTY_URL(h.id));
          const body = JSON.parse(call?.[1]?.body as string) as Partial<RegisteredHike>;
          const changed = {
            ...h,
            partySize: body.partySize ?? null,
            partyMembers: (body.partyMembers ?? []).map((m) => ({ ...m, phone: m.phone ?? null })),
          };
          list = list.map((x) => (x.id === h.id ? changed : x));
          return json(changed);
        });
    }
    server.fetchMock = stubApi(handlers);
    return server.fetchMock;
  }

  const modify = (name: string) =>
    within(card(name)).queryByRole('button', { name: 'Modify party' });

  it('offers it on the planned hikes only', async () => {
    serverWith([soon, underWay]);
    renderAt('/hikes');
    await screen.findByRole('article', { name: 'Monte Vettore' });

    expect(modify('Monte Vettore')).toBeVisible();
    expect(modify('Lago di Pilato')).not.toBeInTheDocument();
  });

  it('changes the party of a planned hike and shows the new one on its card', async () => {
    const fetchMock = serverWith([{ ...soon, partySize: 2, partyMembers: [luca] }]);
    renderAt('/hikes');
    await screen.findByRole('article', { name: 'Monte Vettore' });

    fireEvent.click(modify('Monte Vettore')!);
    const dialog = within(screen.getByRole('dialog', { name: 'Modify party' }));
    fireEvent.click(dialog.getByRole('button', { name: 'More guests' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Add another member' }));
    fireEvent.change(dialog.getByLabelText('Member 2 first name'), {
      target: { value: 'Giulia' },
    });
    fireEvent.change(dialog.getByLabelText('Member 2 last name'), { target: { value: 'Neri' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Confirm changes' }));

    expect(await screen.findByText('Party updated: Monte Vettore.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const vettore = within(card('Monte Vettore'));
    expect(vettore.getByText('3 people')).toBeVisible();
    const members = within(vettore.getByRole('group', { name: 'Party members' }));
    expect(members.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Luca Verdi',
      'Giulia Neri',
    ]);
    const put = fetchMock.mock.calls.find(([url]) => url === PARTY_URL(2));
    expect(put?.[1]).toMatchObject({ method: 'PUT' });
  });

  it('keeps the dialog open with the reason when the hike has started meanwhile (422)', async () => {
    serverWith([soon], () =>
      json({ message: 'The party can be changed only before the planned departure' }, 422),
    );
    renderAt('/hikes');
    await screen.findByRole('article', { name: 'Monte Vettore' });

    fireEvent.click(modify('Monte Vettore')!);
    const dialog = within(screen.getByRole('dialog', { name: 'Modify party' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Add the party size' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Confirm changes' }));

    expect(await dialog.findByRole('alert')).toHaveTextContent(
      'The party can be changed only before the planned departure',
    );
  });
});
