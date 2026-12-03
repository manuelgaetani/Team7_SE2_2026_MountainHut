import { randomInt, randomUUID } from 'node:crypto';
import type { APIRequestContext, APIResponse } from '@playwright/test';
import { expect, test } from '../../fixtures/auth.js';
import type { TestUser } from '../../fixtures/auth.js';
import { insertHike, removeHikerProfile } from '../../fixtures/db.js';
import { over, planned, started } from '../../fixtures/hikes.js';

// MH-22 — Confirm safe arrival: the hiker marks their hike as safely completed, so the hut knows no
// follow-up is needed; before the departure the same action cancels the hike (clarification).
// Hikes already under way or over are written in the database: the API registers only hikes that
// have not departed yet.

interface Hike {
  id: number;
  destination: string;
  completedAt: string | null;
  cancelled: boolean;
}

// The hut-local date (YYYY-MM-DD) `days` days from now.
const hutDate = (days: number): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(
    new Date(Date.now() + days * 86_400_000),
  );

// A hike written in the database for the user.
const hikeOf = (email: string, times: { departureAt: string; returnAt: string }): number =>
  insertHike(email, {
    destination: `Monte Vettore ${randomUUID()}`,
    route: 'From Forca di Presta',
    ...times,
  });

// A future hike registered through the API: a day of its own, 08:00-17:00.
async function registerFuture(client: APIRequestContext): Promise<Hike & { body: object }> {
  const day = hutDate(30 + randomInt(3_000));
  const body = {
    destination: `Monte Sibilla ${randomUUID()}`,
    route: 'From Montemonaco',
    departureDate: day,
    departureTime: '08:00',
    returnDate: day,
    returnTime: '17:00',
  };
  const res = await client.post('/api/hikes', { data: body });
  expect(res.status()).toBe(201);
  return { ...((await res.json()) as Hike), body };
}

const complete = (client: APIRequestContext, id: number | string): Promise<APIResponse> =>
  client.post(`/api/hikes/${id}/complete`);

async function myHike(client: APIRequestContext, id: number): Promise<Hike | undefined> {
  const res = await client.get('/api/hikes/mine');
  expect(res.status()).toBe(200);
  return ((await res.json()) as Hike[]).find((h) => h.id === id);
}

// A second hiker with a session of its own.
async function otherHiker(
  newContext: () => Promise<APIRequestContext>,
  template: TestUser,
): Promise<{ client: APIRequestContext; user: TestUser }> {
  const user = { ...template, email: `e2e-${randomUUID()}@example.test` };
  const client = await newContext();
  expect((await client.post('/api/auth/register', { data: user })).status()).toBe(201);
  const login = await client.post('/api/auth/login', {
    data: { email: user.email, password: user.password },
  });
  expect(login.status()).toBe(200);
  return { client, user };
}

const isRecent = (iso: string | null, from: number): boolean => {
  const at = Date.parse(iso ?? '');
  return at >= from - 5_000 && at <= Date.now() + 5_000;
};

