import { Controller, Get, Query } from '@nestjs/common';
import { ApiQuery, ApiTags } from '@nestjs/swagger';
import { listMealsQuerySchema } from '@mountain-hut/shared';
import type { ListMealsQuery, Meal } from '@mountain-hut/shared';
import { ZodValidationPipe } from '../../presentation/zod-validation.pipe.js';
import { ListMeals } from '../application/list-meals.js';

// MH-11: public, like the availability check (MH-04): a user is anyone on the public pages.
@ApiTags('meals')
@Controller('meals')
export class MealsController {
  constructor(private readonly listMeals: ListMeals) {}

  @Get()
  @ApiQuery({ name: 'date', required: false, example: '2035-06-15' })
  @ApiQuery({
    name: 'exclude',
    required: false,
    example: 'GLUTEN,DAIRY',
    description: 'Leave out the dishes with any of these allergens: GLUTEN, DAIRY, EGG, NUTS, SOY',
  })
  @ApiQuery({ name: 'diet', required: false, enum: ['VEGETARIAN', 'VEGAN'] })
  list(@Query(new ZodValidationPipe(listMealsQuerySchema)) query: ListMealsQuery): Promise<Meal[]> {
    return this.listMeals.execute(query);
  }
}
