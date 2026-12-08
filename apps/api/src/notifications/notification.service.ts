import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../infrastructure/prisma/prisma.service.js';
import type { NotificationType } from '../generated/prisma/client.js';
import { Mailer } from './mailer.js';
import type { EmailContent } from './templates/booking-confirmation.js';
import { bookingChangeEmail, bookingConfirmationEmail } from './templates/booking-confirmation.js';
import type { BookingConfirmationData } from './templates/booking-confirmation.js';
import { hikeAlertEmail } from './templates/hike-alert.js';
import type { HikeAlertData } from './templates/hike-alert.js';
import { passwordResetEmail } from './templates/password-reset.js';
import type { PasswordResetData } from './templates/password-reset.js';

export interface Recipient {
  userId: number | null;
  // A hiker without an account has no email.
  email: string | null;
}

// SKIPPED: the hiker has no email, the staff contacts them by phone.
export type DeliveryStatus = 'SENT' | 'FAILED' | 'SKIPPED';

// Nodemailer throws an AggregateError with an empty message when no address of the SMTP host
// accepts the connection: the reasons are in the inner errors.
function errorMessage(err: unknown): string {
  if (err instanceof AggregateError && !err.message) {
    return err.errors.map(errorMessage).join('; ');
  }
  return err instanceof Error ? err.message : String(err);
}

// Sends the emails of the system and records each attempt in the `notifications` table.
//
// Call it only AFTER the database transaction has been committed: the methods never throw,
// so an SMTP problem can never undo a valid booking.
//
// TODO: retry FAILED emails with a scheduled job. It needs the email body,
// `attempts` and `nextRetryAt` on the `notifications` table, plus an atomic claim to avoid
// double sends.
@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    private readonly mailer: Mailer,
    private readonly prisma: PrismaService,
  ) {}

  sendBookingConfirmation(
    recipient: Recipient,
    booking: BookingConfirmationData,
  ): Promise<DeliveryStatus> {
    return this.deliver(
      'BOOKING_CONFIRMATION',
      recipient,
      bookingConfirmationEmail(booking),
      booking.bookingId,
    );
  }

  // MH-07: the link is not recorded, only the attempt.
  sendPasswordReset(recipient: Recipient, data: PasswordResetData): Promise<DeliveryStatus> {
    return this.deliver('PASSWORD_RESET', recipient, passwordResetEmail(data), null);
  }
  sendBookingChange(
    recipient: Recipient,
    booking: BookingConfirmationData,
  ): Promise<DeliveryStatus> {
    return this.deliver(
      'BOOKING_CHANGE',
      recipient,
      bookingChangeEmail(booking),
      booking.bookingId,
    );
  }

  // MH-24: a hike alert to one staff member; the attempt is recorded with the alert.
  sendHikeAlert(
    recipient: Recipient,
    alertId: number,
    data: HikeAlertData,
  ): Promise<DeliveryStatus> {
    return this.deliver(
      data.kind === 'OVERDUE' ? 'HIKE_OVERDUE' : 'HIKE_RETURNED',
      recipient,
      hikeAlertEmail(data),
      null,
      alertId,
    );
  }

  private async deliver(
    type: NotificationType,
    recipient: Recipient,
    content: EmailContent,
    bookingId: number | null,
    hikeAlertId?: number,
  ): Promise<DeliveryStatus> {
    if (!recipient.email) return 'SKIPPED';

    let status: 'SENT' | 'FAILED' = 'SENT';
    let error: string | null = null;
    try {
      await this.mailer.send({ to: recipient.email, ...content });
    } catch (err) {
      status = 'FAILED';
      error = errorMessage(err);
      this.logger.warn(`Email ${type} to user ${recipient.userId} not sent: ${error}`);
    }

    try {
      await this.prisma.notification.create({
        data: {
          type,
          recipient: recipient.email,
          subject: content.subject,
          status,
          error,
          userId: recipient.userId,
          bookingId,
          ...(hikeAlertId === undefined ? {} : { hikeAlertId }),
        },
      });
    } catch (err) {
      this.logger.error(`Email ${type} to user ${recipient.userId} not recorded`, err);
    }
    return status;
  }
}
