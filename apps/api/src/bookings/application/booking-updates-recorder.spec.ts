import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookingSnapshot } from '../domain/booking-changes.js';
import { BookingUpdatesRecorder } from './booking-updates-recorder.js';
import type { BookingUpdatesRepository } from './booking-updates.repository.port.js';

// MH-14: the recorder stores what a change did to a booking, only when something changed.

const before: BookingSnapshot = {
  slot: { date: '2026-12-19', startTime: '12:00', endTime: '13:30' },
  partySize: 4,
  tables: [{ tableNumber: 2, assignedSeats: 4 }],
  requirements: [],
};

describe('BookingUpdatesRecorder', () => {
  const repo = { findSnapshot: vi.fn(), record: vi.fn() };
  let recorder: BookingUpdatesRecorder;

  beforeEach(() => {
    vi.resetAllMocks();
    recorder = new BookingUpdatesRecorder(repo as unknown as BookingUpdatesRepository);
  });

  it('reads the booking as it is before the change', async () => {
    repo.findSnapshot.mockResolvedValue(before);
    await expect(recorder.snapshot(7)).resolves.toBe(before);
    expect(repo.findSnapshot).toHaveBeenCalledWith(7);
  });

  it('stores what changed, with who changed it, and returns it', async () => {
    const after = { ...before, partySize: 6, tables: [{ tableNumber: 5, assignedSeats: 6 }] };
    repo.findSnapshot.mockResolvedValue(after);
    const changes = {
      partySize: { before: 4, after: 6 },
      tables: { before: before.tables, after: after.tables },
    };

    await expect(recorder.record(7, 'STAFF', before)).resolves.toEqual(changes);
    expect(repo.record).toHaveBeenCalledWith(7, 'STAFF', changes);
  });

  it('stores nothing when the booking is as it was', async () => {
    repo.findSnapshot.mockResolvedValue({ ...before });
    await expect(recorder.record(7, 'HIKER', before)).resolves.toEqual({});
    expect(repo.record).not.toHaveBeenCalled();
  });
});
