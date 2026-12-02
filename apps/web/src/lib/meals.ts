// MH-11: what the meals page says about the meal times and their menus.

import { localDateSchema, localTimeSchema } from '@mountain-hut/shared';
import type { MenuCourse } from './menu.ts';

// The values the API takes as filter: the allergen marks to leave out (`exclude`, in legend
// order) and the diet marks (`diet`).
export const MENU_ALLERGENS = ['GLUTEN', 'DAIRY', 'EGG', 'NUTS', 'SOY'] as const;
export type MenuAllergen = (typeof MENU_ALLERGENS)[number];
export type MenuDiet = 'VEGETARIAN' | 'VEGAN';

// The answer of GET /api/meals (MH-11), as written in the story. The same contract as `Meal` and
// `MealMenu` of `@mountain-hut/shared` on the API branch.
export interface MealMenu {
  // The text written by the staff, always whole.
  text: string;
  updatedAt: string; // ISO 8601
  // Only the dishes that suit the filter; courses left empty are not listed. null for a free-text
  // menu, which is never filtered.
  courses: MenuCourse[] | null;
}

export interface Meal {
  slotId: number;
  date: string; // YYYY-MM-DD, hut local time
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  // null while the menu of the slot is not out.
  menu: MealMenu | null;
}

// A slot has no name: the meal is named from the time it starts. Before 11:00 breakfast, before
// 17:00 lunch, then dinner.
export function mealName(startTime: string): 'Breakfast' | 'Lunch' | 'Dinner' {
  if (startTime < '11:00') return 'Breakfast';
  if (startTime < '17:00') return 'Lunch';
  return 'Dinner';
}

// The meal shown when the visitor has not picked one: the first with a menu out, else the first.
export function defaultMeal(meals: Meal[]): Meal | undefined {
  return meals.find((m) => m.menu !== null) ?? meals[0];
}

export const dishCount = (courses: MenuCourse[]): number =>
  courses.reduce((n, c) => n + c.dishes.length, 0);

export const dishesLabel = (n: number): string => (n === 1 ? '1 dish' : `${n} dishes`);

// The line under the filter: how many dishes are shown, with the verb agreeing with the number.
export function dishCountLine(n: number, filtered: boolean): string {
  if (!filtered) return `${dishesLabel(n)} · Choose a dietary preference to narrow your options.`;
  if (n === 0) return 'No dish suits your choices.';
  return n === 1 ? '1 dish suits your choices.' : `${n} dishes suit your choices.`;
}

// The courses the menu editor proposes (MH-10) are named in Italian; the page speaks English, so
// those four get their English name. A course the staff named otherwise is shown as written.
const COURSE_NAMES: Record<string, string> = {
  antipasti: 'Starters',
  primi: 'First courses',
  secondi: 'Main courses',
  dolci: 'Desserts',
};

export const courseLabel = (name: string): string =>
  COURSE_NAMES[name.trim().toLowerCase()] ?? name;

// The address of the meals page on a day, with the meal that starts at `time` chosen.
export function mealsPagePath(choice: { date: string; time: string }): string {
  return `/meals?${new URLSearchParams(choice).toString()}`;
}

// What the meals page opens on: the day and the start of a meal from its address, when they are
// valid and the day is not past; otherwise today, and the first meal with a menu out (time null).
export function mealsPageChoice(
  params: URLSearchParams,
  today: string,
): { date: string; time: string | null } {
  const date = localDateSchema.safeParse(params.get('date'));
  if (!date.success || date.data < today) return { date: today, time: null };
  const time = localTimeSchema.safeParse(params.get('time'));
  return { date: date.data, time: time.success ? time.data : null };
}
