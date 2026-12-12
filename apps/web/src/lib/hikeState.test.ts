import { describe, expect, it } from 'vitest';
import type { RegisteredHike } from '@mountain-hut/shared';
import {
  HIKE_STATE_LABEL,
  hikeState,
  isLate,
  isPast,
  lateBy,
  nowMoment,
  returnCountdown,
  staffHikeState,
} from './hikeState.ts';

// MH-20: a hike leaving on Friday 27 November 2026 at 08:00 and back at 17:00, hut local time.
const hike = (patch: Partial<RegisteredHike> = {}): RegisteredHike => ({
  id: 1,
  destination: 'Monte Vettore',
  route: 'From Forca di Presta via Rifugio Zilioli',
  passagePoints: [],
  departureDate: '2026-11-27',
  departureTime: '08:00',
  returnDate: '2026-11-27',
  returnTime: '17:00',
  predefinedHikeId: null,
  completedAt: null,
  cancelled: false,
  ...patch,
});

// MH-21: the same hike once the hiker or the staff checked in, so a started hike reads Under way.
const checkedIn = (patch: Partial<RegisteredHike> = {}): RegisteredHike =>
  hike({ checkedInAt: '2026-11-27T07:02:00.000Z', ...patch });

describe('nowMoment', () => {
  it('writes the local date and time of a Date as a hike moment', () => {
    expect(nowMoment(new Date(2026, 10, 27, 14, 30))).toBe('2026-11-27T14:30');
  });

  it('pads single-digit months, days, hours and minutes with a zero', () => {
    expect(nowMoment(new Date(2026, 0, 5, 8, 5))).toBe('2026-01-05T08:05');
  });

  it('writes midnight as 00:00 of the new day', () => {
    expect(nowMoment(new Date(2026, 11, 31, 24, 0))).toBe('2027-01-01T00:00');
  });

  it('drops the seconds, so the whole minute is the same moment', () => {
    expect(nowMoment(new Date(2026, 10, 27, 8, 0, 59))).toBe('2026-11-27T08:00');
  });
});

describe('hikeState', () => {
  it('is Planned one minute before the departure', () => {
    expect(hikeState(hike(), '2026-11-27T07:59')).toBe('PLANNED');
  });

  it('is Planned on an earlier day, whatever the time', () => {
    expect(hikeState(hike(), '2026-11-26T23:59')).toBe('PLANNED');
  });

  // Issue #53: a hike has started at its planned departure.
  it('is Under way exactly at the departure', () => {
    expect(hikeState(checkedIn(), '2026-11-27T08:00')).toBe('UNDER_WAY');
  });

  it('is Under way one minute before the expected return', () => {
    expect(hikeState(checkedIn(), '2026-11-27T16:59')).toBe('UNDER_WAY');
  });

  it('is Past exactly at the expected return', () => {
    expect(hikeState(hike(), '2026-11-27T17:00')).toBe('PAST');
  });

  it('is Past after the expected return', () => {
    expect(hikeState(hike(), '2026-12-01T09:00')).toBe('PAST');
  });

  it('stays Under way overnight on a hike that returns on a later day', () => {
    const twoDays = checkedIn({ returnDate: '2026-11-28', returnTime: '12:00' });
    expect(hikeState(twoDays, '2026-11-27T23:30')).toBe('UNDER_WAY');
    expect(hikeState(twoDays, '2026-11-28T12:00')).toBe('PAST');
  });

  it('compares the moments, not the times alone, across the end of the year', () => {
    const newYear = checkedIn({
      departureDate: '2026-12-31',
      departureTime: '22:00',
      returnDate: '2027-01-01',
      returnTime: '02:00',
    });
    expect(hikeState(newYear, '2026-12-31T21:59')).toBe('PLANNED');
    expect(hikeState(newYear, '2027-01-01T01:00')).toBe('UNDER_WAY');
    expect(hikeState(newYear, '2027-01-01T02:00')).toBe('PAST');
  });
});

// MH-21 (R4): a started hike nobody checked in is flagged, so the staff can call the hiker.
describe('hikeState without a check-in', () => {
  it('is Planned before the departure, check-in or not', () => {
    expect(hikeState(hike(), '2026-11-27T07:59')).toBe('PLANNED');
    expect(hikeState(checkedIn(), '2026-11-27T07:59')).toBe('PLANNED');
  });

  it('is No check-in exactly at the departure', () => {
    expect(hikeState(hike(), '2026-11-27T08:00')).toBe('NO_CHECK_IN');
  });

  it('is No check-in one minute before the expected return', () => {
    expect(hikeState(hike(), '2026-11-27T16:59')).toBe('NO_CHECK_IN');
  });

  it('is Past at the expected return, with no check-in too', () => {
    expect(hikeState(hike(), '2026-11-27T17:00')).toBe('PAST');
  });

  it.each([
    ['null', null],
    ['missing', undefined],
  ])('reads a %s check-in time as no check-in', (_case, checkedInAt) => {
    expect(hikeState(hike({ checkedInAt }), '2026-11-27T12:00')).toBe('NO_CHECK_IN');
  });

  it('is Under way once checked in, whatever the time of the check-in', () => {
    // A check-in stored before the departure (clock skew) still counts.
    const early = hike({ checkedInAt: '2026-11-27T06:00:00.000Z' });
    expect(hikeState(early, '2026-11-27T12:00')).toBe('UNDER_WAY');
  });
});

