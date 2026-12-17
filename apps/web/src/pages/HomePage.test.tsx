import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StaffHike } from '@mountain-hut/shared';
import { json, renderAt, stubApi, user } from '../test/app.tsx';

const TEXT = {
  glance: 'Today at a glance',
  about: 'A home among the mountains.',
  info: 'Essential information',
  date: 'Thursday 10 December 2026',
  hikersOut: /^Hikers out today/,
  scheduled: /^Hikes scheduled/,
  overdue: /^Overdue hikers/,
  everyoneBack: 'Everyone is back.',
  lateHint: '2 hours or more past their expected return',
  nextSlot: /^Next slot/,
  noMoreSlots: 'No more slots today.',
  menuReminder: /^Menu reminder/,
  hikesFailed: 'Could not load the hikes.',
  slotsFailed: 'Could not load the slots.',
  seatsFailed: 'Could not load the booked seats.',
  sessionExpired: /The session has expired/,
} as const;

// "Now" is Thursday 10 December 2026, 16:20, hut local time.
const TODAY = '2026-12-10';
const employee = { id: 2, email: 'employee@hut.test', role: 'EMPLOYEE' };
const HIKES = '/api/staff/hikes';
const SCHEDULE = `/api/slots/schedule?date=${TODAY}`;
const MEALS = `/api/meals?date=${TODAY}`;
const floorOf = (id: number) => `/api/slots/${id}/floor`;

const hike = (patch: Partial<StaffHike>): StaffHike => ({
  id: 1,
  destination: 'Monte Vettore',
  route: 'From Forca di Presta',
  passagePoints: [],
  departureDate: TODAY,
  departureTime: '08:00',
  returnDate: TODAY,
  returnTime: '18:00',
  predefinedHikeId: null,
  checkedInAt: null,
  completedAt: null,
  cancelled: false,
  hiker: { id: 7, fullName: 'Anna Bianchi', email: null, phone: null, emergencyContact: null },
  ...patch,
});

const slot = (id: number, startTime: string, endTime: string, totalSeats = 32) => ({
  id,
  date: TODAY,
  startTime,
  endTime,
  tables: totalSeats === 0 ? [] : [{ tableNumber: 1, seats: totalSeats }],
  totalSeats,
});

const floor = (id: number, occupiedSeats: number) => ({
  slot: { id, date: TODAY, startTime: '18:00', endTime: '20:30' },
  tables: [],
  groups: [],
  totals: {
    capacity: 32,
    occupiedSeats,
    freeSeats: 32 - occupiedSeats,
    confirmedGroups: 0,
    splitGroups: 0,
  },
});

const meal = (slotId: number, startTime: string, endTime: string, withMenu: boolean) => ({
  slotId,
  date: TODAY,
  startTime,
  endTime,
  menu: withMenu ? { text: 'Polenta', updatedAt: '2026-12-09T10:00:00.000Z', courses: null } : null,
});

type Handlers = Parameters<typeof stubApi>[0];

function asStaff(handlers: Handlers = {}) {
  return stubApi({
    '/api/auth/me': () => json(employee),
    [HIKES]: () => json([]),
    [SCHEDULE]: () => json([]),
    [MEALS]: () => json([]),
    ...handlers,
  });
}

