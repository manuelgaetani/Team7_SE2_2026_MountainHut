import { randomUUID } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import { expect, test as base } from './auth.js';
import type { TestUser } from './auth.js';
import { deleteUserByEmail, insertHike } from './db.js';
import { hutMoment } from './hikes.js';

// MH-24 — Identify overdue hikers. A check runs in the API every minute: an open hike gets an
// alert 2 hours after its expected return, then one each hour until 6, emailed to every employee
// and warden and shown to them as pop-ups. The tests write hikes already late in the database and
// wait for the check, so each test can take up to about a minute and a half.

// Longer than one minute of the check, plus the time to raise and email the alerts.
export const CHECK_TIMEOUT = 100_000;

export interface StaffHikeAlert {
  id: number;
  kind: 'OVERDUE' | 'RETURNED';
  hoursOverdue: number | null;
  createdAt: string;
  hike: {
    id: number;
    destination: string;
    returnDate: string;
    returnTime: string;
    completedAt: string | null;
  };
  hiker: { fullName: string; phone: string | null };
}

export interface Hiker {
  user: TestUser;
  // Logged in as the hiker.
  client: APIRequestContext;
}

// The staff get the alerts of every hike in the database, so each test has a hiker with a name of
// its own: it finds its emails and pop-ups by that name. Deleting the hiker deletes its hikes and
// their alerts, so no pop-up is left behind for the other tests.
export const test = base.extend<{ hiker: Hiker }>({
  hiker: async ({ playwright, baseURL }, use) => {
    const user: TestUser = {
      email: `e2e-${randomUUID()}@example.test`,
      password: randomUUID(),
      fullName: `Hiker ${randomUUID().slice(0, 8)}`,
      phone: '+39 333 2468024',
    };
    const client = await playwright.request.newContext({ baseURL });
    try {
      expect((await client.post('/api/auth/register', { data: user })).status()).toBe(201);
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

// A hike of the hiker written in the database, expected back `minutes` ago (hut time), departed
// four hours before that. Its destination is unique.
export function lateHike(hiker: Hiker, minutes: number, name = 'Monte Vettore'): number {
  return insertHike(hiker.user.email, {
    destination: `${name} ${randomUUID().slice(0, 8)}`,
    route: 'From Forca di Presta',
    departureAt: hutMoment(-minutes - 240),
    returnAt: hutMoment(-minutes),
  });
}

export async function staffAlerts(client: APIRequestContext): Promise<StaffHikeAlert[]> {
  const res = await client.get('/api/staff/hike-alerts');
  expect(res.status()).toBe(200);
  return (await res.json()) as StaffHikeAlert[];
}

export const alertsOfHike = async (
  client: APIRequestContext,
  hikeId: number,
): Promise<StaffHikeAlert[]> => (await staffAlerts(client)).filter((a) => a.hike.id === hikeId);

// Waits for the next checks until the staff member has a pop-up of this kind for the hike.
export async function waitForAlert(
  client: APIRequestContext,
  hikeId: number,
  kind: StaffHikeAlert['kind'],
): Promise<StaffHikeAlert> {
  let found: StaffHikeAlert | undefined;
  await expect
    .poll(
      async () => {
        found = (await alertsOfHike(client, hikeId)).find((a) => a.kind === kind);
        return found !== undefined;
      },
      { timeout: CHECK_TIMEOUT, intervals: [2_000] },
    )
    .toBe(true);
  return found as StaffHikeAlert;
}

// The subjects of the emails, as the story asks for them.
export const overdueSubject = (name: string, hours: number): string =>
  `[EMERGENCY] Missing hiker: ${name} is ${hours} hours late`;
export const returnedSubject = (name: string): string =>
  `Hiker back: ${name} has completed the hike`;
