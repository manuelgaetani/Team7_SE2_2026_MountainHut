import { randomUUID } from 'node:crypto';
import type { APIRequestContext, APIResponse, PlaywrightWorkerArgs } from '@playwright/test';
import { expect, test } from '../../fixtures/auth.js';
import {
  bookingStatus,
  createSlot,
  deleteSlot,
  partyRequirements,
  setBookingStatus,
  startSlot,
} from '../../fixtures/db.js';
import { waitForEmails } from '../../fixtures/mailpit.js';

// MH-13 — Change a reservation: the staff rearrange a party across the tables of its slot, add or
// remove people and change the dietary requirements, to manage last minute issues
// (GET and PATCH /api/staff/bookings/:id).

interface Reservation {
  id: number;
  slotId: number;
  date: string;
  startTime: string;
  endTime: string;
  partySize: number;
  status: 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'REJECTED';
  requirements: { restrictions: string[]; allergies: boolean; description: string }[];
  tables: { tableNumber: number; assignedSeats: number }[];
  hiker: { id: number; fullName: string; email: string | null; phone: string | null };
}

interface Hiker {
  client: APIRequestContext;
  email: string;
}

let slotIds: number[] = [];
let clients: APIRequestContext[] = [];

test.afterEach(async () => {
  slotIds.forEach(deleteSlot);
  slotIds = [];
  await Promise.all(clients.map((c) => c.dispose()));
  clients = [];
});

// A slot far in the future with tables of these seats (numbered 1, 2, ... in this order).
function slot(seats: number[]): number {
  const id = createSlot(seats);
  slotIds.push(id);
  return id;
}

// A new hiker with a session of its own: a hiker books a slot once.
async function hiker(
  playwright: PlaywrightWorkerArgs['playwright'],
  baseURL: string | undefined,
  fullName: string,
): Promise<Hiker> {
  const email = `e2e-${randomUUID()}@example.test`;
  const password = randomUUID();
  const client = await playwright.request.newContext({ baseURL });
  clients.push(client);
  const user = { email, password, fullName, phone: '+39 333 1234567' };
  expect((await client.post('/api/auth/register', { data: user })).status()).toBe(201);
  expect((await client.post('/api/auth/login', { data: { email, password } })).status()).toBe(200);
  return { client, email };
}

// A booking is confirmed automatically once its email is sent: wait for it, so the status and the
// emails are always the same when the test goes on.
async function book(who: Hiker, slotId: number, partySize: number): Promise<number> {
  const res = await who.client.post('/api/bookings', { data: { slotId, partySize } });
  expect(res.status()).toBe(201);
  const id = ((await res.json()) as { id: number }).id;
  await expect.poll(() => bookingStatus(id)).toBe('CONFIRMED');
  return id;
}

const change = (
  client: APIRequestContext,
  id: number | string,
  data: object,
): Promise<APIResponse> => client.patch(`/api/staff/bookings/${id}`, { data });

async function reservation(client: APIRequestContext, id: number): Promise<Reservation> {
  const res = await client.get(`/api/staff/bookings/${id}`);
  expect(res.status()).toBe(200);
  return (await res.json()) as Reservation;
}

async function changed(client: APIRequestContext, id: number, data: object): Promise<Reservation> {
  const res = await change(client, id, data);
  expect(res.status()).toBe(200);
  return (await res.json()) as Reservation;
}

async function refused(res: APIResponse, status: number, message: string): Promise<void> {
  expect(res.status()).toBe(status);
  expect((await res.json()).message).toBe(message);
}

