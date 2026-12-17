import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../../config/app-config.js';
import type { TransactionContext } from '../../infrastructure/prisma/transaction-context.js';
import type { NotificationService } from '../notification.service.js';
import { HikeAlertAdapter } from './hike-alert.adapter.js';

// MH-24 white box: each alert is emailed to the staff, one email per member, each attempt recorded
// with the alert (R6, R8). Story notes: "an email to the warden"; team decision: every employee
// and warden gets it (see Clarifications in the story document). A skipped hour sends nothing
// (R4), and the notifier never rejects: the alert is already stored (R7).

describe('HikeAlertAdapter', () => {
  const client = {
    hikeAlert: { findUnique: vi.fn() },
    user: { findMany: vi.fn() },
  };
  const context = { client: () => client };
  const notifications = { sendHikeAlert: vi.fn() };
  const config = { bookingTimeZone: 'Europe/Rome', webUrl: 'https://hut.example.com' };
  let adapter: HikeAlertAdapter;

  const hike = {
    destination: 'Monte Vettore',
    returnAt: new Date('2026-12-11T18:00:00.000Z'),
    completedAt: null,
    hiker: { fullName: 'Anna Bianchi', phone: '+39 333 111 2222' },
  };
  const overdue = { kind: 'OVERDUE', hoursOverdue: 3, skipped: false, hike };
  const staff = [
    { id: 2, email: 'employee@example.com' },
    { id: 3, email: 'warden@example.com' },
  ];

  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    client.user.findMany.mockResolvedValue(staff);
    notifications.sendHikeAlert.mockResolvedValue('SENT');
    adapter = new HikeAlertAdapter(
      context as unknown as TransactionContext,
      notifications as unknown as NotificationService,
      config as unknown as AppConfig,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads the alert with its hike and hiker', async () => {
    client.hikeAlert.findUnique.mockResolvedValue(overdue);
    await adapter.notify(31);
    expect(client.hikeAlert.findUnique).toHaveBeenCalledWith({
      where: { id: 31 },
      select: {
        kind: true,
        hoursOverdue: true,
        skipped: true,
        hike: {
          select: {
            destination: true,
            returnAt: true,
            completedAt: true,
            hiker: { select: { fullName: true, phone: true } },
          },
        },
      },
    });
  });

  it('emails every employee and warden, one email each', async () => {
    client.hikeAlert.findUnique.mockResolvedValue(overdue);
    await adapter.notify(31);

    expect(client.user.findMany).toHaveBeenCalledWith({
      where: { role: { in: ['EMPLOYEE', 'WARDEN'] } },
      select: { id: true, email: true },
      orderBy: { id: 'asc' },
    });
    expect(notifications.sendHikeAlert).toHaveBeenCalledTimes(2);
    expect(notifications.sendHikeAlert.mock.calls.map((call) => call[0] as object)).toEqual([
      { userId: 2, email: 'employee@example.com' },
      { userId: 3, email: 'warden@example.com' },
    ]);
  });

  it('sends the OVERDUE data with the hut-clock return and the staff hikes link', async () => {
    client.hikeAlert.findUnique.mockResolvedValue(overdue);
    await adapter.notify(31);
    expect(notifications.sendHikeAlert).toHaveBeenCalledWith(
      { userId: 2, email: 'employee@example.com' },
      31,
      {
        kind: 'OVERDUE',
        hoursOverdue: 3,
        hikerName: 'Anna Bianchi',
        hikerPhone: '+39 333 111 2222',
        destination: 'Monte Vettore',
        returnAt: '2026-12-11T18:00',
        completedAt: null,
        timeZone: 'Europe/Rome',
        link: 'https://hut.example.com/staff/hikes',
      },
    );
  });

  it('sends the RETURNED data with the completion time', async () => {
    const completedAt = new Date('2026-12-11T19:40:00.000Z');
    client.hikeAlert.findUnique.mockResolvedValue({
      kind: 'RETURNED',
      hoursOverdue: null,
      skipped: false,
      hike: { ...hike, completedAt },
    });
    await adapter.notify(32);
    expect(notifications.sendHikeAlert).toHaveBeenCalledWith(
      expect.anything(),
      32,
      expect.objectContaining({ kind: 'RETURNED', hoursOverdue: null, completedAt }),
    );
  });

  it('sends nothing for a skipped hour', async () => {
    client.hikeAlert.findUnique.mockResolvedValue({ ...overdue, skipped: true });
    await adapter.notify(31);
    expect(client.user.findMany).not.toHaveBeenCalled();
    expect(notifications.sendHikeAlert).not.toHaveBeenCalled();
  });

  it('sends nothing for an alert that does not exist', async () => {
    client.hikeAlert.findUnique.mockResolvedValue(null);
    await adapter.notify(999);
    expect(notifications.sendHikeAlert).not.toHaveBeenCalled();
  });

  it('sends nothing when there is no staff account', async () => {
    client.hikeAlert.findUnique.mockResolvedValue(overdue);
    client.user.findMany.mockResolvedValue([]);
    await adapter.notify(31);
    expect(notifications.sendHikeAlert).not.toHaveBeenCalled();
  });

  it('never rejects, and logs when the data cannot be read', async () => {
    client.hikeAlert.findUnique.mockRejectedValue(new Error('database down'));
    await expect(adapter.notify(31)).resolves.toBeUndefined();
    expect(Logger.prototype.error).toHaveBeenCalledWith(
      'Emails of hike alert 31 not sent',
      expect.any(Error),
    );
  });
});
