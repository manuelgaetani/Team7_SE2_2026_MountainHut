import type { BookingsRepository } from './bookings.repository.port.js';

// Locks the given slots in id order, so two changes that lock the same slots never wait for
// each other in a circle. Returns when each existing slot starts.
export async function lockSlots(
  bookings: BookingsRepository,
  slotIds: number[],
  timeZone: string,
): Promise<Map<number, Date>> {
  const starts = new Map<number, Date>();
  for (const id of [...new Set(slotIds)].sort((a, b) => a - b)) {
    const startsAt = await bookings.lockSlotAndGetStart(id, timeZone);
    if (startsAt) starts.set(id, startsAt);
  }
  return starts;
}