test.describe('MH-13: Change a reservation', () => {
  test.describe('Who can read and change it', () => {
    test('needs a session (401)', async ({ request, playwright, baseURL }) => {
      const id = await book(await hiker(playwright, baseURL, 'Mario Rossi'), slot([4]), 2);
      await refused(await request.get(`/api/staff/bookings/${id}`), 401, 'Not authenticated');
      await refused(await change(request, id, { partySize: 3 }), 401, 'Not authenticated');
    });

    test('is for the staff: a hiker cannot, even on their own booking (403)', async ({
      playwright,
      baseURL,
    }) => {
      const who = await hiker(playwright, baseURL, 'Mario Rossi');
      const id = await book(who, slot([4]), 2);
      const forbidden = 'Operation not allowed for your role';
      await refused(await who.client.get(`/api/staff/bookings/${id}`), 403, forbidden);
      await refused(await change(who.client, id, { partySize: 3 }), 403, forbidden);
    });

    test('employee and warden read the reservation with its hiker, tables and requirements', async ({
      playwright,
      baseURL,
      employeeRequest,
      wardenRequest,
    }) => {
      const who = await hiker(playwright, baseURL, 'Mario Rossi');
      const slotId = slot([2, 4]);
      const id = await book(who, slotId, 3);

      for (const client of [employeeRequest, wardenRequest]) {
        expect(await reservation(client, id)).toEqual({
          id,
          slotId,
          date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
          startTime: '19:00',
          endTime: '21:00',
          partySize: 3,
          status: 'CONFIRMED',
          requirements: [],
          tables: [{ tableNumber: 2, assignedSeats: 3 }],
          hiker: {
            id: expect.any(Number),
            fullName: 'Mario Rossi',
            email: who.email,
            phone: '+39 333 1234567',
          },
        });
      }
    });

    test('an unknown booking (404) and an id that is not a number (400)', async ({
      employeeRequest,
    }) => {
      await refused(
        await employeeRequest.get('/api/staff/bookings/2000000000'),
        404,
        'Booking not found',
      );
      await refused(
        await change(employeeRequest, 2_000_000_000, { partySize: 2 }),
        404,
        'Booking not found',
      );
      expect((await employeeRequest.get('/api/staff/bookings/abc')).status()).toBe(400);
      expect((await change(employeeRequest, 'abc', { partySize: 2 })).status()).toBe(400);
    });
  });

  test.describe('Rearranging people across tables', () => {
    test('moves a party to make room, as in the story', async ({
      playwright,
      baseURL,
      employeeRequest,
    }) => {
      // Tables of 4 and 6: Bruno (4) at table 1, Anna (2) at table 2.
      const slotId = slot([4, 6]);
      const bruno = await book(await hiker(playwright, baseURL, 'Bruno Verdi'), slotId, 4);
      const anna = await book(await hiker(playwright, baseURL, 'Anna Bianchi'), slotId, 2);
      expect((await reservation(employeeRequest, bruno)).tables).toEqual([
        { tableNumber: 1, assignedSeats: 4 },
      ]);

      const moved = await changed(employeeRequest, bruno, {
        tables: [{ tableNumber: 2, assignedSeats: 4 }],
      });

      expect(moved.tables).toEqual([{ tableNumber: 2, assignedSeats: 4 }]);
      // Table 1 is free now, table 2 is full.
      const floor = (await (await employeeRequest.get(`/api/slots/${slotId}/floor`)).json()) as {
        tables: { tableNumber: number; occupiedSeats: number }[];
      };
      expect(floor.tables.map((t) => t.occupiedSeats)).toEqual([0, 6]);
      expect((await reservation(employeeRequest, anna)).tables).toEqual([
        { tableNumber: 2, assignedSeats: 2 },
      ]);
    });

    test('splits a party over two tables, and brings it back to one', async ({
      playwright,
      baseURL,
      employeeRequest,
    }) => {
      const slotId = slot([4, 4]);
      const id = await book(await hiker(playwright, baseURL, 'Mario Rossi'), slotId, 4);

      const split = await changed(employeeRequest, id, {
        tables: [
          { tableNumber: 1, assignedSeats: 2 },
          { tableNumber: 2, assignedSeats: 2 },
        ],
      });
      expect(split.tables).toEqual([
        { tableNumber: 1, assignedSeats: 2 },
        { tableNumber: 2, assignedSeats: 2 },
      ]);

      // Its own seats count as free: the party regroups on one of its tables.
      const back = await changed(employeeRequest, id, {
        tables: [{ tableNumber: 2, assignedSeats: 4 }],
      });
      expect(back.tables).toEqual([{ tableNumber: 2, assignedSeats: 4 }]);
    });

    test('refuses a table without enough free seats, and changes nothing (409)', async ({
      playwright,
      baseURL,
      employeeRequest,
    }) => {
      const slotId = slot([4, 6]);
      await book(await hiker(playwright, baseURL, 'Bruno Verdi'), slotId, 4);
      const anna = await book(await hiker(playwright, baseURL, 'Anna Bianchi'), slotId, 2);

      await refused(
        await change(employeeRequest, anna, { tables: [{ tableNumber: 1, assignedSeats: 2 }] }),
        409,
        'Not enough free seats at table 1',
      );
      expect((await reservation(employeeRequest, anna)).tables).toEqual([
        { tableNumber: 2, assignedSeats: 2 },
      ]);
    });

    test('refuses seats that do not add up to the party (422)', async ({
      playwright,
      baseURL,
      employeeRequest,
    }) => {
      const id = await book(await hiker(playwright, baseURL, 'Mario Rossi'), slot([4, 4]), 3);
      await refused(
        await change(employeeRequest, id, { tables: [{ tableNumber: 2, assignedSeats: 2 }] }),
        422,
        'The assigned seats must add up to the party size',
      );
    });

    test('refuses a table that is not in the slot (422)', async ({
      playwright,
      baseURL,
      employeeRequest,
    }) => {
      const id = await book(await hiker(playwright, baseURL, 'Mario Rossi'), slot([4]), 2);
      await refused(
        await change(employeeRequest, id, { tables: [{ tableNumber: 9, assignedSeats: 2 }] }),
        422,
        'Table 9 is not in the slot',
      );
    });

    test('of two moves for the last seats of a table at the same time, one is refused', async ({
      playwright,
      baseURL,
      employeeRequest,
      wardenRequest,
    }) => {
      // Table 1 has 3 seats; two parties of 2 at tables 2 and 3 both ask for it.
      const slotId = slot([3, 2, 2]);
      const a = await book(await hiker(playwright, baseURL, 'Mario Rossi'), slotId, 2);
      const b = await book(await hiker(playwright, baseURL, 'Anna Bianchi'), slotId, 2);
      const toTable1 = { tables: [{ tableNumber: 1, assignedSeats: 2 }] };

      const answers = await Promise.all([
        change(employeeRequest, a, toTable1),
        change(wardenRequest, b, toTable1),
      ]);

      expect(answers.map((r) => r.status()).sort()).toEqual([200, 409]);
      const floor = (await (await employeeRequest.get(`/api/slots/${slotId}/floor`)).json()) as {
        tables: { occupiedSeats: number }[];
      };
      expect(floor.tables[0]?.occupiedSeats).toBe(2);
    });
  });

  test.describe('Adding and removing people', () => {
    test('a party that still fits stays at its table', async ({
      playwright,
      baseURL,
      employeeRequest,
    }) => {
      const id = await book(await hiker(playwright, baseURL, 'Mario Rossi'), slot([4, 6]), 3);
      expect(await changed(employeeRequest, id, { partySize: 4 })).toMatchObject({
        partySize: 4,
        tables: [{ tableNumber: 1, assignedSeats: 4 }],
      });
      expect(await changed(employeeRequest, id, { partySize: 1 })).toMatchObject({
        partySize: 1,
        tables: [{ tableNumber: 1, assignedSeats: 1 }],
      });
    });

    test('a party that no longer fits is seated again in the slot', async ({
      playwright,
      baseURL,
      employeeRequest,
    }) => {
      const id = await book(await hiker(playwright, baseURL, 'Mario Rossi'), slot([4, 6]), 3);
      expect(await changed(employeeRequest, id, { partySize: 6 })).toMatchObject({
        partySize: 6,
        tables: [{ tableNumber: 2, assignedSeats: 6 }],
      });
    });

    test('people and tables together', async ({ playwright, baseURL, employeeRequest }) => {
      const id = await book(await hiker(playwright, baseURL, 'Mario Rossi'), slot([4, 6]), 3);
      expect(
        await changed(employeeRequest, id, {
          partySize: 5,
          tables: [
            { tableNumber: 1, assignedSeats: 1 },
            { tableNumber: 2, assignedSeats: 4 },
          ],
        }),
      ).toMatchObject({
        partySize: 5,
        tables: [
          { tableNumber: 1, assignedSeats: 1 },
          { tableNumber: 2, assignedSeats: 4 },
        ],
      });
    });

    test('refuses more people than the slot has seats, and changes nothing (409)', async ({
      playwright,
      baseURL,
      employeeRequest,
    }) => {
      const id = await book(await hiker(playwright, baseURL, 'Mario Rossi'), slot([4, 6]), 3);
      await refused(
        await change(employeeRequest, id, { partySize: 11 }),
        409,
        'Insufficient seats available for the updated booking',
      );
      expect((await reservation(employeeRequest, id)).partySize).toBe(3);
    });
  });

  test.describe('Dietary requirements', () => {
    test('replaces the requirements and keeps the tables', async ({
      playwright,
      baseURL,
      employeeRequest,
    }) => {
      const id = await book(await hiker(playwright, baseURL, 'Mario Rossi'), slot([4, 6]), 3);
      const vegan = { restrictions: ['VEGAN'], allergies: false, description: '' };
      const nutAllergy = { restrictions: [], allergies: true, description: 'Nuts' };

      const after = await changed(employeeRequest, id, { requirements: [vegan, nutAllergy] });

      expect(after.requirements).toEqual([vegan, nutAllergy]);
      expect(after.tables).toEqual([{ tableNumber: 1, assignedSeats: 3 }]);
      expect(partyRequirements(id)).toEqual([vegan, nutAllergy]);
    });

    test('an empty list removes them all', async ({ playwright, baseURL, employeeRequest }) => {
      const id = await book(await hiker(playwright, baseURL, 'Mario Rossi'), slot([4]), 2);
      await changed(employeeRequest, id, {
        requirements: [{ restrictions: ['GLUTEN_FREE'], allergies: false, description: '' }],
      });
      expect((await changed(employeeRequest, id, { requirements: [] })).requirements).toEqual([]);
      expect(partyRequirements(id)).toEqual([]);
    });
  });

  test.describe('What cannot be changed', () => {
    test('an empty change, or seats that do not add up to the new party (400)', async ({
      playwright,
      baseURL,
      employeeRequest,
    }) => {
      const id = await book(await hiker(playwright, baseURL, 'Mario Rossi'), slot([4]), 2);
      expect((await change(employeeRequest, id, {})).status()).toBe(400);
      expect(
        (
          await change(employeeRequest, id, {
            partySize: 3,
            tables: [{ tableNumber: 1, assignedSeats: 2 }],
          })
        ).status(),
      ).toBe(400);
    });

    test('the slot of the reservation stays the same', async ({
      playwright,
      baseURL,
      employeeRequest,
    }) => {
      const slotId = slot([4]);
      const other = slot([4]);
      const id = await book(await hiker(playwright, baseURL, 'Mario Rossi'), slotId, 2);
      const after = await changed(employeeRequest, id, { slotId: other, partySize: 3 });
      expect(after.slotId).toBe(slotId);
    });

    test('a cancelled or rejected reservation (409)', async ({
      playwright,
      baseURL,
      employeeRequest,
    }) => {
      const cancelledBy = await hiker(playwright, baseURL, 'Mario Rossi');
      const cancelled = await book(cancelledBy, slot([4]), 2);
      expect((await cancelledBy.client.post(`/api/bookings/${cancelled}/cancel`)).status()).toBe(
        200,
      );
      await refused(
        await change(employeeRequest, cancelled, { partySize: 3 }),
        409,
        'A cancelled booking cannot be changed',
      );

      const rejected = await book(await hiker(playwright, baseURL, 'Anna Bianchi'), slot([4]), 2);
      setBookingStatus(rejected, 'REJECTED');
      await refused(
        await change(employeeRequest, rejected, { partySize: 3 }),
        409,
        'A rejected booking cannot be changed',
      );
    });

    test('a reservation of a slot that has started (422)', async ({
      playwright,
      baseURL,
      employeeRequest,
    }) => {
      const slotId = slot([4]);
      const id = await book(await hiker(playwright, baseURL, 'Mario Rossi'), slotId, 2);
      startSlot(slotId);
      await refused(
        await change(employeeRequest, id, { partySize: 3 }),
        422,
        'The slot has already started',
      );
    });

    test('a pending reservation stays pending', async ({
      playwright,
      baseURL,
      employeeRequest,
    }) => {
      const id = await book(await hiker(playwright, baseURL, 'Mario Rossi'), slot([4]), 2);
      setBookingStatus(id, 'PENDING');
      expect((await changed(employeeRequest, id, { partySize: 3 })).status).toBe('PENDING');
    });
  });

  test.describe('The hiker is told', () => {
    test('the hiker gets the change by email, with the new tables', async ({
      playwright,
      baseURL,
      employeeRequest,
      request,
    }) => {
      const who = await hiker(playwright, baseURL, 'Mario Rossi');
      const id = await book(who, slot([4, 6]), 3);
      // The confirmation of the booking first.
      await waitForEmails(request, who.email, 1);

      await changed(employeeRequest, id, { tables: [{ tableNumber: 2, assignedSeats: 3 }] });

      const emails = await waitForEmails(request, who.email, 2);
      const changeEmail = emails.find((m) => m.Text.includes('Table: 2'));
      expect(changeEmail).toBeDefined();
      expect(changeEmail?.Text).toContain('3');
    });
  });
});
