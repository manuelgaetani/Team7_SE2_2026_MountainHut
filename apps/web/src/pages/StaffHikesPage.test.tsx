import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StaffHike } from '@mountain-hut/shared';
import { json, renderAt, stubApi, user } from '../test/app.tsx';

const TEXT = {
  title: 'Hikes',
  loading: 'Loading the hikes…',
  staffOnly: 'This page is for the hut staff.',
  active: /Active/,
  planned: /Planned/,
  past: /Past/,
  noneOut: 'No hiker is out right now.',
  nonePlanned: 'No hike is planned.',
  noMatch: 'No hike matches the search.',
  search: 'Search',
  loadFailed: 'The hikes could not be loaded. Please try again.',
  sessionExpired: /The session has expired/,
} as const;

const URL = '/api/staff/hikes';
const employee = { id: 2, email: 'employee@hut.test', role: 'EMPLOYEE' };

const anna = {
  id: 7,
  fullName: 'Anna Bianchi',
  email: 'anna@example.test',
  phone: '+39 333 111 2222',
  emergencyContact: 'Marco Bianchi · +39 333 999 8888',
};
const luca = { id: 9, fullName: 'Luca Verdi', email: null, phone: null, emergencyContact: null };

const hike = (patch: Partial<StaffHike>): StaffHike => ({
  id: 1,
  destination: 'Monte Vettore',
  route: 'From Forca di Presta',
  passagePoints: ['Rifugio Tito Zilioli'],
  departureDate: '2026-11-26',
  departureTime: '07:00',
  returnDate: '2026-11-26',
  returnTime: '17:00',
  predefinedHikeId: null,
  completedAt: null,
  cancelled: false,
  hiker: anna,
  ...patch,
});

// The API order: the latest departure first. "Now" is Thursday 26 November 2026, 10:00.
const later = hike({
  id: 4,
  destination: 'Monte Sibilla',
  departureDate: '2026-12-05',
  returnDate: '2026-12-05',
  hiker: luca,
  passagePoints: [],
});
const soon = hike({
  id: 3,
  destination: 'Lago di Pilato',
  departureDate: '2026-11-28',
  returnDate: '2026-11-28',
});
const out = hike({ id: 2, checkedInAt: '2026-11-26T06:55:00.000Z' });
// MH-24: completed by the hiker, so it is over; an open hike stays overdue in Active.
const past = hike({
  id: 1,
  destination: 'Pizzo del Diavolo',
  departureDate: '2026-11-20',
  returnDate: '2026-11-20',
  hiker: luca,
  completedAt: '2026-11-20T15:40:00.000Z',
});

const asStaff = (hikes: () => Response, me: unknown = employee) =>
  stubApi({ '/api/auth/me': () => json(me), [URL]: hikes });

const titles = () =>
  screen.getAllByRole('article').map((a) => within(a).getByRole('heading').textContent);
const tab = (name: RegExp) => screen.getByRole('tab', { name });

