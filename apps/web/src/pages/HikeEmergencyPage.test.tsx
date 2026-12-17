import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HikeEmergency } from '@mountain-hut/shared';
import { json, renderAt, stubApi, user } from '../test/app.tsx';

const TEXT = {
  title: 'Emergency details',
  loading: 'Loading emergency details…',
  wardenOnly: 'This page is for the hut warden.',
  notFound: 'Hike not found.',
  loadFailed: 'Emergency details could not be loaded. Please try again.',
  sessionExpired: /The session has expired/,
  overdue: '5h 30m overdue',
  copy: 'Copy rescue summary',
  copied: 'Rescue summary copied to clipboard.',
  copyFailed: 'Could not copy the summary.',
  noCheckIn: 'No departure check-in recorded',
  print: 'Print summary',
  completed: 'The hiker has marked this hike as completed: it is not an emergency any more',
} as const;

const URL = '/api/staff/hikes/42/emergency';
const warden = { id: 3, email: 'warden@hut.test', role: 'WARDEN' };
const employee = { id: 2, email: 'employee@hut.test', role: 'EMPLOYEE' };

// The example response of docs/stories/MH-25-access-emergency-details.md.
const emergency: HikeEmergency = {
  id: 42,
  destination: 'Monte Vettore',
  route: 'From Forca di Presta',
  passagePoints: ['Rifugio Zilioli', 'Cima del Redentore'],
  departureDate: '2026-12-16',
  departureTime: '08:00',
  returnDate: '2026-12-16',
  returnTime: '15:00',
  predefinedHikeId: null,
  checkedInAt: '2026-12-16T07:05:12.000Z',
  completedAt: null,
  cancelled: false,
  partySize: 3,
  partyMembers: [
    { firstName: 'Anna', lastName: 'Rossi', phone: '+39 333 1112223' },
    { firstName: 'Gina', lastName: 'Russo', phone: null },
  ],
  hiker: {
    id: 15,
    fullName: 'Mario Rossi',
    email: 'mario.rossi@example.com',
    phone: '+39 333 1234567',
    emergencyContact: 'Lucia Rossi, +39 347 7654321',
    notes: 'Asthma, carries an inhaler',
  },
  expectedReturnAt: '2026-12-16T14:00:00.000Z',
};

const asWarden = (answer: () => Response = () => json(emergency)) =>
  stubApi({ '/api/auth/me': () => json(warden), [URL]: answer });

const requested = (fetchMock: ReturnType<typeof stubApi>) => fetchMock.mock.calls.map(([u]) => u);

