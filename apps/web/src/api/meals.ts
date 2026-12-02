import type { Meal, MenuAllergen, MenuDiet } from '../lib/meals.ts';
import { apiGet } from './client.ts';

// What the visitor asked for on the meals page (MH-11).
export interface MealsQuery {
  date: string; // YYYY-MM-DD
  exclude: MenuAllergen[];
  diet: MenuDiet | null;
}

// The query string of GET /api/meals: an empty allergen list or no diet are not sent, since the
// API refuses an empty `exclude`.
export function mealsPath(query: MealsQuery): string {
  const params = new URLSearchParams({ date: query.date });
  if (query.exclude.length > 0) params.set('exclude', query.exclude.join(','));
  if (query.diet) params.set('diet', query.diet);
  return `/meals?${params.toString()}`;
}

// Public: no session needed.
export function fetchMeals(query: MealsQuery): Promise<Meal[]> {
  return apiGet<Meal[]>(mealsPath(query));
}
