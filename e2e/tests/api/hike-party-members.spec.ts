import { randomInt, randomUUID } from 'node:crypto';
import type { APIRequestContext, APIResponse } from '@playwright/test';
import { expect, test } from '../../fixtures/auth.js';
import { deleteUserByEmail, insertHike, removeHikerProfile } from '../../fixtures/db.js';
import { started } from '../../fixtures/hikes.js';

// MH-23: when registering a hike (MH-20) the hiker may give the party size and the details of
// the other people of the party. Both are optional (issue #58) and the details may cover only
// some members. Each member given has a first name and a last name, the phone is optional
// (issue #70). Until the hike starts the hiker can send the party again, which replaces it
// (issue #71, `PUT /api/hikes/:id/party`). Every test has its own hiker (`registeredUser`).

interface PartyMember {
  firstName: string;
  lastName: string;
  phone: string | null;
}

interface RegisteredHike {
  id: number;
  destination: string;
  partySize: number | null;
  partyMembers: PartyMember[];
}

// The hut-local date (YYYY-MM-DD) `days` days from now.
const hutDate = (days: number): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(
    new Date(Date.now() + days * 86_400_000),
  );

// A valid hike on a day of its own: a unique destination, from 08:00 to 17:00.
function hikeBody(patch: Record<string, unknown> = {}): Record<string, unknown> {
  const day = hutDate(30 + randomInt(3_000));
  return {
    destination: `Monte Vettore ${randomUUID()}`,
    route: 'From Forca di Presta via Rifugio Zilioli',
    passagePoints: [],
    departureDate: day,
    departureTime: '08:00',
    returnDate: day,
    returnTime: '17:00',
    ...patch,
  };
}

const register = (client: APIRequestContext, body: Record<string, unknown>): Promise<APIResponse> =>
  client.post('/api/hikes', { data: body });

async function myHikes(client: APIRequestContext): Promise<RegisteredHike[]> {
  const res = await client.get('/api/hikes/mine');
  expect(res.status()).toBe(200);
  return (await res.json()) as RegisteredHike[];
}

async function staffHike(client: APIRequestContext, id: number): Promise<RegisteredHike> {
  const res = await client.get('/api/staff/hikes');
  expect(res.status()).toBe(200);
  const hike = ((await res.json()) as RegisteredHike[]).find((h) => h.id === id);
  expect(hike).toBeDefined();
  return hike as RegisteredHike;
}

const changeParty = (
  client: APIRequestContext,
  id: number | string,
  party: Record<string, unknown>,
): Promise<APIResponse> => client.put(`/api/hikes/${id}/party`, { data: party });

// Registers a hike that departs in a month or more, with the party given, and returns its id.
async function registerWithParty(
  client: APIRequestContext,
  party: Record<string, unknown> = {},
): Promise<number> {
  const res = await register(client, hikeBody(party));
  expect(res.status()).toBe(201);
  return ((await res.json()) as RegisteredHike).id;
}

async function myHike(client: APIRequestContext, id: number): Promise<RegisteredHike> {
  const hike = (await myHikes(client)).find((h) => h.id === id);
  expect(hike).toBeDefined();
  return hike as RegisteredHike;
}

const marco = { firstName: 'Marco', lastName: 'Bianchi', phone: '+39 333 999 8888' };
const giulia = { firstName: 'Giulia', lastName: 'Rossi' };

