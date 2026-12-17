import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookingUpdate } from '@mountain-hut/shared';
import { json, renderAt, stubApi, user } from '../test/app.tsx';

// TODO(MH-14): the rest of the bell (toast, dot, Close, states) is still to be covered.

const TEXT = {
  bell: /^Booking updates/,
  panel: 'Booking updates',
  seeBooking: 'See booking',
} as const;

// The people of booking 7, Saturday 19 December 2026 at 12:00, changed by the hut.
const update: BookingUpdate = {
  id: 12,
  changedBy: 'STAFF',
  createdAt: '2026-12-17T09:42:00.000Z',
  booking: { id: 7, date: '2026-12-19', startTime: '12:00', endTime: '13:30' },
  changes: { partySize: { before: 4, after: 6 } },
};

const asHiker = (updates: BookingUpdate[] = [update]) =>
  stubApi({
    '/api/auth/me': () => json(user),
    '/api/bookings/updates': () => json(updates),
    '/api/bookings/me': () => json([]),
  });

const openCard = async () => {
  fireEvent.click(await screen.findByRole('button', { name: TEXT.bell }));
  const panel = within(screen.getByRole('region', { name: TEXT.panel }));
  return within(panel.getByRole('article', { name: 'Saturday 19 December, 12:00' }));
};

describe('BookingUpdatesBell (MH-14, See booking)', () => {
  beforeEach(() => sessionStorage.clear());

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    sessionStorage.clear();
  });

  it('links to the card of the booking in My bookings', async () => {
    asHiker();
    renderAt('/forbidden');
    const card = await openCard();
    expect(card.getByRole('link', { name: TEXT.seeBooking })).toHaveAttribute(
      'href',
      '/bookings?booking=7',
    );
  });

  it('links to the booking on My bookings too, and closes the panel when followed', async () => {
    asHiker();
    const router = renderAt('/bookings');
    const card = await openCard();
    fireEvent.click(card.getByRole('link', { name: TEXT.seeBooking }));
    expect(router.state.location.search).toBe('?booking=7');
    expect(screen.queryByRole('region', { name: TEXT.panel })).toBeNull();
  });
});

describe('BookingUpdatesBell (MH-14, dietary requirements)', () => {
  beforeEach(() => sessionStorage.clear());

  afterEach(() => {
    vi.unstubAllGlobals();
    sessionStorage.clear();
  });

  it('lists the dietary requirements as they are now, under the changes', async () => {
    asHiker([
      {
        ...update,
        changes: {
          ...update.changes,
          requirements: {
            before: [{ restrictions: [], allergies: false, description: '2 vegetarians' }],
            after: [{ restrictions: [], allergies: true, description: 'Peanut allergy' }],
          },
        },
      },
    ]);
    renderAt('/forbidden');
    const card = await openCard();
    const needs = within(card.getByRole('region', { name: 'Dietary requirements now' }));
    expect(needs.getByText('Peanut allergy')).toBeVisible();
    expect(card.queryByText('2 vegetarians')).toBeNull();
    expect(card.getByText('People')).toBeVisible();
  });

  it('says None when every requirement was removed, with no empty list of changes', async () => {
    asHiker([
      {
        ...update,
        changes: {
          requirements: {
            before: [{ restrictions: [], allergies: false, description: '2 vegetarians' }],
            after: [],
          },
        },
      },
    ]);
    renderAt('/forbidden');
    const card = await openCard();
    const needs = within(card.getByRole('region', { name: 'Dietary requirements now' }));
    expect(needs.getByText('None')).toBeVisible();
    expect(card.queryByRole('term')).toBeNull();
  });
});
