import { Controller, Get, HttpCode, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { BookingUpdate } from '@mountain-hut/shared';
import { AuthGuard } from '../../auth/presentation/auth.guard.js';
import { Roles } from '../../auth/presentation/roles.decorator.js';
import { RolesGuard } from '../../auth/presentation/roles.guard.js';
import { CurrentUser } from '../../presentation/current-user.decorator.js';
import type { AuthenticatedUser } from '../../presentation/current-user.decorator.js';
import { DismissBookingUpdate } from '../application/dismiss-booking-update.js';
import { ListBookingUpdates } from '../application/list-booking-updates.js';

// MH-14: the changes of their bookings, for the logged-in hiker.
@ApiTags('bookings')
@ApiCookieAuth()
@Controller('bookings/updates')
@UseGuards(AuthGuard, RolesGuard)
export class BookingUpdatesController {
  constructor(
    private readonly list: ListBookingUpdates,
    private readonly dismissUpdate: DismissBookingUpdate,
  ) {}

  @Get()
  @Roles('HIKER')
  listMine(@CurrentUser() user: AuthenticatedUser): Promise<BookingUpdate[]> {
    return this.list.execute(user.id, new Date());
  }

  @Post(':id/dismiss')
  @HttpCode(204)
  @Roles('HIKER')
  dismiss(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<void> {
    return this.dismissUpdate.execute(user.id, id, new Date());
  }
}
