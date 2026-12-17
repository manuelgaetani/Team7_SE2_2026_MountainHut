import type { APIRequestContext, APIResponse } from '@playwright/test';
import {
  alertsOfHike,
  expect,
  lateHike,
  overdueSubject,
  returnedSubject,
  staffAlerts,
  test,
  waitForAlert,
} from '../../fixtures/hike-alerts.js';
import { hikeAlerts } from '../../fixtures/db.js';
import { emailCountAbout, waitForEmailsAbout } from '../../fixtures/mailpit.js';

// MH-24 — Identify overdue hikers, through the API: the alerts raised by the check that runs every
// minute, their emails to every employee and warden, and the pop-ups the staff list and close.

const dismiss = (client: APIRequestContext, id: number | string): Promise<APIResponse> =>
  client.post(`/api/staff/hike-alerts/${id}/dismiss`);

// Each test waits for the check of the next minute, sometimes twice.
test.describe.configure({ timeout: 180_000 });

test.describe('MH-24: Identify overdue hikers', () => {
  test.describe('Who can see and close the alerts (R11)', () => {
    test('needs a session (401)', async ({ request }) => {
      for (const res of [await request.get('/api/staff/hike-alerts'), await dismiss(request, 1)]) {
        expect(res.status()).toBe(401);
        expect((await res.json()).message).toBe('Not authenticated');
      }
    });

    test('a hiker cannot (403)', async ({ hiker }) => {
      for (const res of [
        await hiker.client.get('/api/staff/hike-alerts'),
        await dismiss(hiker.client, 1),
      ]) {
        expect(res.status()).toBe(403);
        expect((await res.json()).message).toBe('Operation not allowed for your role');
      }
    });

    test('employees and wardens list their pop-ups (200)', async ({
      employeeRequest,
      wardenRequest,
    }) => {
      for (const client of [employeeRequest, wardenRequest]) {
        expect(Array.isArray(await staffAlerts(client))).toBe(true);
      }
    });

    test('closing an alert that does not exist is 404, a bad id 400', async ({
      employeeRequest,
    }) => {
      const missing = await dismiss(employeeRequest, 2_000_000_000);
      expect(missing.status()).toBe(404);
      expect((await missing.json()).message).toBe('Alert not found');
      const bad = await dismiss(employeeRequest, 'abc');
      expect(bad.status()).toBe(400);
      expect((await bad.json()).message).toBe('Validation failed (numeric string is expected)');
    });
  });

  test.describe('An overdue hiker', () => {
    test('2 hours after the expected return: one alert, a pop-up and an email for every employee and warden (R2, R6, R9)', async ({
      request,
      hiker,
      employeeUser,
      wardenUser,
      employeeRequest,
      wardenRequest,
    }) => {
      const id = lateHike(hiker, 125);

      const alert = await waitForAlert(employeeRequest, id, 'OVERDUE');
      expect(alert).toEqual({
        id: expect.any(Number),
        kind: 'OVERDUE',
        hoursOverdue: 2,
        createdAt: expect.any(String),
        hike: {
          id,
          destination: expect.stringMatching(/^Monte Vettore /),
          returnDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
          returnTime: expect.stringMatching(/^\d{2}:\d{2}$/),
          completedAt: null,
        },
        hiker: { fullName: hiker.user.fullName, phone: hiker.user.phone },
      });
      expect((await alertsOfHike(wardenRequest, id)).map((a) => a.id)).toEqual([alert.id]);
      expect(hikeAlerts(id)).toEqual([
        { id: alert.id, kind: 'OVERDUE', hoursOverdue: 2, skipped: false },
      ]);

      for (const staff of [employeeUser, wardenUser]) {
        const [email] = await waitForEmailsAbout(
          request,
          staff.email,
          overdueSubject(hiker.user.fullName, 2),
        );
        expect(email.Text).toContain(`Mobile: ${hiker.user.phone}`);
        expect(email.Text).toContain(`Destination: ${alert.hike.destination}`);
        expect(email.Text).toMatch(/Open the registered hikes: \S+\/staff\/hikes/);
      }
    });

    test('a staff member closes the pop-up for themselves only (R10)', async ({
      hiker,
      employeeRequest,
      wardenRequest,
    }) => {
      const id = lateHike(hiker, 125);
      const alert = await waitForAlert(employeeRequest, id, 'OVERDUE');
      await waitForAlert(wardenRequest, id, 'OVERDUE');

      expect((await dismiss(employeeRequest, alert.id)).status()).toBe(204);
      expect((await dismiss(employeeRequest, alert.id)).status()).toBe(204);

      expect(await alertsOfHike(employeeRequest, id)).toEqual([]);
      expect((await alertsOfHike(wardenRequest, id)).map((a) => a.id)).toEqual([alert.id]);
    });

    test('found late only now: the current hour is sent, the missed ones are skipped (R4)', async ({
      request,
      hiker,
      employeeUser,
      employeeRequest,
    }) => {
      const id = lateHike(hiker, 4 * 60 + 30);

      const alert = await waitForAlert(employeeRequest, id, 'OVERDUE');
      expect(alert.hoursOverdue).toBe(4);
      expect((await alertsOfHike(employeeRequest, id)).map((a) => a.id)).toEqual([alert.id]);
      const stored = hikeAlerts(id);
      expect(stored.map(({ hoursOverdue, skipped }) => ({ hoursOverdue, skipped }))).toEqual([
        { hoursOverdue: 2, skipped: true },
        { hoursOverdue: 3, skipped: true },
        { hoursOverdue: 4, skipped: false },
      ]);

      // Only the current hour is emailed, once its email has come the others never will.
      const name = hiker.user.fullName;
      await waitForEmailsAbout(request, employeeUser.email, overdueSubject(name, 4));
      for (const hours of [2, 3]) {
        expect(
          await emailCountAbout(request, employeeUser.email, overdueSubject(name, hours)),
        ).toBe(0);
      }

      // A skipped hour is no pop-up: it cannot be closed.
      const res = await dismiss(employeeRequest, stored[0].id);
      expect(res.status()).toBe(404);
      expect((await res.json()).message).toBe('Alert not found');
    });

    test('no alert for a completed hike, one less than 2 hours late, or one back 24 hours ago (R3, R5)', async ({
      hiker,
      employeeRequest,
    }) => {
      const completed = lateHike(hiker, 125, 'Monte Bove');
      expect((await hiker.client.post(`/api/hikes/${completed}/complete`)).status()).toBe(200);
      const notYet = lateHike(hiker, 100, 'Pizzo Berro');
      const tooOld = lateHike(hiker, 25 * 60, 'Monte Porche');
      // Late as the others are not: once its alert is there, the check has seen them all.
      const control = lateHike(hiker, 125);

      await waitForAlert(employeeRequest, control, 'OVERDUE');

      for (const id of [completed, notYet, tooOld]) {
        expect(hikeAlerts(id)).toEqual([]);
        expect(await alertsOfHike(employeeRequest, id)).toEqual([]);
      }
    });

    test('the late hiker completes the hike: the late pop-up goes and "hiker back" comes at once (R8, R9)', async ({
      request,
      hiker,
      employeeUser,
      employeeRequest,
    }) => {
      const id = lateHike(hiker, 125);
      await waitForAlert(employeeRequest, id, 'OVERDUE');

      const res = await hiker.client.post(`/api/hikes/${id}/complete`);
      expect(res.status()).toBe(200);
      expect((await res.json()).cancelled).toBe(false);
      // The late pop-up goes at once. The completion raises the "hiker back" alert right after it
      // commits, without waiting for it, so that one may already be in the list.
      const now = await alertsOfHike(employeeRequest, id);
      expect(now.filter((a) => a.kind === 'OVERDUE')).toEqual([]);

      const back = await waitForAlert(employeeRequest, id, 'RETURNED');
      expect(back.hoursOverdue).toBeNull();
      expect(back.hike.completedAt).toEqual(expect.any(String));
      expect(back.hiker.fullName).toBe(hiker.user.fullName);
      expect(hikeAlerts(id).map((a) => a.kind)).toEqual(['OVERDUE', 'RETURNED']);

      const [email] = await waitForEmailsAbout(
        request,
        employeeUser.email,
        returnedSubject(hiker.user.fullName),
      );
      expect(email.Text).toContain('has marked the hike as completed');
      expect(email.Text).toContain('No further alerts will be sent for this hike.');
    });
  });
});
