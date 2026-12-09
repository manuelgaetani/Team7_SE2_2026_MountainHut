import type { ExecutionContext, INestApplication } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  BookingResult,
  Role,
  StaffBookingResult,
  StaffReservation,
} from '@mountain-hut/shared';
import { AuthGuard } from '../../auth/presentation/auth.guard.js';
import { RolesGuard } from '../../auth/presentation/roles.guard.js';
import { DomainExceptionFilter } from '../../presentation/domain-exception.filter.js';
import { DomainError } from '../../shared-kernel/domain-error.js';
import type { DomainErrorCode } from '../../shared-kernel/domain-error.js';
import { ChangeStaffBooking } from '../application/change-staff-booking.js';
import { CreateStaffBooking } from '../application/create-staff-booking.js';
import { GetStaffBooking } from '../application/get-staff-booking.js';
import { StaffBookingsController } from './staff-bookings.controller.js';

// MH-07 black box: POST /staff/bookings, the HTTP contract of the story (API and Errors).
// MH-13 black box: GET and PATCH /staff/bookings/:id.

const result: StaffBookingResult = {
  id: 42,
  slotId: 7,
  partySize: 2,
  status: 'CONFIRMED',
  requirements: [],
  tables: [{ tableNumber: 1, assignedSeats: 2 }],
  hiker: {
    id: 15,
    fullName: 'Mario Rossi',
    email: 'mario.rossi@example.com',
    phone: '+39 333 1234567',
    notes: null,
    emergencyContact: null,
    temporary: false,
  },
  generatedPassword: 'k7mq-x3tz-9pwa',
};

const quickEntry = {
  slotId: 7,
  partySize: 4,
  hiker: { kind: 'TEMPORARY', fullName: 'Luca Bianchi', phone: '+39 320 1112233' },
};

