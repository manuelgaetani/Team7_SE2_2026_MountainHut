import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StaffHikeAlert } from '@mountain-hut/shared';
import { json, renderAt, stubApi, user } from '../test/app.tsx';

const TEXT = {
  bell: 'Hiker alerts',
  panel: 'Hiker alerts',
  empty: 'No alerts. Every hiker is accounted for.',
  overdueEyebrow: 'Missing hiker',
  returnedEyebrow: 'Hiker back',
  close: 'Close',
  show: 'Show',
  seeHike: 'See hike',
  noPhone: 'No phone number',
  closeFailed: 'The alert could not be closed. Please try again.',
  lucaToast: 'Missing hiker: Luca Verdi is 3 hours late.',
  annaToast: 'Hiker back: Anna Bianchi has completed the hike.',
} as const;

const ALERTS_URL = '/api/staff/hike-alerts';
const dismissUrl = (id: number) => `${ALERTS_URL}/${id}/dismiss`;
const employee = { id: 2, email: 'employee@hut.test', role: 'EMPLOYEE' };
const noContent = () => new Response(null, { status: 204 });

// MH-24: Luca Verdi, back from Monte Corvo at 07:00 on Thursday 26 November 2026, 3 hours late.
const overdue = (patch: Partial<StaffHikeAlert> = {}): StaffHikeAlert => ({
  id: 30,
  kind: 'OVERDUE',
  hoursOverdue: 3,
  createdAt: '2026-11-26T09:00:00.000Z',
  hike: {
    id: 11,
    destination: 'Monte Corvo',
    returnDate: '2026-11-26',
    returnTime: '07:00',
    completedAt: null,
  },
  hiker: { fullName: 'Luca Verdi', phone: '+39 333 111 2222' },
  ...patch,
});

// Sara Conti, 5 hours late from Pizzo Berro.
const sara = overdue({
  id: 52,
  hoursOverdue: 5,
  hike: { ...overdue().hike, id: 13, destination: 'Pizzo Berro' },
  hiker: { fullName: 'Sara Conti', phone: '+39 347 000 1111' },
});

// Anna Bianchi, alerted as late, has completed her hike to Monte Bove at 09:50.
const returned: StaffHikeAlert = {
  id: 41,
  kind: 'RETURNED',
  hoursOverdue: null,
  createdAt: '2026-11-26T08:51:00.000Z',
  hike: {
    id: 12,
    destination: 'Monte Bove',
    returnDate: '2026-11-26',
    returnTime: '06:30',
    completedAt: new Date(2026, 10, 26, 9, 50).toISOString(),
  },
  hiker: { fullName: 'Anna Bianchi', phone: null },
};

type Me = { id: number; email: string; role: string; mustChangePassword?: boolean };
const asStaff = (
  alerts: () => Response,
  extra: Record<string, () => Response> = {},
  me: Me = employee,
) => stubApi({ '/api/auth/me': () => json(me), [ALERTS_URL]: alerts, ...extra });

const alertsRequested = (fetchMock: ReturnType<typeof stubApi>) =>
  fetchMock.mock.calls.filter(([url]) => url === ALERTS_URL).length;

const bell = () => screen.findByRole('button', { name: /^Hiker alerts/ });
const openPanel = async () => {
  fireEvent.click(await bell());
  return within(screen.getByRole('region', { name: TEXT.panel }));
};
const lucaCard = (panel: ReturnType<typeof within>) =>
  within(panel.getByRole('article', { name: 'Luca Verdi is 3 hours late' }));

