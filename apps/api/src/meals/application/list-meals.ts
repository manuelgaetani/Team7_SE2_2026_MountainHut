import { Injectable, Optional } from '@nestjs/common';
import { textToCourses } from '@mountain-hut/shared';
import type { ListMealsQuery, Meal, MealFilter, MealMenu } from '@mountain-hut/shared';
import { AppConfig, DEFAULT_BOOKING_TIMEZONE } from '../../config/app-config.js';
import { filterCourses, isFilterActive } from '../domain/meal-filter.js';
import { MealsRepository } from './meals.repository.port.js';
import type { StoredMeal } from './meals.repository.port.js';

// MH-11: anyone sees the meal times of the hut and their menus, so that they find options that
// suit their party.
@Injectable()
export class ListMeals {
  private readonly timeZone: string;

  constructor(
    private readonly repo: MealsRepository,
    // Always given in the app (ConfigModule is global). Optional so the use case can also be
    // built with the repository alone: then the default zone of the hut is used.
    @Optional() config?: AppConfig,
  ) {
    this.timeZone = config?.bookingTimeZone ?? DEFAULT_BOOKING_TIMEZONE;
  }

  async execute(query: ListMealsQuery, now = new Date()): Promise<Meal[]> {
    const filter: MealFilter = { exclude: query.exclude ?? [], diet: query.diet };
    const meals = await this.repo.findMeals(this.timeZone, now, query.date);
    return meals.map((meal) => ({
      slotId: meal.slotId,
      date: meal.date,
      startTime: meal.startTime,
      endTime: meal.endTime,
      menu: meal.menu ? toMealMenu(meal.menu, filter) : null,
    }));
  }
}

// The text stays whole; the courses keep only the dishes that suit the filter. A free text has
// no courses to filter.
function toMealMenu(menu: NonNullable<StoredMeal['menu']>, filter: MealFilter): MealMenu {
  const courses = textToCourses(menu.text);
  return {
    text: menu.text,
    updatedAt: menu.updatedAt.toISOString(),
    courses: courses && isFilterActive(filter) ? filterCourses(courses, filter) : courses,
  };
}