describe('StaffBookingsController', () => {
  let app: INestApplication<App>;
  let role: Role;
  const createStaffBooking = { execute: vi.fn() };
  const getStaffBooking = { execute: vi.fn() };
  const changeStaffBooking = { execute: vi.fn() };

  beforeEach(async () => {
    vi.resetAllMocks();
    role = 'EMPLOYEE';
    const module = await Test.createTestingModule({
      controllers: [StaffBookingsController],
      providers: [
        { provide: CreateStaffBooking, useValue: createStaffBooking },
        { provide: GetStaffBooking, useValue: getStaffBooking },
        { provide: ChangeStaffBooking, useValue: changeStaffBooking },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue({
        // The real RolesGuard runs after this one and reads the role from the request.
        canActivate: (context: ExecutionContext) => {
          context.switchToHttp().getRequest<{ user: object }>().user = { id: 1, role };
          return true;
        },
      })
      .compile();
    app = module.createNestApplication();
    // As in AppModule: domain errors become HTTP answers.
    app.useGlobalFilters(new DomainExceptionFilter());
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  const post = (body: unknown) =>
    request(app.getHttpServer())
      .post('/staff/bookings')
      .send(body as object);

  it('protects the route with the auth guard and the roles guard', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, StaffBookingsController) as unknown[];
    expect(guards).toEqual([AuthGuard, RolesGuard]);
  });

  describe('roles (R1)', () => {
    it.each(['EMPLOYEE', 'WARDEN'] as const)('answers 201 to a %s', async (staffRole) => {
      role = staffRole;
      createStaffBooking.execute.mockResolvedValue(result);
      await post(quickEntry).expect(201);
      expect(createStaffBooking.execute).toHaveBeenCalledOnce();
    });

    it('answers 403 to a hiker without entering the reservation', async () => {
      role = 'HIKER';
      const res = await post(quickEntry).expect(403);
      expect(res.body.message).toBe('Operation not allowed for your role');
      expect(createStaffBooking.execute).not.toHaveBeenCalled();
    });
  });

  describe('valid requests', () => {
    it('returns the booking, the hiker and the generated password', async () => {
      createStaffBooking.execute.mockResolvedValue(result);
      const res = await post(quickEntry).expect(201);
      expect(res.body).toEqual(result);
    });

    it('passes the validated body, with the phone trimmed', async () => {
      createStaffBooking.execute.mockResolvedValue(result);
      await post({ ...quickEntry, hiker: { ...quickEntry.hiker, phone: ' 3201112233 ' } });
      expect(createStaffBooking.execute).toHaveBeenCalledWith({
        slotId: 7,
        partySize: 4,
        hiker: { kind: 'TEMPORARY', fullName: 'Luca Bianchi', phone: '3201112233' },
      });
    });

    it.each([
      ['an existing hiker', { kind: 'EXISTING', hikerId: 15 }],
      ['a quick entry without phone', { kind: 'TEMPORARY', fullName: 'Luca Bianchi' }],
      [
        'a full profile',
        {
          kind: 'ACCOUNT',
          email: 'mario.rossi@example.com',
          fullName: 'Mario Rossi',
          phone: '+39 333 1234567',
        },
      ],
    ])('accepts %s', async (_case, hiker) => {
      createStaffBooking.execute.mockResolvedValue(result);
      await post({ slotId: 7, partySize: 2, hiker }).expect(201);
    });

    it('accepts the MH-05 requirements', async () => {
      createStaffBooking.execute.mockResolvedValue(result);
      const requirements = [{ restrictions: [], allergies: true, description: '1 nut allergy' }];
      await post({ ...quickEntry, requirements }).expect(201);
      expect(createStaffBooking.execute).toHaveBeenCalledWith(
        expect.objectContaining({ requirements }),
      );
    });
  });

  describe('invalid body: 400 without entering the reservation', () => {
    it.each([
      ['no hiker', { slotId: 7, partySize: 2 }],
      ['an unknown kind', { ...quickEntry, hiker: { kind: 'GUEST', fullName: 'Luca' } }],
      ['a quick entry without name', { ...quickEntry, hiker: { kind: 'TEMPORARY' } }],
      ['a hiker id of 0', { ...quickEntry, hiker: { kind: 'EXISTING', hikerId: 0 } }],
      [
        'a full profile without phone',
        { ...quickEntry, hiker: { kind: 'ACCOUNT', email: 'a@b.it', fullName: 'Anna' } },
      ],
      ['a party of 0', { ...quickEntry, partySize: 0 }],
      ['a slot id that is not a number', { ...quickEntry, slotId: 'seven' }],
      ['requirements as free text', { ...quickEntry, requirements: 'no nuts' }],
    ])('%s', async (_case, body) => {
      const res = await post(body).expect(400);
      expect(res.body.message).toBe('Invalid data');
      expect(createStaffBooking.execute).not.toHaveBeenCalled();
    });
  });

  describe('refused reservations: the errors of the story', () => {
    it.each<[number, DomainErrorCode, string]>([
      [404, 'NOT_FOUND', 'Slot not found'],
      [404, 'NOT_FOUND', 'Hiker not found'],
      [409, 'CONFLICT', 'Insufficient seats available for this slot'],
      [409, 'CONFLICT', 'The hiker already has a booking for this slot'],
      [409, 'CONFLICT', 'Email already registered'],
      [422, 'UNPROCESSABLE', 'The slot has already started'],
    ])('answers %i "%s: %s"', async (status, code, message) => {
      createStaffBooking.execute.mockRejectedValue(new DomainError(code, message));
      const res = await post(quickEntry).expect(status);
      expect(res.body.message).toBe(message);
    });
  });

  // ---------------------------------------------------------------------------------------
  // MH-13: change a reservation.
  // ---------------------------------------------------------------------------------------
  describe('GET /staff/bookings/:id (MH-13)', () => {
    const reservation: StaffReservation = {
      id: 42,
      slotId: 7,
      date: '2026-12-10',
      startTime: '12:00',
      endTime: '14:00',
      partySize: 4,
      status: 'CONFIRMED',
      requirements: [],
      tables: [{ tableNumber: 2, assignedSeats: 4 }],
      hiker: { id: 15, fullName: 'Mario Rossi', email: null, phone: null },
    };
    const get = (id: string) => request(app.getHttpServer()).get(`/staff/bookings/${id}`);

    it.each(['EMPLOYEE', 'WARDEN'] as const)('answers 200 to a %s', async (staffRole) => {
      role = staffRole;
      getStaffBooking.execute.mockResolvedValue(reservation);
      const res = await get('42').expect(200);
      expect(res.body).toEqual(reservation);
      expect(getStaffBooking.execute).toHaveBeenCalledWith(42);
    });

    it('answers 403 to a hiker without reading the booking', async () => {
      role = 'HIKER';
      await get('42').expect(403);
      expect(getStaffBooking.execute).not.toHaveBeenCalled();
    });

    it('answers 400 to an id that is not a number', async () => {
      await get('abc').expect(400);
      expect(getStaffBooking.execute).not.toHaveBeenCalled();
    });

    it('answers 404 for a booking that does not exist', async () => {
      getStaffBooking.execute.mockRejectedValue(new DomainError('NOT_FOUND', 'Booking not found'));
      const res = await get('999').expect(404);
      expect(res.body.message).toBe('Booking not found');
    });
  });

  describe('PATCH /staff/bookings/:id (MH-13)', () => {
    const changed: BookingResult = {
      id: 42,
      slotId: 7,
      partySize: 5,
      status: 'CONFIRMED',
      requirements: [],
      tables: [
        { tableNumber: 1, assignedSeats: 3 },
        { tableNumber: 2, assignedSeats: 2 },
      ],
    };
    const patch = (body: unknown, id = '42') =>
      request(app.getHttpServer())
        .patch(`/staff/bookings/${id}`)
        .send(body as object);

    describe('roles (R1)', () => {
      it.each(['EMPLOYEE', 'WARDEN'] as const)('answers 200 to a %s', async (staffRole) => {
        role = staffRole;
        changeStaffBooking.execute.mockResolvedValue(changed);
        const res = await patch({ partySize: 5 }).expect(200);
        expect(res.body).toEqual(changed);
      });

      it('answers 403 to a hiker without changing the booking', async () => {
        role = 'HIKER';
        const res = await patch({ partySize: 5 }).expect(403);
        expect(res.body.message).toBe('Operation not allowed for your role');
        expect(changeStaffBooking.execute).not.toHaveBeenCalled();
      });
    });

    describe('valid requests', () => {
      it.each([
        ['the tables', { tables: [{ tableNumber: 1, assignedSeats: 4 }] }],
        ['the party size', { partySize: 6 }],
        [
          'the requirements',
          { requirements: [{ restrictions: ['NUT_FREE'], allergies: false, description: '' }] },
        ],
        [
          'party size and tables together',
          {
            partySize: 5,
            tables: [
              { tableNumber: 1, assignedSeats: 3 },
              { tableNumber: 2, assignedSeats: 2 },
            ],
          },
        ],
      ])('passes %s with the booking id', async (_case, body) => {
        changeStaffBooking.execute.mockResolvedValue(changed);
        await patch(body).expect(200);
        expect(changeStaffBooking.execute).toHaveBeenCalledWith(42, body);
      });
    });

    describe('invalid requests: 400 without changing the booking', () => {
      it.each([
        ['an empty body', {}],
        ['only a new slot', { slotId: 9 }],
        ['an empty list of tables', { tables: [] }],
        [
          'the same table twice',
          {
            tables: [
              { tableNumber: 1, assignedSeats: 2 },
              { tableNumber: 1, assignedSeats: 2 },
            ],
          },
        ],
        [
          'seats that do not add up to the party size',
          { partySize: 5, tables: [{ tableNumber: 1, assignedSeats: 4 }] },
        ],
        ['a party of 0', { partySize: 0 }],
        ['requirements as free text', { requirements: 'no nuts' }],
      ])('%s', async (_case, body) => {
        const res = await patch(body).expect(400);
        expect(res.body.message).toBe('Invalid data');
        expect(changeStaffBooking.execute).not.toHaveBeenCalled();
      });

      it('an id that is not a number', async () => {
        await patch({ partySize: 2 }, 'abc').expect(400);
        expect(changeStaffBooking.execute).not.toHaveBeenCalled();
      });
    });

    describe('refused changes: the errors of the story', () => {
      it.each<[number, DomainErrorCode, string]>([
        [404, 'NOT_FOUND', 'Booking not found'],
        [409, 'CONFLICT', 'A cancelled booking cannot be changed'],
        [409, 'CONFLICT', 'A rejected booking cannot be changed'],
        [409, 'CONFLICT', 'Not enough free seats at table 1'],
        [409, 'CONFLICT', 'Insufficient seats available for the updated booking'],
        [422, 'UNPROCESSABLE', 'The slot has already started'],
        [422, 'UNPROCESSABLE', 'The assigned seats must add up to the party size'],
        [422, 'UNPROCESSABLE', 'Table 9 is not in the slot'],
      ])('answers %i "%s: %s"', async (status, code, message) => {
        changeStaffBooking.execute.mockRejectedValue(new DomainError(code, message));
        const res = await patch({ partySize: 5 }).expect(status);
        expect(res.body.message).toBe(message);
      });
    });
  });
});
