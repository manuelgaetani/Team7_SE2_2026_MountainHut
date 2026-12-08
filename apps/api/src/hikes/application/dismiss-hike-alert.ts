import { Injectable } from '@nestjs/common';
import { DomainError } from '../../shared-kernel/domain-error.js';
import { HikeAlertsRepository } from './hike-alerts.repository.port.js';

// MH-24: a staff member closes the pop-up of an alert, for themselves only. It does not stop the
// following alerts of the hike: only the hiker completing the hike does (MH-22).
@Injectable()
export class DismissHikeAlert {
  constructor(private readonly alerts: HikeAlertsRepository) {}

  // 404 if the alert does not exist or was never sent. Closing a pop-up twice is not an error.
  async execute(userId: number, alertId: number, now: Date): Promise<void> {
    if (!(await this.alerts.dismiss(alertId, userId, now))) {
      throw new DomainError('NOT_FOUND', 'Alert not found');
    }
  }
}
