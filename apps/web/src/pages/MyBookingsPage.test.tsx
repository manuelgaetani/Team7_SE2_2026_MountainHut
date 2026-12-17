import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MyBooking } from '@mountain-hut/shared';
import { hikerProfile, json, renderAt, stubApi, user } from '../test/app.tsx';

const TEXT = {
  title: 'My bookings',
  profile: 'My profile',
  loading: 'Loading your bookings…',
  staff: 'Staff accounts have no bookings.',
  upcoming: 'Upcoming',
  cancelled: 'Cancelled',
  noUpcoming: /You have no upcoming bookings\./,
  noCancelled: 'You have no cancelled bookings.',
  bookTable: 'Book a table',
  sessionExpired: 'The session has expired. Please sign in again.',
  loadFailed: 'Your bookings could not be loaded. Please try again.',
  pendingNote: "We'll email you as soon as the request is confirmed.",
  locked:
    'This booking can no longer be changed: changes are admitted up to 48 hours before the booked date.',
} as const;

const confirmed: MyBooking = {
  id: 1,
  slotId: 10,
  date: '2026-11-21',
  startTime: '12:30',
  endTime: '14:00',
  partySize: 4,
  requirements: [
    { restrictions: [], allergies: true, description: '1 vegan, peanut allergy' },
    { restrictions: [], allergies: false, description: '2 vegetarians' },
  ],
  status: 'CONFIRMED',
};
const pending: MyBooking = {
  id: 2,
  slotId: 11,
  date: '2026-12-06',
  startTime: '13:00',
  endTime: '14:30',
  partySize: 1,
  requirements: [],
  status: 'PENDING',
};
const cancelled: MyBooking = { ...confirmed, id: 3, date: '2026-11-29', status: 'CANCELLED' };

const asHiker = (bookings: () => Response, myProfile: () => Response = () => json(hikerProfile)) =>
  stubApi({
    '/api/auth/me': () => json(user),
    '/api/bookings/me': bookings,
    '/api/hikers/me': myProfile,
  });

const card = (title: string) => screen.getByRole('article', { name: title });

