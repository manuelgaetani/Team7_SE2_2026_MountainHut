import { randomUUID } from 'node:crypto';
import type { APIRequestContext, APIResponse } from '@playwright/test';
import { expect, test as base } from './auth.js';
import type { TestUser } from './auth.js';
import { bookingStatus, createSlot, deleteSlot, deleteUserByEmail } from './db.js';

// MH-14 — Receive updates: the hiker is told what changed in their bookings, by the staff (MH-13)
// or by themselves (MH-06), in the bell beside the account menu (GET /api/bookings/updates); a
// change of the staff is announced. The hiker closes an update with
// POST /api/bookings/updates/:id/dismiss.

export interface Tables {
  tableNumber: number;
  assignedSeats: number;
}

export interface Requirement {
  restrictions: string[];
  allergies: boolean;
  description: string;
}

export interface BookingUpdate {
  id: number;
  changedBy: 'STAFF' | 'HIKER';
  createdAt: string;
  booking: { id: number; date: string; startTime: string; endTime: string };
  changes: {
    slot?: {
      before: { date: string; startTime: string; endTime: string };
      after: { date: string; startTime: string; endTime: string };
    };
    partySize?: { before: number; after: number };
    tables?: { before: Tables[]; after: Tables[] };
    requirements?: { before: Requirement[]; after: Requirement[] };
  };
}

export interface Hiker {
  user: TestUser;
  // Logged in as the hiker.
  client: APIRequestContext;
}

// The hiker of the test, deleted at the end with its bookings and their updates; the slots of the
// test are deleted too.
export const test = base.extend<{ hiker: Hiker; slot: (seats: number[]) => number }>({
  hiker: async ({ playwright, baseURL }, use) => {
    const user: TestUser = {
      email: `e2e-${randomUUID()}@example.test`,
      password: randomUUID(),
      fullName: `Hiker ${randomUUID().slice(0, 8)}`,
      phone: '+39 333 1234567',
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

  // A slot far in the future, 19:00-21:00, with tables of these seats (numbered 1, 2, ...).
  // Playwright requires the first argument to be a destructured object, even when empty.
  // eslint-disable-next-line no-empty-pattern
  slot: async ({}, use) => {
    const ids: number[] = [];
    await use((seats) => {
      const id = createSlot(seats);
      ids.push(id);
      return id;
    });
    ids.forEach(deleteSlot);
  },
});

export { expect };

export const VEGAN: Requirement = { restrictions: ['VEGAN'], allergies: false, description: '' };

// A booking of the hiker, confirmed: the confirmation email is sent first (MH-03).
export async function book(hiker: Hiker, slotId: number, partySize: number): Promise<number> {
  const res = await hiker.client.post('/api/bookings', { data: { slotId, partySize } });
  expect(res.status()).toBe(201);
  const id = ((await res.json()) as { id: number }).id;
  await expect.poll(() => bookingStatus(id)).toBe('CONFIRMED');
  return id;
}

// A change of the staff (MH-13).
export async function staffChange(
  client: APIRequestContext,
  bookingId: number,
  data: object,
): Promise<void> {
  expect((await client.patch(`/api/staff/bookings/${bookingId}`, { data })).status()).toBe(200);
}

// A change of the hiker (MH-06).
export async function hikerChange(hiker: Hiker, bookingId: number, data: object): Promise<void> {
  expect((await hiker.client.patch(`/api/bookings/${bookingId}`, { data })).status()).toBe(200);
}

export const listUpdates = (client: APIRequestContext): Promise<APIResponse> =>
  client.get('/api/bookings/updates');

export async function updatesOf(hiker: Hiker): Promise<BookingUpdate[]> {
  const res = await listUpdates(hiker.client);
  expect(res.status()).toBe(200);
  return (await res.json()) as BookingUpdate[];
}

export const dismiss = (client: APIRequestContext, id: number | string): Promise<APIResponse> =>
  client.post(`/api/bookings/updates/${id}/dismiss`);

// A date of the API (YYYY-MM-DD) as the web app writes it in full, e.g. "Saturday 19 December".
export function dateLong(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  const part = (options: Intl.DateTimeFormatOptions): string =>
    new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(d);
  return `${part({ weekday: 'long' })} ${d.getUTCDate()} ${part({ month: 'long' })}`;
}