describe('StaffHikesPage (MH-20)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('asks a visitor to sign in with a staff account', async () => {
    const fetchMock = stubApi();
    renderAt('/staff/hikes');
    const notice = await screen.findByText(/to see the hikes\./);
    expect(within(notice).getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/login?next=%2Fstaff%2Fhikes',
    );
    expect(fetchMock.mock.calls.map(([url]) => url)).not.toContain(URL);
  });

  it('tells a hiker the page is for the staff, without loading the hikes', async () => {
    const fetchMock = stubApi({ '/api/auth/me': () => json(user) });
    renderAt('/staff/hikes');
    expect(await screen.findByText(TEXT.staffOnly)).toBeInTheDocument();
    expect(fetchMock.mock.calls.map(([url]) => url)).not.toContain(URL);
  });

  it.each(['EMPLOYEE', 'WARDEN'])('shows the hikers out now to the %s', async (role) => {
    asStaff(() => json([later, soon, out, past]), { ...employee, role });
    renderAt('/staff/hikes');
    expect(await screen.findByRole('heading', { name: 'Monte Vettore' })).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: TEXT.title })).toBeVisible();
    expect(tab(TEXT.active)).toHaveAttribute('aria-selected', 'true');
    expect(titles()).toEqual(['Monte Vettore']);
  });

  it('shows the hiker and their contacts on each hike', async () => {
    asStaff(() => json([out]));
    renderAt('/staff/hikes');
    const card = within(await screen.findByRole('article', { name: 'Monte Vettore' }));
    const hiker = within(card.getByRole('group', { name: 'Hiker' }));
    expect(hiker.getByText('Anna Bianchi')).toBeVisible();
    expect(hiker.getByRole('link', { name: anna.phone })).toHaveAttribute(
      'href',
      `tel:${anna.phone}`,
    );
    expect(hiker.getByRole('link', { name: anna.email })).toHaveAttribute(
      'href',
      `mailto:${anna.email}`,
    );
    // The emergency contact: the name, and under it the number as a link to call.
    expect(hiker.getByText('Marco Bianchi')).toBeVisible();
    expect(hiker.getByRole('link', { name: '+39 333 999 8888' })).toHaveAttribute(
      'href',
      'tel:+393339998888',
    );
    expect(card.getByText('Via Rifugio Tito Zilioli')).toBeVisible();
    // The expected return of an open hike stands out, its time in bold.
    const back = card.getByText('17:00', { selector: 'strong' }).closest('.hike-card__return');
    expect(back).toHaveTextContent('Thursday 26 November 2026, 17:00');
  });

  it('keeps the expected return of a completed hike plain', async () => {
    asStaff(() => json([hike({ completedAt: '2026-11-26T09:00:00.000Z' })]));
    renderAt('/staff/hikes');
    fireEvent.click(await screen.findByRole('tab', { name: TEXT.past }));
    const card = screen.getAllByRole('article')[0];
    expect(card.querySelector('.hike-card__return')).toBeNull();
  });

  it('shows a dash for the contacts a temporary hiker does not have', async () => {
    asStaff(() => json([hike({ hiker: luca })]));
    renderAt('/staff/hikes');
    const card = within(await screen.findByRole('article', { name: 'Monte Vettore' }));
    expect(within(card.getByRole('group', { name: 'Hiker' })).getAllByText('—')).toHaveLength(3);
  });

  it('counts the hikes per tab and lists the planned ones the soonest first', async () => {
    asStaff(() => json([later, soon, out, past]));
    renderAt('/staff/hikes');
    await screen.findByRole('article', { name: 'Monte Vettore' });
    expect(tab(TEXT.active)).toHaveTextContent('1');
    expect(tab(TEXT.planned)).toHaveTextContent('2');
    expect(tab(TEXT.past)).toHaveTextContent('1');

    fireEvent.click(tab(TEXT.planned));
    expect(titles()).toEqual(['Lago di Pilato', 'Monte Sibilla']);
    fireEvent.click(tab(TEXT.past));
    expect(titles()).toEqual(['Pizzo del Diavolo']);
  });

  it('searches by hiker, destination and passage point', async () => {
    asStaff(() => json([later, soon, out, past]));
    renderAt('/staff/hikes');
    await screen.findByRole('article', { name: 'Monte Vettore' });
    fireEvent.click(tab(TEXT.planned));

    fireEvent.change(screen.getByLabelText(TEXT.search), { target: { value: 'luca' } });
    expect(titles()).toEqual(['Monte Sibilla']);
    expect(tab(TEXT.active)).toHaveTextContent('0');

    fireEvent.change(screen.getByLabelText(TEXT.search), { target: { value: 'PILATO' } });
    expect(titles()).toEqual(['Lago di Pilato']);

    fireEvent.change(screen.getByLabelText(TEXT.search), { target: { value: 'zilioli' } });
    expect(titles()).toEqual(['Lago di Pilato']);

    fireEvent.change(screen.getByLabelText(TEXT.search), { target: { value: 'nowhere' } });
    expect(screen.getByText(TEXT.noMatch)).toBeInTheDocument();
  });

  it('searches by route', async () => {
    // Same hiker, same destination words: only the route tells these two hikes apart.
    const chiaretto = hike({
      id: 5,
      destination: 'Cima Vallelunga',
      route: 'Along the Chiaretto lake',
      departureDate: '2026-11-29',
      returnDate: '2026-11-29',
      passagePoints: [],
    });
    asStaff(() => json([chiaretto, soon]));
    renderAt('/staff/hikes');
    // Both hikes are planned, so the default Under way tab is empty until Planned is opened.
    await screen.findByText(TEXT.noneOut);
    fireEvent.click(tab(TEXT.planned));
    await screen.findByRole('article', { name: 'Cima Vallelunga' });
    expect(titles()).toEqual(['Lago di Pilato', 'Cima Vallelunga']);

    fireEvent.change(screen.getByLabelText(TEXT.search), { target: { value: 'chiaretto' } });
    expect(titles()).toEqual(['Cima Vallelunga']);
  });

  it('asks for the hikes again one minute later', async () => {
    // Every timer is faked here, so the refresh interval of the page can be moved on by hand;
    // promises are flushed by advanceTimersByTimeAsync instead of by the usual findBy* waits.
    vi.useFakeTimers({
      toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0));
    let answers = 0;
    asStaff(() => json(++answers === 1 ? [out] : [out, soon]));
    renderAt('/staff/hikes');

    // Enough for the session and the first list to arrive, far from the one minute of the refresh.
    await vi.advanceTimersByTimeAsync(1_000);
    expect(answers).toBe(1);
    expect(titles()).toEqual(['Monte Vettore']);
    expect(tab(TEXT.planned)).toHaveTextContent('0');

    await vi.advanceTimersByTimeAsync(60_000);

    expect(answers).toBe(2);
    expect(tab(TEXT.planned)).toHaveTextContent('1');
    fireEvent.click(tab(TEXT.planned));
    expect(titles()).toEqual(['Lago di Pilato']);
  });

  it('says when no hiker is out and no hike is planned', async () => {
    asStaff(() => json([past]));
    renderAt('/staff/hikes');
    expect(await screen.findByText(TEXT.noneOut)).toBeInTheDocument();
    fireEvent.click(tab(TEXT.planned));
    expect(screen.getByText(TEXT.nonePlanned)).toBeInTheDocument();
  });

  it('shows the loading text while the hikes arrive', async () => {
    asStaff(() => json([]));
    renderAt('/staff/hikes');
    expect(await screen.findByText(TEXT.loading)).toBeInTheDocument();
  });

  it('offers to sign in again when the session has expired', async () => {
    asStaff(() => json({ message: 'Not authenticated' }, 401));
    renderAt('/staff/hikes');
    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.sessionExpired);
  });

  it('shows a generic message for an unexpected error', async () => {
    asStaff(() => json({}, 500));
    renderAt('/staff/hikes');
    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.loadFailed);
  });

  // MH-22: the hikes closed by the hikers are over, whatever their dates: the staff find them in
  // Past with their state, and cannot close a hike for a hiker.
  it('lists the completed and cancelled hikes in Past, with their state and time', async () => {
    const closedAt = new Date(2026, 10, 26, 9, 15).toISOString();
    asStaff(() =>
      json([
        { ...soon, completedAt: closedAt, cancelled: true },
        { ...out, completedAt: closedAt },
        past,
      ]),
    );
    renderAt('/staff/hikes');

    await screen.findByText('No hiker is out right now.');
    expect(tab(TEXT.active)).toHaveTextContent('0');
    expect(tab(TEXT.planned)).toHaveTextContent('0');
    expect(tab(TEXT.past)).toHaveTextContent('3');

    fireEvent.click(tab(TEXT.past));
    expect(titles()).toEqual(['Lago di Pilato', 'Monte Vettore', 'Pizzo del Diavolo']);
    const lago = within(screen.getByRole('article', { name: 'Lago di Pilato' }));
    expect(lago.getAllByText('Cancelled')).toHaveLength(2);
    expect(lago.getByText('Thursday 26 November 2026, 09:15')).toBeVisible();
    const vettore = within(screen.getByRole('article', { name: 'Monte Vettore' }));
    expect(vettore.getAllByText('Completed')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /Confirm safe arrival|Cancel hike/ })).toBeNull();
  });

  it('offers the staff no action on an open hike', async () => {
    asStaff(() => json([out]));
    renderAt('/staff/hikes');
    const card = within(await screen.findByRole('article', { name: 'Monte Vettore' }));
    expect(card.queryByRole('button', { name: /Confirm safe arrival|Cancel hike/ })).toBeNull();
  });
});

