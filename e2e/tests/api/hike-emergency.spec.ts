import type { APIResponse } from '@playwright/test';
import { setHikeCheckIn } from '../../fixtures/db.js';
import {
  CANCELLED,
  COMPLETED,
  EMERGENCY_CONTACT,
  NOT_OVERDUE,
  NOTES,
  PASSAGE_POINTS,
  ROUTE,
  complete,
  emergency,
  expect,
  lateBy,
  registerHike,
  test,
} from '../../fixtures/hike-emergency.js';
import type { HikeEmergency } from '../../fixtures/hike-emergency.js';

// MH-25 — Access emergency details, over HTTP: the warden reads the route, the party and every way
// to reach the people of an overdue hike (still open 2 hours after its expected return, as in
// MH-24), to organise a rescue.

const MINUTE = 60_000;

async function refused(res: APIResponse, status: number, message: string): Promise<void> {
  expect(res.status()).toBe(status);
  expect((await res.json()).message).toBe(message);
}

async function dossier(res: APIResponse): Promise<HikeEmergency> {
  expect(res.status()).toBe(200);
  return (await res.json()) as HikeEmergency;
}

// "YYYY-MM-DD HH:MM" as the date and the time of the API.
const split = (moment: string): [string, string] => moment.split(' ') as [string, string];

test.describe('MH-25: Access emergency details', () => {
  test.describe('Who can read them (R1)', () => {
    test('needs a session (401)', async ({ request, hiker }) => {
      const { id } = await registerHike(hiker.client);
      lateBy(id, 130);
      await refused(await emergency(request, id), 401, 'Not authenticated');
    });

    test('only the warden: an employee and the hiker, even of their own hike, are refused (403)', async ({
      hiker,
      employeeRequest,
      wardenRequest,
    }) => {
      const { id } = await registerHike(hiker.client);
      lateBy(id, 130);
      const forbidden = 'Operation not allowed for your role';

      await refused(await emergency(employeeRequest, id), 403, forbidden);
      await refused(await emergency(hiker.client, id), 403, forbidden);
      expect((await emergency(wardenRequest, id)).status()).toBe(200);
    });

    test('an unknown hike (404) and an id that is not a number (400)', async ({
      wardenRequest,
    }) => {
      await refused(await emergency(wardenRequest, 2_000_000_000), 404, 'Hike not found');
      // Larger than any id the database can hold.
      await refused(await emergency(wardenRequest, 2_147_483_648), 404, 'Hike not found');
      expect((await emergency(wardenRequest, 'abc')).status()).toBe(400);
    });
  });

  test.describe('An overdue hike (R2, R4-R7)', () => {
    test('the route, the party and every way to reach them', async ({ hiker, wardenRequest }) => {
      const { id, destination } = await registerHike(hiker.client, {
        partySize: 4,
        partyMembers: [
          { firstName: 'Anna', lastName: 'Rossi', phone: '+39 347 1112233' },
          { firstName: 'Gina', lastName: 'Russo' },
        ],
      });
      const times = lateBy(id, 130);
      setHikeCheckIn(id, 370);
      const [departureDate, departureTime] = split(times.departureAt);
      const [returnDate, returnTime] = split(times.returnAt);

      const hike = await dossier(await emergency(wardenRequest, id));

      expect(hike).toEqual({
        id,
        destination,
        route: ROUTE,
        passagePoints: PASSAGE_POINTS,
        departureDate,
        departureTime,
        returnDate,
        returnTime,
        predefinedHikeId: null,
        checkedInAt: expect.any(String),
        completedAt: null,
        cancelled: false,
        // In the order the hiker gave them; one person of the four is not named.
        partySize: 4,
        partyMembers: [
          { firstName: 'Anna', lastName: 'Rossi', phone: '+39 347 1112233' },
          { firstName: 'Gina', lastName: 'Russo', phone: null },
        ],
        hiker: {
          id: expect.any(Number),
          fullName: hiker.user.fullName,
          email: hiker.user.email,
          phone: hiker.user.phone,
          emergencyContact: EMERGENCY_CONTACT,
          notes: NOTES,
        },
        expectedReturnAt: expect.any(String),
      });
      // R7: the expected return as a real instant, about 130 minutes ago (the hut time is written
      // to the minute).
      const late = (Date.now() - Date.parse(hike.expectedReturnAt)) / MINUTE;
      expect(late).toBeGreaterThanOrEqual(129);
      expect(late).toBeLessThan(135);
    });

    test('a hike without party, check-in, emergency contact or notes', async ({
      loggedInRequest,
      registeredUser,
      wardenRequest,
    }) => {
      const { id } = await registerHike(loggedInRequest);
      lateBy(id, 130);

      expect(await dossier(await emergency(wardenRequest, id))).toMatchObject({
        checkedInAt: null,
        partySize: null,
        partyMembers: [],
        hiker: {
          fullName: registeredUser.fullName,
          emergencyContact: null,
          notes: null,
        },
      });
    });

    test('has no upper limit: three days late is still an emergency', async ({
      hiker,
      wardenRequest,
    }) => {
      const { id } = await registerHike(hiker.client, { partySize: 2 });
      lateBy(id, 3 * 24 * 60);
      expect(await dossier(await emergency(wardenRequest, id))).toMatchObject({
        id,
        partySize: 2,
        partyMembers: [],
      });
    });

    test('not before 2 hours after the expected return (422)', async ({ hiker, wardenRequest }) => {
      // Late, but not overdue yet.
      const late = await registerHike(hiker.client);
      lateBy(late.id, 110);
      await refused(await emergency(wardenRequest, late.id), 422, NOT_OVERDUE);

      // Not departed yet.
      const planned = await registerHike(hiker.client);
      await refused(await emergency(wardenRequest, planned.id), 422, NOT_OVERDUE);
    });
  });

  test.describe('Not an emergency any more (R3)', () => {
    test('once the hiker marks the hike as completed (409)', async ({ hiker, wardenRequest }) => {
      const { id } = await registerHike(hiker.client);
      lateBy(id, 130);
      expect((await emergency(wardenRequest, id)).status()).toBe(200);

      expect((await complete(hiker.client, id)).status()).toBe(200);

      await refused(await emergency(wardenRequest, id), 409, COMPLETED);
    });

    test('a cancelled hike, even long after its return (409)', async ({ hiker, wardenRequest }) => {
      // Completed before the departure: cancelled (MH-22).
      const { id } = await registerHike(hiker.client);
      expect((await complete(hiker.client, id)).status()).toBe(200);
      lateBy(id, 130);

      await refused(await emergency(wardenRequest, id), 409, CANCELLED);
    });
  });

  test.describe('The other staff pages', () => {
    test('the staff list of hikes does not send the notes of the profile', async ({
      hiker,
      employeeRequest,
    }) => {
      const { id } = await registerHike(hiker.client);
      lateBy(id, 130);

      const res = await employeeRequest.get('/api/staff/hikes');
      expect(res.status()).toBe(200);
      const hike = ((await res.json()) as { id: number; hiker: object }[]).find((h) => h.id === id);
      expect(hike?.hiker).toBeDefined();
      expect(hike?.hiker).not.toHaveProperty('notes');
    });
  });
});
