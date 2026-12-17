import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookingUpdatesRepository } from './booking-updates.repository.port.js';
import type { BookingsRepository } from './bookings.repository.port.js';
import { DismissBookingUpdate } from './dismiss-booking-update.js';

// MH-14 black box: the hiker closes one of their updates; any other is NOT_FOUND (404).

const NOW = new Date('2026-12-17T10:00:00Z');

describe('DismissBookingUpdate', () => {
  const bookings = { findHikerIdByUserId: vi.fn() };
  const updates = { dismiss: vi.fn() };
  let useCase: DismissBookingUpdate;

  beforeEach(() => {
    vi.resetAllMocks();
    bookings.findHikerIdByUserId.mockResolvedValue(7);
    useCase = new DismissBookingUpdate(
      bookings as unknown as BookingsRepository,
      updates as unknown as BookingUpdatesRepository,
    );
  });

  it('closes the update of the hiker of the user', async () => {
    updates.dismiss.mockResolvedValue(true);
    await expect(useCase.execute(1, 12, NOW)).resolves.toBeUndefined();
    expect(updates.dismiss).toHaveBeenCalledWith(12, 7, NOW);
  });

  it('is NOT_FOUND for an update that is missing, closed or of another hiker', async () => {
    updates.dismiss.mockResolvedValue(false);
    await expect(useCase.execute(1, 12, NOW)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Booking update not found',
    });
  });

  it('is NOT_FOUND for a user without a hiker profile, closing nothing', async () => {
    bookings.findHikerIdByUserId.mockResolvedValue(null);
    await expect(useCase.execute(1, 12, NOW)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(updates.dismiss).not.toHaveBeenCalled();
  });
});
