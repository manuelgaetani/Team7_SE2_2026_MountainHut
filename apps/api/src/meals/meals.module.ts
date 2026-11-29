import { Module } from '@nestjs/common';
import { ListMeals } from './application/list-meals.js';
import { MealsRepository } from './application/meals.repository.port.js';
import { PrismaMealsRepository } from './infrastructure/prisma-meals.repository.js';
import { MealsController } from './presentation/meals.controller.js';

// MH-11: the meal times of the hut and their menus, for anyone.
@Module({
  controllers: [MealsController],
  providers: [ListMeals, { provide: MealsRepository, useClass: PrismaMealsRepository }],
})
export class MealsModule {}
