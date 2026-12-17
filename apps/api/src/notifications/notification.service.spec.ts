import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../infrastructure/prisma/prisma.service.js';
import { Mailer } from './mailer.js';
import { NotificationService } from './notification.service.js';
import type { BookingConfirmationData } from './templates/booking-confirmation.js';
import type { HikeAlertData } from './templates/hike-alert.js';

describe('NotificationService', () => {
  let service: NotificationService;
  const mailer = { send: vi.fn() };
  const prisma = { notification: { create: vi.fn() } };

  const booking: BookingConfirmationData = {
    fullName: 'Anna Rossi',
    bookingId: 42,
    date: '2026-11-14',
    startTime: '12:30',
    endTime: '13:30',
    partySize: 4,
    requirements: [],
    tables: [{ tableNumber: 2, assignedSeats: 4 }],
  };
  const recipient = { userId: 7, email: 'anna@example.com' };

  beforeEach(async () => {
    vi.resetAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        NotificationService,
        { provide: Mailer, useValue: mailer },
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();
    service = module.get(NotificationService);
  });

  describe('sendBookingConfirmation', () => {
    it('sends the confirmation to the hiker', async () => {
      mailer.send.mockResolvedValue(undefined);

      await service.sendBookingConfirmation(recipient, booking);

      expect(mailer.send).toHaveBeenCalledOnce();
      expect(mailer.send).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'anna@example.com',
          subject: expect.stringContaining('Booking n. 42 confirmed'),
          text: expect.stringContaining('Hi Anna'),
          html: expect.stringContaining('Hi Anna'),
        }),
      );
    });

    it('records the email as sent', async () => {
      mailer.send.mockResolvedValue(undefined);

      const status = await service.sendBookingConfirmation(recipient, booking);

      expect(status).toBe('SENT');
      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: {
          type: 'BOOKING_CONFIRMATION',
          recipient: 'anna@example.com',
          subject: expect.stringContaining('Booking n. 42 confirmed'),
          status: 'SENT',
          error: null,
          userId: 7,
          bookingId: 42,
        },
      });
    });

    it('does not throw when the SMTP server fails, and records the failure', async () => {
      mailer.send.mockRejectedValue(new Error('connect ECONNREFUSED 127.0.0.1:1025'));

      const status = await service.sendBookingConfirmation(recipient, booking);

      expect(status).toBe('FAILED');
      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          status: 'FAILED',
          error: 'connect ECONNREFUSED 127.0.0.1:1025',
          // A failed email must lead back to its booking.
          bookingId: 42,
        }),
      });
    });

    it('records the reasons of an error without message', async () => {
      // What Nodemailer throws when no address of the SMTP host accepts the connection.
      mailer.send.mockRejectedValue(
        new AggregateError(
          [
            new Error('connect ECONNREFUSED ::1:1025'),
            new Error('connect ECONNREFUSED 127.0.0.1:1025'),
          ],
          '',
        ),
      );

      await service.sendBookingConfirmation(recipient, booking);

      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          error: 'connect ECONNREFUSED ::1:1025; connect ECONNREFUSED 127.0.0.1:1025',
        }),
      });
    });

    it('does not throw when the notification cannot be recorded', async () => {
      mailer.send.mockResolvedValue(undefined);
      prisma.notification.create.mockRejectedValue(new Error('database down'));

      await expect(service.sendBookingConfirmation(recipient, booking)).resolves.toBe('SENT');
    });

    it('sends nothing to a hiker without email', async () => {
      const status = await service.sendBookingConfirmation({ userId: 7, email: null }, booking);

      expect(status).toBe('SKIPPED');
      expect(mailer.send).not.toHaveBeenCalled();
      expect(prisma.notification.create).not.toHaveBeenCalled();
    });

    it('records the email of a hiker without account', async () => {
      mailer.send.mockResolvedValue(undefined);

      await service.sendBookingConfirmation({ userId: null, email: 'anna@example.com' }, booking);

      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ userId: null, bookingId: 42 }),
      });
    });

    it('records the failure when the error is not an Error object', async () => {
      mailer.send.mockRejectedValue('timeout');

      const status = await service.sendBookingConfirmation(recipient, booking);

      expect(status).toBe('FAILED');
      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ status: 'FAILED', error: 'timeout' }),
      });
    });

    it('sends nothing to a hiker with an empty email', async () => {
      const status = await service.sendBookingConfirmation({ userId: 7, email: '' }, booking);

      expect(status).toBe('SKIPPED');
      expect(mailer.send).not.toHaveBeenCalled();
    });
  });

  // MH-07: the email with the link to set a new password.
  describe('sendPasswordReset', () => {
    const reset = {
      link: 'http://localhost:3000/reset-password?token=abc',
      expiresAt: new Date('2026-11-19T10:00:00.000Z'),
    };

    it('sends the email with the link to the user', async () => {
      mailer.send.mockResolvedValue(undefined);

      await service.sendPasswordReset(recipient, reset);

      expect(mailer.send).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'anna@example.com',
          subject: 'Reset your Mountain Hut password',
          text: expect.stringContaining(reset.link),
        }),
      );
    });

    it('records the email as a PASSWORD_RESET without booking and without the link', async () => {
      mailer.send.mockResolvedValue(undefined);

      const status = await service.sendPasswordReset(recipient, reset);

      expect(status).toBe('SENT');
      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: 'PASSWORD_RESET',
          recipient: 'anna@example.com',
          status: 'SENT',
          userId: 7,
          bookingId: null,
        }),
      });
      expect(JSON.stringify(prisma.notification.create.mock.calls)).not.toContain('token=abc');
    });

    it('does not throw when the SMTP server fails, and records the failure', async () => {
      mailer.send.mockRejectedValue(new Error('SMTP down'));

      const status = await service.sendPasswordReset(recipient, reset);

      expect(status).toBe('FAILED');
      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ type: 'PASSWORD_RESET', status: 'FAILED' }),
      });
    });
  });

  // MH-06: the hiker is told by email that the booking has been changed.
  describe('sendBookingChange', () => {
    it('sends the change email to the hiker', async () => {
      mailer.send.mockResolvedValue(undefined);

      await service.sendBookingChange(recipient, booking);

      expect(mailer.send).toHaveBeenCalledOnce();
      expect(mailer.send).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'anna@example.com',
          subject: expect.stringContaining('Booking n. 42 changed'),
        }),
      );
    });

    it('records the email as a sent booking change', async () => {
      mailer.send.mockResolvedValue(undefined);

      const status = await service.sendBookingChange(recipient, booking);

      expect(status).toBe('SENT');
      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ type: 'BOOKING_CHANGE', status: 'SENT', bookingId: 42 }),
      });
    });

    it('does not throw when the SMTP server fails, and records the failure', async () => {
      mailer.send.mockRejectedValue(new Error('SMTP down'));

      const status = await service.sendBookingChange(recipient, booking);

      expect(status).toBe('FAILED');
      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: 'BOOKING_CHANGE',
          status: 'FAILED',
          error: 'SMTP down',
        }),
      });
    });

    it('sends nothing to a hiker without email', async () => {
      const status = await service.sendBookingChange({ userId: 7, email: null }, booking);

      expect(status).toBe('SKIPPED');
      expect(mailer.send).not.toHaveBeenCalled();
    });
  });

  // MH-24: one email per staff member for each hike alert, recorded with the alert (R6, R7).
  describe('sendHikeAlert', () => {
    const staffMember = { userId: 3, email: 'warden@example.com' };
    const alert: HikeAlertData = {
      kind: 'OVERDUE',
      hoursOverdue: 3,
      hikerName: 'Anna Bianchi',
      hikerPhone: '+39 333 111 2222',
      destination: 'Monte Vettore',
      returnAt: '2026-12-11T18:00',
      completedAt: null,
      timeZone: 'Europe/Rome',
      link: 'https://hut.example.com/staff/hikes',
    };

    it('emails the OVERDUE alert and records it as HIKE_OVERDUE with the alert', async () => {
      mailer.send.mockResolvedValue(undefined);

      const status = await service.sendHikeAlert(staffMember, 31, alert);

      expect(status).toBe('SENT');
      expect(mailer.send).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'warden@example.com',
          subject: '[EMERGENCY] Missing hiker: Anna Bianchi is 3 hours late',
        }),
      );
      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: {
          type: 'HIKE_OVERDUE',
          recipient: 'warden@example.com',
          subject: '[EMERGENCY] Missing hiker: Anna Bianchi is 3 hours late',
          status: 'SENT',
          error: null,
          userId: 3,
          bookingId: null,
          hikeAlertId: 31,
        },
      });
    });

    it('records the RETURNED alert as HIKE_RETURNED', async () => {
      mailer.send.mockResolvedValue(undefined);

      await service.sendHikeAlert(staffMember, 32, {
        ...alert,
        kind: 'RETURNED',
        hoursOverdue: null,
        completedAt: new Date('2026-12-11T19:40:00.000Z'),
      });

      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: 'HIKE_RETURNED',
          subject: 'Hiker back: Anna Bianchi has completed the hike',
          hikeAlertId: 32,
        }),
      });
    });

    it('records a failed email as FAILED and does not try again (R7)', async () => {
      mailer.send.mockRejectedValue(new Error('SMTP down'));

      await expect(service.sendHikeAlert(staffMember, 31, alert)).resolves.toBe('FAILED');
      expect(mailer.send).toHaveBeenCalledOnce();
      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: 'HIKE_OVERDUE',
          status: 'FAILED',
          error: 'SMTP down',
          hikeAlertId: 31,
        }),
      });
    });

    it('sends nothing to a staff member without email', async () => {
      const status = await service.sendHikeAlert({ userId: 3, email: null }, 31, alert);

      expect(status).toBe('SKIPPED');
      expect(mailer.send).not.toHaveBeenCalled();
    });
  });
});
