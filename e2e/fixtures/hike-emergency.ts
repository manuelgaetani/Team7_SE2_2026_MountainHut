import { randomInt, randomUUID } from 'node:crypto';
import type { APIRequestContext, APIResponse } from '@playwright/test';
import { expect, test as base } from './auth.js';
import type { TestUser } from './auth.js';
import { deleteUserByEmail, setHikeTimes } from './db.js';
import { hutMoment } from './hikes.js';

// MH-25 — Access emergency details: the warden reads everything needed to organise a rescue for an
// overdue hike (GET /api/staff/hikes/:id/emergency). The tests register the hikes through the API,
// with their party, then move them into the past in the database: the API registers only hikes
// that have not departed yet.

export const EMERGENCY_CONTACT = 'Luisa Bianchi (sister) +39 340 5556677';
export const NOTES = 'Asthma: carries an inhaler.';

export interface PartyMember {
  firstName: string;
  lastName: string;
  phone: string | null;
}

export interface HikeEmergency {
  id: number;
  destination: string;
  route: string;
  passagePoints: string[];
  departureDate: string;
  departureTime: string;
  returnDate: string;
  returnTime: string;
  predefinedHikeId: number | null;
  checkedInAt?: string | null;
  completedAt: string | null;
  cancelled: boolean;
  partySize: number | null;
  partyMembers: PartyMember[];
  hiker: {
    id: number;
    fullName: string;
    email: string | null;
    phone: string | null;
    emergencyContact: string | null;
    notes: string | null;
  };
  expectedReturnAt: string;
}

export interface Hiker {
  user: TestUser;
  // Logged in as the hiker.
  client: APIRequestContext;
}

// The hiker of the test, with an emergency contact and notes in the profile, and a name of its
// own. Deleting the hiker at the end deletes its hikes, so the MH-24 check stops alerting for them.
export const test = base.extend<{ hiker: Hiker }>({
  hiker: async ({ playwright, baseURL }, use) => {
    const user: TestUser = {
      email: `e2e-${randomUUID()}@example.test`,
      password: randomUUID(),
      fullName: `Marta ${randomUUID().slice(0, 8)}`,
      phone: '+39 333 2468024',
    };
    const client = await playwright.request.newContext({ baseURL });
    try {
      const data = { ...user, emergencyContact: EMERGENCY_CONTACT, notes: NOTES };
      expect((await client.post('/api/auth/register', { data })).status()).toBe(201);
      const login = await client.post('/api/auth/login', {
        data: { email: user.email, password: user.password },
      });
      expect(login.status()).toBe(200);
      await use({ user, client });
    } finally {
      await client.dispose();
      deleteUserByEmail(user.email);
    }
  },
});

export { expect };

// The hut-local date (YYYY-MM-DD) `days` days from now.
const hutDate = (days: number): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(
    new Date(Date.now() + days * 86_400_000),
  );

export const ROUTE = 'From Forca di Presta';
export const PASSAGE_POINTS = ['Rifugio Zilioli', 'Cima del Redentore'];

// A hike registered through the API, on a future day of its own; `party` is the MH-23 party.
// Returns its id and its unique destination.
export async function registerHike(
  client: APIRequestContext,
  party: {
    partySize?: number;
    partyMembers?: { firstName: string; lastName: string; phone?: string }[];
  } = {},
): Promise<{ id: number; destination: string }> {
  const day = hutDate(30 + randomInt(3_000));
  const destination = `Monte Vettore ${randomUUID().slice(0, 8)}`;
  const res = await client.post('/api/hikes', {
    data: {
      destination,
      route: ROUTE,
      passagePoints: PASSAGE_POINTS,
      departureDate: day,
      departureTime: '08:00',
      returnDate: day,
      returnTime: '17:00',
      ...party,
    },
  });
  expect(res.status()).toBe(201);
  return { id: ((await res.json()) as { id: number }).id, destination };
}

// Moves the hike so its expected return was `minutes` ago (hut time), four hours after its
// departure. Returns the hut-local moments written, "YYYY-MM-DD HH:MM".
export function lateBy(hikeId: number, minutes: number): { departureAt: string; returnAt: string } {
  const times = { departureAt: hutMoment(-minutes - 240), returnAt: hutMoment(-minutes) };
  setHikeTimes(hikeId, times);
  return times;
}

export const emergency = (client: APIRequestContext, id: number | string): Promise<APIResponse> =>
  client.get(`/api/staff/hikes/${id}/emergency`);

export const complete = (client: APIRequestContext, id: number): Promise<APIResponse> =>
  client.post(`/api/hikes/${id}/complete`);

export const NOT_OVERDUE =
  'This hike is not overdue: its emergency details are available 2 hours after the expected return';
export const COMPLETED =
  'The hiker has marked this hike as completed: it is not an emergency any more';
export const CANCELLED = 'This hike was cancelled: it is not an emergency';
