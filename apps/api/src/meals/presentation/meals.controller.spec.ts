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

// MH-11: GET /api/meals is public, like the availability check: a user is anyone on the public
// pages. The query is validated by the shared schema; invalid values answer 400.

const meals = [
  {
    slotId: 3,
    date: '2035-06-15',
    startTime: '12:00',
    endTime: '14:00',
    menu: { text: 'Soup', updatedAt: '2035-06-10T09:30:00.000Z', courses: null },
  },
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

  it('is public: no auth guard on the controller or on the route', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, MealsController)).toBeUndefined();
    expect(Reflect.getMetadata(GUARDS_METADATA, MealsController.prototype.list)).toBeUndefined();
  });

  it('answers 200 with the meals, without any login', async () => {
    listMeals.execute.mockResolvedValue(meals);
    const response = await get().expect(200);
    expect(response.body).toEqual(meals);
    expect(listMeals.execute).toHaveBeenCalledWith({});
  });

  it('answers 200 with an empty list when there is no meal', async () => {
    listMeals.execute.mockResolvedValue([]);
    expect((await get().expect(200)).body).toEqual([]);
  });

  it('gives the use case the day, the allergens as a list and the diet', async () => {
    listMeals.execute.mockResolvedValue([]);
    await get({ date: '2035-06-15', exclude: 'GLUTEN,DAIRY', diet: 'VEGAN' }).expect(200);
    expect(listMeals.execute).toHaveBeenCalledWith({
      date: '2035-06-15',
      exclude: ['GLUTEN', 'DAIRY'],
      diet: 'VEGAN',
    });
  });

  it('removes the query parameters it does not know', async () => {
    listMeals.execute.mockResolvedValue([]);
    await get({ partySize: '4', slotId: '3' }).expect(200);
    expect(listMeals.execute).toHaveBeenCalledWith({});
  });

  it('answers 400 with the message for an unknown allergen, without reading', async () => {
    const response = await get({ exclude: 'GLUTEN,FISH' }).expect(400);
    expect(JSON.stringify(response.body)).toContain(MEALS_ERRORS.exclude);
    expect(listMeals.execute).not.toHaveBeenCalled();
  });

  it.each([
    ['a malformed date', { date: '15-06-2035' }],
    ['a date that does not exist', { date: '2035-02-30' }],
    ['an unknown diet', { diet: 'OMNIVORE' }],
    ['exclude written twice', { exclude: ['GLUTEN', 'DAIRY'] }],
  ])('answers 400 for %s', async (_name, query) => {
    await get(query).expect(400);
    expect(listMeals.execute).not.toHaveBeenCalled();
  });

  it('answers 500 when reading fails unexpectedly', async () => {
    listMeals.execute.mockRejectedValue(new Error('database down'));
    await get().expect(500);
  });
});
