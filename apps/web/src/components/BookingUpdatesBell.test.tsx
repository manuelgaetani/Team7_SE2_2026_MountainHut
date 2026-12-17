import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookingUpdate } from '@mountain-hut/shared';
import { json, renderAt, stubApi, user } from '../test/app.tsx';

const TEXT = {
  panel: 'Booking updates',
  empty: 'No updates about your bookings.',
  byHut: 'Changed by the hut',
  byYou: 'Changed by you',
  seeBooking: 'See booking',
  close: 'Close',
  show: 'Show',
  needsNow: 'Dietary requirements now',
  none: 'None',
  closeFailed: 'The update could not be closed. Please try again.',
  toast: 'Your booking of Saturday 19 December has been changed.',
} as const;

const UPDATES_URL = '/api/bookings/updates';
const dismissUrl = (id: number) => `${UPDATES_URL}/${id}/dismiss`;
const employee = { id: 2, email: 'employee@hut.test', role: 'EMPLOYEE' };
const noContent = () => new Response(null, { status: 204 });

// MH-14: the hut moved the party of 4 of booking 7, lunch on Saturday 19 December, to 6 people.
const byHut = (patch: Partial<BookingUpdate> = {}): BookingUpdate => ({
  id: 12,
  changedBy: 'STAFF',
  createdAt: '2026-12-17T09:42:00.000Z',
  booking: { id: 7, date: '2026-12-19', startTime: '12:00', endTime: '13:30' },
  changes: {
    partySize: { before: 4, after: 6 },
    tables: {
      before: [{ tableNumber: 2, assignedSeats: 4 }],
      after: [{ tableNumber: 5, assignedSeats: 6 }],
    },
  },
  ...patch,
});

// The hiker removed the dietary requirements of the same booking.
const byYou = byHut({
  id: 13,
  changedBy: 'HIKER',
  changes: {
    requirements: {
      before: [{ restrictions: ['VEGAN'], allergies: false, description: '' }],
      after: [],
    },
  },
});

type Me = { id: number; email: string; role: string; mustChangePassword?: boolean };
const asHiker = (
  updates: () => Response,
  extra: Record<string, () => Response> = {},
  me: Me = user,
) => stubApi({ '/api/auth/me': () => json(me), [UPDATES_URL]: updates, ...extra });

const updatesRequested = (fetchMock: ReturnType<typeof stubApi>) =>
  fetchMock.mock.calls.filter(([url]) => url === UPDATES_URL).length;

const bell = () => screen.findByRole('button', { name: /^Booking updates/ });
const openPanel = async () => {
  fireEvent.click(await bell());
  return within(screen.getByRole('region', { name: TEXT.panel }));
};
const card = (panel: ReturnType<typeof within>, id: number) =>
  within(
    panel
      .getAllByRole('article')
      .find(
        (a: HTMLElement) => a.getAttribute('aria-labelledby') === `booking-update-${id}-title`,
      )!,
  );