describe('MyBookingsPage', () => {
  // The bookings and slots below are days after this moment, beyond the 48-hour rule of MH-06.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 15, 12, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('sends visitors without a session to the page for visitors not signed in', async () => {
    stubApi();
    const router = renderAt('/bookings');
    await waitFor(() => expect(router.state.location.pathname).toBe('/unauthorized'));
    expect(screen.queryByRole('heading', { name: TEXT.title })).not.toBeInTheDocument();
  });

  it.each(['EMPLOYEE', 'WARDEN'])(
    'tells a %s that staff accounts have no bookings',
    async (role) => {
      const fetchMock = stubApi({ '/api/auth/me': () => json({ ...user, role }) });
      renderAt('/bookings');
      expect(await screen.findByText(TEXT.staff)).toBeVisible();
      const urls = fetchMock.mock.calls.map(([url]) => url);
      expect(urls).not.toContain('/api/bookings/me');
      expect(urls).not.toContain('/api/hikers/me');
      expect(screen.queryByRole('heading', { name: TEXT.profile })).not.toBeInTheDocument();
    },
  );

  it('shows a loading status while the bookings arrive', async () => {
    asHiker(() => json([]));
    renderAt('/bookings');
    expect(await screen.findByText(TEXT.loading)).toHaveAttribute('role', 'status');
  });

  it('lists the upcoming bookings with date, time, party and status', async () => {
    asHiker(() => json([confirmed, pending]));
    renderAt('/bookings');

    expect(await screen.findByRole('heading', { name: TEXT.title })).toBeVisible();
    const first = await screen.findByRole('article', { name: 'Saturday 21 November 2026' });
    expect(first).toHaveTextContent('Nov21');
    expect(first).toHaveTextContent('12:30 · 4 people');
    expect(first).toHaveTextContent('Confirmed');
    const requirements = within(first).getAllByRole('listitem');
    expect(requirements.map((li) => li.textContent)).toEqual([
      '1 vegan, peanut allergy',
      '2 vegetarians',
    ]);
    expect(requirements[0].querySelector('.diet-tag--without')).toHaveTextContent(
      '1 vegan, peanut allergy',
    );
    expect(requirements[1].querySelector('.diet-tag--without')).toBeNull();

    const second = card('Sunday 6 December 2026');
    expect(second).toHaveTextContent('Dec06');
    expect(second).toHaveTextContent('13:00 · 1 person');
    expect(second).toHaveTextContent('Awaiting confirmation');
    expect(second).toHaveTextContent(TEXT.pendingNote);
  });

  it('keeps the order of the API, the soonest first', async () => {
    asHiker(() => json([confirmed, pending]));
    renderAt('/bookings');
    await screen.findAllByRole('article');
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Saturday 21 November 2026',
      'Sunday 6 December 2026',
    ]);
  });

  it('offers modify and cancel on every active booking', async () => {
    asHiker(() => json([confirmed]));
    renderAt('/bookings');
    const article = await screen.findByRole('article', { name: 'Saturday 21 November 2026' });
    expect(
      within(article).getByRole('button', { name: 'Modify booking of Saturday 21 November 2026' }),
    ).toBeEnabled();
    expect(
      within(article).getByRole('button', { name: 'Cancel booking of Saturday 21 November 2026' }),
    ).toBeEnabled();
  });

  it('blocks the change of a booking less than 48 hours away, and says why', async () => {
    // 2026-11-16 12:30 is 24 and a half hours after the fixed now.
    asHiker(() => json([{ ...confirmed, date: '2026-11-16' }]));
    renderAt('/bookings');
    const article = await screen.findByRole('article', { name: 'Monday 16 November 2026' });
    expect(
      within(article).getByRole('button', { name: 'Modify booking of Monday 16 November 2026' }),
    ).toBeDisabled();
    expect(article).toHaveTextContent(TEXT.locked);
    // The cancellation follows the rules of MH-08, not this one.
    expect(
      within(article).getByRole('button', { name: 'Cancel booking of Monday 16 November 2026' }),
    ).toBeEnabled();
  });

  it('does not show the 48-hour notice on a booking that can still change', async () => {
    asHiker(() => json([confirmed]));
    renderAt('/bookings');
    const article = await screen.findByRole('article', { name: 'Saturday 21 November 2026' });
    expect(article).not.toHaveTextContent(TEXT.locked);
  });

  it('shows a rejected booking without actions', async () => {
    asHiker(() => json([{ ...confirmed, status: 'REJECTED' }]));
    renderAt('/bookings');
    const article = await screen.findByRole('article', { name: 'Saturday 21 November 2026' });
    expect(article).toHaveTextContent('Rejected');
    expect(within(article).queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows the cancelled bookings only in their tab', async () => {
    asHiker(() => json([confirmed, cancelled]));
    renderAt('/bookings');

    expect(await screen.findByRole('tab', { name: TEXT.upcoming })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getAllByRole('article')).toHaveLength(1);

    fireEvent.click(screen.getByRole('tab', { name: TEXT.cancelled }));
    expect(screen.getByRole('tab', { name: TEXT.cancelled })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const article = card('Sunday 29 November 2026');
    expect(article).toHaveTextContent('Cancelled');
    expect(within(article).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(1);
  });

  it('suggests booking a table when there are no upcoming bookings', async () => {
    asHiker(() => json([]));
    renderAt('/bookings');
    expect(await screen.findByText(TEXT.noUpcoming)).toBeVisible();
    expect(
      within(screen.getByRole('main')).getByRole('link', { name: TEXT.bookTable }),
    ).toHaveAttribute('href', '/book');
  });

  it('says when there are no cancelled bookings', async () => {
    asHiker(() => json([confirmed]));
    renderAt('/bookings');
    fireEvent.click(await screen.findByRole('tab', { name: TEXT.cancelled }));
    expect(screen.getByText(TEXT.noCancelled)).toBeVisible();
  });

  it('asks to sign in again when the session has expired', async () => {
    asHiker(() => json({ message: 'Unauthorized' }, 401));
    renderAt('/bookings');
    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.sessionExpired);
  });

  it('shows the message of the API for a user without a hiker profile', async () => {
    const message = 'A hiker profile is required to see your bookings';
    asHiker(() => json({ message }, 403));
    renderAt('/bookings');
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('shows a generic error when the bookings cannot be loaded', async () => {
    asHiker(() => json({}, 500));
    renderAt('/bookings');
    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.loadFailed);
  });

  it('shows a generic error when loading bookings fails with a non-ApiError', async () => {
    stubApi({
      '/api/auth/me': () => json(user),
      '/api/bookings/me': () => {
        throw new Error('Network down');
      },
    });
    renderAt('/bookings');
    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.loadFailed);
  });

  it('switches back from Cancelled tab to Upcoming tab', async () => {
    asHiker(() => json([confirmed, cancelled]));
    renderAt('/bookings');

    fireEvent.click(await screen.findByRole('tab', { name: TEXT.cancelled }));
    expect(card('Sunday 29 November 2026')).toBeVisible();

    fireEvent.click(screen.getByRole('tab', { name: TEXT.upcoming }));
    expect(screen.getByRole('tab', { name: TEXT.upcoming })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(card('Saturday 21 November 2026')).toBeVisible();
    expect(
      screen.queryByRole('article', { name: 'Sunday 29 November 2026' }),
    ).not.toBeInTheDocument();
  });

  describe('cancel a booking (MH-08)', () => {
    const CANCEL = {
      button: 'Cancel booking of Saturday 21 November 2026',
      title: 'Cancel booking',
      question: 'Are you sure you want to cancel the following booking?',
      recap: 'Saturday 21 November 2026 · 12:30–14:00 · 4 people',
      goBack: 'Keep booking',
      confirm: 'Cancel booking',
      toast: 'Booking cancelled. Seats are free again.',
      failed: 'The booking could not be cancelled. Please try again.',
      alreadyCancelled: 'This booking is already cancelled',
    } as const;

    // The list of bookings changes once the API has cancelled the booking.
    function asHikerWithCancel(answer: () => Response) {
      let cancelledNow = false;
      return stubApi({
        '/api/auth/me': () => json(user),
        '/api/bookings/me': () =>
          json([cancelledNow ? { ...confirmed, status: 'CANCELLED' } : confirmed]),
        '/api/bookings/1/cancel': () => {
          const response = answer();
          cancelledNow = response.ok;
          return response;
        },
      });
    }

    async function openDialog() {
      renderAt('/bookings');
      fireEvent.click(await screen.findByRole('button', { name: CANCEL.button }));
      return screen.getByRole('dialog', { name: CANCEL.title });
    }

    it('asks to confirm and shows a recap of the booking', async () => {
      const fetchMock = asHikerWithCancel(() => json({}));
      const dialog = await openDialog();

      expect(dialog).toHaveTextContent(CANCEL.question);
      expect(dialog).toHaveTextContent(CANCEL.recap);
      expect(within(dialog).getByRole('button', { name: CANCEL.goBack })).toHaveFocus();
      expect(fetchMock).not.toHaveBeenCalledWith('/api/bookings/1/cancel', expect.anything());
    });

    it('closes without cancelling on Keep booking', async () => {
      const fetchMock = asHikerWithCancel(() => json({}));
      const dialog = await openDialog();

      fireEvent.click(within(dialog).getByRole('button', { name: CANCEL.goBack }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(card('Saturday 21 November 2026')).toBeVisible();
      expect(fetchMock).not.toHaveBeenCalledWith('/api/bookings/1/cancel', expect.anything());
    });

    // Confirms in the dialog; the request leaves once the Undo toast goes away (here: its ×).
    async function confirmAndSend(dialog: HTMLElement) {
      fireEvent.click(within(dialog).getByRole('button', { name: CANCEL.confirm }));
      fireEvent.click(await screen.findByRole('button', { name: 'Dismiss notification' }));
    }

    it('cancels on Cancel booking and moves the booking among the cancelled ones', async () => {
      const fetchMock = asHikerWithCancel(() =>
        json({ id: 1, slotId: 10, partySize: 4, status: 'CANCELLED' }),
      );
      const dialog = await openDialog();

      fireEvent.click(within(dialog).getByRole('button', { name: CANCEL.confirm }));

      expect(await screen.findByRole('status')).toHaveTextContent(CANCEL.toast);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      // Still undoable: the card leaves the list, but nothing is sent yet.
      expect(screen.getByText(TEXT.noUpcoming)).toBeVisible();
      expect(fetchMock).not.toHaveBeenCalledWith('/api/bookings/1/cancel', expect.anything());

      fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
      await waitFor(() =>
        expect(fetchMock).toHaveBeenCalledWith(
          '/api/bookings/1/cancel',
          expect.objectContaining({ method: 'POST' }),
        ),
      );

      fireEvent.click(screen.getByRole('tab', { name: TEXT.cancelled }));
      expect(await screen.findByRole('article')).toHaveTextContent('Cancelled');
    });

    it('undoes the cancellation from the toast: nothing is sent and the booking is back', async () => {
      const fetchMock = asHikerWithCancel(() => json({}));
      const dialog = await openDialog();

      fireEvent.click(within(dialog).getByRole('button', { name: CANCEL.confirm }));
      fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));

      expect(card('Saturday 21 November 2026')).toBeVisible();
      expect(screen.getByRole('status')).toHaveTextContent(
        'Cancellation undone: your booking is still active.',
      );
      expect(fetchMock).not.toHaveBeenCalledWith('/api/bookings/1/cancel', expect.anything());
    });

    it('shows the message of the API when the booking cannot be cancelled', async () => {
      asHikerWithCancel(() => json({ message: CANCEL.alreadyCancelled }, 409));
      await confirmAndSend(await openDialog());

      expect(await screen.findByRole('alert')).toHaveTextContent(CANCEL.alreadyCancelled);
    });

    // Cancelled in another tab: the API answers 409 and the list must not keep the old card.
    it('reloads the list after a 409, so a booking cancelled elsewhere leaves Upcoming', async () => {
      let cancelledElsewhere = false;
      stubApi({
        '/api/auth/me': () => json(user),
        '/api/bookings/me': () =>
          json([cancelledElsewhere ? { ...confirmed, status: 'CANCELLED' } : confirmed]),
        '/api/bookings/1/cancel': () => json({ message: CANCEL.alreadyCancelled }, 409),
      });
      const dialog = await openDialog();
      cancelledElsewhere = true;

      await confirmAndSend(dialog);
      expect(await screen.findByRole('alert')).toHaveTextContent(CANCEL.alreadyCancelled);
      expect(await screen.findByText(TEXT.noUpcoming)).toBeVisible();
    });

    it('asks to sign in again when the session has expired', async () => {
      asHikerWithCancel(() => json({}, 401));
      await confirmAndSend(await openDialog());

      expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.sessionExpired);
    });

    it('shows a generic error when the cancellation fails, and the booking again', async () => {
      asHikerWithCancel(() => json({}, 500));
      await confirmAndSend(await openDialog());

      expect(await screen.findByRole('alert')).toHaveTextContent(CANCEL.failed);
      expect(await screen.findByRole('article')).toBeVisible();
    });

    it('closes with the Escape key', async () => {
      asHikerWithCancel(() => json({}));
      await openDialog();

      fireEvent.keyDown(document, { key: 'Escape' });

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('closes with the Close button without cancelling', async () => {
      const fetchMock = asHikerWithCancel(() => json({}));
      const dialog = await openDialog();

      fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(fetchMock).not.toHaveBeenCalledWith('/api/bookings/1/cancel', expect.anything());
    });

    it('closes on a click on the backdrop, not on a click inside the dialog', async () => {
      asHikerWithCancel(() => json({}));
      const dialog = await openDialog();

      fireEvent.click(dialog);
      expect(screen.getByRole('dialog')).toBeInTheDocument();

      fireEvent.click(dialog.parentElement!);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('ignores other keys', async () => {
      asHikerWithCancel(() => json({}));
      await openDialog();

      fireEvent.keyDown(document, { key: 'Enter' });

      expect(screen.getByRole('dialog', { name: CANCEL.title })).toBeInTheDocument();
    });

    it.each([
      [403, 'A hiker profile is required to cancel a booking'],
      [404, 'Booking not found'],
      [409, 'A rejected booking cannot be cancelled'],
    ])('shows the message of the API for a %i', async (status, message) => {
      asHikerWithCancel(() => json({ message }, status));
      await confirmAndSend(await openDialog());

      expect(await screen.findByRole('alert')).toHaveTextContent(message);
    });

    it('shows a generic error when the network fails', async () => {
      const fetchMock = asHikerWithCancel(() => json({}));
      const answer = fetchMock.getMockImplementation()!;
      fetchMock.mockImplementation((url, init) =>
        url === '/api/bookings/1/cancel' ? Promise.reject(new Error('offline')) : answer(url, init),
      );
      await confirmAndSend(await openDialog());

      expect(await screen.findByRole('alert')).toHaveTextContent(CANCEL.failed);
    });

    it('writes "1 person" in the recap of a booking for one', async () => {
      stubApi({
        '/api/auth/me': () => json(user),
        '/api/bookings/me': () => json([pending]),
      });
      renderAt('/bookings');
      fireEvent.click(
        await screen.findByRole('button', { name: 'Cancel booking of Sunday 6 December 2026' }),
      );

      expect(screen.getByRole('dialog', { name: CANCEL.title })).toHaveTextContent(
        'Sunday 6 December 2026 · 13:00–14:30 · 1 person',
      );
    });
  });
});

// MH-14: "See booking" in the booking updates opens /bookings?booking=<id> at the card of that booking.
describe('MyBookingsPage (MH-14, See booking)', () => {
  const scrollIntoView = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 15, 12, 0));
    Element.prototype.scrollIntoView = scrollIntoView;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    scrollIntoView.mockReset();
    // jsdom has no scrollIntoView of its own.
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  it('scrolls to the booking, highlights it and moves the focus there', async () => {
    asHiker(() => json([confirmed, pending]));
    renderAt('/bookings?booking=2');
    await screen.findAllByRole('article');
    const target = card('Sunday 6 December 2026');
    expect(target).toHaveClass('booking-card--targeted');
    expect(target).toHaveFocus();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(target);
    expect(card('Saturday 21 November 2026')).not.toHaveClass('booking-card--targeted');
  });

  it('opens the Cancelled tab for a cancelled booking', async () => {
    asHiker(() => json([confirmed, cancelled]));
    renderAt('/bookings?booking=3');
    expect(await screen.findByRole('tab', { name: TEXT.cancelled })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(card('Sunday 29 November 2026')).toHaveFocus();
  });

  it('scrolls again when the same link is followed again', async () => {
    asHiker(() => json([confirmed, cancelled]));
    const router = renderAt('/bookings?booking=1');
    await screen.findAllByRole('article');
    fireEvent.click(screen.getByRole('tab', { name: TEXT.cancelled }));

    await act(() => router.navigate('/bookings?booking=1'));
    expect(screen.getByRole('tab', { name: TEXT.upcoming })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it('opens the page as usual for a booking that is not in the list', async () => {
    asHiker(() => json([confirmed]));
    renderAt('/bookings?booking=99');
    await screen.findAllByRole('article');
    expect(card('Saturday 21 November 2026')).not.toHaveClass('booking-card--targeted');
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});
