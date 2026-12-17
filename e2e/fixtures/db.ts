import { execFileSync } from 'node:child_process';
import { randomInt } from 'node:crypto';

// There is no API to create slots yet (MH-02), so the tests write them in the database
// of the running `docker compose` stack.
function sql(statement: string): string {
  return execFileSync(
    'docker',
    [
      'compose',
      'exec',
      '-T',
      'db',
      'sh',
      '-c',
      'psql -v ON_ERROR_STOP=1 -qAt -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
    ],
    { input: statement, encoding: 'utf8' },
  ).trim();
}

const toValues = (slotId: string, seats: number[]) =>
  seats.map((s, i) => `(${slotId}, ${i + 1}, ${s})`).join(', ');

function insertSlot(date: string, startTime: string, endTime: string, seats: number[]): number {
  const slotId = sql(
    `INSERT INTO slots (date, start_time, end_time)
     VALUES (${date}, ${startTime}, ${endTime}) RETURNING id;`,
  );
  // No seats: a slot without tables, which has 0 seats (MH-02, issue #17).
  if (seats.length > 0) {
    sql(
      `INSERT INTO slot_tables (slot_id, table_number, seats) VALUES ${toValues(slotId, seats)};`,
    );
  }
  return Number(slotId);
}

// A slot far in the future. The date is random because tests share the database.
export function createSlot(seats: number[]): number {
  const date = `DATE '2031-01-01' + ${randomInt(36_500)}`;
  return insertSlot(date, `TIME '19:00'`, `TIME '21:00'`, seats);
}

// A slot for the menu tests (MH-10). The list of previous menus keeps only the slots with the
// latest dates, so these slots get their own years (2900-2999), later than every other suite.
export function createMenuSlot(): number {
  const date = `DATE '2900-01-01' + ${randomInt(36_500)}`;
  return insertSlot(date, `TIME '12:00'`, `TIME '14:00'`, [4]);
}

// A slot on a day and at times chosen by the test (MH-11), e.g. ('9123-04-05', '12:00', '14:00').
export function createSlotOn(date: string, startTime: string, endTime: string): number {
  const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
  return insertSlot(
    `DATE ${quote(date)}`,
    `TIME ${quote(startTime)}`,
    `TIME ${quote(endTime)}`,
    [4],
  );
}

// A slot that starts in about one hour, too soon to book.
// The start is a whole minute, like the slots created through the API (HH:MM): the API looks a
// slot up by its start time (MH-04), which would never match a start with seconds. Tests run in
// parallel and slots are unique by date, start and end, so the end is random to the second.
export function createImminentSlot(seats: number[]): number {
  const start = `date_trunc('minute', now() AT TIME ZONE 'Europe/Rome' + interval '1 hour' + ${randomInt(30)} * interval '1 minute')`;
  const end = `TIME '23:59' + ${randomInt(60)} * interval '1 second'`;
  return insertSlot(`${start}::date`, `${start}::time(0)`, end, seats);
}

// A slot that started about an hour ago, hut time, and is not over yet (MH-10: from its start
// on, its menu stays as it is). The end is random to the second, as for createImminentSlot.
export function createStartedSlot(seats: number[]): number {
  const start = `date_trunc('minute', now() AT TIME ZONE 'Europe/Rome' - interval '1 hour' - ${randomInt(30)} * interval '1 minute')`;
  const end = `TIME '23:59' + ${randomInt(60)} * interval '1 second'`;
  return insertSlot(`${start}::date`, `${start}::time(0)`, end, seats);
}

// Moves a slot so that it started about an hour ago, hut time (MH-13: a reservation of a slot that
// has started cannot be changed). The slot is booked first, while it is in the future: nobody can
// book a slot that has started. The end is random to the second, as for createStartedSlot.
export function startSlot(slotId: number): void {
  const start = `date_trunc('minute', now() AT TIME ZONE 'Europe/Rome' - interval '1 hour' - ${randomInt(30)} * interval '1 minute')`;
  sql(`UPDATE slots SET date = (${start})::date, start_time = (${start})::time(0),
         end_time = TIME '23:59' + ${randomInt(60)} * interval '1 second'
       WHERE id = ${Number(slotId)};`);
}

