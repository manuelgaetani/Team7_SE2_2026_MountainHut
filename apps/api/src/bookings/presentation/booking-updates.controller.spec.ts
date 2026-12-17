import type { ExecutionContext, INestApplication } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookingUpdate, Role } from '@mountain-hut/shared';
import { AuthGuard } from '../../auth/presentation/auth.guard.js';
import { RolesGuard } from '../../auth/presentation/roles.guard.js';
import { DomainExceptionFilter } from '../../presentation/domain-exception.filter.js';
import { DomainError } from '../../shared-kernel/domain-error.js';
import { DismissBookingUpdate } from '../application/dismiss-booking-update.js';
import { ListBookingUpdates } from '../application/list-booking-updates.js';
import { BookingUpdatesController } from './booking-updates.controller.js';

// MH-14 black box: GET /bookings/updates and POST /bookings/updates/:id/dismiss, for hikers.

const updates: BookingUpdate[] = [
  {
    id: 12,
    changedBy: 'STAFF',
    createdAt: '2026-12-17T09:42:00.000Z',
    booking: { id: 7, date: '2026-12-19', startTime: '12:00', endTime: '13:30' },
    changes: { partySize: { before: 4, after: 6 } },
  },
];

describe('BookingUpdatesController', () => {
  let app: INestApplication<App>;
  let role: Role;
  const list = { execute: vi.fn() };
  const dismiss = { execute: vi.fn() };

  beforeEach(async () => {
    vi.resetAllMocks();
    role = 'HIKER';
    const module = await Test.createTestingModule({
      controllers: [BookingUpdatesController],
      providers: [
        { provide: ListBookingUpdates, useValue: list },
        { provide: DismissBookingUpdate, useValue: dismiss },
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
    app.useGlobalFilters(new DomainExceptionFilter());
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  const server = () => request(app.getHttpServer());

  it('protects the routes with the auth guard and the roles guard', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, BookingUpdatesController) as unknown[];
    expect(guards).toEqual([AuthGuard, RolesGuard]);
  });

  it('lists the open updates of the hiker (200)', async () => {
    list.execute.mockResolvedValue(updates);
    const res = await server().get('/bookings/updates');
    expect(res.status).toBe(200);
    expect(res.body).toEqual(updates);
    expect(list.execute).toHaveBeenCalledWith(1, expect.any(Date));
  });

  it('closes an update (204)', async () => {
    dismiss.execute.mockResolvedValue(undefined);
    const res = await server().post('/bookings/updates/12/dismiss');
    expect(res.status).toBe(204);
    expect(dismiss.execute).toHaveBeenCalledWith(1, 12, expect.any(Date));
  });

  it('answers 404 for an update the hiker cannot close', async () => {
    dismiss.execute.mockRejectedValue(new DomainError('NOT_FOUND', 'Booking update not found'));
    const res = await server().post('/bookings/updates/12/dismiss');
    expect(res.status).toBe(404);
  });

  it('answers 400 for an id that is not a number', async () => {
    const res = await server().post('/bookings/updates/abc/dismiss');
    expect(res.status).toBe(400);
    expect(dismiss.execute).not.toHaveBeenCalled();
  });

  it('refuses the hut staff (403)', async () => {
    role = 'EMPLOYEE';
    expect((await server().get('/bookings/updates')).status).toBe(403);
    expect((await server().post('/bookings/updates/12/dismiss')).status).toBe(403);
    expect(list.execute).not.toHaveBeenCalled();
    expect(dismiss.execute).not.toHaveBeenCalled();
  });
});