// MH-21 (R2): how long is left until the expected return, Friday 27 November 2026 at 17:00.
describe('returnCountdown', () => {
  const at = (hours: number, minutes: number, seconds = 0) =>
    new Date(2026, 10, 27, hours, minutes, seconds);

  it.each([
    ['one minute', at(16, 59), 'Due back in 1m'],
    ['59 minutes', at(16, 1), 'Due back in 59m'],
    ['exactly one hour, without minutes', at(16, 0), 'Due back in 1h'],
    ['one hour and one minute', at(15, 59), 'Due back in 1h 1m'],
    ['7 hours and 20 minutes', at(9, 40), 'Due back in 7h 20m'],
    ['23 hours and 59 minutes', new Date(2026, 10, 26, 17, 1), 'Due back in 23h 59m'],
    ['exactly one day, without hours', new Date(2026, 10, 26, 17, 0), 'Due back in 1d'],
    ['one day and one hour', new Date(2026, 10, 26, 16, 0), 'Due back in 1d 1h'],
    [
      '2 days and 3 hours, dropping the minutes',
      new Date(2026, 10, 25, 13, 30),
      'Due back in 2d 3h',
    ],
  ])('says %s left', (_case, now, text) => {
    expect(returnCountdown(hike(), now)).toBe(text);
  });

  it('counts only whole minutes: 1 minute and 59 seconds is 1m', () => {
    expect(returnCountdown(hike(), at(16, 58, 1))).toBe('Due back in 1m');
  });

  it.each([
    ['less than a minute before the return', at(16, 59, 30)],
    ['exactly at the return', at(17, 0)],
    ['after the return', at(18, 30)],
    ['a day after the return', new Date(2026, 10, 28, 17, 0)],
  ])('says the hiker is due back now %s', (_case, now) => {
    expect(returnCountdown(hike(), now)).toBe('Due back now');
  });

  it('counts across days and the end of the year', () => {
    const newYear = hike({ returnDate: '2027-01-01', returnTime: '01:30' });
    expect(returnCountdown(newYear, new Date(2026, 11, 31, 23, 0))).toBe('Due back in 2h 30m');
  });

  it('does not depend on the check-in', () => {
    expect(returnCountdown(checkedIn(), at(9, 40))).toBe(returnCountdown(hike(), at(9, 40)));
  });
});

// MH-22: the hiker closed the hike. The time no longer matters.
describe('hikeState of a closed hike', () => {
  const completed = hike({ completedAt: '2026-11-27T13:20:00.000Z' });
  const cancelled = hike({ completedAt: '2026-11-26T18:00:00.000Z', cancelled: true });

  it('is Completed while the hike would still be under way', () => {
    expect(hikeState(completed, '2026-11-27T14:30')).toBe('COMPLETED');
  });

  it('stays Completed after the expected return, instead of Past', () => {
    expect(hikeState(completed, '2026-11-27T17:00')).toBe('COMPLETED');
    expect(hikeState(completed, '2026-12-01T09:00')).toBe('COMPLETED');
  });

  it('is Cancelled before, during and after the dates of a hike closed before its departure', () => {
    expect(hikeState(cancelled, '2026-11-27T07:59')).toBe('CANCELLED');
    expect(hikeState(cancelled, '2026-11-27T08:00')).toBe('CANCELLED');
    expect(hikeState(cancelled, '2026-11-27T17:00')).toBe('CANCELLED');
  });

  // MH-21: a started hike without a check-in is No check-in, not Under way.
  it('keeps a hike open while completedAt is null, whatever cancelled says', () => {
    expect(hikeState(hike({ cancelled: true }), '2026-11-27T10:00')).toBe('NO_CHECK_IN');
  });
});

describe('isPast', () => {
  it.each(['PAST', 'COMPLETED', 'CANCELLED'] as const)('lists a %s hike as past', (state) => {
    expect(isPast(state)).toBe(true);
  });

  it.each(['PLANNED', 'UNDER_WAY'] as const)('keeps a %s hike among the upcoming', (state) => {
    expect(isPast(state)).toBe(false);
  });
});

