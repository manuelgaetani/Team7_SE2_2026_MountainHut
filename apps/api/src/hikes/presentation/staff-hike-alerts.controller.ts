import { Controller, Get, HttpCode, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { StaffHikeAlert } from '@mountain-hut/shared';
import { AuthGuard } from '../../auth/presentation/auth.guard.js';
import { Roles } from '../../auth/presentation/roles.decorator.js';
import { RolesGuard } from '../../auth/presentation/roles.guard.js';
import { CurrentUser } from '../../presentation/current-user.decorator.js';
import type { AuthenticatedUser } from '../../presentation/current-user.decorator.js';
import { DismissHikeAlert } from '../application/dismiss-hike-alert.js';
import { ListHikeAlerts } from '../application/list-hike-alerts.js';

// MH-24: the pop-ups about overdue hikers, for the hut staff (employee and warden).
@ApiTags('hikes')
@ApiCookieAuth()
@Controller('staff/hike-alerts')
@UseGuards(AuthGuard, RolesGuard)
@Roles('EMPLOYEE', 'WARDEN')
export class StaffHikeAlertsController {
  constructor(
    private readonly listAlerts: ListHikeAlerts,
    private readonly dismissAlert: DismissHikeAlert,
  ) {}

  // The alerts the logged-in staff member has not closed yet, the latest first.
  @Get()
  list(@CurrentUser() user: AuthenticatedUser): Promise<StaffHikeAlert[]> {
    return this.listAlerts.execute(user.id);
  }

  // Closes the pop-up for the logged-in staff member only.
  @Post(':id/dismiss')
  @HttpCode(204)
  dismiss(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<void> {
    return this.dismissAlert.execute(user.id, id, new Date());
  }
}
