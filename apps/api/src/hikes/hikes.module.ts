import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CheckInHike } from './application/check-in-hike.js';
import { CompleteHike } from './application/complete-hike.js';
import { HikesRepository } from './application/hikes.repository.port.js';
import { ListHikesForStaff } from './application/list-hikes-for-staff.js';
import { ListMyHikes } from './application/list-my-hikes.js';
import { ListPredefinedHikes } from './application/list-predefined-hikes.js';
import { RegisterHike } from './application/register-hike.js';
import { UpdateHikeParty } from './application/update-hike-party.js';
import { PrismaHikesRepository } from './infrastructure/prisma-hikes.repository.js';
import { HikesController } from './presentation/hikes.controller.js';
import { StaffHikesController } from './presentation/staff-hikes.controller.js';

// MH-20: hikes registered by the hikers before departure, the hut's list of hikes, and the
// registered hikes seen by the staff. MH-22: the hiker marks a hike as safely completed. MH-23:
// the hiker changes the party until the departure.
@Module({
  imports: [AuthModule],
  controllers: [HikesController, StaffHikesController],
  providers: [
    RegisterHike,
    CompleteHike,
    ListPredefinedHikes,
    ListMyHikes,
    ListHikesForStaff,
    CheckInHike,
    UpdateHikeParty,
    { provide: HikesRepository, useClass: PrismaHikesRepository },
  ],
})
export class HikesModule {}