// MH-21: the active hikes (R1), their details and time left (R2), the staff check-in (R3) and
// the hikes started without one (R4). "Now" is Thursday 26 November 2026, 10:00.
describe('StaffHikesPage (MH-21)', () => {
  const MH21 = {
    noCheckIn: 'No check-in',
    underWay: 'Under way',
    checkIn: 'Check in',
    failed: 'The check-in could not be recorded. Please try again.',
  } as const;

  // Started without a check-in: back at 18:00 and 15:00.
  const bove = hike({
    id: 5,
    destination: 'Monte Bove',
    departureTime: '08:00',
    returnTime: '18:00',
    hiker: luca,
  });
  const porche = hike({
    id: 6,
    destination: 'Monte Porche',
    departureTime: '09:00',
    returnTime: '15:00',
  });
  // Checked in: back at 12:00 (and `out`, Monte Vettore, at 17:00).
  const priora = hike({
    id: 7,
    destination: 'Monte Priora',
    departureTime: '06:00',
    returnTime: '12:00',
    checkedInAt: '2026-11-26T05:10:00.000Z',
  });
  const CHECK_IN_URL = '/api/hikes/5/check-in';

  const checkInOf = (name: string) =>
    within(screen.getByRole('article', { name })).queryByRole('button', { name: MH21.checkIn });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('lists in Active the hikes out now, with and without a check-in, and counts them', async () => {
    asStaff(() => json([later, soon, bove, porche, priora, out, past]));
    renderAt('/staff/hikes');
    await screen.findByRole('article', { name: 'Monte Bove' });
    expect(tab(TEXT.active)).toHaveTextContent('4');
    expect(tab(TEXT.planned)).toHaveTextContent('2');
    expect(tab(TEXT.past)).toHaveTextContent('1');
  });

  it('puts the hikes without a check-in first, then the soonest expected return', async () => {
    asStaff(() => json([bove, out, porche, priora]));
    renderAt('/staff/hikes');
    await screen.findByRole('article', { name: 'Monte Bove' });
    expect(titles()).toEqual(['Monte Porche', 'Monte Bove', 'Monte Priora', 'Monte Vettore']);
  });

  it('flags a started hike without a check-in, with the time left and the Check in button', async () => {
    asStaff(() => json([bove]));
    renderAt('/staff/hikes');
    const card = within(await screen.findByRole('article', { name: 'Monte Bove' }));
    expect(card.getByText(MH21.noCheckIn)).toBeVisible();
    expect(card.getByText('Due back in 8h')).toBeVisible();
    expect(card.getByText('Luca Verdi')).toBeVisible();
    expect(card.getByRole('button', { name: MH21.checkIn })).toBeEnabled();
  });

  it('shows a checked-in hike as Under way, with the check-in time and no button', async () => {
    asStaff(() => json([out]));
    renderAt('/staff/hikes');
    const card = within(await screen.findByRole('article', { name: 'Monte Vettore' }));
    expect(card.getByText(MH21.underWay)).toBeVisible();
    expect(card.getByText('Due back in 7h')).toBeVisible();
    expect(card.getByText('Checked in')).toBeVisible();
    expect(checkInOf('Monte Vettore')).not.toBeInTheDocument();
  });

  it('offers no check-in on the planned and the past hikes', async () => {
    asStaff(() => json([soon, past]));
    renderAt('/staff/hikes');
    await screen.findByText(TEXT.noneOut);
    fireEvent.click(tab(TEXT.planned));
    expect(checkInOf('Lago di Pilato')).not.toBeInTheDocument();
    expect(screen.queryByText(/Due back/)).not.toBeInTheDocument();
    fireEvent.click(tab(TEXT.past));
    expect(checkInOf('Pizzo del Diavolo')).not.toBeInTheDocument();
  });

  it('checks in a hike and shows it Under way once the list is read again', async () => {
    let reads = 0;
    const fetchMock = stubApi({
      '/api/auth/me': () => json(employee),
      [URL]: () => {
        reads += 1;
        return json([reads === 1 ? bove : { ...bove, checkedInAt: '2026-11-26T09:00:00.000Z' }]);
      },
      [CHECK_IN_URL]: () => json({ ...bove, checkedInAt: '2026-11-26T09:00:00.000Z' }),
    });
    renderAt('/staff/hikes');
    fireEvent.click(
      within(await screen.findByRole('article', { name: 'Monte Bove' })).getByRole('button', {
        name: MH21.checkIn,
      }),
    );

    expect(await screen.findByText('Check-in recorded: Monte Bove.')).toBeVisible();
    const card = within(screen.getByRole('article', { name: 'Monte Bove' }));
    expect(await card.findByText(MH21.underWay)).toBeVisible();
    expect(checkInOf('Monte Bove')).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.filter(([url]) => url === CHECK_IN_URL)).toHaveLength(1);
    expect(fetchMock.mock.calls.find(([url]) => url === CHECK_IN_URL)?.[1]?.method).toBe('POST');
    expect(tab(TEXT.active)).toHaveTextContent('1');
  });

  it.each([
    [409, 'The hike is already over'],
    [404, 'Hike not found'],
  ])('keeps the hike flagged and shows the API message on %i', async (status, message) => {
    stubApi({
      '/api/auth/me': () => json(employee),
      [URL]: () => json([bove]),
      [CHECK_IN_URL]: () => json({ message }, status),
    });
    renderAt('/staff/hikes');
    fireEvent.click(
      within(await screen.findByRole('article', { name: 'Monte Bove' })).getByRole('button', {
        name: MH21.checkIn,
      }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(checkInOf('Monte Bove')).toBeEnabled();
  });

  describe('as time passes, without new data', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    });

    it('moves a planned hike to Active, flagged, at its departure', async () => {
      vi.setSystemTime(new Date(2026, 10, 26, 7, 59, 40));
      asStaff(() => json([bove]));
      renderAt('/staff/hikes');
      expect(await screen.findByText(TEXT.noneOut)).toBeInTheDocument();

      act(() => vi.advanceTimersByTime(30_000));
      const card = within(await screen.findByRole('article', { name: 'Monte Bove' }));
      expect(card.getByText(MH21.noCheckIn)).toBeVisible();
      expect(tab(TEXT.planned)).toHaveTextContent('0');
    });

    // MH-24: a hike still open at its expected return stays watched, as Late.
    it('keeps an active hike in Active, as Late, at its expected return', async () => {
      vi.setSystemTime(new Date(2026, 10, 26, 16, 59, 40));
      asStaff(() => json([out]));
      renderAt('/staff/hikes');
      const card = within(await screen.findByRole('article', { name: 'Monte Vettore' }));
      expect(card.getByText('Due back now')).toBeVisible();
      expect(card.getByText(MH21.underWay)).toBeVisible();

      act(() => vi.advanceTimersByTime(30_000));
      expect(await card.findByText('Late')).toBeVisible();
      expect(tab(TEXT.active)).toHaveTextContent('1');
      expect(tab(TEXT.past)).toHaveTextContent('0');
    });
  });
});