describe('HikeAlertsBell (MH-24)', () => {
  beforeEach(() => sessionStorage.clear());

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    sessionStorage.clear();
  });

  describe('who gets it', () => {
    it('shows no bell to a visitor and asks for no alert', async () => {
      const fetchMock = stubApi();
      renderAt('/forbidden');
      await screen.findByRole('heading', { level: 1 });
      expect(screen.queryByRole('button', { name: /Hiker alerts/ })).toBeNull();
      expect(alertsRequested(fetchMock)).toBe(0);
    });

    it('shows no bell to a hiker and asks for no alert', async () => {
      const fetchMock = stubApi({ '/api/auth/me': () => json(user) });
      renderAt('/forbidden');
      await screen.findByRole('button', { name: 'Account menu' });
      expect(screen.queryByRole('button', { name: /Hiker alerts/ })).toBeNull();
      expect(alertsRequested(fetchMock)).toBe(0);
    });

    it('asks a staff member who must change the password for no alert', async () => {
      const fetchMock = asStaff(
        () => json([overdue()]),
        {},
        { ...employee, mustChangePassword: true },
      );
      renderAt('/change-password');
      await screen.findByRole('heading', { level: 1 });
      expect(screen.queryByRole('button', { name: /Hiker alerts/ })).toBeNull();
      expect(alertsRequested(fetchMock)).toBe(0);
    });

    it.each(['EMPLOYEE', 'WARDEN'])('gives the %s a bell beside the account menu', async (role) => {
      asStaff(() => json([]), {}, { ...employee, role });
      renderAt('/forbidden');
      expect(await screen.findByRole('button', { name: TEXT.bell })).toBeVisible();
      expect(screen.getByRole('button', { name: 'Account menu' })).toBeVisible();
    });
  });

  describe('the bell', () => {
    it('has no red dot and says so when there is no alert', async () => {
      asStaff(() => json([]));
      renderAt('/forbidden');
      const button = await screen.findByRole('button', { name: TEXT.bell });
      expect(button.querySelector('.alerts-menu__dot')).toBeNull();
      const panel = await openPanel();
      expect(panel.getByText(TEXT.empty)).toBeVisible();
    });

    it('keeps a red dot while there are open alerts, and counts them', async () => {
      asStaff(() => json([overdue(), returned]));
      renderAt('/forbidden');
      const button = await screen.findByRole('button', { name: 'Hiker alerts, 2 open' });
      expect(button.querySelector('.alerts-menu__dot')).not.toBeNull();
    });

    it('lists an overdue hiker with how to call them', async () => {
      asStaff(() => json([overdue()]));
      renderAt('/forbidden');
      const card = lucaCard(await openPanel());
      expect(card.getByText(TEXT.overdueEyebrow)).toBeVisible();
      expect(card.getByText('Monte Corvo · expected back Thu 26 Nov, 07:00')).toBeVisible();
      expect(card.getByRole('link', { name: 'Call +39 333 111 2222' })).toHaveAttribute(
        'href',
        'tel:+39 333 111 2222',
      );
      expect(card.getByRole('link', { name: TEXT.seeHike })).toHaveAttribute(
        'href',
        '/staff/hikes?hike=11',
      );
      expect(card.getByRole('button', { name: TEXT.close })).toBeEnabled();
    });

    it('says when the hiker left no phone number', async () => {
      asStaff(() => json([overdue({ hiker: { fullName: 'Luca Verdi', phone: null } })]));
      renderAt('/forbidden');
      const card = lucaCard(await openPanel());
      expect(card.getByText(TEXT.noPhone)).toBeVisible();
      expect(card.queryByRole('link', { name: /Call/ })).toBeNull();
    });

    it('lists a late hiker who is back', async () => {
      asStaff(() => json([returned]));
      renderAt('/forbidden');
      const panel = await openPanel();
      const card = within(
        panel.getByRole('article', { name: 'Anna Bianchi has completed the hike' }),
      );
      expect(card.getByText(TEXT.returnedEyebrow)).toBeVisible();
      expect(card.getByText('Monte Bove · completed at 09:50')).toBeVisible();
      expect(card.queryByRole('link', { name: /Call/ })).toBeNull();
    });

    it('lists the most urgent first, with one card per hike at its latest hour', async () => {
      // The API order: the latest first.
      asStaff(() => json([returned, overdue(), overdue({ id: 29, hoursOverdue: 2 }), sara]));
      renderAt('/forbidden');
      const panel = await openPanel();
      expect(panel.getAllByRole('article').map((a) => a.getAttribute('aria-labelledby'))).toEqual([
        'hike-alert-13-title',
        'hike-alert-11-title',
        'hike-alert-12-title',
      ]);
      expect(panel.queryByRole('article', { name: /2 hours late/ })).toBeNull();
    });

    it('links to the hike on the hikes page too, and closes the panel when followed', async () => {
      asStaff(() => json([overdue()]), { '/api/staff/hikes': () => json([]) });
      const router = renderAt('/staff/hikes');
      const card = lucaCard(await openPanel());
      fireEvent.click(card.getByRole('link', { name: TEXT.seeHike }));
      expect(router.state.location.search).toBe('?hike=11');
      expect(screen.queryByRole('region', { name: TEXT.panel })).toBeNull();
    });

    it('closes the panel with Escape', async () => {
      asStaff(() => json([overdue()]));
      renderAt('/forbidden');
      await openPanel();
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('region', { name: TEXT.panel })).toBeNull();
      expect(await bell()).toHaveAttribute('aria-expanded', 'false');
    });
  });

  describe('closing an alert', () => {
    it('closes all the alerts of the hike, and the red dot goes once none is left', async () => {
      // Like the API: an alert closed by this staff member is not listed any more.
      const closed = new Set<number>();
      const close = (id: number) => () => {
        closed.add(id);
        return noContent();
      };
      const fetchMock = asStaff(
        () =>
          json([overdue(), overdue({ id: 29, hoursOverdue: 2 })].filter((a) => !closed.has(a.id))),
        { [dismissUrl(30)]: close(30), [dismissUrl(29)]: close(29) },
      );
      renderAt('/forbidden');
      const panel = await openPanel();
      fireEvent.click(lucaCard(panel).getByRole('button', { name: TEXT.close }));

      expect(await panel.findByText(TEXT.empty)).toBeVisible();
      const posts = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
      expect(posts.map(([url]) => url).sort()).toEqual([dismissUrl(29), dismissUrl(30)]);
      expect(
        screen.getByRole('button', { name: TEXT.bell }).querySelector('.alerts-menu__dot'),
      ).toBeNull();
    });

    it('brings the alert back and says so when it could not be closed', async () => {
      asStaff(() => json([overdue()]), { [dismissUrl(30)]: () => json({}, 500) });
      renderAt('/forbidden');
      const panel = await openPanel();
      fireEvent.click(lucaCard(panel).getByRole('button', { name: TEXT.close }));
      expect(await screen.findByText(TEXT.closeFailed)).toBeVisible();
      expect(
        await panel.findByRole('article', { name: 'Luca Verdi is 3 hours late' }),
      ).toBeVisible();
    });

    it('says nothing when the alert was already gone', async () => {
      let gone = false;
      asStaff(() => json(gone ? [] : [overdue()]), {
        [dismissUrl(30)]: () => {
          gone = true;
          return json({ message: 'Alert not found' }, 404);
        },
      });
      renderAt('/forbidden');
      const panel = await openPanel();
      fireEvent.click(lucaCard(panel).getByRole('button', { name: TEXT.close }));
      expect(await panel.findByText(TEXT.empty)).toBeVisible();
      expect(screen.queryByText(TEXT.closeFailed)).toBeNull();
    });
  });

  describe('the toast of a new alert', () => {
    it('announces an overdue hiker, and Show opens the bell and keeps the toast', async () => {
      asStaff(() => json([overdue()]));
      renderAt('/forbidden');
      expect(await screen.findByText(TEXT.lucaToast)).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: TEXT.show }));
      expect(screen.getByRole('region', { name: TEXT.panel })).toBeVisible();
      expect(screen.getByText(TEXT.lucaToast)).toBeVisible();
    });

    it('announces a hiker back', async () => {
      asStaff(() => json([returned]));
      renderAt('/forbidden');
      expect(await screen.findByText(TEXT.annaToast)).toBeVisible();
    });

    it('announces several overdue hikers with one toast, and a hiker back apart', async () => {
      asStaff(() => json([returned, overdue(), sara]));
      renderAt('/forbidden');
      expect(await screen.findByText('2 hiker alerts need attention.')).toBeVisible();
      expect(screen.getByText(TEXT.annaToast)).toBeVisible();
      expect(screen.queryByText(TEXT.lucaToast)).toBeNull();
    });

    it('announces several hikers back with one toast', async () => {
      asStaff(() => json([returned, { ...returned, id: 42, hike: { ...returned.hike, id: 14 } }]));
      renderAt('/forbidden');
      expect(await screen.findByText('2 hikers are back.')).toBeVisible();
    });

    it('does not announce again a hiker back already announced in this tab', async () => {
      sessionStorage.setItem(`mountain-hut:hike-alerts-seen:${employee.id}`, JSON.stringify([41]));
      asStaff(() => json([returned]));
      renderAt('/forbidden');
      expect(await screen.findByRole('button', { name: 'Hiker alerts, 1 open' })).toBeVisible();
      expect(screen.queryByText(TEXT.annaToast)).toBeNull();
    });

    // An emergency is announced again on every load (sign in, reload) until the alert is closed.
    it('announces an open overdue hiker again on the next load, even after dismissing it', async () => {
      asStaff(() => json([overdue()]));
      renderAt('/forbidden');
      expect(await screen.findByText(TEXT.lucaToast)).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
      expect(screen.queryByText(TEXT.lucaToast)).toBeNull();

      cleanup();
      renderAt('/forbidden');
      expect(await screen.findByText(TEXT.lucaToast)).toBeVisible();
    });

    it('keeps the toast of a hiker back for 30 seconds, and the alert in the bell after it', async () => {
      vi.useFakeTimers({
        toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
      });
      // The list is read again every 10 seconds: answer the same alert each time.
      asStaff(() => json([returned]));
      renderAt('/forbidden');
      await vi.advanceTimersByTimeAsync(1_000);
      expect(screen.getByText(TEXT.annaToast)).toBeVisible();

      await vi.advanceTimersByTimeAsync(28_000);
      expect(screen.getByText(TEXT.annaToast)).toBeVisible();

      await act(() => vi.advanceTimersByTimeAsync(2_000));
      expect(screen.queryByText(TEXT.annaToast)).toBeNull();
      expect(screen.getByRole('button', { name: 'Hiker alerts, 1 open' })).toBeVisible();
    });

    it('keeps the toast of an overdue hiker until it is dismissed', async () => {
      vi.useFakeTimers({
        toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
      });
      asStaff(() => json([overdue()]));
      renderAt('/forbidden');
      await act(() => vi.advanceTimersByTimeAsync(5 * 60_000));
      expect(screen.getByText(TEXT.lucaToast)).toBeVisible();

      fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
      expect(screen.queryByText(TEXT.lucaToast)).toBeNull();
      expect(screen.getByRole('button', { name: 'Hiker alerts, 1 open' })).toBeVisible();
    });

    it('takes away the toast of an overdue hiker once the alert is closed in the bell', async () => {
      let closed = false;
      asStaff(() => json(closed ? [] : [overdue()]), {
        [dismissUrl(30)]: () => {
          closed = true;
          return noContent();
        },
      });
      renderAt('/forbidden');
      expect(await screen.findByText(TEXT.lucaToast)).toBeVisible();
      const panel = await openPanel();
      fireEvent.click(lucaCard(panel).getByRole('button', { name: TEXT.close }));
      await vi.waitFor(() => expect(screen.queryByText(TEXT.lucaToast)).toBeNull());
    });

    it('takes away the toast of an overdue hiker once the hiker is back', async () => {
      vi.useFakeTimers({
        toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
      });
      // The API hides the OVERDUE alerts of a completed hike and adds its RETURNED one.
      let answers = 0;
      const back: StaffHikeAlert = {
        ...returned,
        id: 31,
        hike: { ...overdue().hike, completedAt: new Date(2026, 10, 26, 10, 5).toISOString() },
        hiker: overdue().hiker,
      };
      asStaff(() => json(++answers === 1 ? [overdue()] : [back]));
      renderAt('/forbidden');
      await vi.advanceTimersByTimeAsync(1_000);
      expect(screen.getByText(TEXT.lucaToast)).toBeVisible();

      await act(() => vi.advanceTimersByTimeAsync(10_000));
      expect(screen.queryByText(TEXT.lucaToast)).toBeNull();
      expect(screen.getByText('Hiker back: Luca Verdi has completed the hike.')).toBeVisible();
    });

    it('takes away the toasts of the alerts when the staff member signs out', async () => {
      asStaff(() => json([overdue()]), { '/api/auth/logout': noContent });
      renderAt('/forbidden');
      expect(await screen.findByText(TEXT.lucaToast)).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
      fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
      await vi.waitFor(() => expect(screen.queryByText(TEXT.lucaToast)).toBeNull());
    });

    it('asks every 10 seconds and announces only the alerts that are new', async () => {
      vi.useFakeTimers({
        toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
      });
      let answers = 0;
      const fetchMock = asStaff(() => json(++answers === 1 ? [overdue()] : [sara, overdue()]));
      renderAt('/forbidden');
      await vi.advanceTimersByTimeAsync(1_000);
      expect(alertsRequested(fetchMock)).toBe(1);
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));

      await act(() => vi.advanceTimersByTimeAsync(10_000));
      expect(alertsRequested(fetchMock)).toBe(2);
      expect(screen.getByText('Missing hiker: Sara Conti is 5 hours late.')).toBeVisible();
      expect(screen.getByText('2 hiker alerts need attention.')).toBeVisible();
      expect(screen.queryByText(TEXT.lucaToast)).toBeNull();
      expect(screen.getByRole('button', { name: 'Hiker alerts, 2 open' })).toBeVisible();
    });

    // The summary of the overdue hikers stays at the bottom; the latest new one is above it.
    describe('the summary and the latest', () => {
      const late = (id: number, hikeId: number, fullName: string) =>
        overdue({
          id,
          hoursOverdue: 2,
          hike: { ...overdue().hike, id: hikeId },
          hiker: { fullName, phone: null },
        });
      const marco = late(60, 20, 'Marco Neri');
      const gina = late(61, 21, 'Gina Russo');
      const lucaLater = { ...overdue(), id: 33, hoursOverdue: 4 };
      const marcoToast = 'Missing hiker: Marco Neri is 2 hours late.';

      // Each answer of the list in turn, the last one again after.
      const polling = async (...answers: StaffHikeAlert[][]) => {
        vi.useFakeTimers({
          toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
        });
        let n = 0;
        asStaff(() => json(answers[Math.min(n++, answers.length - 1)]));
        renderAt('/forbidden');
        await vi.advanceTimersByTimeAsync(1_000);
      };
      const nextPoll = () => act(() => vi.advanceTimersByTimeAsync(10_000));
      // From the top of the screen to the bottom.
      const toasts = () =>
        [...document.querySelectorAll('.toast__message')].map((el) => el.textContent);

      it('counts every overdue hiker, the latest new one above it', async () => {
        await polling([overdue(), sara], [marco, overdue(), sara], [gina, marco, overdue(), sara]);
        expect(toasts()).toEqual(['2 hiker alerts need attention.']);

        await nextPoll();
        expect(toasts()).toEqual([marcoToast, '3 hiker alerts need attention.']);

        await nextPoll();
        expect(toasts()).toEqual([
          'Missing hiker: Gina Russo is 2 hours late.',
          '4 hiker alerts need attention.',
        ]);
      });

      it('tells the next hour of a hiker alone in the summary itself', async () => {
        await polling([overdue()], [lucaLater, overdue()]);
        expect(toasts()).toEqual([TEXT.lucaToast]);
        await nextPoll();
        expect(toasts()).toEqual(['Missing hiker: Luca Verdi is 4 hours late.']);
      });

      it('tells the next hour of a hiker above the summary of all', async () => {
        await polling([overdue(), sara], [lucaLater, overdue(), sara]);
        await nextPoll();
        expect(toasts()).toEqual([
          'Missing hiker: Luca Verdi is 4 hours late.',
          '2 hiker alerts need attention.',
        ]);
      });

      it('leaves only the summary after Show in another toast, and opens the bell', async () => {
        await polling([overdue()], [returned, marco, overdue()]);
        await nextPoll();
        expect(toasts()).toEqual([marcoToast, TEXT.annaToast, '2 hiker alerts need attention.']);

        fireEvent.click(screen.getAllByRole('button', { name: TEXT.show })[0]);
        expect(toasts()).toEqual(['2 hiker alerts need attention.']);
        expect(screen.getByRole('region', { name: TEXT.panel })).toBeVisible();
      });

      it('keeps the summary after its own Show, and opens the bell', async () => {
        await polling([overdue()], [returned, marco, overdue()]);
        await nextPoll();
        fireEvent.click(screen.getAllByRole('button', { name: TEXT.show })[2]);
        expect(toasts()).toEqual(['2 hiker alerts need attention.']);
        expect(screen.getByRole('region', { name: TEXT.panel })).toBeVisible();
      });

      it('brings the summary back with the next new overdue hiker after its ×', async () => {
        await polling([overdue()], [marco, overdue()]);
        fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
        expect(toasts()).toEqual([]);

        await nextPoll();
        expect(toasts()).toEqual([marcoToast, '2 hiker alerts need attention.']);
      });
    });
  });
});
