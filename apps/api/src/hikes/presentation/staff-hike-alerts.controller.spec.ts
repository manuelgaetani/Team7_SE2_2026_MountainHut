import { UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext, INestApplication } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Role, StaffHikeAlert } from '@mountain-hut/shared';
import { AuthGuard } from '../../auth/presentation/auth.guard.js';
import { RolesGuard } from '../../auth/presentation/roles.guard.js';
import { DomainExceptionFilter } from '../../presentation/domain-exception.filter.js';
import { DomainError } from '../../shared-kernel/domain-error.js';
import { DismissHikeAlert } from '../application/dismiss-hike-alert.js';
import { ListHikeAlerts } from '../application/list-hike-alerts.js';
import { StaffHikeAlertsController } from './staff-hike-alerts.controller.js';

// MH-24 black box: GET /staff/hike-alerts (R9) and POST /staff/hike-alerts/:id/dismiss (R10), for
// employees and wardens only (R11).

const alerts: StaffHikeAlert[] = [
  {
    id: 32,
    kind: 'RETURNED',
    hoursOverdue: null,
    createdAt: '2026-12-11T20:01:00.000Z',
    hike: {
      id: 12,
      destination: 'Monte Vettore',
      returnDate: '2026-12-11',
      returnTime: '18:00',
      completedAt: '2026-12-11T19:40:00.000Z',
    },
    hiker: { fullName: 'Anna Bianchi', phone: '+39 333 111 2222' },
  },
];

describe('StaffHikeAlertsController', () => {
  let app: INestApplication<App>;
  let role: Role | null;
  const listAlerts = { execute: vi.fn() };
  const dismissAlert = { execute: vi.fn() };

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-11T20:05:00.000Z'));
    role = 'EMPLOYEE';
    const module = await Test.createTestingModule({
      controllers: [StaffHikeAlertsController],
      providers: [
        { provide: ListHikeAlerts, useValue: listAlerts },
        { provide: DismissHikeAlert, useValue: dismissAlert },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue({
        // role null: no valid session. The real RolesGuard runs after this one.
        canActivate: (context: ExecutionContext) => {
          if (role === null) throw new UnauthorizedException();
          context.switchToHttp().getRequest<{ user: object }>().user = { id: 5, role };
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

  const list = () => request(app.getHttpServer()).get('/staff/hike-alerts');
  const dismiss = (id: string | number) =>
    request(app.getHttpServer()).post(`/staff/hike-alerts/${id}/dismiss`);

  it('protects every route with the auth guard and the roles guard', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, StaffHikeAlertsController) as unknown[];
    expect(guards).toEqual([AuthGuard, RolesGuard]);
  });

  describe('GET /staff/hike-alerts', () => {
    it.each<Role>(['EMPLOYEE', 'WARDEN'])('lists the pop-ups of the %s (200)', async (staff) => {
      role = staff;
      listAlerts.execute.mockResolvedValue(alerts);
      const res = await list();
      expect(res.status).toBe(200);
      expect(res.body).toEqual(alerts);
      expect(listAlerts.execute).toHaveBeenCalledWith(5);
    });

    it('returns an empty list when there is nothing to show (200)', async () => {
      listAlerts.execute.mockResolvedValue([]);
      const res = await list();
      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it('refuses a hiker (403) without reading the alerts', async () => {
      role = 'HIKER';
      expect((await list()).status).toBe(403);
      expect(listAlerts.execute).not.toHaveBeenCalled();
    });

    it('refuses a visitor without session (401)', async () => {
      role = null;
      expect((await list()).status).toBe(401);
      expect(listAlerts.execute).not.toHaveBeenCalled();
    });
  });

  describe('POST /staff/hike-alerts/:id/dismiss', () => {
    it.each<Role>(['EMPLOYEE', 'WARDEN'])('closes the pop-up for the %s (204)', async (staff) => {
      role = staff;
      dismissAlert.execute.mockResolvedValue(undefined);
      const res = await dismiss(31);
      expect(res.status).toBe(204);
      expect(res.body).toEqual({});
      expect(dismissAlert.execute).toHaveBeenCalledWith(
        5,
        31,
        new Date('2026-12-11T20:05:00.000Z'),
      );
    });

    it('answers 204 again when the pop-up was already closed', async () => {
      dismissAlert.execute.mockResolvedValue(undefined);
      expect((await dismiss(31)).status).toBe(204);
      expect((await dismiss(31)).status).toBe(204);
    });

    it('answers 404 for an unknown or skipped alert', async () => {
      dismissAlert.execute.mockRejectedValue(new DomainError('NOT_FOUND', 'Alert not found'));
      const res = await dismiss(999);
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ message: 'Alert not found' });
    });

    it.each(['abc', '1.5'])('answers 400 for the id %s without closing anything', async (id) => {
      expect((await dismiss(id)).status).toBe(400);
      expect(dismissAlert.execute).not.toHaveBeenCalled();
    });

    it('refuses a hiker (403) without closing anything', async () => {
      role = 'HIKER';
      expect((await dismiss(31)).status).toBe(403);
      expect(dismissAlert.execute).not.toHaveBeenCalled();
    });

    it('refuses a visitor without session (401)', async () => {
      role = null;
      expect((await dismiss(31)).status).toBe(401);
      expect(dismissAlert.execute).not.toHaveBeenCalled();
    });
  });
});