// MH-24: the hikes still open after their expected return stay in Active, flagged late and then
// overdue (2 hours after the return), the most urgent first. "Now" is Thursday 26 November 2026,
// 10:00.
describe('StaffHikesPage (MH-24)', () => {
  const MH24 = { late: 'Late', overdue: 'Missing' } as const;

  // Back at 07:30: 2h 30m late, overdue.
  const corvo = hike({
    id: 11,
    destination: 'Monte Corvo',
    departureTime: '05:00',
    returnTime: '07:30',
    hiker: luca,
  });
  // Back at 09:15: 45 minutes late.
  const berro = hike({
    id: 12,
    destination: 'Pizzo Berro',
    departureTime: '06:00',
    returnTime: '09:15',
    checkedInAt: '2026-11-26T05:05:00.000Z',
  });
  // Started at 08:00 without a check-in, back at 18:00.
  const bove = hike({
    id: 13,
    destination: 'Monte Bove',
    departureTime: '08:00',
    returnTime: '18:00',
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps the late and overdue hikes in Active and counts them', async () => {
    asStaff(() => json([later, bove, berro, corvo, out, past]));
    renderAt('/staff/hikes');
    await screen.findByRole('article', { name: 'Monte Corvo' });
    expect(tab(TEXT.active)).toHaveTextContent('4');
    expect(tab(TEXT.planned)).toHaveTextContent('1');
    expect(tab(TEXT.past)).toHaveTextContent('1');
  });

  it('puts the overdue hikes first, then the late ones, then the ones without a check-in', async () => {
    asStaff(() => json([out, bove, berro, corvo]));
    renderAt('/staff/hikes');
    await screen.findByRole('article', { name: 'Monte Corvo' });
    expect(titles()).toEqual(['Monte Corvo', 'Pizzo Berro', 'Monte Bove', 'Monte Vettore']);
  });

  it('flags an overdue hike with how late the hiker is and their contacts', async () => {
    asStaff(() => json([corvo]));
    renderAt('/staff/hikes');
    const card = within(await screen.findByRole('article', { name: 'Monte Corvo' }));
    expect(card.getByText(MH24.overdue)).toBeVisible();
    expect(card.getByText('2h 30m late')).toBeVisible();
    expect(card.getByText('Luca Verdi')).toBeVisible();
    expect(card.queryByRole('button', { name: 'Check in' })).toBeNull();
  });

  it('flags a late hike, not yet overdue, with how late the hiker is', async () => {
    asStaff(() => json([berro]));
    renderAt('/staff/hikes');
    const card = within(await screen.findByRole('article', { name: 'Pizzo Berro' }));
    expect(card.getByText(MH24.late)).toBeVisible();
    expect(card.getByText('45m late')).toBeVisible();
    expect(card.queryByText(MH24.overdue)).toBeNull();
  });

  // The MH-24 clarification: a hiker who marks the safe arrival leaves the active hikes.
  it('moves an overdue hike to Past, as Completed, once the hiker has closed it', async () => {
    const closedAt = new Date(2026, 10, 26, 9, 50).toISOString();
    asStaff(() => json([{ ...corvo, completedAt: closedAt }]));
    renderAt('/staff/hikes');
    expect(await screen.findByText(TEXT.noneOut)).toBeInTheDocument();
    fireEvent.click(tab(TEXT.past));
    const card = within(screen.getByRole('article', { name: 'Monte Corvo' }));
    expect(card.getAllByText('Completed')).toHaveLength(2);
    expect(card.queryByText(/late/)).toBeNull();
  });

  // The emergency is over only when the hiker marks the hike done, however old it is.
  it('keeps a hike nobody closed overdue in Active, days after its expected return', async () => {
    asStaff(() =>
      json([
        hike({
          id: 14,
          destination: 'Monte Argentella',
          departureDate: '2026-11-23',
          returnDate: '2026-11-23',
          returnTime: '10:00',
        }),
      ]),
    );
    renderAt('/staff/hikes');
    const card = within(await screen.findByRole('article', { name: 'Monte Argentella' }));
    expect(card.getByText(MH24.overdue)).toBeVisible();
    expect(card.getByText('3d late')).toBeVisible();
    expect(tab(TEXT.active)).toHaveTextContent('1');
    expect(tab(TEXT.past)).toHaveTextContent('0');
  });

  it('turns a late hike overdue 2 hours after its expected return, without new data', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date(2026, 10, 26, 11, 14, 40));
    asStaff(() => json([berro]));
    renderAt('/staff/hikes');
    const card = within(await screen.findByRole('article', { name: 'Pizzo Berro' }));
    expect(card.getByText(MH24.late)).toBeVisible();

    act(() => vi.advanceTimersByTime(30_000));
    expect(await card.findByText(MH24.overdue)).toBeVisible();
    expect(card.getByText('2h late')).toBeVisible();
  });
});

