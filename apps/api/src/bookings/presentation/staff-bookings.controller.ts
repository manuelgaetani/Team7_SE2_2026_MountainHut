import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type {
  BookingResult,
  ChangeStaffBookingInput,
  CreateStaffBookingInput,
  StaffBookingResult,
  StaffReservation,
} from '@mountain-hut/shared';
import { changeStaffBookingSchema, createStaffBookingSchema } from '@mountain-hut/shared';
import { AuthGuard } from '../../auth/presentation/auth.guard.js';
import { Roles } from '../../auth/presentation/roles.decorator.js';
import { RolesGuard } from '../../auth/presentation/roles.guard.js';
import { ApiZodBody } from '../../presentation/api-zod-body.decorator.js';
import { ZodValidationPipe } from '../../presentation/zod-validation.pipe.js';
import { ChangeStaffBooking } from '../application/change-staff-booking.js';
import { CreateStaffBooking } from '../application/create-staff-booking.js';
import { GetStaffBooking } from '../application/get-staff-booking.js';

// Staff only, the warden can do everything an employee can (from context.md).
@ApiTags('bookings')
@ApiCookieAuth()
@Controller('staff/bookings')
@UseGuards(AuthGuard, RolesGuard)
@Roles('EMPLOYEE', 'WARDEN')
export class StaffBookingsController {
  constructor(
    private readonly createStaffBooking: CreateStaffBooking,
    private readonly getStaffBooking: GetStaffBooking,
    private readonly changeStaffBooking: ChangeStaffBooking,
  ) {}

  // POST /api/staff/bookings
  @Post()
  @HttpCode(201)
  @ApiZodBody(createStaffBookingSchema)
  create(
    @Body(new ZodValidationPipe(createStaffBookingSchema)) body: CreateStaffBookingInput,
  ): Promise<StaffBookingResult> {
    return this.createStaffBooking.execute(body);
  }

  // GET /api/staff/bookings/:id (MH-13): the reservation before changing it.
  @Get(':id')
  get(@Param('id', ParseIntPipe) id: number): Promise<StaffReservation> {
    return this.getStaffBooking.execute(id);
  }

  // PATCH /api/staff/bookings/:id (MH-13): party size, requirements and tables.
  @Patch(':id')
  @ApiZodBody(changeStaffBookingSchema)
  change(
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodValidationPipe(changeStaffBookingSchema)) body: ChangeStaffBookingInput,
  ): Promise<BookingResult> {
    return this.changeStaffBooking.execute(id, body);
  }
}
