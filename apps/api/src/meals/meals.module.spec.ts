import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigModule } from '../config/config.module.js';
import { PrismaModule } from '../infrastructure/prisma/prisma.module.js';
import { PrismaService } from '../infrastructure/prisma/prisma.service.js';
import { ListMeals } from './application/list-meals.js';
import { MealsRepository } from './application/meals.repository.port.js';
import { PrismaMealsRepository } from './infrastructure/prisma-meals.repository.js';
import { MealsModule } from './meals.module.js';
import { MealsController } from './presentation/meals.controller.js';

// MH-11: the wiring of the module. The port of the meals is backed by the Prisma adapter, and the
// use case gets the zone of the hut from the configuration (BOOKING_TIMEZONE).

describe('MealsModule', () => {
  beforeEach(() => {
    vi.stubEnv('JWT_SECRET', 'unit-test-secret');
    vi.stubEnv('DATABASE_URL', 'postgresql://x');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const compile = () =>
    Test.createTestingModule({ imports: [ConfigModule, PrismaModule, MealsModule] })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();

  it('provides the controller, the use case and the Prisma repository of the meals', async () => {
    const module = await compile();
    expect(module.get(MealsController)).toBeInstanceOf(MealsController);
    expect(module.get(ListMeals)).toBeInstanceOf(ListMeals);
    expect(module.get(MealsRepository)).toBeInstanceOf(PrismaMealsRepository);
  });

  it('reads the meals in the zone of the hut set in BOOKING_TIMEZONE', async () => {
    vi.stubEnv('BOOKING_TIMEZONE', 'Europe/Zurich');
    const module = await compile();
    const findMeals = vi.spyOn(module.get(MealsRepository), 'findMeals').mockResolvedValue([]);
    const now = new Date('2035-06-15T08:00:00.000Z');
    await module.get(ListMeals).execute({}, now);
    expect(findMeals).toHaveBeenCalledWith('Europe/Zurich', now, undefined);
  });
});
