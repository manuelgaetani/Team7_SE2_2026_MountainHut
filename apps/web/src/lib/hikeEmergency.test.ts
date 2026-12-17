import { describe, expect, it } from 'vitest';
import type { HikeEmergency } from '@mountain-hut/shared';
import { formatRescueSummary, overdueDuration, parseHikeId } from './hikeEmergency.ts';

// The check-in is shown in the local time of the browser: built here from a local date, so the
// tests do not depend on the time zone of the machine.
const CHECKED_IN = new Date(2026, 11, 16, 8, 5, 12).toISOString();
const EXPECTED_RETURN = '2026-12-16T14:00:00.000Z';
// The time that many minutes after the expected return.
const after = (minutes: number) => new Date(Date.parse(EXPECTED_RETURN) + minutes * 60_000);

const full: HikeEmergency = {
  id: 42,
  destination: 'Monte Vettore',
  route: 'From Forca di Presta',
  passagePoints: ['Rifugio Zilioli', 'Cima del Redentore'],
  departureDate: '2026-12-16',
  departureTime: '08:00',
  returnDate: '2026-12-16',
  returnTime: '15:00',
  predefinedHikeId: null,
  checkedInAt: CHECKED_IN,
  completedAt: null,
  cancelled: false,
  partySize: 5,
  partyMembers: [
    { firstName: 'Anna', lastName: 'Rossi', phone: '+39 333 1112223' },
    { firstName: 'Gina', lastName: 'Russo', phone: null },
  ],
  hiker: {
    id: 15,
    fullName: 'Mario Rossi',
    email: 'mario.rossi@example.com',
    phone: '+39 333 1234567',
    emergencyContact: 'Lucia Rossi, +39 347 7654321',
    notes: 'Asthma, carries an inhaler',
  },
  expectedReturnAt: EXPECTED_RETURN,
};

describe('parseHikeId (MH-25)', () => {
  it.each([
    ['1', 1],
    ['42', 42],
    ['2147483647', 2_147_483_647],
  ])('reads the id "%s" of the address', (raw, id) => {
    expect(parseHikeId(raw)).toBe(id);
  });

  it.each([undefined, '', '0', '007', '-3', '+3', '4.5', '1e3', ' 42', '42abc', '2147483648'])(
    'is null for "%s", which is no hike id',
    (raw) => {
      expect(parseHikeId(raw)).toBeNull();
    },
  );
});

describe('overdueDuration (MH-25)', () => {
  it.each([
    [120, '2h overdue'],
    [150, '2h 30m overdue'],
    [24 * 60, '1d overdue'],
    [53 * 60, '2d 5h overdue'],
  ])('says %i minutes after the expected return as "%s"', (minutes, text) => {
    expect(overdueDuration(EXPECTED_RETURN, after(minutes))).toBe(text);
  });

  it('counts only whole minutes', () => {
    expect(overdueDuration(EXPECTED_RETURN, new Date(after(121).getTime() - 1))).toBe('2h overdue');
  });

  it('is never negative, with a clock behind the one of the server', () => {
    expect(overdueDuration(EXPECTED_RETURN, after(-10))).toBe('0m overdue');
  });
});

describe('formatRescueSummary (MH-25)', () => {
  const lines = (patch: Partial<HikeEmergency> = {}) =>
    formatRescueSummary({ ...full, ...patch }, after(330)).split('\n');

  it('writes the whole briefing: the hike, the hiker with the contact, then the party', () => {
    expect(lines()).toEqual([
      'RESCUE BRIEFING — OVERDUE HIKE (#42)',
      'Destination: Monte Vettore',
      'Status: 5h 30m overdue',
      'Planned route: From Forca di Presta',
      'Passage points: Rifugio Zilioli -> Cima del Redentore',
      'Departure: Wednesday 16 December 2026, 08:00',
      'Expected return: Wednesday 16 December 2026, 15:00',
      'Departure check-in: Wednesday 16 December 2026, 08:05',
      '',
      'REGISTERING HIKER & EMERGENCY CONTACT',
      'Emergency contact: Lucia Rossi, +39 347 7654321',
      'Hiker: Mario Rossi',
      'Phone: +39 333 1234567',
      'Email: mario.rossi@example.com',
      'Notes: Asthma, carries an inhaler',
      '',
      'PARTY DETAILS',
      'Declared party size: 5 people',
      '1. Mario Rossi (Registered hike) — Phone: +39 333 1234567',
      '2. Anna Rossi — Phone: +39 333 1112223',
      '3. Gina Russo — Phone: Phone not provided',
      '+ 2 additional unnamed members in party',
    ]);
  });

  it('says what is missing instead of leaving it out', () => {
    const summary = lines({
      passagePoints: [],
      checkedInAt: null,
      partySize: null,
      partyMembers: [],
      hiker: {
        id: 15,
        fullName: 'Paolo Neri',
        email: null,
        phone: null,
        emergencyContact: null,
        notes: null,
      },
    });
    expect(summary).toEqual(
      expect.arrayContaining([
        'Passage points: None specified',
        'Departure check-in: No departure check-in recorded',
        'Emergency contact: Not provided',
        'Phone: Not provided',
        'Email: Not provided',
        'Notes: None',
        'Declared party size: Not specified',
      ]),
    );
    // Nobody else is known: the hiker closes the list.
    expect(summary.at(-1)).toBe('1. Paolo Neri (Registered hike) — Phone: Not provided');
  });

  it('counts one unnamed member in the singular', () => {
    expect(lines({ partySize: 4 }).at(-1)).toBe('+ 1 additional unnamed member in party');
  });

  it('mentions no unnamed member when the whole party is named', () => {
    expect(lines({ partySize: 3 }).join('\n')).not.toContain('unnamed');
  });

  it('counts no unnamed member when the size was not given', () => {
    const summary = lines({ partySize: null });
    expect(summary).toContain('Declared party size: Not specified');
    expect(summary.at(-1)).toBe('3. Gina Russo — Phone: Phone not provided');
  });

  it('says one person for a hiker alone', () => {
    const summary = lines({ partySize: 1, partyMembers: [] });
    expect(summary).toContain('Declared party size: 1 person');
    expect(summary.at(-1)).toBe('1. Mario Rossi (Registered hike) — Phone: +39 333 1234567');
  });
});
