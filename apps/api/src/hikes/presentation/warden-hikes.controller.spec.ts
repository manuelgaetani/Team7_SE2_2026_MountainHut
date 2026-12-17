import {
  UnauthorizedException,
  type ExecutionContext,
  type INestApplication,
} from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HikeEmergency, Role } from '@mountain-hut/shared';
import { AuthGuard } from '../../auth/presentation/auth.guard.js';
import { RolesGuard } from '../../auth/presentation/roles.guard.js';
import { DomainExceptionFilter } from '../../presentation/domain-exception.filter.js';
import { DomainError, type DomainErrorCode } from '../../shared-kernel/domain-error.js';
import { GetHikeEmergency } from '../application/get-hike-emergency.js';
import { WardenHikesController } from './warden-hikes.controller.js';

// MH-25 black box: GET /staff/hikes/:id/emergency, for the warden only (R1).

const NOW = new Date('2026-12-16T16:10:00.000Z');

const details: HikeEmergency = {
  id: 42,
  destination: 'Monte Vettore',
  route: 'From Forca di Presta',
  passagePoints: ['Rifugio Zilioli'],
  departureDate: '2026-12-16',
  departureTime: '08:00',
  returnDate: '2026-12-16',
  returnTime: '15:00',
  predefinedHikeId: null,
  checkedInAt: null,
  completedAt: null,
  cancelled: false,
  partySize: 2,
  partyMembers: [{ firstName: 'Anna', lastName: 'Rossi', phone: null }],
  hiker: {
    id: 15,
    fullName: 'Mario Rossi',
    email: 'mario.rossi@example.com',
    phone: '+39 333 1234567',
    emergencyContact: 'Lucia Rossi, +39 347 7654321',
    notes: 'Asthma, carries an inhaler',
  },
  expectedReturnAt: '2026-12-16T14:00:00.000Z',
};

describe('WardenHikesController', () => {
  let app: INestApplication<App>;
  let role: Role | null;
  const emergency = { execute: vi.fn() };

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    role = 'WARDEN';
    emergency.execute.mockResolvedValue(details);
    const module = await Test.createTestingModule({
      controllers: [WardenHikesController],
      providers: [{ provide: GetHikeEmergency, useValue: emergency }],
    })
      .overrideGuard(AuthGuard)
      .useValue({
        // role null: no valid session. The real RolesGuard runs after this one.
        canActivate: (context: ExecutionContext) => {
          if (role === null) throw new UnauthorizedException();
          context.switchToHttp().getRequest<{ user: object }>().user = { id: 3, role };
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
    vi.useRealTimers();
  });

  const get = (id: string | number = 42) =>
    request(app.getHttpServer()).get(`/staff/hikes/${id}/emergency`);

  it('protects the route with the auth guard and the roles guard', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, WardenHikesController) as unknown[];
    expect(guards).toEqual([AuthGuard, RolesGuard]);
  });

  it('gives the warden the details of the hike, as of now (200)', async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body).toEqual(details);
    expect(emergency.execute).toHaveBeenCalledExactlyOnceWith(42, NOW);
  });

  it.each<Role>(['EMPLOYEE', 'HIKER'])(
    'refuses the %s (403) without reading the hike',
    async (other) => {
      role = other;
      const res = await get();
      expect(res.status).toBe(403);
      expect((res.body as { message: string }).message).toBe('Operation not allowed for your role');
      expect(emergency.execute).not.toHaveBeenCalled();
    },
  );

  it('refuses a visitor without session (401) without reading the hike', async () => {
    role = null;
    expect((await get()).status).toBe(401);
    expect(emergency.execute).not.toHaveBeenCalled();
  });

  it.each(['abc', '4.5', '42abc'])('refuses the id %s, not a whole number (400)', async (id) => {
    const res = await get(id);
    expect(res.status).toBe(400);
    expect((res.body as { message: string }).message).toBe(
      'Validation failed (numeric string is expected)',
    );
    expect(emergency.execute).not.toHaveBeenCalled();
  });

  it.each<[number, DomainErrorCode, string]>([
    [404, 'NOT_FOUND', 'Hike not found'],
    [409, 'CONFLICT', 'This hike was cancelled: it is not an emergency'],
    [422, 'UNPROCESSABLE', 'This hike is not overdue'],
  ])('answers %i when the use case refuses with %s', async (status, code, message) => {
    emergency.execute.mockRejectedValue(new DomainError(code, message));
    const res = await get();
    expect(res.status).toBe(status);
    expect((res.body as { message: string }).message).toBe(message);
  });
});
