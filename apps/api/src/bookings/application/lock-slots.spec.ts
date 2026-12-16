import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookingsRepository } from './bookings.repository.port.js';
import { lockSlots } from './lock-slots.js';

// MH-06 and MH-13: the slots touched by a change are locked in the same order by every change.

const START: Record<number, Date> = {
  3: new Date('2026-12-10T11:00:00.000Z'),
  9: new Date('2026-12-11T18:00:00.000Z'),
};

describe('lockSlots', () => {
  const lockSlotAndGetStart = vi.fn();
  const bookings = { lockSlotAndGetStart } as unknown as BookingsRepository;
  const lock = (ids: number[]) => lockSlots(bookings, ids, 'Europe/Rome');

  beforeEach(() => {
    vi.resetAllMocks();
    lockSlotAndGetStart.mockImplementation((id: number) => Promise.resolve(START[id] ?? null));
  });

  it('returns when each slot starts', async () => {
    await expect(lock([3, 9])).resolves.toEqual(
      new Map([
        [3, START[3]],
        [9, START[9]],
      ]),
    );
  });

  it.each([
    ['already in order', [3, 9]],
    ['in the opposite order', [9, 3]],
  ])('locks the slots in id order when they are given %s', async (_case, ids) => {
    await lock(ids);
    expect(lockSlotAndGetStart.mock.calls).toEqual([
      [3, 'Europe/Rome'],
      [9, 'Europe/Rome'],
    ]);
  });

  it('orders the ids as numbers, not as text', async () => {
    await lock([10, 9]);
    expect(lockSlotAndGetStart.mock.calls.map(([id]) => id as number)).toEqual([9, 10]);
  });

  it('locks a slot given twice only once', async () => {
    const starts = await lock([3, 3]);
    expect(lockSlotAndGetStart).toHaveBeenCalledOnce();
    expect(starts.size).toBe(1);
  });

  it('waits for a lock before asking for the next one', async () => {
    let release!: (start: Date) => void;
    lockSlotAndGetStart.mockReturnValueOnce(
      new Promise<Date>((resolve) => {
        release = resolve;
      }),
    );
    const locking = lock([3, 9]);
    await Promise.resolve();
    expect(lockSlotAndGetStart).toHaveBeenCalledOnce();
    release(START[3]!);
    await locking;
    expect(lockSlotAndGetStart).toHaveBeenCalledTimes(2);
  });

  it('leaves out a slot that does not exist', async () => {
    const starts = await lock([3, 404]);
    expect([...starts.keys()]).toEqual([3]);
  });

  it('leaves the given list as it was', async () => {
    const ids = [9, 3];
    await lock(ids);
    expect(ids).toEqual([9, 3]);
  });
});
