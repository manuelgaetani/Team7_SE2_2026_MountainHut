import type { APIResponse } from '@playwright/test';
import {
  VEGAN,
  book,
  dismiss,
  expect,
  hikerChange,
  listUpdates,
  staffChange,
  test,
  updatesOf,
} from '../../fixtures/booking-updates.js';
import { slotStart, startSlot } from '../../fixtures/db.js';

// MH-14 — Receive updates, over HTTP: every change of a booking is stored with who made it and
// what it was before and after; the hiker reads the changes of their bookings that can still be
// re-planned, and closes them.

async function refused(res: APIResponse, status: number, message: string): Promise<void> {
  expect(res.status()).toBe(status);
  expect((await res.json()).message).toBe(message);
}

const NOT_FOUND = 'Booking update not found';

test.describe('MH-14: Receive updates', () => {
  test.describe('Who reads and closes them (R5)', () => {
    test('needs a session (401)', async ({ request }) => {
      await refused(await listUpdates(request), 401, 'Not authenticated');
      await refused(await dismiss(request, 1), 401, 'Not authenticated');
    });

    test('is for hikers: the staff cannot (403)', async ({ employeeRequest, wardenRequest }) => {
      const forbidden = 'Operation not allowed for your role';
      for (const client of [employeeRequest, wardenRequest]) {
        await refused(await listUpdates(client), 403, forbidden);
        await refused(await dismiss(client, 1), 403, forbidden);
      }
    });

    test('a hiker without changes has none', async ({ hiker, slot }) => {
      await book(hiker, slot([4]), 2);
      expect(await updatesOf(hiker)).toEqual([]);
    });

    test('another hiker neither sees nor closes them (404)', async ({
      hiker,
      loggedInRequest,
      employeeRequest,
      slot,
    }) => {
      const id = await book(hiker, slot([4]), 2);
      await staffChange(employeeRequest, id, { partySize: 3 });
      const [update] = await updatesOf(hiker);

      const others = await listUpdates(loggedInRequest);
      expect(others.status()).toBe(200);
      expect(await others.json()).toEqual([]);
      await refused(await dismiss(loggedInRequest, update!.id), 404, NOT_FOUND);

      expect((await updatesOf(hiker)).map((u) => u.id)).toEqual([update!.id]);
    });

    test('an unknown update (404) and an id that is not a number (400)', async ({ hiker }) => {
      await refused(await dismiss(hiker.client, 2_000_000_000), 404, NOT_FOUND);
      expect((await dismiss(hiker.client, 'abc')).status()).toBe(400);
    });
  });

  test.describe('A change made by the staff (R1, R2, R6)', () => {
    test('is stored with who made it, before and after', async ({
      hiker,
      employeeRequest,
      slot,
    }) => {
      const slotId = slot([4, 6]);
      const id = await book(hiker, slotId, 3);
      const before = Date.now();

      // 6 people no longer fit at table 1: the party is seated again at table 2.
      await staffChange(employeeRequest, id, { partySize: 6 });

      const updates = await updatesOf(hiker);
      expect(updates).toEqual([
        {
          id: expect.any(Number),
          changedBy: 'STAFF',
          createdAt: expect.any(String),
          booking: { id, date: slotStart(slotId).date, startTime: '19:00', endTime: '21:00' },
          changes: {
            partySize: { before: 3, after: 6 },
            tables: {
              before: [{ tableNumber: 1, assignedSeats: 3 }],
              after: [{ tableNumber: 2, assignedSeats: 6 }],
            },
          },
        },
      ]);
      const at = Date.parse(updates[0]!.createdAt);
      expect(at).toBeGreaterThanOrEqual(before - 5_000);
      expect(at).toBeLessThanOrEqual(Date.now() + 5_000);
    });

    test('by the warden too, with only the parts that changed', async ({
      hiker,
      wardenRequest,
      slot,
    }) => {
      const id = await book(hiker, slot([4]), 2);

      await staffChange(wardenRequest, id, { requirements: [VEGAN] });

      const [update] = await updatesOf(hiker);
      expect(update).toMatchObject({ changedBy: 'STAFF' });
      expect(update!.changes).toEqual({ requirements: { before: [], after: [VEGAN] } });
    });

    test('each change is an update of its own, the latest first', async ({
      hiker,
      employeeRequest,
      slot,
    }) => {
      const id = await book(hiker, slot([6]), 2);

      await staffChange(employeeRequest, id, { partySize: 3 });
      await staffChange(employeeRequest, id, { partySize: 4 });

      expect((await updatesOf(hiker)).map((u) => u.changes.partySize)).toEqual([
        { before: 3, after: 4 },
        { before: 2, after: 3 },
      ]);
    });

    test('a change that leaves the booking as it was, or is refused, stores nothing', async ({
      hiker,
      employeeRequest,
      slot,
    }) => {
      const id = await book(hiker, slot([4]), 2);

      await staffChange(employeeRequest, id, { partySize: 2, requirements: [] });
      expect(
        (
          await employeeRequest.patch(`/api/staff/bookings/${id}`, { data: { partySize: 9 } })
        ).status(),
      ).toBe(409);

      expect(await updatesOf(hiker)).toEqual([]);
    });
  });

  test.describe('A change made by the hiker (R3, R6)', () => {
    test('a move to another slot is stored as made by the hiker', async ({ hiker, slot }) => {
      const from = slot([4]);
      const to = slot([4]);
      const id = await book(hiker, from, 2);

      await hikerChange(hiker, id, { slotId: to });

      const time = { startTime: '19:00', endTime: '21:00' };
      expect(await updatesOf(hiker)).toEqual([
        {
          id: expect.any(Number),
          changedBy: 'HIKER',
          createdAt: expect.any(String),
          booking: { id, date: slotStart(to).date, ...time },
          changes: {
            slot: {
              before: { date: slotStart(from).date, ...time },
              after: { date: slotStart(to).date, ...time },
            },
          },
        },
      ]);
    });

    test('so is a change of the people', async ({ hiker, slot }) => {
      const id = await book(hiker, slot([6]), 2);

      await hikerChange(hiker, id, { partySize: 4 });

      const [update] = await updatesOf(hiker);
      expect(update).toMatchObject({
        changedBy: 'HIKER',
        changes: { partySize: { before: 2, after: 4 } },
      });
    });
  });

  test.describe('Closing an update (R4)', () => {
    test('a closed update does not come back, and cannot be closed twice', async ({
      hiker,
      employeeRequest,
      slot,
    }) => {
      const id = await book(hiker, slot([6]), 2);
      await staffChange(employeeRequest, id, { partySize: 3 });
      await staffChange(employeeRequest, id, { partySize: 4 });
      const [latest, older] = await updatesOf(hiker);

      const closed = await dismiss(hiker.client, older!.id);
      expect(closed.status()).toBe(204);
      expect(await closed.text()).toBe('');

      expect((await updatesOf(hiker)).map((u) => u.id)).toEqual([latest!.id]);
      await refused(await dismiss(hiker.client, older!.id), 404, NOT_FOUND);
    });
  });

  test.describe('Only what can still be re-planned', () => {
    test('the changes of a cancelled booking are not listed', async ({
      hiker,
      employeeRequest,
      slot,
    }) => {
      const id = await book(hiker, slot([4]), 2);
      await staffChange(employeeRequest, id, { partySize: 3 });
      expect(await updatesOf(hiker)).toHaveLength(1);

      expect((await hiker.client.post(`/api/bookings/${id}/cancel`)).status()).toBe(200);

      expect(await updatesOf(hiker)).toEqual([]);
    });

    test('the changes of a slot that has started are not listed', async ({
      hiker,
      employeeRequest,
      slot,
    }) => {
      const slotId = slot([4]);
      const id = await book(hiker, slotId, 2);
      await staffChange(employeeRequest, id, { partySize: 3 });

      startSlot(slotId);

      expect(await updatesOf(hiker)).toEqual([]);
    });
  });
});
