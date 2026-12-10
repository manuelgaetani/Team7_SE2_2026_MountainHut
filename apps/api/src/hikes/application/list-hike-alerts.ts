import { Injectable } from '@nestjs/common';
import type { StaffHikeAlert } from '@mountain-hut/shared';
import { HikeAlertsRepository } from './hike-alerts.repository.port.js';

// MH-24: the pop-ups a staff member still has to see, the latest first. The web app asks for them
// periodically (polling), so a member who signs in later sees the alerts raised meanwhile.
@Injectable()
export class ListHikeAlerts {
  constructor(private readonly alerts: HikeAlertsRepository) {}

  execute(userId: number): Promise<StaffHikeAlert[]> {
    return this.alerts.findForStaff(userId);
  }
}
