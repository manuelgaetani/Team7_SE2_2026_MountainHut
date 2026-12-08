import { Injectable, Logger } from '@nestjs/common';
import { AppConfig } from '../../config/app-config.js';
import { HikeAlertNotifier } from '../../hikes/application/hike-alert-notifier.port.js';
import { TransactionContext } from '../../infrastructure/prisma/transaction-context.js';
import { NotificationService } from '../notification.service.js';

// MH-24: loads the alert, its hike and hiker, and emails it to every staff member (employees and
// wardens), one email each, each attempt recorded with the alert.
@Injectable()
export class HikeAlertAdapter extends HikeAlertNotifier {
  private readonly logger = new Logger(HikeAlertAdapter.name);

  constructor(
    private readonly context: TransactionContext,
    private readonly notifications: NotificationService,
    private readonly config: AppConfig,
  ) {
    super();
  }

  async notify(alertId: number): Promise<void> {
    try {
      const db = this.context.client();
      const alert = await db.hikeAlert.findUnique({
        where: { id: alertId },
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
      // A skipped hour is recorded only so it is never raised: nothing to send.
      if (!alert || alert.skipped) return;

      const staff = await db.user.findMany({
        where: { role: { in: ['EMPLOYEE', 'WARDEN'] } },
        select: { id: true, email: true },
        orderBy: { id: 'asc' },
      });
      const data = {
        kind: alert.kind,
        hoursOverdue: alert.hoursOverdue,
        hikerName: alert.hike.hiker.fullName,
        hikerPhone: alert.hike.hiker.phone,
        destination: alert.hike.destination,
        // TIMESTAMP without time zone read as a UTC Date with the hut's wall clock.
        returnAt: alert.hike.returnAt.toISOString().slice(0, 16),
        completedAt: alert.hike.completedAt,
        timeZone: this.config.bookingTimeZone,
        link: `${this.config.webUrl}/staff/hikes`,
      };
      for (const member of staff) {
        await this.notifications.sendHikeAlert(
          { userId: member.id, email: member.email },
          alertId,
          data,
        );
      }
    } catch (err) {
      this.logger.error(`Emails of hike alert ${alertId} not sent`, err);
    }
  }
}