// MH-25 R1, R2: the warden opens the emergency details from an overdue hike. "Now" is Thursday
// 26 November 2026, 10:00.
describe('StaffHikesPage (MH-25)', () => {
  const EMERGENCY = 'Emergency details';
  const warden = { id: 3, email: 'warden@hut.test', role: 'WARDEN' };
  // Back at 08:00: exactly 2 hours late, overdue. Back at 08:01: still only late.
  const overdue = hike({ id: 21, destination: 'Monte Corvo', returnTime: '08:00' });
  const late = hike({ id: 22, destination: 'Pizzo Berro', returnTime: '08:01' });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('links the warden to the emergency details of the overdue hikes only', async () => {
    asStaff(() => json([overdue, late, out]), warden);
    renderAt('/staff/hikes');
    const card = within(await screen.findByRole('article', { name: 'Monte Corvo' }));
    expect(card.getByRole('link', { name: EMERGENCY })).toHaveAttribute(
      'href',
      '/staff/hikes/21/emergency',
    );
    expect(screen.getAllByRole('article')).toHaveLength(3);
    expect(screen.getAllByRole('link', { name: EMERGENCY })).toHaveLength(1);
  });

  it('offers no emergency details to an employee', async () => {
    asStaff(() => json([overdue]), employee);
    renderAt('/staff/hikes');
    await screen.findByRole('article', { name: 'Monte Corvo' });
    expect(screen.queryByRole('link', { name: EMERGENCY })).not.toBeInTheDocument();
  });
});