describe('HIKE_STATE_LABEL', () => {
  it('names every state as the cards show it', () => {
    expect(HIKE_STATE_LABEL).toEqual({
      PLANNED: 'Planned',
      UNDER_WAY: 'Under way',
      NO_CHECK_IN: 'No check-in',
      LATE: 'Late',
      OVERDUE: 'Overdue',
      PAST: 'Past',
      COMPLETED: 'Completed',
      CANCELLED: 'Cancelled',
    });
  });
});

// MH-24: for the staff, an open hike back at 17:00 on Friday 27 November 2026 is late from its
// expected return, overdue 2 hours after it, and listed as past 24 hours after it.
describe('staffHikeState', () => {
  const at = (day: number, hours: number, minutes: number, seconds = 0) =>
    new Date(2026, 10, day, hours, minutes, seconds);

  it('is the same as for the hiker before the expected return', () => {
    expect(staffHikeState(hike(), at(27, 7, 59))).toBe('PLANNED');
    expect(staffHikeState(hike(), at(27, 12, 0))).toBe('NO_CHECK_IN');
    expect(staffHikeState(checkedIn(), at(27, 16, 59))).toBe('UNDER_WAY');
  });

  it.each([
    ['exactly at the expected return', at(27, 17, 0)],
    ['one hour after it', at(27, 18, 0)],
    ['one minute before the 2 hours', at(27, 18, 59)],
    ['59 seconds before the 2 hours', at(27, 18, 59, 1)],
  ])('is Late %s', (_case, now) => {
    expect(staffHikeState(hike(), now)).toBe('LATE');
  });

  it.each([
    ['exactly 2 hours after the expected return', at(27, 19, 0)],
    ['6 hours after it, when the alerts stop', at(27, 23, 0)],
    ['one day after it', at(28, 17, 0)],
    ['days after it, until the hiker marks it done', new Date(2026, 11, 3, 9, 0)],
  ])('is Overdue %s', (_case, now) => {
    expect(staffHikeState(hike(), now)).toBe('OVERDUE');
  });

  it('is Late or Overdue with a check-in too', () => {
    expect(staffHikeState(checkedIn(), at(27, 17, 30))).toBe('LATE');
    expect(staffHikeState(checkedIn(), at(27, 19, 30))).toBe('OVERDUE');
  });

  it('is never Past for the staff while the hike is open, unlike for the hiker', () => {
    const later = new Date(2026, 11, 3, 9, 0);
    expect(hikeState(hike(), nowMoment(later))).toBe('PAST');
    expect(staffHikeState(hike(), later)).toBe('OVERDUE');
  });

  it('counts across midnight on a hike that returns late in the evening', () => {
    const evening = hike({ returnTime: '23:30' });
    expect(staffHikeState(evening, at(28, 1, 29))).toBe('LATE');
    expect(staffHikeState(evening, at(28, 1, 30))).toBe('OVERDUE');
  });

  it('keeps a hike closed by the hiker Completed or Cancelled, whatever the time', () => {
    const completed = hike({ completedAt: '2026-11-27T19:20:00.000Z' });
    const cancelled = hike({ completedAt: '2026-11-26T18:00:00.000Z', cancelled: true });
    expect(staffHikeState(completed, at(27, 21, 0))).toBe('COMPLETED');
    expect(staffHikeState(cancelled, at(27, 21, 0))).toBe('CANCELLED');
  });
});

// MH-24: how long the hiker of the hike back at 17:00 is late.
describe('lateBy', () => {
  const at = (hours: number, minutes: number, seconds = 0) =>
    new Date(2026, 10, 27, hours, minutes, seconds);

  it.each([
    ['less than a minute after the return', at(17, 0, 30), 'Due back now'],
    ['one minute', at(17, 1), '1m late'],
    ['59 minutes', at(17, 59), '59m late'],
    ['exactly 2 hours, without minutes', at(19, 0), '2h late'],
    ['2 hours and 15 minutes', at(19, 15), '2h 15m late'],
    ['a day and 3 hours', new Date(2026, 10, 28, 20, 0), '1d 3h late'],
  ])('says %s', (_case, now, text) => {
    expect(lateBy(hike(), now)).toBe(text);
  });
});

describe('isLate', () => {
  it.each(['LATE', 'OVERDUE'] as const)('flags a %s hike', (state) => {
    expect(isLate(state)).toBe(true);
  });

  it.each(['PLANNED', 'UNDER_WAY', 'NO_CHECK_IN', 'PAST', 'COMPLETED', 'CANCELLED'] as const)(
    'does not flag a %s hike',
    (state) => {
      expect(isLate(state)).toBe(false);
    },
  );
});
