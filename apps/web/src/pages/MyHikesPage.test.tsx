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