// MH-24: "See hike" in the alerts opens /staff/hikes?hike=<id> at the card of that hike.
describe('StaffHikesPage (MH-24, See hike)', () => {
  const corvo = hike({
    id: 11,
    destination: 'Monte Corvo',
    departureTime: '05:00',
    returnTime: '07:30',
    hiker: luca,
  });
  const scrollIntoView = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0));
    Element.prototype.scrollIntoView = scrollIntoView;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    scrollIntoView.mockReset();
    // jsdom has no scrollIntoView of its own.
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  it('scrolls to the overdue hike in Active, highlights it and moves the focus there', async () => {
    asStaff(() => json([out, corvo, later]));
    renderAt('/staff/hikes?hike=11');
    const card = await screen.findByRole('article', { name: 'Monte Corvo' });
    expect(tab(TEXT.active)).toHaveAttribute('aria-selected', 'true');
    expect(card).toHaveClass('booking-card--targeted');
    expect(card).toHaveFocus();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(card);
    expect(screen.getByRole('article', { name: 'Monte Vettore' })).not.toHaveClass(
      'booking-card--targeted',
    );
  });

  it('opens the Past tab for a hike the hiker has completed', async () => {
    asStaff(() => json([out, past]));
    renderAt('/staff/hikes?hike=1');
    const card = await screen.findByRole('article', { name: 'Pizzo del Diavolo' });
    expect(tab(TEXT.past)).toHaveAttribute('aria-selected', 'true');
    expect(card).toHaveFocus();
  });

  it('opens the Planned tab for a hike not started yet', async () => {
    asStaff(() => json([later, out]));
    renderAt('/staff/hikes?hike=4');
    await screen.findByRole('article', { name: 'Monte Sibilla' });
    expect(tab(TEXT.planned)).toHaveAttribute('aria-selected', 'true');
  });

  it('clears a search that hides the hike', async () => {
    asStaff(() => json([out, corvo]));
    const router = renderAt('/staff/hikes');
    await screen.findByRole('article', { name: 'Monte Corvo' });
    fireEvent.change(screen.getByRole('searchbox', { name: TEXT.search }), {
      target: { value: 'Vettore' },
    });
    expect(screen.queryByRole('article', { name: 'Monte Corvo' })).toBeNull();

    await act(() => router.navigate('/staff/hikes?hike=11'));
    expect(screen.getByRole('searchbox', { name: TEXT.search })).toHaveValue('');
    expect(screen.getByRole('article', { name: 'Monte Corvo' })).toHaveFocus();
  });

  it('scrolls again when the same link is followed again', async () => {
    asStaff(() => json([out, corvo]));
    const router = renderAt('/staff/hikes?hike=11');
    await screen.findByRole('article', { name: 'Monte Corvo' });
    fireEvent.click(tab(TEXT.past));

    await act(() => router.navigate('/staff/hikes?hike=11'));
    expect(tab(TEXT.active)).toHaveAttribute('aria-selected', 'true');
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it('opens the page as usual for a hike that is not in the list', async () => {
    asStaff(() => json([out]));
    renderAt('/staff/hikes?hike=99');
    const card = await screen.findByRole('article', { name: 'Monte Vettore' });
    expect(tab(TEXT.active)).toHaveAttribute('aria-selected', 'true');
    expect(card).not.toHaveClass('booking-card--targeted');
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});
