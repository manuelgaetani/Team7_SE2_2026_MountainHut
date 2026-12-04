import { randomUUID } from 'node:crypto';
import type { APIRequestContext, APIResponse } from '@playwright/test';
import { expect, test } from '../../fixtures/auth.js';
import type { TestUser } from '../../fixtures/auth.js';
import { insertHike, removeHikerProfile } from '../../fixtures/db.js';
import { over, planned, started } from '../../fixtures/hikes.js';

// MH-21 — View active hikes: the hiker (own hike) or the staff (any hike) check in a hike that has
// started, so the staff know who is out and when they are due back. The hikes are written in the
// database: the API registers only hikes that have not departed yet.

interface Hike {
  id: number;
  destination: string;
  checkedInAt?: string | null;
}

const hikeOf = (email: string, times: { departureAt: string; returnAt: string }) =>
  insertHike(email, {
    destination: `Monte Vettore ${randomUUID()}`,
    route: 'From Forca di Presta',
    ...times,
  });

const checkIn = (client: APIRequestContext, id: number | string): Promise<APIResponse> =>
  client.post(`/api/hikes/${id}/check-in`);

async function staffHike(client: APIRequestContext, id: number): Promise<Hike | undefined> {
  const res = await client.get('/api/staff/hikes');
  expect(res.status()).toBe(200);
  return ((await res.json()) as Hike[]).find((h) => h.id === id);
}

// A second hiker with a session of its own.
async function otherHiker(
  playwright: { request: { newContext: (o: { baseURL?: string }) => Promise<APIRequestContext> } },
  baseURL: string | undefined,
  template: TestUser,
): Promise<{ client: APIRequestContext; user: TestUser }> {
  const user = { ...template, email: `e2e-${randomUUID()}@example.test` };
  const client = await playwright.request.newContext({ baseURL });
  expect((await client.post('/api/auth/register', { data: user })).status()).toBe(201);
  expect(
    (
      await client.post('/api/auth/login', { data: { email: user.email, password: user.password } })
    ).status(),
  ).toBe(200);
  return { client, user };
}

test.describe('MH-21: Check in a hike', () => {
  test.describe('Who can check in', () => {
    test('needs a session (401)', async ({ request, registeredUser }) => {
      const id = hikeOf(registeredUser.email, started());
      const res = await checkIn(request, id);
      expect(res.status()).toBe(401);
      expect((await res.json()).message).toBe('Not authenticated');
    });

    test('the hiker checks in their own started hike', async ({
      loggedInRequest,
      registeredUser,
    }) => {
      const id = hikeOf(registeredUser.email, started());
      const before = Date.now();

      const res = await checkIn(loggedInRequest, id);

      expect(res.status()).toBe(200);
      const hike = (await res.json()) as Hike;
      expect(hike.id).toBe(id);
      const at = Date.parse(hike.checkedInAt ?? '');
      expect(at).toBeGreaterThanOrEqual(before - 5_000);
      expect(at).toBeLessThanOrEqual(Date.now() + 5_000);

      const mine = (await (await loggedInRequest.get('/api/hikes/mine')).json()) as Hike[];
      expect(mine.find((h) => h.id === id)?.checkedInAt).toBe(hike.checkedInAt);
    });

    test('a hiker cannot check in the hike of another hiker (403)', async ({
      playwright,
      baseURL,
      registeredUser,
      loggedInRequest,
      employeeRequest,
    }) => {
      const { client, user } = await otherHiker(playwright, baseURL, registeredUser);
      const id = hikeOf(user.email, started());

      const res = await checkIn(loggedInRequest, id);
      expect(res.status()).toBe(403);
      expect((await res.json()).message).toBe('You can check in only your own hikes');
      expect((await staffHike(employeeRequest, id))?.checkedInAt ?? null).toBeNull();

      // The owner still can.
      expect((await checkIn(client, id)).status()).toBe(200);
      await client.dispose();
    });

    test('a hiker account without a hiker profile cannot check in (403)', async ({
      loggedInRequest,
      registeredUser,
      newUser,
      playwright,
      baseURL,
    }) => {
      const { user } = await otherHiker(playwright, baseURL, newUser);
      const id = hikeOf(user.email, started());
      removeHikerProfile(registeredUser.email);

      expect((await checkIn(loggedInRequest, id)).status()).toBe(403);
    });

    test('the staff check in the hike of any hiker, and see it in their list', async ({
      registeredUser,
      employeeRequest,
      wardenRequest,
    }) => {
      for (const client of [employeeRequest, wardenRequest]) {
        const id = hikeOf(registeredUser.email, started());
        expect((await staffHike(client, id))?.checkedInAt ?? null).toBeNull();

        const res = await checkIn(client, id);
        expect(res.status()).toBe(200);
        const { checkedInAt } = (await res.json()) as Hike;
        expect(checkedInAt).toEqual(expect.any(String));
        expect((await staffHike(client, id))?.checkedInAt).toBe(checkedInAt);
      }
    });
  });

  test.describe('When a hike can be checked in', () => {
    test('not before the departure (409)', async ({ loggedInRequest, registeredUser }) => {
      const id = hikeOf(registeredUser.email, planned());
      const res = await checkIn(loggedInRequest, id);
      expect(res.status()).toBe(409);
      expect((await res.json()).message).toBe('The hike has not started yet');
    });

    test('not from the expected return on (409)', async ({ employeeRequest, registeredUser }) => {
      const id = hikeOf(registeredUser.email, over());
      const res = await checkIn(employeeRequest, id);
      expect(res.status()).toBe(409);
      expect((await res.json()).message).toBe('The hike is already over');
      expect((await staffHike(employeeRequest, id))?.checkedInAt ?? null).toBeNull();
    });

    test('a second check-in keeps the time of the first', async ({
      loggedInRequest,
      registeredUser,
      employeeRequest,
    }) => {
      const id = hikeOf(registeredUser.email, started());
      const first = (await (await checkIn(loggedInRequest, id)).json()) as Hike;

      const again = await checkIn(employeeRequest, id);
      expect(again.status()).toBe(200);
      expect(((await again.json()) as Hike).checkedInAt).toBe(first.checkedInAt);
    });

    test('two check-ins sent together keep one time', async ({
      loggedInRequest,
      registeredUser,
      employeeRequest,
    }) => {
      const id = hikeOf(registeredUser.email, started());
      const answers = await Promise.all([
        checkIn(loggedInRequest, id),
        checkIn(employeeRequest, id),
      ]);

      expect(answers.map((a) => a.status())).toEqual([200, 200]);
      const times = await Promise.all(
        answers.map(async (a) => ((await a.json()) as Hike).checkedInAt),
      );
      expect(times[0]).toBe(times[1]);
      expect((await staffHike(employeeRequest, id))?.checkedInAt).toBe(times[0]);
    });
  });

  test.describe('Which hike', () => {
    test('an unknown hike (404)', async ({ employeeRequest }) => {
      const res = await checkIn(employeeRequest, 2_000_000_000);
      expect(res.status()).toBe(404);
      expect((await res.json()).message).toBe('Hike not found');
    });

    test('an id that is not a number (400)', async ({ employeeRequest }) => {
      expect((await checkIn(employeeRequest, 'abc')).status()).toBe(400);
    });
  });
});
