import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { CheckInHike } from './application/check-in-hike.js';
import { CheckOverdueHikes } from './application/check-overdue-hikes.js';
import { CompleteHike } from './application/complete-hike.js';
import { DismissHikeAlert } from './application/dismiss-hike-alert.js';
import { GetHikeEmergency } from './application/get-hike-emergency.js';
import { HikeAlertsRepository } from './application/hike-alerts.repository.port.js';
import { HikesRepository } from './application/hikes.repository.port.js';
import { ListHikeAlerts } from './application/list-hike-alerts.js';
import { ListHikesForStaff } from './application/list-hikes-for-staff.js';
import { ListMyHikes } from './application/list-my-hikes.js';
import { ListPredefinedHikes } from './application/list-predefined-hikes.js';
import { RegisterHike } from './application/register-hike.js';
import { UpdateHikeParty } from './application/update-hike-party.js';
import { OverdueHikesJob } from './infrastructure/overdue-hikes.job.js';
import { PrismaHikeAlertsRepository } from './infrastructure/prisma-hike-alerts.repository.js';
import { PrismaHikesRepository } from './infrastructure/prisma-hikes.repository.js';
import { HikesController } from './presentation/hikes.controller.js';
import { StaffHikeAlertsController } from './presentation/staff-hike-alerts.controller.js';
import { StaffHikesController } from './presentation/staff-hikes.controller.js';
import { WardenHikesController } from './presentation/warden-hikes.controller.js';

// MH-20: hikes registered by the hikers before departure, the hut's list of hikes, and the
// registered hikes seen by the staff. MH-22: the hiker marks a hike as safely completed. MH-23:
// the hiker changes the party until the departure. MH-24: a check every minute alerts the staff
// (pop-up and email) about overdue hikers. MH-25: the warden reads the emergency details of an
// overdue hike.
@Module({
  imports: [AuthModule, NotificationsModule],
  controllers: [
    HikesController,
    StaffHikesController,
    StaffHikeAlertsController,
    WardenHikesController,
  ],
  providers: [
    RegisterHike,
    CompleteHike,
    ListPredefinedHikes,
    ListMyHikes,
    ListHikesForStaff,
    CheckInHike,
    UpdateHikeParty,
    CheckOverdueHikes,
    ListHikeAlerts,
    DismissHikeAlert,
    GetHikeEmergency,
    OverdueHikesJob,
    { provide: HikesRepository, useClass: PrismaHikesRepository },
    { provide: HikeAlertsRepository, useClass: PrismaHikeAlertsRepository },
  ],
})
export class HikesModule {}