test.describe('MH-23: Register party members', () => {
  test.describe('Party size and members', () => {
    test('a hike without a party has no size and no members', async ({ loggedInRequest }) => {
      const res = await register(loggedInRequest, hikeBody());
      expect(res.status()).toBe(201);
      expect(await res.json()).toMatchObject({ partySize: null, partyMembers: [] });

      const [saved] = await myHikes(loggedInRequest);
      expect(saved).toMatchObject({ partySize: null, partyMembers: [] });
    });

    test('stores the party size alone, without any member', async ({ loggedInRequest }) => {
      const res = await register(loggedInRequest, hikeBody({ partySize: 4 }));
      expect(res.status()).toBe(201);
      expect(await res.json()).toMatchObject({ partySize: 4, partyMembers: [] });
    });

    test('a party of one is the hiker alone', async ({ loggedInRequest }) => {
      const res = await register(loggedInRequest, hikeBody({ partySize: 1 }));
      expect(res.status()).toBe(201);
      expect(await res.json()).toMatchObject({ partySize: 1, partyMembers: [] });
    });

    test('stores the members in the order given, the phone only when given', async ({
      loggedInRequest,
    }) => {
      const res = await register(
        loggedInRequest,
        hikeBody({ partySize: 3, partyMembers: [marco, giulia] }),
      );
      expect(res.status()).toBe(201);
      const expected = [marco, { ...giulia, phone: null }];
      expect(((await res.json()) as RegisteredHike).partyMembers).toEqual(expected);

      const [saved] = await myHikes(loggedInRequest);
      expect(saved?.partySize).toBe(3);
      expect(saved?.partyMembers).toEqual(expected);
    });

    test('accepts the details of only some members (issue #58)', async ({ loggedInRequest }) => {
      const res = await register(
        loggedInRequest,
        hikeBody({ partySize: 6, partyMembers: [giulia] }),
      );
      expect(res.status()).toBe(201);
      expect(await res.json()).toMatchObject({
        partySize: 6,
        partyMembers: [{ ...giulia, phone: null }],
      });
    });

    test('accepts members without the party size', async ({ loggedInRequest }) => {
      const res = await register(loggedInRequest, hikeBody({ partyMembers: [marco] }));
      expect(res.status()).toBe(201);
      expect(await res.json()).toMatchObject({ partySize: null, partyMembers: [marco] });
    });

    test('stores the details trimmed', async ({ loggedInRequest }) => {
      const res = await register(
        loggedInRequest,
        hikeBody({
          partyMembers: [
            { firstName: '  Marco ', lastName: ' Bianchi  ', phone: ' +39 333 1112222 ' },
          ],
        }),
      );
      expect(res.status()).toBe(201);
      const [saved] = await myHikes(loggedInRequest);
      expect(saved?.partyMembers).toEqual([
        { firstName: 'Marco', lastName: 'Bianchi', phone: '+39 333 1112222' },
      ]);
    });

    test('accepts the largest party: 20 people, 19 members', async ({ loggedInRequest }) => {
      const members = Array.from({ length: 19 }, (_, i) => ({
        firstName: `Member`,
        lastName: `Number ${String.fromCharCode(65 + i)}`,
      }));
      const res = await register(
        loggedInRequest,
        hikeBody({ partySize: 20, partyMembers: members }),
      );
      expect(res.status()).toBe(201);
      const hike = (await res.json()) as RegisteredHike;
      expect(hike.partySize).toBe(20);
      expect(hike.partyMembers.map((m) => m.lastName)).toEqual(members.map((m) => m.lastName));
    });
  });

  test.describe('Validation (400)', () => {
    const cases: [string, Record<string, unknown>][] = [
      ['a party size of 0', { partySize: 0 }],
      ['a party size over 20', { partySize: 21 }],
      ['a party size that is not a whole number', { partySize: 2.5 }],
      ['a party size that is not a number', { partySize: 'three' }],
      ['as many members as the party size', { partySize: 2, partyMembers: [marco, giulia] }],
      ['more members than the party size allows', { partySize: 1, partyMembers: [marco] }],
      [
        'more than 19 members',
        {
          partyMembers: Array.from({ length: 20 }, () => ({ firstName: 'Anna', lastName: 'Neri' })),
        },
      ],
      ['a member without the first name', { partyMembers: [{ lastName: 'Bianchi' }] }],
      ['a member without the last name', { partyMembers: [{ firstName: 'Marco' }] }],
      ['a member with a phone number only', { partyMembers: [{ phone: '+39 333 999 8888' }] }],
      ['a member without any detail', { partyMembers: [{}] }],
      ['a first name of spaces', { partyMembers: [{ firstName: '   ', lastName: 'Bianchi' }] }],
      ['a last name of spaces', { partyMembers: [{ firstName: 'Marco', lastName: '  ' }] }],
      ['an invalid phone number', { partyMembers: [{ ...giulia, phone: 'call me' }] }],
      ['members that are not a list', { partyMembers: marco }],
    ];

    for (const [name, patch] of cases) {
      test(`refuses ${name}`, async ({ loggedInRequest }) => {
        const res = await register(loggedInRequest, hikeBody(patch));
        expect(res.status()).toBe(400);
        const body = (await res.json()) as { message: string; issues?: unknown[] };
        expect(body.message).toBe('Invalid data');
        expect(body.issues?.length).toBeGreaterThan(0);
        expect(await myHikes(loggedInRequest)).toEqual([]);
      });
    }
  });

  test.describe('Who can register and who can see the party', () => {
    test('a visitor cannot register a party (401)', async ({ request }) => {
      const res = await register(request, hikeBody({ partySize: 2, partyMembers: [marco] }));
      expect(res.status()).toBe(401);
      expect((await res.json()).message).toBe('Not authenticated');
    });

    test('the staff cannot register a party (403)', async ({ employeeRequest, wardenRequest }) => {
      for (const client of [employeeRequest, wardenRequest]) {
        const res = await register(client, hikeBody({ partySize: 2, partyMembers: [marco] }));
        expect(res.status()).toBe(403);
        expect((await res.json()).message).toBe('Operation not allowed for your role');
      }
    });

    test('employees and wardens see the party of every hike', async ({
      loggedInRequest,
      employeeRequest,
      wardenRequest,
    }) => {
      const res = await register(
        loggedInRequest,
        hikeBody({ partySize: 3, partyMembers: [marco, giulia] }),
      );
      expect(res.status()).toBe(201);
      const { id } = (await res.json()) as RegisteredHike;

      for (const client of [employeeRequest, wardenRequest]) {
        const hike = await staffHike(client, id);
        expect(hike.partySize).toBe(3);
        expect(hike.partyMembers).toEqual([marco, { ...giulia, phone: null }]);
      }
    });

    test('another hiker does not see the party', async ({
      loggedInRequest,
      playwright,
      baseURL,
      newUser,
    }) => {
      const res = await register(
        loggedInRequest,
        hikeBody({ partySize: 2, partyMembers: [marco] }),
      );
      expect(res.status()).toBe(201);

      // A second hiker, with an account of their own.
      const other = await playwright.request.newContext({ baseURL });
      const second = { ...newUser, email: `e2e-${randomUUID()}@example.test` };
      try {
        expect((await other.post('/api/auth/register', { data: second })).status()).toBe(201);
        expect(
          (
            await other.post('/api/auth/login', {
              data: { email: second.email, password: second.password },
            })
          ).status(),
        ).toBe(200);
        expect(await myHikes(other)).toEqual([]);
        expect((await other.get('/api/staff/hikes')).status()).toBe(403);
      } finally {
        await other.dispose();
        deleteUserByEmail(second.email);
      }
    });
  });

  test.describe('Changing the party until the departure (PUT /api/hikes/:id/party)', () => {
    test('replaces the size and the members, also for the staff', async ({
      loggedInRequest,
      wardenRequest,
    }) => {
      const id = await registerWithParty(loggedInRequest, { partySize: 2, partyMembers: [marco] });

      const res = await changeParty(loggedInRequest, id, {
        partySize: 4,
        partyMembers: [giulia, { firstName: 'Luca', lastName: 'Verdi', phone: '+39 333 1112222' }],
      });
      expect(res.status()).toBe(200);
      const expected = [
        { ...giulia, phone: null },
        { firstName: 'Luca', lastName: 'Verdi', phone: '+39 333 1112222' },
      ];
      expect(await res.json()).toMatchObject({ id, partySize: 4, partyMembers: expected });

      expect(await myHike(loggedInRequest, id)).toMatchObject({
        partySize: 4,
        partyMembers: expected,
      });
      expect(await staffHike(wardenRequest, id)).toMatchObject({
        partySize: 4,
        partyMembers: expected,
      });
    });

    test('gives a party to a hike registered without one', async ({ loggedInRequest }) => {
      const id = await registerWithParty(loggedInRequest);
      const res = await changeParty(loggedInRequest, id, { partySize: 2, partyMembers: [marco] });
      expect(res.status()).toBe(200);
      expect(await res.json()).toMatchObject({ partySize: 2, partyMembers: [marco] });
    });

    test('a field left out is no longer given: an empty body clears the party', async ({
      loggedInRequest,
    }) => {
      const id = await registerWithParty(loggedInRequest, {
        partySize: 3,
        partyMembers: [marco, giulia],
      });

      const sizeOnly = await changeParty(loggedInRequest, id, { partySize: 5 });
      expect(sizeOnly.status()).toBe(200);
      expect(await sizeOnly.json()).toMatchObject({ partySize: 5, partyMembers: [] });

      const cleared = await changeParty(loggedInRequest, id, {});
      expect(cleared.status()).toBe(200);
      expect(await myHike(loggedInRequest, id)).toMatchObject({
        partySize: null,
        partyMembers: [],
      });
    });

    for (const [name, party] of [
      ['a member with a phone number only', { partyMembers: [{ phone: '+39 333 999 8888' }] }],
      ['a member without the last name', { partyMembers: [{ firstName: 'Marco' }] }],
      ['as many members as the party size', { partySize: 2, partyMembers: [marco, giulia] }],
      ['a party size over 20', { partySize: 21 }],
    ] as const) {
      test(`refuses ${name} (400) and keeps the party`, async ({ loggedInRequest }) => {
        const id = await registerWithParty(loggedInRequest, {
          partySize: 2,
          partyMembers: [marco],
        });
        const res = await changeParty(loggedInRequest, id, party);
        expect(res.status()).toBe(400);
        expect((await res.json()).message).toBe('Invalid data');
        expect(await myHike(loggedInRequest, id)).toMatchObject({
          partySize: 2,
          partyMembers: [marco],
        });
      });
    }

    test('refuses a hike that has departed (422)', async ({ loggedInRequest, registeredUser }) => {
      const id = insertHike(registeredUser.email, {
        destination: `Monte Bove ${randomUUID()}`,
        route: 'From Frontignano',
        ...started(),
      });
      const res = await changeParty(loggedInRequest, id, { partySize: 2 });
      expect(res.status()).toBe(422);
      expect((await res.json()).message).toBe(
        'The party can be changed only before the planned departure',
      );
      expect(await myHike(loggedInRequest, id)).toMatchObject({ partySize: null });
    });

    test('refuses a cancelled hike (409)', async ({ loggedInRequest }) => {
      const id = await registerWithParty(loggedInRequest, { partySize: 2 });
      // Completing a hike before its departure cancels it (MH-22).
      expect((await loggedInRequest.post(`/api/hikes/${id}/complete`)).status()).toBe(200);

      const res = await changeParty(loggedInRequest, id, { partySize: 3 });
      expect(res.status()).toBe(409);
      expect((await res.json()).message).toBe('This hike is already cancelled');
      expect(await myHike(loggedInRequest, id)).toMatchObject({ partySize: 2 });
    });

    test('refuses a completed hike (409)', async ({ loggedInRequest, registeredUser }) => {
      const id = insertHike(registeredUser.email, {
        destination: `Monte Priora ${randomUUID()}`,
        route: 'From Foce',
        ...started(),
      });
      expect((await loggedInRequest.post(`/api/hikes/${id}/complete`)).status()).toBe(200);

      const res = await changeParty(loggedInRequest, id, { partySize: 3 });
      expect(res.status()).toBe(409);
      expect((await res.json()).message).toBe('This hike is already marked as completed');
    });

    test('an unknown hike (404) and an id that is not a number (400)', async ({
      loggedInRequest,
    }) => {
      const unknown = await changeParty(loggedInRequest, 2_000_000_000, { partySize: 2 });
      expect(unknown.status()).toBe(404);
      expect((await unknown.json()).message).toBe('Hike not found');
      expect((await changeParty(loggedInRequest, 'one', { partySize: 2 })).status()).toBe(400);
    });

    test('a visitor cannot change a party (401)', async ({ request, loggedInRequest }) => {
      const id = await registerWithParty(loggedInRequest, { partySize: 2 });
      const res = await changeParty(request, id, { partySize: 3 });
      expect(res.status()).toBe(401);
      expect((await res.json()).message).toBe('Not authenticated');
    });

    test('the staff cannot change a party (403)', async ({
      loggedInRequest,
      employeeRequest,
      wardenRequest,
    }) => {
      const id = await registerWithParty(loggedInRequest, { partySize: 2 });
      for (const client of [employeeRequest, wardenRequest]) {
        const res = await changeParty(client, id, { partySize: 3 });
        expect(res.status()).toBe(403);
        expect((await res.json()).message).toBe('Operation not allowed for your role');
      }
      expect(await myHike(loggedInRequest, id)).toMatchObject({ partySize: 2 });
    });

    test('a hiker account without a hiker profile cannot change a party (403)', async ({
      loggedInRequest,
      registeredUser,
    }) => {
      const id = await registerWithParty(loggedInRequest, { partySize: 2 });
      removeHikerProfile(registeredUser.email);
      const res = await changeParty(loggedInRequest, id, { partySize: 3 });
      expect(res.status()).toBe(403);
      expect((await res.json()).message).toBe('A hiker profile is required to change a party');
    });

    test('another hiker cannot change the party: the hike is not found (404)', async ({
      loggedInRequest,
      playwright,
      baseURL,
      newUser,
    }) => {
      const id = await registerWithParty(loggedInRequest, { partySize: 2, partyMembers: [marco] });

      const other = await playwright.request.newContext({ baseURL });
      const second = { ...newUser, email: `e2e-${randomUUID()}@example.test` };
      try {
        expect((await other.post('/api/auth/register', { data: second })).status()).toBe(201);
        expect(
          (
            await other.post('/api/auth/login', {
              data: { email: second.email, password: second.password },
            })
          ).status(),
        ).toBe(200);
        const res = await changeParty(other, id, { partySize: 5 });
        expect(res.status()).toBe(404);
        expect((await res.json()).message).toBe('Hike not found');
      } finally {
        await other.dispose();
        deleteUserByEmail(second.email);
      }
      expect(await myHike(loggedInRequest, id)).toMatchObject({
        partySize: 2,
        partyMembers: [marco],
      });
    });
  });
});
