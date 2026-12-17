import { Controller, Get, Param, ParseIntPipe, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { HikeEmergency } from '@mountain-hut/shared';
import { AuthGuard } from '../../auth/presentation/auth.guard.js';
import { Roles } from '../../auth/presentation/roles.decorator.js';
import { RolesGuard } from '../../auth/presentation/roles.guard.js';
import { GetHikeEmergency } from '../application/get-hike-emergency.js';

// MH-25: the emergency details of an overdue hike, for the warden only (PO's answer): the
// employees keep the staff list of MH-20.
@ApiTags('hikes')
@ApiCookieAuth()
@Controller('staff/hikes')
@UseGuards(AuthGuard, RolesGuard)
@Roles('WARDEN')
export class WardenHikesController {
  constructor(private readonly emergency: GetHikeEmergency) {}

  @Get(':id/emergency')
  getEmergency(@Param('id', ParseIntPipe) id: number): Promise<HikeEmergency> {
    return this.emergency.execute(id, new Date());
  }
}
