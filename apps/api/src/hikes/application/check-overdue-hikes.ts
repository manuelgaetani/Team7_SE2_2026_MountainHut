import { Injectable, Logger } from '@nestjs/common';
import { HIKE_OVERDUE_CATCH_UP_HOURS } from '@mountain-hut/shared';
import { AppConfig } from '../../config/app-config.js';
import { UnitOfWork } from '../../shared-kernel/unit-of-work.js';
import { planOverdueAlert } from '../domain/hike-overdue-policy.js';
import { localMoment } from '../domain/hike-registration-policy.js';
import { instantOf } from '../domain/hut-instant.js';
import { HikeAlertNotifier } from './hike-alert-notifier.port.js';
import { HikeAlertsRepository } from './hike-alerts.repository.port.js';
import { HikesRepository } from './hikes.repository.port.js';

const HOUR_MS = 60 * 60 * 1000;
// The candidates are read on the hut's wall clock, which can be up to a few hours away from the
// real hours counted by planOverdueAlert (time zone and daylight saving): one more hour on each
// side, then planOverdueAlert decides.
const WINDOW_MARGIN_MS = 2 * HOUR_MS;

// What one run of the check raised.
export interface OverdueCheckResult {
  overdueAlerts: number[];
  returnedAlerts: number[];
}

// MH-24: run every minute. Raises the OVERDUE alert of each open hike that has reached a new hour
// after its expected return, and the RETURNED alert of each hike completed after being alerted;
// each alert is then emailed to the staff and shown to them as a pop-up.
@Injectable()
export class CheckOverdueHikes {
  private readonly logger = new Logger(CheckOverdueHikes.name);

  constructor(
    private readonly uow: UnitOfWork,
    private readonly hikes: HikesRepository,
    private readonly alerts: HikeAlertsRepository,
    private readonly notifier: HikeAlertNotifier,
    private readonly config: AppConfig,
  ) {}

  async execute(now: Date): Promise<OverdueCheckResult> {
    const overdueAlerts = await this.raiseOverdueAlerts(now);
    const returnedAlerts = await this.raiseReturnedAlerts(now);
    // Emails after the commits: an SMTP problem never undoes an alert, and the pop-ups are there.
    for (const alertId of [...overdueAlerts, ...returnedAlerts]) {
      await this.notifier.notify(alertId);
    }
    return { overdueAlerts, returnedAlerts };
  }

  // Only the RETURNED alerts, at once: MH-22 calls it after a completion so the staff do not wait
  // for the next minute. The minute check stays, and raises what this missed (a stop, an error).
  async executeReturned(now: Date): Promise<number[]> {
    const returnedAlerts = await this.raiseReturnedAlerts(now);
    for (const alertId of returnedAlerts) {
      await this.notifier.notify(alertId);
    }
    return returnedAlerts;
  }

  private async raiseOverdueAlerts(now: Date): Promise<number[]> {
    const timeZone = this.config.bookingTimeZone;
    const from = new Date(now.getTime() - HIKE_OVERDUE_CATCH_UP_HOURS * HOUR_MS - WINDOW_MARGIN_MS);
    const to = new Date(now.getTime() + WINDOW_MARGIN_MS);
    const candidates = await this.alerts.findOverdueCandidates(
      localMoment(from, timeZone),
      localMoment(to, timeZone),
    );

    const raised: number[] = [];
    for (const candidate of candidates) {
      // Read without the lock first, so the hikes with nothing to raise cost no transaction.
      const due = planOverdueAlert(
        instantOf(candidate.returnAt, timeZone),
        now,
        candidate.lastHours,
      );
      if (!due) continue;
      try {
        const alertId = await this.uow.run(async () => {
          // The lock orders this with the completion of the hike (MH-22) and with another run of
          // the check, then the decision is taken again on what is stored now.
          const hike = await this.hikes.lockHike(candidate.hikeId);
          if (!hike || hike.completedAt !== null) return null;
          const lastHours = await this.alerts.findLastOverdueHours(hike.id);
          const plan = planOverdueAlert(instantOf(hike.returnAt, timeZone), now, lastHours);
          if (!plan) return null;
          for (const hour of plan.skippedHours) {
            await this.alerts.createOverdue(hike.id, hour, true, now);
          }
          return this.alerts.createOverdue(hike.id, plan.hoursOverdue, false, now);
        });
        if (alertId !== null) raised.push(alertId);
      } catch (err) {
        // One hike that fails must not stop the alerts of the others.
        this.logger.error(`Overdue alert of hike ${candidate.hikeId} not raised`, err);
      }
    }
    return raised;
  }

  private async raiseReturnedAlerts(now: Date): Promise<number[]> {
    const since = new Date(now.getTime() - HIKE_OVERDUE_CATCH_UP_HOURS * HOUR_MS);
    const hikeIds = await this.alerts.findReturnedCandidates(since);

    const raised: number[] = [];
    for (const hikeId of hikeIds) {
      try {
        const alertId = await this.uow.run(async () => {
          const hike = await this.hikes.lockHike(hikeId);
          if (!hike || hike.completedAt === null || hike.cancelled) return null;
          if (await this.alerts.hasReturnedAlert(hikeId)) return null;
          return this.alerts.createReturned(hikeId, now);
        });
        if (alertId !== null) raised.push(alertId);
      } catch (err) {
        this.logger.error(`Returned alert of hike ${hikeId} not raised`, err);
      }
    }
    return raised;
  }
}