// Writes the menu of a slot straight in the database: the API refuses it once the slot has
// started (MH-10), but such slots can still have the menu written before.
export function setMenu(slotId: number, text: string): void {
  const quoted = text.replaceAll("'", "''");
  sql(`INSERT INTO menus (slot_id, text, updated_at) VALUES (${Number(slotId)}, '${quoted}', now())
       ON CONFLICT (slot_id) DO UPDATE SET text = EXCLUDED.text, updated_at = now();`);
}

// A slot that is already over.
export function createPastSlot(seats: number[]): number {
  const date = `DATE '2001-01-01' + ${randomInt(3_650)}`;
  return insertSlot(date, `TIME '19:00'`, `TIME '21:00'`, seats);
}

// The hut-local date (YYYY-MM-DD) and start time (HH:MM) of a slot, as the API expects them.
export function slotStart(slotId: number): { date: string; time: string } {
  const [date = '', time = ''] = sql(
    `SELECT to_char(date, 'YYYY-MM-DD') || '|' || to_char(start_time, 'HH24:MI')
     FROM slots WHERE id = ${Number(slotId)};`,
  ).split('|');
  return { date, time };
}

export function bookingStatus(bookingId: number): string {
  return sql(`SELECT status FROM bookings WHERE id = ${Number(bookingId)};`);
}

// The party requirements stored for a booking, in the order the hiker entered them (MH-05).
export function partyRequirements(
  bookingId: number,
): { restrictions: string[]; allergies: boolean; description: string }[] {
  const json = sql(
    `SELECT COALESCE(json_agg(json_build_object('restrictions', restrictions,
       'allergies', allergies, 'description', description) ORDER BY id), '[]')
     FROM party_requirements WHERE booking_id = ${Number(bookingId)};`,
  );
  return JSON.parse(json) as { restrictions: string[]; allergies: boolean; description: string }[];
}

// How many stored party requirements have exactly this description, in any booking (MH-05).
export function countPartyRequirements(description: string): number {
  const quoted = description.replaceAll("'", "''");
  return Number(sql(`SELECT count(*) FROM party_requirements WHERE description = '${quoted}';`));
}

// Moves a booking to another status, as the staff would when confirming or rejecting it.
export function setBookingStatus(
  bookingId: number,
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED',
): void {
  sql(`UPDATE bookings SET status = '${status}' WHERE id = ${Number(bookingId)};`);
}

// Turns a registered user into an account without a hiker profile, like a staff account.
export function removeHikerProfile(email: string): void {
  const quoted = email.replaceAll("'", "''");
  sql(`DELETE FROM hikers WHERE user_id = (SELECT id FROM users WHERE email = '${quoted}');`);
}

export function deleteSlot(slotId: number): void {
  sql(`DELETE FROM booking_tables WHERE slot_id = ${slotId};
       DELETE FROM bookings WHERE slot_id = ${slotId};
       DELETE FROM slot_tables WHERE slot_id = ${slotId};
       DELETE FROM slots WHERE id = ${slotId};`);
}
const quote = (text: string): string => `'${text.replaceAll("'", "''")}'`;
const textArray = (items: string[]): string =>
  items.length === 0 ? `'{}'::text[]` : `ARRAY[${items.map(quote).join(', ')}]::text[]`;

// A predefined hike of the hut (MH-20), normally filled by the seed. The tests add their own,
// with a unique destination, so they do not depend on the seed.
export function createPredefinedHike(
  destination: string,
  route: string,
  passagePoints: string[],
): number {
  return Number(
    sql(`INSERT INTO predefined_hikes (destination, route, passage_points)
         VALUES (${quote(destination)}, ${quote(route)}, ${textArray(passagePoints)}) RETURNING id;`),
  );
}

