import type { ExecutionContext, INestApplication } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PredefinedHike, RegisteredHike, Role } from '@mountain-hut/shared';
import { AuthGuard } from '../../auth/presentation/auth.guard.js';
import { RolesGuard } from '../../auth/presentation/roles.guard.js';
import { DomainExceptionFilter } from '../../presentation/domain-exception.filter.js';
import { DomainError } from '../../shared-kernel/domain-error.js';
import { CheckInHike } from '../application/check-in-hike.js';
import { CompleteHike } from '../application/complete-hike.js';
import { ListMyHikes } from '../application/list-my-hikes.js';
import { ListPredefinedHikes } from '../application/list-predefined-hikes.js';
import { RegisterHike } from '../application/register-hike.js';
import { HikesController } from './hikes.controller.js';

// MH-20 black box: POST /hikes, GET /hikes/predefined and GET /hikes/mine are for hikers only
// (R1, R7, R10). The hiker comes from the session, never from the body.
// MH-22 black box: POST /hikes/:id/complete is for hikers only (R1), maps the errors of the use
// case (R2, R5) and answers 200 with the closed hike (R3, R4).
// MH-21 black box: POST /hikes/:id/check-in is open to the hiker and to the staff.
// MH-23 black box: POST /hikes takes the party size and the party members, both optional, and
// refuses an invalid party (400) before the use case; the hikes returned carry the party.

const body = {
  destination: 'Monte Vettore',
  route: 'From Forca di Presta',
  passagePoints: ['Forca di Presta', 'Rifugio Tito Zilioli'],
  departureDate: '2035-06-01',
  departureTime: '08:00',
  returnDate: '2035-06-01',
  returnTime: '17:00',
  predefinedHikeId: 2,
};

const registered: RegisteredHike = {
  id: 1,
  destination: 'Monte Vettore',
  route: 'From Forca di Presta',
  passagePoints: ['Forca di Presta', 'Rifugio Tito Zilioli'],
  departureDate: '2035-06-01',
  departureTime: '08:00',
  returnDate: '2035-06-01',
  returnTime: '17:00',
  predefinedHikeId: 2,
  completedAt: null,
  cancelled: false,
};

const predefined: PredefinedHike[] = [
  {
    id: 2,
    destination: 'Monte Vettore',
    route: 'From Forca di Presta via Rifugio Zilioli',
    passagePoints: ['Forca di Presta', 'Rifugio Tito Zilioli'],
  },
];

