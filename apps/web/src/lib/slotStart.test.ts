import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasSlotStarted, isMenuEditable } from './slotStart.ts';

describe('isMenuEditable', () => {
  // Local time, like the slot dates and times of the hut.
  const now = new Date(2026, 10, 28, 12, 0);

  afterEach(() => {
    vi.useRealTimers();
  });

  it('is open for a slot of a later day', () => {
    expect(isMenuEditable('2026-11-29', '12:00', now)).toBe(true);
  });

  it('is open one minute before the slot starts', () => {
    expect(isMenuEditable('2026-11-28', '12:01', now)).toBe(true);
  });

  it('is closed exactly when the slot starts', () => {
    expect(isMenuEditable('2026-11-28', '12:00', now)).toBe(false);
  });

  it('is closed 1 millisecond after the start', () => {
    const after = new Date(2026, 10, 28, 12, 0, 0, 1);
    expect(isMenuEditable('2026-11-28', '12:00', after)).toBe(false);
  });

  it('is closed while the slot is being served and after it', () => {
    expect(isMenuEditable('2026-11-28', '11:00', now)).toBe(false);
    expect(isMenuEditable('2026-11-27', '19:00', now)).toBe(false);
  });

  it('reads the start across month and year rollover', () => {
    const newYearsEve = new Date(2026, 11, 31, 23, 59);
    expect(isMenuEditable('2027-01-01', '00:00', newYearsEve)).toBe(true);
    expect(isMenuEditable('2026-12-31', '23:59', newYearsEve)).toBe(false);
  });

  it('uses the current system time when now is omitted', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 28, 12, 0));
    expect(isMenuEditable('2026-11-28', '12:01')).toBe(true);
    expect(isMenuEditable('2026-11-28', '12:00')).toBe(false);
  });
});

// MH-13: a reservation cannot be changed from the start of its slot on (PO: "no late change").
describe('hasSlotStarted', () => {
  const now = new Date(2026, 11, 16, 12, 0);

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ['a later day', '2026-12-17', '09:00', false],
    ['one minute before the start', '2026-12-16', '12:01', false],
    ['exactly at the start', '2026-12-16', '12:00', true],
    ['one minute after the start', '2026-12-16', '11:59', true],
    ['an earlier day', '2026-12-15', '19:00', true],
  ])('%s', (_case, date, startTime, started) => {
    expect(hasSlotStarted(date, startTime, now)).toBe(started);
  });

  it('has not started 1 millisecond before the start', () => {
    const before = new Date(2026, 11, 16, 11, 59, 59, 999);
    expect(hasSlotStarted('2026-12-16', '12:00', before)).toBe(false);
  });

  it('uses the current system time when now is omitted', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
    expect(hasSlotStarted('2026-12-16', '12:00')).toBe(true);
    expect(hasSlotStarted('2026-12-16', '12:01')).toBe(false);
  });
});