describe('HomePage', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('invites a visitor without a session to register', async () => {
    stubApi();
    renderAt('/');
    expect(screen.getByRole('heading', { name: 'Closer to the sky.' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /Register to book a table/ })).toHaveAttribute(
      'href',
      '/register',
    );
  });

  it('lets a hiker go to the booking page', async () => {
    stubApi({ '/api/auth/me': () => json(user) });
    renderAt('/');
    const main = within(await screen.findByRole('main'));
    expect(await main.findByRole('link', { name: /^Book a table/ })).toHaveAttribute(
      'href',
      '/book',
    );
    expect(screen.queryByRole('heading', { name: 'Ready for service.' })).not.toBeInTheDocument();
  });

  it.each(['EMPLOYEE', 'WARDEN'])('shows the staff welcome to a %s', async (role) => {
    asStaff({ '/api/auth/me': () => json({ ...user, role }) });
    renderAt('/');
    expect(await screen.findByRole('heading', { name: 'Ready for service.' })).toBeInTheDocument();
    expect(screen.getByText("Today's hikes, slots and menus in one place.")).toBeInTheDocument();
    // The ways to the staff pages are the cards and the top bar, not hero buttons.
    expect(screen.queryByRole('link', { name: /Manage time slots/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Reserve for a hiker/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Book a table/ })).not.toBeInTheDocument();
  });

  it('has a single main landmark and a pill secondary action', async () => {
    stubApi();
    renderAt('/');
    const link = await screen.findByRole('link', { name: /Check availability/ });
    expect(document.querySelectorAll('main')).toHaveLength(1);
    expect(link).toHaveClass('pill');
  });

  describe('today at a glance (staff)', () => {
    const now = () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 11, 10, 16, 20));
    };

    const card = async (name: RegExp) => screen.findByRole('link', { name });

    it('is not shown to a hiker', async () => {
      stubApi({ '/api/auth/me': () => json(user) });
      renderAt('/');
      await within(await screen.findByRole('main')).findByRole('link', { name: /^Book a table/ });
      expect(screen.queryByRole('heading', { name: TEXT.glance })).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { name: TEXT.about })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: TEXT.info })).toBeInTheDocument();
    });

    it('leaves the hut presentation to the hikers', async () => {
      now();
      asStaff();
      renderAt('/');
      await screen.findByRole('heading', { name: TEXT.glance });
      expect(screen.queryByRole('heading', { name: TEXT.about })).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: TEXT.info })).not.toBeInTheDocument();
    });

    it('shows the date and a loading status while the figures load', async () => {
      now();
      asStaff({ [HIKES]: () => json([]) });
      renderAt('/');
      expect(await screen.findByRole('heading', { name: TEXT.glance })).toBeInTheDocument();
      expect(screen.getByText(TEXT.date)).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('Loading…');
      await screen.findByText(TEXT.noMoreSlots);
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });

    it('counts the hikers out, the hikes of today and the late ones of today', async () => {
      now();
      asStaff({
        [HIKES]: () =>
          json([
            hike({ id: 1, checkedInAt: '2026-12-10T07:05:00.000Z' }),
            hike({ id: 2 }),
            hike({ id: 3, departureTime: '17:00', returnTime: '19:00' }),
            hike({ id: 4, departureTime: '07:00', returnTime: '12:00' }),
            // Overdue since yesterday: not out today, but still overdue.
            hike({ id: 5, departureDate: '2026-12-09', returnDate: '2026-12-09' }),
          ]),
      });
      renderAt('/');
      // Out: the two under way and the one past its return today; not the one of yesterday.
      const out = await card(TEXT.hikersOut);
      await within(out).findByText('3');
      expect(out).toHaveAttribute('href', '/staff/hikes');
      expect(within(await card(TEXT.scheduled)).getByText('4')).toBeInTheDocument();
      // Overdue: the one back at 12:00 today and the one of yesterday.
      const overdue = await card(TEXT.overdue);
      expect(within(overdue).getByText('2')).toBeInTheDocument();
      expect(overdue).toHaveTextContent(TEXT.lateHint);
      expect(overdue).toHaveClass('glance-card--alert');
    });

    it('keeps the overdue card neutral when everyone is back', async () => {
      now();
      asStaff({ [HIKES]: () => json([hike({ returnTime: '15:00' })]) });
      renderAt('/');
      const overdue = await card(TEXT.overdue);
      await within(overdue).findByText('0');
      expect(overdue).toHaveTextContent(TEXT.everyoneBack);
      expect(overdue).not.toHaveClass('glance-card--alert');
    });

    it('shows the next slot with its booked seats and links to its floor plan', async () => {
      now();
      asStaff({
        [SCHEDULE]: () => json([slot(1, '12:00', '14:30'), slot(2, '18:00', '20:30')]),
        [floorOf(2)]: () => json(floor(2, 24)),
      });
      renderAt('/');
      const next = await card(TEXT.nextSlot);
      expect(next).toHaveAttribute('href', '/staff/slots/2/floor');
      expect(next).toHaveTextContent('18:00–20:30');
      expect(await within(next).findByText('24 / 32 booked')).toBeInTheDocument();
      expect(within(next).getByText('8 seats available')).toBeInTheDocument();
    });

    it('says when a slot has no tables yet', async () => {
      now();
      asStaff({
        [SCHEDULE]: () => json([slot(3, '18:00', '20:30', 0)]),
        [floorOf(3)]: () => json(floor(3, 0)),
      });
      renderAt('/');
      expect(await card(TEXT.nextSlot)).toHaveTextContent('No tables yet');
    });

    it('says when the service of today is over', async () => {
      now();
      asStaff({ [SCHEDULE]: () => json([slot(1, '12:00', '14:30')]) });
      renderAt('/');
      expect(await screen.findByText(TEXT.noMoreSlots)).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: TEXT.nextSlot })).not.toBeInTheDocument();
    });

    it('reminds the slots of today still without a menu', async () => {
      now();
      asStaff({
        [MEALS]: () => json([meal(1, '18:00', '20:30', false), meal(2, '21:00', '22:00', true)]),
      });
      renderAt('/');
      const reminder = await card(TEXT.menuReminder);
      // The earliest slot without a menu is brought into view on the slots page.
      expect(reminder).toHaveAttribute('href', `/staff/slots?date=${TODAY}&slot=1`);
      expect(reminder).toHaveTextContent('18:00–20:30 · No menu yet');
      expect(reminder).not.toHaveTextContent('21:00');
    });

    it('hides the menu reminder when every menu is written', async () => {
      now();
      asStaff({ [MEALS]: () => json([meal(1, '18:00', '20:30', true)]) });
      renderAt('/');
      await card(TEXT.hikersOut);
      await screen.findByText(TEXT.noMoreSlots);
      expect(screen.queryByRole('link', { name: TEXT.menuReminder })).not.toBeInTheDocument();
    });

    it('shows an error when the hikes cannot be loaded', async () => {
      now();
      asStaff({ [HIKES]: () => json({ message: 'boom' }, 500) });
      renderAt('/');
      expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.hikesFailed);
    });

    it('shows an error when the slots of today cannot be loaded', async () => {
      now();
      asStaff({ [SCHEDULE]: () => json({ message: 'boom' }, 500) });
      renderAt('/');
      expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.slotsFailed);
    });

    it('keeps the next slot when its booked seats cannot be loaded', async () => {
      now();
      asStaff({
        [SCHEDULE]: () => json([slot(2, '18:00', '20:30')]),
        [floorOf(2)]: () => json({ message: 'boom' }, 500),
      });
      renderAt('/');
      const next = await card(TEXT.nextSlot);
      expect(await within(next).findByText(TEXT.seatsFailed)).toBeInTheDocument();
      expect(next).toHaveTextContent('– / 32 booked');
    });

    it('asks to sign in again when the session has expired', async () => {
      now();
      asStaff({ [HIKES]: () => json({}, 401) });
      renderAt('/');
      expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.sessionExpired);
    });
  });
});