describe('HikesController', () => {
  let app: INestApplication<App>;
  let role: Role;
  const registerHike = { execute: vi.fn() };
  const listPredefined = { execute: vi.fn() };
  const listMine = { execute: vi.fn() };
  const checkIn = { execute: vi.fn() };
  const completeHike = { execute: vi.fn() };

  beforeEach(async () => {
    vi.resetAllMocks();
    role = 'HIKER';
    const module = await Test.createTestingModule({
      controllers: [HikesController],
      providers: [
        { provide: RegisterHike, useValue: registerHike },
        { provide: ListPredefinedHikes, useValue: listPredefined },
        { provide: ListMyHikes, useValue: listMine },
        { provide: CheckInHike, useValue: checkIn },
        { provide: CompleteHike, useValue: completeHike },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue({
        // The real RolesGuard runs after this one and reads the role from the request.
        canActivate: (context: ExecutionContext) => {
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
  });

  const server = () => request(app.getHttpServer());
  const post = (payload: object) => server().post('/hikes').send(payload);

  it('protects every route with the auth guard and the roles guard', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, HikesController) as unknown[];
    expect(guards).toEqual([AuthGuard, RolesGuard]);
  });

  describe('POST /hikes', () => {
    it('registers the hike of the logged-in hiker (201)', async () => {
      registerHike.execute.mockResolvedValue(registered);
      const res = await post(body);
      expect(res.status).toBe(201);
      expect(res.body).toEqual(registered);
      expect(registerHike.execute).toHaveBeenCalledWith(5, body, expect.any(Date));
    });

    it('passes the current time to the use case', async () => {
      registerHike.execute.mockResolvedValue(registered);
      const before = Date.now();
      await post(body);
      const now = (registerHike.execute.mock.calls[0] as [number, object, Date])[2];
      expect(now.getTime()).toBeGreaterThanOrEqual(before);
      expect(now.getTime()).toBeLessThanOrEqual(Date.now());
    });

    it('passes the parsed body: trimmed text and default passage points', async () => {
      registerHike.execute.mockResolvedValue(registered);
      // No passage points and no predefined hike.
      const rest = {
        destination: body.destination,
        route: body.route,
        departureDate: body.departureDate,
        departureTime: body.departureTime,
        returnDate: body.returnDate,
        returnTime: body.returnTime,
      };
      await post({ ...rest, destination: '  Monte Vettore  ' }).expect(201);
      expect(registerHike.execute).toHaveBeenCalledWith(
        5,
        { ...rest, destination: 'Monte Vettore', passagePoints: [] },
        expect.any(Date),
      );
    });

    it('ignores a hiker sent in the body: the hiker is the one of the session', async () => {
      registerHike.execute.mockResolvedValue(registered);
      await post({ ...body, hikerId: 99, userId: 99 }).expect(201);
      const [userId, input] = registerHike.execute.mock.calls[0] as [number, object];
      expect(userId).toBe(5);
      expect(input).not.toHaveProperty('hikerId');
      expect(input).not.toHaveProperty('userId');
    });

    it.each<Role>(['EMPLOYEE', 'WARDEN'])(
      'refuses the %s (403) without registering',
      async (staff) => {
        role = staff;
        const res = await post(body);
        expect(res.status).toBe(403);
        expect(registerHike.execute).not.toHaveBeenCalled();
      },
    );

    it.each([
      ['without a destination', { destination: undefined }],
      ['with an empty route', { route: '   ' }],
      ['with an impossible date', { departureDate: '2035-02-30' }],
      ['with a time out of format', { returnTime: '25:00' }],
      ['with 11 passage points', { passagePoints: Array.from({ length: 11 }, () => 'Point') }],
      ['with a predefined hike id of 0', { predefinedHikeId: 0 }],
      ['with the return at the departure', { returnTime: '08:00' }],
      ['with the return before the departure', { returnDate: '2035-05-31' }],
    ])('refuses a body %s (400) without registering', async (_c, patch) => {
      const res = await post({ ...body, ...patch });
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('Invalid data');
      expect(Array.isArray(res.body.issues)).toBe(true);
      expect(registerHike.execute).not.toHaveBeenCalled();
    });

    it('refuses an empty body (400)', async () => {
      await post({}).expect(400);
      expect(registerHike.execute).not.toHaveBeenCalled();
    });

    it('reports the return before the departure on returnTime', async () => {
      const res = await post({ ...body, returnTime: '07:00' });
      expect(res.body.issues).toEqual([
        expect.objectContaining({
          path: ['returnTime'],
          message: 'The expected return must be after the planned departure',
        }),
      ]);
    });

    it.each([
      ['FORBIDDEN', 403, 'A hiker profile is required to register a hike'],
      ['NOT_FOUND', 404, 'Predefined hike not found'],
      [
        'CONFLICT',
        409,
        'This hike overlaps your hike to Monte Vettore (2035-06-01 08:00 – 2035-06-01 17:00)',
      ],
      ['UNPROCESSABLE', 422, 'The planned departure must be in the future'],
    ] as const)('maps a %s of the use case to %i', async (code, status, message) => {
      registerHike.execute.mockRejectedValue(new DomainError(code, message));
      const res = await post(body);
      expect(res.status).toBe(status);
      expect(res.body.message).toBe(message);
    });

    describe('party (MH-23)', () => {
      const party = {
        partySize: 3,
        partyMembers: [
          { name: 'Marco Bianchi', phone: '+39 333 999 8888' },
          { name: 'Luca Verdi' },
        ],
      };
      const withParty: RegisteredHike = {
        ...registered,
        partySize: 3,
        partyMembers: [
          { name: 'Marco Bianchi', phone: '+39 333 999 8888' },
          { name: 'Luca Verdi', phone: null },
        ],
      };

      it('passes the party to the use case and returns the hike with it (201)', async () => {
        registerHike.execute.mockResolvedValue(withParty);
        const res = await post({ ...body, ...party });
        expect(res.status).toBe(201);
        expect(res.body).toEqual(withParty);
        expect(registerHike.execute).toHaveBeenCalledWith(
          5,
          { ...body, ...party },
          expect.any(Date),
        );
      });

      it('passes the details of the members trimmed', async () => {
        registerHike.execute.mockResolvedValue(withParty);
        await post({
          ...body,
          partyMembers: [{ name: '  Luca Verdi ', phone: ' 3470001111 ' }],
        }).expect(201);
        const [, input] = registerHike.execute.mock.calls[0] as [number, object];
        expect(input).toMatchObject({
          partyMembers: [{ name: 'Luca Verdi', phone: '3470001111' }],
        });
      });

      it('accepts the members without the size and the size without members', async () => {
        registerHike.execute.mockResolvedValue(registered);
        await post({ ...body, partyMembers: [{ phone: '3470001111' }] }).expect(201);
        await post({ ...body, partySize: 20 }).expect(201);
        expect(registerHike.execute).toHaveBeenCalledTimes(2);
      });

      it('passes neither field when the hiker gave no party', async () => {
        registerHike.execute.mockResolvedValue(registered);
        await post(body).expect(201);
        const [, input] = registerHike.execute.mock.calls[0] as [number, object];
        expect(input).not.toHaveProperty('partySize');
        expect(input).not.toHaveProperty('partyMembers');
      });

      it.each([
        ['with a party size of 0', { partySize: 0 }],
        ['with a party size of 21', { partySize: 21 }],
        ['with a party size that is not an integer', { partySize: 2.5 }],
        ['with a null party size', { partySize: null }],
        ['with a member without name and phone', { partyMembers: [{}] }],
        ['with a member whose phone is not a phone', { partyMembers: [{ phone: 'call me' }] }],
        ['with a member whose name has no letter', { partyMembers: [{ name: '42' }] }],
        ['with 20 members', { partyMembers: Array.from({ length: 20 }, () => ({ name: 'Ann' })) }],
        ['with as many members as the size', { partySize: 1, partyMembers: [{ name: 'Ann' }] }],
        ['with members that are not a list', { partyMembers: { name: 'Ann' } }],
      ])('refuses a body %s (400) without registering', async (_c, patch) => {
        const res = await post({ ...body, ...patch });
        expect(res.status).toBe(400);
        expect(res.body.message).toBe('Invalid data');
        expect(registerHike.execute).not.toHaveBeenCalled();
      });

      it('reports too many members on partyMembers', async () => {
        const res = await post({
          ...body,
          partySize: 2,
          partyMembers: [{ name: 'A' }, { name: 'B' }],
        });
        expect(res.body.issues).toEqual([
          expect.objectContaining({
            path: ['partyMembers'],
            message: 'There are more members than the party size allows',
          }),
        ]);
      });

      it('reports a member without details on its position', async () => {
        const res = await post({ ...body, partyMembers: [{ name: 'Ann' }, {}] });
        expect(res.body.issues).toEqual([
          expect.objectContaining({
            path: ['partyMembers', 1],
            message: 'A member needs a name or a phone number',
          }),
        ]);
      });

      it('refuses the staff (403) even with a valid party', async () => {
        role = 'EMPLOYEE';
        await post({ ...body, ...party }).expect(403);
        expect(registerHike.execute).not.toHaveBeenCalled();
      });

      it('returns the party of the hikes of the hiker (GET /hikes/mine)', async () => {
        listMine.execute.mockResolvedValue([withParty]);
        const res = await server().get('/hikes/mine').expect(200);
        expect(res.body).toEqual([withParty]);
      });
    });
  });

  describe('GET /hikes/predefined', () => {
    it('lists the predefined hikes for a hiker (200)', async () => {
      listPredefined.execute.mockResolvedValue(predefined);
      const res = await server().get('/hikes/predefined');
      expect(res.status).toBe(200);
      expect(res.body).toEqual(predefined);
    });

    it('returns an empty list (200)', async () => {
      listPredefined.execute.mockResolvedValue([]);
      const res = await server().get('/hikes/predefined');
      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it('refuses the staff (403) without reading the list', async () => {
      role = 'EMPLOYEE';
      await server().get('/hikes/predefined').expect(403);
      expect(listPredefined.execute).not.toHaveBeenCalled();
    });
  });

  describe('GET /hikes/mine', () => {
    it('lists the hikes of the logged-in hiker (200)', async () => {
      listMine.execute.mockResolvedValue([registered]);
      const res = await server().get('/hikes/mine');
      expect(res.status).toBe(200);
      expect(res.body).toEqual([registered]);
      expect(listMine.execute).toHaveBeenCalledWith(5);
    });

    it('maps a user without a hiker profile to 403', async () => {
      listMine.execute.mockRejectedValue(
        new DomainError('FORBIDDEN', 'A hiker profile is required to see your hikes'),
      );
      const res = await server().get('/hikes/mine');
      expect(res.status).toBe(403);
      expect(res.body.message).toBe('A hiker profile is required to see your hikes');
    });

    it('refuses the staff (403) without reading the hikes', async () => {
      role = 'WARDEN';
      await server().get('/hikes/mine').expect(403);
      expect(listMine.execute).not.toHaveBeenCalled();
    });
  });

  describe('POST /hikes/:id/check-in (MH-21)', () => {
    const checkedIn: RegisteredHike = { ...registered, checkedInAt: '2035-06-01T06:05:00.000Z' };
    const checkInPost = (id: string) => server().post(`/hikes/${id}/check-in`);

    it('checks in a hike of the logged-in hiker (200, not 201)', async () => {
      checkIn.execute.mockResolvedValue(checkedIn);
      const res = await checkInPost('1');
      expect(res.status).toBe(200);
      expect(res.body).toEqual(checkedIn);
      expect(checkIn.execute).toHaveBeenCalledWith(5, 'HIKER', 1, expect.any(Date));
    });

    it.each<Role>(['EMPLOYEE', 'WARDEN'])(
      'lets the %s check in, overriding the hiker-only role of the controller',
      async (staff) => {
        role = staff;
        checkIn.execute.mockResolvedValue(checkedIn);
        await checkInPost('1').expect(200);
        expect(checkIn.execute).toHaveBeenCalledWith(5, staff, 1, expect.any(Date));
      },
    );

    it('passes the current time to the use case', async () => {
      checkIn.execute.mockResolvedValue(checkedIn);
      const before = Date.now();
      await checkInPost('1');
      const now = (checkIn.execute.mock.calls[0] as [number, Role, number, Date])[3];
      expect(now.getTime()).toBeGreaterThanOrEqual(before);
      expect(now.getTime()).toBeLessThanOrEqual(Date.now());
    });

    it('ignores a body: the user and the role come from the session', async () => {
      checkIn.execute.mockResolvedValue(checkedIn);
      await checkInPost('1').send({ userId: 99, role: 'WARDEN', checkedInAt: 'x' }).expect(200);
      expect(checkIn.execute).toHaveBeenCalledWith(5, 'HIKER', 1, expect.any(Date));
    });

    it.each(['abc', '1.5', '1e3', '12abc'])(
      'refuses the id "%s" with 400 without calling the use case',
      async (id) => {
        await checkInPost(id).expect(400);
        expect(checkIn.execute).not.toHaveBeenCalled();
      },
    );

    it('passes a negative id to the use case, which does not find it', async () => {
      checkIn.execute.mockRejectedValue(new DomainError('NOT_FOUND', 'Hike not found'));
      const res = await checkInPost('-1');
      expect(res.status).toBe(404);
      expect(checkIn.execute).toHaveBeenCalledWith(5, 'HIKER', -1, expect.any(Date));
    });

    it.each([
      ['NOT_FOUND', 404, 'Hike not found'],
      ['FORBIDDEN', 403, 'You can check in only your own hikes'],
      ['CONFLICT', 409, 'The hike has not started yet'],
      ['CONFLICT', 409, 'The hike is already over'],
    ] as const)('maps a %s of the use case to %i (%s)', async (code, status, message) => {
      checkIn.execute.mockRejectedValue(new DomainError(code, message));
      const res = await checkInPost('1');
      expect(res.status).toBe(status);
      expect(res.body.message).toBe(message);
    });

    it('refuses GET on the check-in route', async () => {
      await server().get('/hikes/1/check-in').expect(404);
      expect(checkIn.execute).not.toHaveBeenCalled();
    });
  });

  describe('POST /hikes/:id/complete', () => {
    const completed = { ...registered, completedAt: '2035-06-01T15:20:00.000Z', cancelled: false };
    const complete = (id: string) => server().post(`/hikes/${id}/complete`);

    it('marks the hike of the logged-in hiker as completed (200)', async () => {
      completeHike.execute.mockResolvedValue(completed);
      const res = await complete('1');
      expect(res.status).toBe(200);
      expect(res.body).toEqual(completed);
      expect(completeHike.execute).toHaveBeenCalledWith(5, 1, expect.any(Date));
    });

    it('returns a cancelled hike as it is (200)', async () => {
      const cancelled = { ...completed, cancelled: true };
      completeHike.execute.mockResolvedValue(cancelled);
      const res = await complete('1');
      expect(res.status).toBe(200);
      expect(res.body).toEqual(cancelled);
    });

    it('passes the current time to the use case', async () => {
      completeHike.execute.mockResolvedValue(completed);
      const before = Date.now();
      await complete('1');
      const now = (completeHike.execute.mock.calls[0] as [number, number, Date])[2];
      expect(now.getTime()).toBeGreaterThanOrEqual(before);
      expect(now.getTime()).toBeLessThanOrEqual(Date.now());
    });

    it('ignores a body: the hiker is the one of the session', async () => {
      completeHike.execute.mockResolvedValue(completed);
      await complete('1').send({ hikerId: 99, cancelled: false }).expect(200);
      expect(completeHike.execute).toHaveBeenCalledWith(5, 1, expect.any(Date));
    });

    it.each(['EMPLOYEE', 'WARDEN'] as const)(
      'refuses the %s (403) without completing',
      async (staff) => {
        role = staff;
        await complete('1').expect(403);
        expect(completeHike.execute).not.toHaveBeenCalled();
      },
    );

    // An integer outside the range of the ids is the use case's: the hike is not found (404).
    it.each([
      ['0', 0],
      ['-1', -1],
      ['3000000000', 3_000_000_000],
    ])('passes the integer id %s to the use case', async (id, parsed) => {
      completeHike.execute.mockRejectedValue(new DomainError('NOT_FOUND', 'Hike not found'));
      await complete(id).expect(404);
      expect(completeHike.execute).toHaveBeenCalledWith(5, parsed, expect.any(Date));
    });

    it.each(['abc', '1.5'])('refuses the id %s (400) without completing', async (id) => {
      await complete(id).expect(400);
      expect(completeHike.execute).not.toHaveBeenCalled();
    });

    it.each([
      ['FORBIDDEN', 403, 'A hiker profile is required to complete a hike'],
      ['NOT_FOUND', 404, 'Hike not found'],
      ['CONFLICT', 409, 'This hike is already marked as completed'],
      ['CONFLICT', 409, 'This hike is already cancelled'],
    ] as const)('maps a %s of the use case to %i', async (code, status, message) => {
      completeHike.execute.mockRejectedValue(new DomainError(code, message));
      const res = await complete('1');
      expect(res.status).toBe(status);
      expect(res.body.message).toBe(message);
    });
  });
});
