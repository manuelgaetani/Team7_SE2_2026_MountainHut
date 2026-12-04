import { randomUUID } from 'node:crypto';
import type { APIRequestContext, PlaywrightWorkerArgs } from '@playwright/test';
import { expect, test } from '../../fixtures/auth.js';
import { bookingStatus, createSlot, deleteSlot, setBookingStatus } from '../../fixtures/db.js';

// MH-12 — Monitor occupancy: the staff see the booked and the remaining capacity of every time
// slot, table by table, with the groups that booked it (GET /api/slots/:id/floor).

interface FloorPlan {
  slot: { id: number; date: string; startTime: string; endTime: string };
  tables: {
    tableNumber: number;
    capacity: number;
    occupiedSeats: number;
    freeSeats: number;
    groups: { label: string; seats: number }[];
  }[];
  groups: {
    label: string;
    bookingId: number;
    fullName: string;
    partySize: number;
    status: 'PENDING' | 'CONFIRMED';
    tables: { tableNumber: number; seats: number }[];
  }[];
  totals: {
    capacity: number;
    occupiedSeats: number;
    freeSeats: number;
    confirmedGroups: number;
    splitGroups: number;
  };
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

// A new hiker with a session of its own, so each party is a booking of another hiker.
async function hiker(
  playwright: PlaywrightWorkerArgs['playwright'],
  baseURL: string | undefined,
  fullName: string,
): Promise<APIRequestContext> {
  const user = {
    email: `e2e-${randomUUID()}@example.test`,
    password: randomUUID(),
    fullName,
    phone: '+39 333 1234567',
  };
  const client = await playwright.request.newContext({ baseURL });
  clients.push(client);
  expect((await client.post('/api/auth/register', { data: user })).status()).toBe(201);
  const login = await client.post('/api/auth/login', {
    data: { email: user.email, password: user.password },
  });
  expect(login.status()).toBe(200);
  return client;
}

// A booking is confirmed automatically once its e-mail is sent: wait for it, so a status the test
// sets afterwards is not overwritten, and the statuses read are always the same.
async function book(client: APIRequestContext, slotId: number, partySize: number): Promise<number> {
  const res = await client.post('/api/bookings', { data: { slotId, partySize } });
  expect(res.status()).toBe(201);
  const id = ((await res.json()) as { id: number }).id;
  await expect.poll(() => bookingStatus(id)).toBe('CONFIRMED');
  return id;
}

async function floor(client: APIRequestContext, slotId: number): Promise<FloorPlan> {
  const res = await client.get(`/api/slots/${slotId}/floor`);
  expect(res.status()).toBe(200);
  return (await res.json()) as FloorPlan;
}

const occupied = (plan: FloorPlan) => plan.tables.map((t) => t.occupiedSeats);

test.describe('MH-12: Monitor occupancy', () => {
  test.describe('Who can see it', () => {
    test('needs a session (401)', async ({ request }) => {
      const res = await request.get(`/api/slots/${slot([4])}/floor`);
      expect(res.status()).toBe(401);
      expect((await res.json()).message).toBe('Not authenticated');
    });

    test('is for the staff, not for hikers (403)', async ({ loggedInRequest }) => {
      const res = await loggedInRequest.get(`/api/slots/${slot([4])}/floor`);
      expect(res.status()).toBe(403);
      expect((await res.json()).message).toBe('Operation not allowed for your role');
    });

    test('employee and warden see it (200)', async ({ employeeRequest, wardenRequest }) => {
      const id = slot([4]);
      for (const client of [employeeRequest, wardenRequest]) {
        expect((await floor(client, id)).slot.id).toBe(id);
      }
    });

    test('an unknown slot (404) and an id that is not a number (400)', async ({
      employeeRequest,
    }) => {
      const unknown = await employeeRequest.get('/api/slots/2000000000/floor');
      expect(unknown.status()).toBe(404);
      expect((await unknown.json()).message).toBe('Slot not found');
      expect((await employeeRequest.get('/api/slots/abc/floor')).status()).toBe(400);
    });
  });

  test.describe('Booked and remaining capacity', () => {
    test('a slot nobody booked: every seat free, no group', async ({ employeeRequest }) => {
      const id = slot([2, 4, 6]);
      const plan = await floor(employeeRequest, id);

      expect(plan.tables).toEqual([
        { tableNumber: 1, capacity: 2, occupiedSeats: 0, freeSeats: 2, groups: [] },
        { tableNumber: 2, capacity: 4, occupiedSeats: 0, freeSeats: 4, groups: [] },
        { tableNumber: 3, capacity: 6, occupiedSeats: 0, freeSeats: 6, groups: [] },
      ]);
      expect(plan.groups).toEqual([]);
      expect(plan.totals).toEqual({
        capacity: 12,
        occupiedSeats: 0,
        freeSeats: 12,
        confirmedGroups: 0,
        splitGroups: 0,
      });
    });

    test('counts the seats of each booking, table by table, with its group', async ({
      playwright,
      baseURL,
      employeeRequest,
    }) => {
      const id = slot([2, 4, 6]);
      const rossi = await book(await hiker(playwright, baseURL, 'Mario Rossi'), id, 4);
      const bianchi = await book(await hiker(playwright, baseURL, 'Anna Bianchi'), id, 3);

      const plan = await floor(employeeRequest, id);

      // Rossi fills the 4-seat table; Bianchi takes 3 of the 6-seat table.
      expect(plan.tables).toEqual([
        { tableNumber: 1, capacity: 2, occupiedSeats: 0, freeSeats: 2, groups: [] },
        {
          tableNumber: 2,
          capacity: 4,
          occupiedSeats: 4,
          freeSeats: 0,
          groups: [{ label: 'A', seats: 4 }],
        },
        {
          tableNumber: 3,
          capacity: 6,
          occupiedSeats: 3,
          freeSeats: 3,
          groups: [{ label: 'B', seats: 3 }],
        },
      ]);
      expect(plan.groups).toEqual([
        expect.objectContaining({
          label: 'A',
          bookingId: rossi,
          fullName: 'Mario Rossi',
          partySize: 4,
          status: 'CONFIRMED',
          tables: [{ tableNumber: 2, seats: 4 }],
        }),
        expect.objectContaining({
          label: 'B',
          bookingId: bianchi,
          fullName: 'Anna Bianchi',
          partySize: 3,
          status: 'CONFIRMED',
          tables: [{ tableNumber: 3, seats: 3 }],
        }),
      ]);
      expect(plan.totals).toEqual({
        capacity: 12,
        occupiedSeats: 7,
        freeSeats: 5,
        confirmedGroups: 2,
        splitGroups: 0,
      });
    });

    test('agrees with the free seats the hikers see', async ({
      playwright,
      baseURL,
      employeeRequest,
      loggedInRequest,
    }) => {
      const id = slot([2, 4, 6]);
      await book(await hiker(playwright, baseURL, 'Mario Rossi'), id, 5);

      const plan = await floor(employeeRequest, id);
      const listed = (
        (await (await loggedInRequest.get('/api/slots')).json()) as {
          id: number;
          freeSeats: number;
        }[]
      ).find((s) => s.id === id);
      expect(listed?.freeSeats).toBe(plan.totals.freeSeats);
      expect(plan.totals.occupiedSeats).toBe(5);
    });

    test('a party split over two tables is one group on both', async ({
      playwright,
      baseURL,
      employeeRequest,
    }) => {
      const id = slot([4, 4]);
      await book(await hiker(playwright, baseURL, 'Mario Rossi'), id, 6);

      const plan = await floor(employeeRequest, id);

      expect(plan.groups).toHaveLength(1);
      const [group] = plan.groups;
      expect(group?.tables).toHaveLength(2);
      expect(group?.tables.reduce((n, t) => n + t.seats, 0)).toBe(6);
      expect(plan.tables.every((t) => t.groups.every((g) => g.label === 'A'))).toBe(true);
      expect(plan.totals).toMatchObject({ occupiedSeats: 6, freeSeats: 2, splitGroups: 1 });
    });

    test('a full slot has no remaining seat', async ({ playwright, baseURL, employeeRequest }) => {
      const id = slot([2, 4]);
      await book(await hiker(playwright, baseURL, 'Mario Rossi'), id, 6);
      const plan = await floor(employeeRequest, id);
      expect(plan.totals).toMatchObject({ capacity: 6, occupiedSeats: 6, freeSeats: 0 });
      expect(plan.tables.map((t) => t.freeSeats)).toEqual([0, 0]);
    });
  });

  test.describe('Which bookings hold seats', () => {
    test('a pending booking holds its seats but is not counted as confirmed', async ({
      playwright,
      baseURL,
      employeeRequest,
    }) => {
      const id = slot([4, 6]);
      await book(await hiker(playwright, baseURL, 'Mario Rossi'), id, 4);
      const pending = await book(await hiker(playwright, baseURL, 'Anna Bianchi'), id, 2);
      setBookingStatus(pending, 'PENDING');

      const plan = await floor(employeeRequest, id);
      expect(plan.groups.map((g) => g.status)).toEqual(['CONFIRMED', 'PENDING']);
      expect(plan.totals).toMatchObject({ occupiedSeats: 6, confirmedGroups: 1 });
    });

    test('a cancelled booking frees its seats and leaves the plan', async ({
      playwright,
      baseURL,
      employeeRequest,
    }) => {
      const id = slot([2, 4, 6]);
      await book(await hiker(playwright, baseURL, 'Mario Rossi'), id, 4);
      const bianchiClient = await hiker(playwright, baseURL, 'Anna Bianchi');
      const bianchi = await book(bianchiClient, id, 3);
      expect(occupied(await floor(employeeRequest, id))).toEqual([0, 4, 3]);

      expect((await bianchiClient.post(`/api/bookings/${bianchi}/cancel`)).status()).toBe(200);

      const plan = await floor(employeeRequest, id);
      expect(occupied(plan)).toEqual([0, 4, 0]);
      expect(plan.groups.map((g) => g.fullName)).toEqual(['Mario Rossi']);
      expect(plan.totals).toMatchObject({ occupiedSeats: 4, freeSeats: 8 });
    });

    test('a rejected booking holds no seat', async ({ playwright, baseURL, employeeRequest }) => {
      const id = slot([4]);
      const rejected = await book(await hiker(playwright, baseURL, 'Mario Rossi'), id, 3);
      setBookingStatus(rejected, 'REJECTED');

      const plan = await floor(employeeRequest, id);
      expect(plan.groups).toEqual([]);
      expect(plan.totals).toMatchObject({ occupiedSeats: 0, freeSeats: 4 });
    });
  });
});
