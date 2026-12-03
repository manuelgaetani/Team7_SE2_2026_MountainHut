import type { INestApplication } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MEALS_ERRORS } from '@mountain-hut/shared';
import { DomainExceptionFilter } from '../../presentation/domain-exception.filter.js';
import { ListMeals } from '../application/list-meals.js';
import { MealsController } from './meals.controller.js';

// MH-11 (R1, R10): GET /api/meals is public, like the availability check: a user is anyone on
// the public pages. The query is validated by the shared schema; invalid values answer 400
// without reading. The use case is a mock.

const meals = [
  {
    slotId: 3,
    date: '2035-06-15',
    startTime: '12:00',
    endTime: '14:00',
    menu: { text: 'Soup', updatedAt: '2035-06-10T09:30:00.000Z', courses: null },
  },
  { slotId: 4, date: '2035-06-15', startTime: '19:00', endTime: '21:00', menu: null },
];

describe('MealsController', () => {
  let app: INestApplication<App>;
  const listMeals = { execute: vi.fn() };

  beforeEach(async () => {
    vi.resetAllMocks();
    // No guard is overridden: the route is public, so it must work without a session.
    const module = await Test.createTestingModule({
      controllers: [MealsController],
      providers: [{ provide: ListMeals, useValue: listMeals }],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalFilters(new DomainExceptionFilter());
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  const get = (query: Record<string, string | string[]> = {}) =>
    request(app.getHttpServer()).get('/meals').query(query);

  describe('public access (R1)', () => {
    it('has no auth guard on the controller or on the route', () => {
      expect(Reflect.getMetadata(GUARDS_METADATA, MealsController)).toBeUndefined();
      expect(Reflect.getMetadata(GUARDS_METADATA, MealsController.prototype.list)).toBeUndefined();
    });

    it('answers 200 with the meals, without any login', async () => {
      listMeals.execute.mockResolvedValue(meals);
      const response = await get().expect(200);
      expect(response.body).toEqual(meals);
      expect(listMeals.execute).toHaveBeenCalledWith({});
    });

    it('answers the same with session cookies, even invalid ones: they are not read', async () => {
      listMeals.execute.mockResolvedValue(meals);
      const response = await get().set('Cookie', 'token=not-a-jwt; refresh_token=x').expect(200);
      expect(response.body).toEqual(meals);
      expect(listMeals.execute).toHaveBeenCalledWith({});
    });

    it('answers 200 with an empty list when there is no meal', async () => {
      listMeals.execute.mockResolvedValue([]);
      expect((await get().expect(200)).body).toEqual([]);
    });
  });

  describe('the query', () => {
    beforeEach(() => {
      listMeals.execute.mockResolvedValue([]);
    });

    it('gives the use case the day, the allergens as a list and the diet', async () => {
      await get({ date: '2035-06-15', exclude: 'GLUTEN,DAIRY', diet: 'VEGAN' }).expect(200);
      expect(listMeals.execute).toHaveBeenCalledWith({
        date: '2035-06-15',
        exclude: ['GLUTEN', 'DAIRY'],
        diet: 'VEGAN',
      });
    });

    it('gives the allergens once each, in the order of the legend', async () => {
      await get({ exclude: 'SOY,GLUTEN,SOY' }).expect(200);
      expect(listMeals.execute).toHaveBeenCalledWith({ exclude: ['GLUTEN', 'SOY'] });
    });

    it.each([['VEGETARIAN'], ['VEGAN']])('gives the use case the diet %s', async (diet) => {
      await get({ diet }).expect(200);
      expect(listMeals.execute).toHaveBeenCalledWith({ diet });
    });

    it('gives only the query: the use case reads the clock itself', async () => {
      await get({ date: '2035-06-15' }).expect(200);
      expect(listMeals.execute.mock.calls[0]).toEqual([{ date: '2035-06-15' }]);
    });

    it('removes the query parameters it does not know', async () => {
      await get({ partySize: '4', slotId: '3' }).expect(200);
      expect(listMeals.execute).toHaveBeenCalledWith({});
    });
  });

  describe('invalid queries (R10)', () => {
    it('answers 400 with the message for an unknown allergen, without reading', async () => {
      const response = await get({ exclude: 'GLUTEN,FISH' }).expect(400);
      expect(response.body).toMatchObject({
        message: 'Invalid data',
        issues: [{ path: ['exclude'], message: MEALS_ERRORS.exclude }],
      });
      expect(listMeals.execute).not.toHaveBeenCalled();
    });

    it.each([
      ['a malformed date', { date: '15-06-2035' }],
      ['a date that does not exist', { date: '2035-02-30' }],
      ['February 29 of a common year', { date: '2035-02-29' }],
      ['an empty date', { date: '' }],
      ['an unknown diet', { diet: 'OMNIVORE' }],
      ['a diet in lower case', { diet: 'vegan' }],
      ['an empty exclude', { exclude: '' }],
      ['exclude in lower case', { exclude: 'gluten' }],
      ['exclude with spaces', { exclude: 'GLUTEN, DAIRY' }],
      ['exclude written twice', { exclude: ['GLUTEN', 'DAIRY'] }],
      ['the date written twice', { date: ['2035-06-15', '2035-06-16'] }],
    ])('answers 400 for %s, without reading', async (_name, query) => {
      const response = await get(query).expect(400);
      expect(response.body.message).toBe('Invalid data');
      expect(listMeals.execute).not.toHaveBeenCalled();
    });

    it('answers 400 when one parameter is invalid and the others are valid', async () => {
      await get({ date: '2035-06-15', exclude: 'GLUTEN', diet: 'OMNIVORE' }).expect(400);
      expect(listMeals.execute).not.toHaveBeenCalled();
    });
  });

  describe('failures', () => {
    it('answers 500 when reading fails unexpectedly', async () => {
      listMeals.execute.mockRejectedValue(new Error('database down'));
      await get().expect(500);
    });
  });
});