export function deletePredefinedHike(id: number): void {
  sql(`DELETE FROM predefined_hikes WHERE id = ${Number(id)};`);
}

// A hike of the user written straight in the database (MH-20): the API registers only hikes
// that have not departed yet, so a past hike can only be made this way. Times are hut-local
// timestamps, "YYYY-MM-DD HH:MM".
export function insertHike(
  email: string,
  hike: { destination: string; route: string; departureAt: string; returnAt: string },
): number {
  return Number(
    sql(`INSERT INTO hikes (hiker_id, destination, route, departure_at, return_at)
         SELECT h.id, ${quote(hike.destination)}, ${quote(hike.route)},
                TIMESTAMP ${quote(hike.departureAt)}, TIMESTAMP ${quote(hike.returnAt)}
         FROM hikers h JOIN users u ON u.id = h.user_id WHERE u.email = ${quote(email)}
         RETURNING id;`),
  );
}

// MH-24: the alerts stored for a hike, in the order they were stored: the hours sent and the hours
// missed while the check was not running (skipped, never sent).
export function hikeAlerts(
  hikeId: number,
): { id: number; kind: 'OVERDUE' | 'RETURNED'; hoursOverdue: number | null; skipped: boolean }[] {
  const json = sql(
    `SELECT COALESCE(json_agg(json_build_object('id', id, 'kind', kind,
       'hoursOverdue', hours_overdue, 'skipped', skipped) ORDER BY id), '[]')
     FROM hike_alerts WHERE hike_id = ${Number(hikeId)};`,
  );
  return JSON.parse(json) as ReturnType<typeof hikeAlerts>;
}

// MH-25: moves a hike registered through the API to other hut-local times ("YYYY-MM-DD HH:MM"),
// e.g. into the past so it is overdue: the API registers only hikes that have not departed yet.
export function setHikeTimes(
  hikeId: number,
  times: { departureAt: string; returnAt: string },
): void {
  sql(`UPDATE hikes SET departure_at = TIMESTAMP ${quote(times.departureAt)},
         return_at = TIMESTAMP ${quote(times.returnAt)}
       WHERE id = ${Number(hikeId)};`);
}

// MH-25: the departure check-in of a hike, `minutes` ago (MH-21).
export function setHikeCheckIn(hikeId: number, minutes: number): void {
  sql(`UPDATE hikes SET checked_in_at = now() - ${Number(minutes)} * interval '1 minute'
       WHERE id = ${Number(hikeId)};`);
}

// Deletes a hike, as if it had never been registered (MH-21: a check-in on a hike that is gone).
export function deleteHike(id: number): void {
  sql(`DELETE FROM hikes WHERE id = ${Number(id)};`);
}

// Changes the role of a user in the database so they can act as staff.
export function setUserRole(email: string, role: 'EMPLOYEE' | 'WARDEN' | 'HIKER'): void {
  const quoted = email.replaceAll("'", "''");
  sql(`UPDATE users SET role = '${role}' WHERE email = '${quoted}';`);
}

// Removes a test user and all rows referencing them so E2E runs leave no test accounts behind.
export function deleteUserByEmail(email: string): void {
  const q = quote(email);
  sql(`DELETE FROM notifications
       WHERE user_id IN (SELECT id FROM users WHERE email = ${q})
          OR booking_id IN (
            SELECT b.id FROM bookings b
            JOIN hikers h ON h.id = b.hiker_id
            JOIN users u ON u.id = h.user_id
            WHERE u.email = ${q}
          );
       DELETE FROM booking_tables
       WHERE booking_id IN (
         SELECT b.id FROM bookings b
         JOIN hikers h ON h.id = b.hiker_id
         JOIN users u ON u.id = h.user_id
         WHERE u.email = ${q}
       );
       DELETE FROM bookings
       WHERE hiker_id IN (
         SELECT h.id FROM hikers h
         JOIN users u ON u.id = h.user_id
         WHERE u.email = ${q}
       );
       DELETE FROM users WHERE email = ${q};`);
}
