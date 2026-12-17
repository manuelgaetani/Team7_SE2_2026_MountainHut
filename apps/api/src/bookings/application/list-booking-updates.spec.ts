import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../../config/app-config.js';
import type { BookingUpdatesRepository } from './booking-updates.repository.port.js';
import type { BookingsRepository } from './bookings.repository.port.js';
import { ListBookingUpdates } from './list-booking-updates.js';

const NOW = new Date('2026-12-17T10:00:00Z');

describe('ListBookingUpdates (MH-14)', () => {
  const bookings = { findHikerIdByUserId: vi.fn() };
  const updates = { findOpenOfHiker: vi.fn() };
  const config = { bookingTimeZone: 'Europe/Rome' };
  let useCase: ListBookingUpdates;

  beforeEach(() => {
    vi.resetAllMocks();
    bookings.findHikerIdByUserId.mockResolvedValue(7);
    useCase = new ListBookingUpdates(
      bookings as unknown as BookingsRepository,
      updates as unknown as BookingUpdatesRepository,
      config as AppConfig,
    );
  });

  it('returns the open updates of the hiker of the user, in the time zone of the hut', async () => {
    const open = [{ id: 12, changedBy: 'STAFF' }];
    updates.findOpenOfHiker.mockResolvedValue(open);
    await expect(useCase.execute(1, NOW)).resolves.toBe(open);
    expect(bookings.findHikerIdByUserId).toHaveBeenCalledWith(1);
    expect(updates.findOpenOfHiker).toHaveBeenCalledWith(7, 'Europe/Rome', NOW);
  });

  it('is forbidden when the user has no hiker profile', async () => {
    bookings.findHikerIdByUserId.mockResolvedValue(null);
    await expect(useCase.execute(1, NOW)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(updates.findOpenOfHiker).not.toHaveBeenCalled();
  });
});
