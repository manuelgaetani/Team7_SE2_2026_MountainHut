import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { HikersModule } from '../hikers/hikers.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AvailabilityService } from './application/availability.service.js';
import { BookingUpdatesRecorder } from './application/booking-updates-recorder.js';
import { BookingUpdatesRepository } from './application/booking-updates.repository.port.js';
import { BookingsRepository } from './application/bookings.repository.port.js';
import { BookingsService } from './application/bookings.service.js';
import { ChangeStaffBooking } from './application/change-staff-booking.js';
import { ConfirmationSender, Sleeper, TimerSleeper } from './application/confirmation-sender.js';
import { CreateStaffBooking } from './application/create-staff-booking.js';
import { DismissBookingUpdate } from './application/dismiss-booking-update.js';
import { GetStaffBooking } from './application/get-staff-booking.js';
import { ListBookableSlots } from './application/list-bookable-slots.js';
import { ListBookingUpdates } from './application/list-booking-updates.js';
import { ListMyBookings } from './application/list-my-bookings.js';
import { AvailabilityController } from './presentation/availability.controller.js';
import { BookingUpdatesController } from './presentation/booking-updates.controller.js';
import { BookingsController } from './presentation/bookings.controller.js';
import { StaffBookingsController } from './presentation/staff-bookings.controller.js';
import { PrismaBookingUpdatesRepository } from './infrastructure/prisma-booking-updates.repository.js';
import { PrismaBookingsRepository } from './infrastructure/prisma-bookings.repository.js';

@Module({
  imports: [AuthModule, HikersModule, NotificationsModule],
  controllers: [
    BookingsController,
    BookingUpdatesController,
    StaffBookingsController,
    AvailabilityController,
  ],
  providers: [
    BookingsService,
    ListBookableSlots,
    ListMyBookings,
    AvailabilityService,
    CreateStaffBooking,
    GetStaffBooking,
    ChangeStaffBooking,
    ConfirmationSender,
    { provide: Sleeper, useClass: TimerSleeper },
    { provide: BookingsRepository, useClass: PrismaBookingsRepository },
    // MH-14: the changes of the bookings, for their hikers.
    BookingUpdatesRecorder,
    ListBookingUpdates,
    DismissBookingUpdate,
    { provide: BookingUpdatesRepository, useClass: PrismaBookingUpdatesRepository },
  ],
  exports: [ListBookableSlots],
})
export class BookingsModule {}