describe('HikeEmergencyPage (MH-25)', () => {
  beforeEach(() => {
    // 19:30 UTC: 5 h 30 min after the expected return.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-16T19:30:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('asks a visitor to sign in as a warden, without loading the details', async () => {
    const fetchMock = stubApi();
    renderAt('/staff/hikes/42/emergency');
    const notice = await screen.findByText(/with a warden account/);
    expect(within(notice).getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/login?next=%2Fstaff%2Fhikes%2F42%2Femergency',
    );
    expect(requested(fetchMock)).not.toContain(URL);
  });

  it.each([
    ['hiker', user],
    ['employee', employee],
  ])('tells a %s the page is for the warden, without loading the details', async (_, me) => {
    const fetchMock = stubApi({ '/api/auth/me': () => json(me) });
    renderAt('/staff/hikes/42/emergency');
    expect(await screen.findByText(TEXT.wardenOnly)).toBeVisible();
    expect(requested(fetchMock)).not.toContain(URL);
  });

  it.each(['abc', '0', '-3', '4.5', '2147483648'])(
    'does not ask the API for the invalid id %s',
    async (id) => {
      const fetchMock = asWarden();
      renderAt(`/staff/hikes/${id}/emergency`);
      expect(await screen.findByText(TEXT.notFound)).toBeVisible();
      expect(requested(fetchMock).filter((u) => u.includes('/emergency'))).toEqual([]);
    },
  );

  it('shows a loading notice while the details are read', async () => {
    asWarden(() => new Promise<Response>(() => undefined) as unknown as Response);
    renderAt('/staff/hikes/42/emergency');
    expect(await screen.findByText(TEXT.loading)).toHaveAttribute('role', 'status');
  });

  it('reads the details from the emergency endpoint, not from the staff list', async () => {
    const fetchMock = asWarden();
    renderAt('/staff/hikes/42/emergency');
    expect(await screen.findByRole('heading', { level: 1, name: TEXT.title })).toBeVisible();
    await screen.findByText(TEXT.overdue);
    expect(requested(fetchMock)).toContain(URL);
    expect(requested(fetchMock)).not.toContain('/api/staff/hikes');
  });

  it('counts the time overdue from the expected return instant', async () => {
    asWarden();
    renderAt('/staff/hikes/42/emergency');
    const banner = within(await screen.findByRole('region', { name: 'Overdue status' }));
    expect(banner.getByText(TEXT.overdue)).toBeVisible();
    expect(banner.getByRole('heading', { name: 'Monte Vettore' })).toBeVisible();
  });

  it('shows the route, the passage points and the check-in', async () => {
    asWarden();
    renderAt('/staff/hikes/42/emergency');
    const route = within(await screen.findByRole('region', { name: 'Route and schedule' }));
    expect(route.getByText('From Forca di Presta')).toBeVisible();
    expect(route.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Rifugio Zilioli',
      'Cima del Redentore',
    ]);
    expect(route.queryByText(TEXT.noCheckIn)).not.toBeInTheDocument();
  });

  it('warns when nobody checked in at the departure', async () => {
    asWarden(() => json({ ...emergency, checkedInAt: null }));
    renderAt('/staff/hikes/42/emergency');
    expect(await screen.findByText(TEXT.noCheckIn)).toBeVisible();
  });

  it('shows the registering hiker, the emergency contact and the notes of the profile', async () => {
    asWarden();
    renderAt('/staff/hikes/42/emergency');
    const contact = within(await screen.findByRole('region', { name: 'Emergency contact' }));
    expect(contact.getByText('Lucia Rossi, +39 347 7654321')).toBeVisible();
    expect(contact.getByText('Mario Rossi')).toBeVisible();
    expect(contact.getByRole('link', { name: '+39 333 1234567' })).toHaveAttribute(
      'href',
      'tel:+39 333 1234567',
    );
    expect(contact.getByRole('link', { name: 'mario.rossi@example.com' })).toHaveAttribute(
      'href',
      'mailto:mario.rossi@example.com',
    );
    expect(contact.getByText('Asthma, carries an inhaler')).toBeVisible();
  });

  it('says what is not provided for a hiker without phone, email, contact or notes', async () => {
    asWarden(() =>
      json({
        ...emergency,
        hiker: {
          ...emergency.hiker,
          phone: null,
          email: null,
          emergencyContact: null,
          notes: null,
        },
      }),
    );
    renderAt('/staff/hikes/42/emergency');
    const contact = within(await screen.findByRole('region', { name: 'Emergency contact' }));
    expect(contact.getAllByText('Not provided')).toHaveLength(3);
    expect(contact.getByText('None')).toBeVisible();
  });

  it('lists the party: the size, the hiker and each member with their phone', async () => {
    asWarden();
    renderAt('/staff/hikes/42/emergency');
    const party = within(await screen.findByRole('region', { name: 'Party members' }));
    expect(party.getByText('Declared party size: 3 people')).toBeVisible();
    const people = party.getAllByRole('listitem');
    expect(people).toHaveLength(3);
    expect(within(people[0]).getByText('Mario Rossi')).toBeVisible();
    expect(within(people[1]).getByText('Anna Rossi')).toBeVisible();
    expect(within(people[1]).getByRole('link', { name: '+39 333 1112223' })).toHaveAttribute(
      'href',
      'tel:+39 333 1112223',
    );
    expect(within(people[2]).getByText('Gina Russo')).toBeVisible();
    expect(within(people[2]).getByText('Phone not provided')).toBeVisible();
  });

  it('counts the members the hiker did not name', async () => {
    asWarden(() => json({ ...emergency, partySize: 5 }));
    renderAt('/staff/hikes/42/emergency');
    expect(await screen.findByText(/2 additional unnamed members/)).toBeVisible();
  });

  it('handles a hike without a party: size null and no members', async () => {
    asWarden(() => json({ ...emergency, partySize: null, partyMembers: [] }));
    renderAt('/staff/hikes/42/emergency');
    const party = within(await screen.findByRole('region', { name: 'Party members' }));
    expect(party.getByText(/only the registering hiker is on record/)).toBeVisible();
    expect(party.getByText('No additional party members were registered.')).toBeVisible();
    expect(party.getAllByRole('listitem')).toHaveLength(1);
  });

  it.each([
    [404, 'Hike not found'],
    [409, 'This hike was cancelled: it is not an emergency'],
    [409, 'The hiker has marked this hike as completed: it is not an emergency any more'],
    [
      422,
      'This hike is not overdue: its emergency details are available 2 hours after the expected return',
    ],
    [403, 'Operation not allowed for your role'],
  ])('shows the message of the API on %s: %s', async (status, message) => {
    asWarden(() => json({ message }, status));
    renderAt('/staff/hikes/42/emergency');
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('link', { name: 'Back to hikes' })).toHaveAttribute(
      'href',
      '/staff/hikes',
    );
    expect(screen.queryByRole('region', { name: 'Overdue status' })).not.toBeInTheDocument();
  });

  it('does not retry a refusal of the API', async () => {
    const fetchMock = asWarden(() => json({ message: 'Hike not found' }, 404));
    renderAt('/staff/hikes/42/emergency');
    await screen.findByRole('alert');
    expect(requested(fetchMock).filter((u) => u === URL)).toHaveLength(1);
  });

  it('shows a general message for any other failure', async () => {
    asWarden(() => json({ message: 'boom' }, 500));
    renderAt('/staff/hikes/42/emergency');
    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.loadFailed);
  });

  it('shows the session notice on 401', async () => {
    asWarden(() => json({}, 401));
    renderAt('/staff/hikes/42/emergency');
    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.sessionExpired);
  });

  it('copies the rescue summary with the notes and the party', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    asWarden();
    renderAt('/staff/hikes/42/emergency');
    fireEvent.click(await screen.findByRole('button', { name: TEXT.copy }));
    expect(await screen.findByText(TEXT.copied)).toBeVisible();
    const summary = (writeText.mock.calls[0] as unknown as [string])[0];
    expect(summary).toContain('RESCUE BRIEFING — OVERDUE HIKE (#42)');
    expect(summary).toContain('Status: 5h 30m overdue');
    expect(summary).toContain('Passage points: Rifugio Zilioli -> Cima del Redentore');
    expect(summary).toContain('Emergency contact: Lucia Rossi, +39 347 7654321');
    expect(summary).toContain('Notes: Asthma, carries an inhaler');
    expect(summary).toContain('Declared party size: 3 people');
    expect(summary).toContain('2. Anna Rossi — Phone: +39 333 1112223');
    expect(summary).toContain('3. Gina Russo — Phone: Phone not provided');
  });

  it('tells the warden when the summary could not be copied', async () => {
    const writeText = vi.fn(() => Promise.reject(new Error('denied')));
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    asWarden();
    renderAt('/staff/hikes/42/emergency');
    fireEvent.click(await screen.findByRole('button', { name: TEXT.copy }));
    expect(await screen.findByText(TEXT.copyFailed)).toBeVisible();
  });

  it('opens the print dialog of the browser', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    asWarden();
    renderAt('/staff/hikes/42/emergency');
    fireEvent.click(await screen.findByRole('button', { name: TEXT.print }));
    expect(print).toHaveBeenCalledTimes(1);
  });

  it('shows the departure, the expected return and the check-in with their day', async () => {
    const checkedInAt = new Date(2026, 11, 15, 8, 5).toISOString();
    // Leaves the day before, so the two days cannot be mixed up.
    asWarden(() => json({ ...emergency, departureDate: '2026-12-15', checkedInAt }));
    renderAt('/staff/hikes/42/emergency');
    const route = within(await screen.findByRole('region', { name: 'Route and schedule' }));
    const value = (term: string) => route.getByText(term).nextElementSibling?.textContent;
    expect(value('Departure')).toBe('Tuesday 15 December 2026, 08:00');
    expect(value('Expected return')).toBe('Wednesday 16 December 2026, 15:00');
    expect(value('Check-in')).toBe('Tuesday 15 December 2026, 08:05');
  });

  it('says when the hiker gave no passage points', async () => {
    asWarden(() => json({ ...emergency, passagePoints: [] }));
    renderAt('/staff/hikes/42/emergency');
    const route = within(await screen.findByRole('region', { name: 'Route and schedule' }));
    expect(route.getByText('None specified')).toBeVisible();
    expect(route.queryByRole('list')).not.toBeInTheDocument();
  });

  it.each([
    ['one unnamed member', 4, 'Declared party size: 4 people (1 additional unnamed member)'],
    ['the size not given', null, 'Registered party members: 3 people listed'],
  ])('sums up a party with %s', async (_case, partySize, text) => {
    asWarden(() => json({ ...emergency, partySize }));
    renderAt('/staff/hikes/42/emergency');
    const party = within(await screen.findByRole('region', { name: 'Party members' }));
    expect(party.getByText(text)).toBeVisible();
  });

  it('sums up a hiker alone as one person', async () => {
    asWarden(() => json({ ...emergency, partySize: 1, partyMembers: [] }));
    renderAt('/staff/hikes/42/emergency');
    const party = within(await screen.findByRole('region', { name: 'Party members' }));
    expect(party.getByText('Declared party size: 1 person')).toBeVisible();
  });

  describe('while the page stays open', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
      vi.setSystemTime(new Date('2026-12-16T19:30:00.000Z'));
    });

    it('keeps counting the time overdue', async () => {
      asWarden();
      renderAt('/staff/hikes/42/emergency');
      expect(await screen.findByText(TEXT.overdue)).toBeVisible();
      act(() => vi.advanceTimersByTime(30_000));
      expect(screen.getByText(TEXT.overdue)).toBeVisible();
      act(() => vi.advanceTimersByTime(30_000));
      expect(await screen.findByText('5h 31m overdue')).toBeVisible();
    });

    // R3: once the hiker marks the hike as completed it is not an emergency any more.
    it('replaces the details with the message of the API once the hiker closes the hike', async () => {
      let answer = () => json(emergency);
      asWarden(() => answer());
      renderAt('/staff/hikes/42/emergency');
      await screen.findByText(TEXT.overdue);

      answer = () => json({ message: TEXT.completed }, 409);
      act(() => vi.advanceTimersByTime(60_000));
      expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.completed);
      expect(screen.queryByText('Lucia Rossi, +39 347 7654321')).not.toBeInTheDocument();
    });
  });
});