test.describe('MH-22: Confirm safe arrival', () => {
  test.describe('Who can complete a hike', () => {
    test('needs a session (401)', async ({ request, registeredUser }) => {
      const res = await complete(request, hikeOf(registeredUser.email, started()));
      expect(res.status()).toBe(401);
      expect((await res.json()).message).toBe('Not authenticated');
    });

    test('the staff cannot complete a hike (403)', async ({
      registeredUser,
      employeeRequest,
      wardenRequest,
      loggedInRequest,
    }) => {
      const id = hikeOf(registeredUser.email, started());
      for (const client of [employeeRequest, wardenRequest]) {
        const res = await complete(client, id);
        expect(res.status()).toBe(403);
        expect((await res.json()).message).toBe('Operation not allowed for your role');
      }
      expect((await myHike(loggedInRequest, id))?.completedAt).toBeNull();
    });

    test('a hiker account without a hiker profile cannot (403)', async ({
      loggedInRequest,
      registeredUser,
    }) => {
      const id = hikeOf(registeredUser.email, started());
      removeHikerProfile(registeredUser.email);
      const res = await complete(loggedInRequest, id);
      expect(res.status()).toBe(403);
      expect((await res.json()).message).toBe('A hiker profile is required to complete a hike');
    });

    test('the hike of another hiker is not found (404), and stays open', async ({
      playwright,
      baseURL,
      registeredUser,
      loggedInRequest,
    }) => {
      const { client, user } = await otherHiker(
        () => playwright.request.newContext({ baseURL }),
        registeredUser,
      );
      const id = hikeOf(user.email, started());

      const res = await complete(loggedInRequest, id);
      expect(res.status()).toBe(404);
      expect((await res.json()).message).toBe('Hike not found');
      expect((await myHike(client, id))?.completedAt).toBeNull();
      await client.dispose();
    });

    test('an unknown hike (404) and an id that is not a number (400)', async ({
      loggedInRequest,
    }) => {
      const unknown = await complete(loggedInRequest, 2_000_000_000);
      expect(unknown.status()).toBe(404);
      expect((await unknown.json()).message).toBe('Hike not found');
      expect((await complete(loggedInRequest, 'abc')).status()).toBe(400);
    });
  });

  test.describe('Completed or cancelled, from the hut time', () => {
    test('a hike under way is safely completed', async ({ loggedInRequest, registeredUser }) => {
      const id = hikeOf(registeredUser.email, started());
      const before = Date.now();

      const res = await complete(loggedInRequest, id);

      expect(res.status()).toBe(200);
      const hike = (await res.json()) as Hike;
      expect(hike.id).toBe(id);
      expect(hike.cancelled).toBe(false);
      expect(isRecent(hike.completedAt, before)).toBe(true);
      expect(await myHike(loggedInRequest, id)).toMatchObject({
        completedAt: hike.completedAt,
        cancelled: false,
      });
    });

    test('a hike past its expected return is still safely completed (late)', async ({
      loggedInRequest,
      registeredUser,
    }) => {
      const res = await complete(loggedInRequest, hikeOf(registeredUser.email, over()));
      expect(res.status()).toBe(200);
      expect(((await res.json()) as Hike).cancelled).toBe(false);
    });

    test('a hike not started yet is cancelled', async ({ loggedInRequest }) => {
      const { id } = await registerFuture(loggedInRequest);
      const before = Date.now();

      const res = await complete(loggedInRequest, id);

      expect(res.status()).toBe(200);
      const hike = (await res.json()) as Hike;
      expect(hike.cancelled).toBe(true);
      expect(isRecent(hike.completedAt, before)).toBe(true);
    });

    test('a hike that leaves tomorrow is cancelled too', async ({
      loggedInRequest,
      registeredUser,
    }) => {
      const res = await complete(loggedInRequest, hikeOf(registeredUser.email, planned()));
      expect(res.status()).toBe(200);
      expect(((await res.json()) as Hike).cancelled).toBe(true);
    });

    test('the staff list shows when a hike was closed and whether it was cancelled', async ({
      loggedInRequest,
      registeredUser,
      employeeRequest,
    }) => {
      const underWay = hikeOf(registeredUser.email, started());
      const future = (await registerFuture(loggedInRequest)).id;
      await complete(loggedInRequest, underWay);
      await complete(loggedInRequest, future);

      const res = await employeeRequest.get('/api/staff/hikes');
      expect(res.status()).toBe(200);
      const list = (await res.json()) as Hike[];
      expect(list.find((h) => h.id === underWay)).toMatchObject({
        completedAt: expect.any(String),
        cancelled: false,
      });
      expect(list.find((h) => h.id === future)).toMatchObject({
        completedAt: expect.any(String),
        cancelled: true,
      });
    });
  });

  test.describe('Once only', () => {
    test('a completed hike cannot be completed again (409), and keeps its time', async ({
      loggedInRequest,
      registeredUser,
    }) => {
      const id = hikeOf(registeredUser.email, started());
      const first = (await (await complete(loggedInRequest, id)).json()) as Hike;

      const again = await complete(loggedInRequest, id);
      expect(again.status()).toBe(409);
      expect((await again.json()).message).toBe('This hike is already marked as completed');
      expect((await myHike(loggedInRequest, id))?.completedAt).toBe(first.completedAt);
    });

    test('a cancelled hike cannot be closed again (409)', async ({ loggedInRequest }) => {
      const { id } = await registerFuture(loggedInRequest);
      expect((await complete(loggedInRequest, id)).status()).toBe(200);

      const again = await complete(loggedInRequest, id);
      expect(again.status()).toBe(409);
      expect((await again.json()).message).toBe('This hike is already cancelled');
    });

    test('of two completions sent together, one is stored', async ({
      loggedInRequest,
      registeredUser,
    }) => {
      const id = hikeOf(registeredUser.email, started());
      const answers = await Promise.all([
        complete(loggedInRequest, id),
        complete(loggedInRequest, id),
      ]);
      expect(answers.map((a) => a.status()).sort()).toEqual([200, 409]);
    });
  });

  test.describe('A closed hike frees its period', () => {
    test('the period of a cancelled hike can be registered again', async ({ loggedInRequest }) => {
      const cancelled = await registerFuture(loggedInRequest);
      // Before the cancel, the same period overlaps.
      const blocked = await loggedInRequest.post('/api/hikes', { data: cancelled.body });
      expect(blocked.status()).toBe(409);

      expect((await complete(loggedInRequest, cancelled.id)).status()).toBe(200);

      const again = await loggedInRequest.post('/api/hikes', { data: cancelled.body });
      expect(again.status()).toBe(201);
    });
  });
});