describe('BookingUpdatesBell (MH-14)', () => {
  beforeEach(() => sessionStorage.clear());

  afterEach(() => {
    vi.unstubAllGlobals();
    sessionStorage.clear();
  });

  describe('who gets it', () => {
    it('shows no bell to a visitor or to the staff, and asks for no update', async () => {
      const fetchMock = stubApi({ '/api/auth/me': () => json(employee) });
      renderAt('/forbidden');
      await screen.findByRole('button', { name: 'Account menu' });
      expect(screen.queryByRole('button', { name: /Booking updates/ })).toBeNull();
      expect(updatesRequested(fetchMock)).toBe(0);
    });

    it('asks a hiker who must change the password for no update', async () => {
      const fetchMock = asHiker(() => json([byHut()]), {}, { ...user, mustChangePassword: true });
      renderAt('/change-password');
      await screen.findByRole('heading', { level: 1 });
      expect(screen.queryByRole('button', { name: /Booking updates/ })).toBeNull();
      expect(updatesRequested(fetchMock)).toBe(0);
    });

    it('gives a hiker a bell, which says so when there is no update', async () => {
      asHiker(() => json([]));
      renderAt('/forbidden');
      const button = await screen.findByRole('button', { name: TEXT.panel });
      expect(button.querySelector('.alerts-menu__dot')).toBeNull();
      expect((await openPanel()).getByText(TEXT.empty)).toBeVisible();
    });
  });

  describe('the cards', () => {
    it('says so when the updates cannot be read', async () => {
      asHiker(() => json({}, 500));
      renderAt('/forbidden');
      expect(
        await (
          await openPanel()
        ).findByText('Your booking updates could not be loaded. Please try again later.'),
      ).toBeVisible();
    });

    it('shows a change of the hut with what changed, before and after', async () => {
      asHiker(() => json([byHut()]));
      renderAt('/forbidden');
      expect(await screen.findByRole('button', { name: 'Booking updates, 1 new' })).toBeVisible();
      const hut = card(await openPanel(), 12);
      expect(hut.getByText(TEXT.byHut)).toBeVisible();
      expect(hut.getByRole('heading', { name: 'Saturday 19 December, 12:00' })).toBeVisible();
      expect(hut.getByText('People').nextElementSibling).toHaveTextContent('from 4 → to 6');
      expect(hut.getByText('Table').nextElementSibling).toHaveTextContent(
        'from Table 2 → to Table 5',
      );
      expect(hut.queryByRole('region', { name: TEXT.needsNow })).toBeNull();
      expect(hut.getByRole('link', { name: TEXT.seeBooking })).toHaveAttribute(
        'href',
        '/bookings?booking=7',
      );
    });

    it('lists the dietary requirements as they are now, under the changes', async () => {
      const peanuts = { restrictions: [], allergies: true, description: 'Peanut allergy' };
      const vegetarians = { restrictions: [], allergies: false, description: '2 vegetarians' };
      asHiker(() =>
        json([
          byHut({
            changes: {
              ...byHut().changes,
              requirements: { before: [vegetarians], after: [peanuts] },
            },
          }),
        ]),
      );
      renderAt('/forbidden');
      const hut = card(await openPanel(), 12);
      const needs = within(hut.getByRole('region', { name: TEXT.needsNow }));
      expect(needs.getByText('Peanut allergy')).toBeVisible();
      expect(hut.queryByText('2 vegetarians')).toBeNull();
      expect(hut.getByText('People')).toBeVisible();
    });

    it('links to the booking on My bookings too, and closes the panel when followed', async () => {
      asHiker(() => json([byHut()]), { '/api/bookings/me': () => json([]) });
      const router = renderAt('/bookings');
      const hut = card(await openPanel(), 12);
      fireEvent.click(hut.getByRole('link', { name: TEXT.seeBooking }));
      expect(router.state.location.search).toBe('?booking=7');
      expect(screen.queryByRole('region', { name: TEXT.panel })).toBeNull();
    });

    it('lists a change of the hiker without counting it', async () => {
      asHiker(() => json([byYou]));
      renderAt('/forbidden');
      const button = await screen.findByRole('button', { name: TEXT.panel });
      expect(button.querySelector('.alerts-menu__dot')).toBeNull();
      const mine = card(await openPanel(), 13);
      expect(mine.getByText(TEXT.byYou)).toBeVisible();
      // Only the requirements changed: no list of changes, and None for the requirements.
      expect(mine.queryByRole('term')).toBeNull();
      expect(
        within(mine.getByRole('region', { name: TEXT.needsNow })).getByText(TEXT.none),
      ).toBeVisible();
    });
  });

  describe('the toast', () => {
    it('announces a change of the hut, and Show opens the bell', async () => {
      asHiker(() => json([byHut()]));
      renderAt('/forbidden');
      expect(await screen.findByText(TEXT.toast)).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: TEXT.show }));
      expect(screen.getByRole('region', { name: TEXT.panel })).toBeVisible();
    });

    it('does not announce a change of the hiker, nor one already announced in this tab', async () => {
      sessionStorage.setItem(`mountain-hut:booking-updates-seen:${user.id}`, JSON.stringify([12]));
      asHiker(() => json([byHut(), byYou]));
      renderAt('/forbidden');
      await bell();
      expect(screen.queryByText(TEXT.toast)).toBeNull();
    });
  });

  describe('closing an update', () => {
    it('takes it off and asks the API to close it', async () => {
      const closed = new Set<number>();
      const fetchMock = asHiker(() => json([byHut()].filter((u) => !closed.has(u.id))), {
        [dismissUrl(12)]: () => {
          closed.add(12);
          return noContent();
        },
      });
      renderAt('/forbidden');
      const panel = await openPanel();
      fireEvent.click(card(panel, 12).getByRole('button', { name: TEXT.close }));
      expect(await panel.findByText(TEXT.empty)).toBeVisible();
      expect(
        fetchMock.mock.calls.some(
          ([url, init]) => url === dismissUrl(12) && init?.method === 'POST',
        ),
      ).toBe(true);
    });

    it('says nothing when the update was already gone', async () => {
      let gone = false;
      asHiker(() => json(gone ? [] : [byHut()]), {
        [dismissUrl(12)]: () => {
          gone = true;
          return json({ message: 'Booking update not found' }, 404);
        },
      });
      renderAt('/forbidden');
      const panel = await openPanel();
      fireEvent.click(card(panel, 12).getByRole('button', { name: TEXT.close }));
      expect(await panel.findByText(TEXT.empty)).toBeVisible();
      expect(screen.queryByText(TEXT.closeFailed)).toBeNull();
    });

    it('brings the update back and says so when it could not be closed', async () => {
      asHiker(() => json([byHut()]), { [dismissUrl(12)]: () => json({}, 500) });
      renderAt('/forbidden');
      const panel = await openPanel();
      fireEvent.click(card(panel, 12).getByRole('button', { name: TEXT.close }));
      expect(await screen.findByText(TEXT.closeFailed)).toBeVisible();
      expect(await panel.findByText(TEXT.byHut)).toBeVisible();
    });
  });
});
