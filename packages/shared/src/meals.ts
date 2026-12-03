import { z } from 'zod';
import { MENU_ALLERGENS, MENU_DIETS } from './menu-format.js';
import type { MenuAllergen, MenuCourse } from './menu-format.js';
import { localDateSchema } from './primitives.js';

// MH-11: anyone can see the meal times of the hut and their menus, and keep only the dishes that
// suit their party. Query strings only carry strings: the allergens are one comma-separated list.

export const MEALS_ERRORS = {
  exclude: `Expected allergens separated by commas: ${MENU_ALLERGENS.join(', ')}`,
} as const;

const allergenSchema = z.enum(MENU_ALLERGENS);

export const listMealsQuerySchema = z.object({
  // The day to show, in the hut's local time. Without it, every meal that is not over yet.
  date: localDateSchema.optional(),
  // Dishes that contain any of these allergens are left out, e.g. "GLUTEN,DAIRY". Each allergen
  // counts once, however many times it is written.
  exclude: z
    .string()
    .transform((list, ctx) => {
      const parts = list.split(',');
      if (parts.some((part) => !allergenSchema.safeParse(part).success)) {
        ctx.addIssue({ code: 'custom', message: MEALS_ERRORS.exclude });
        return z.NEVER;
      }
      return MENU_ALLERGENS.filter((a) => parts.includes(a));
    })
    .optional(),
  // VEGETARIAN keeps the dishes marked Vegetarian or Vegan; VEGAN only those marked Vegan.
  diet: z.enum(MENU_DIETS).optional(),
});
export type ListMealsQuery = z.infer<typeof listMealsQuerySchema>;

// What a party cannot eat or wants to eat.
export interface MealFilter {
  exclude: MenuAllergen[];
  diet?: (typeof MENU_DIETS)[number];
}

// The menu of a meal.
export interface MealMenu {
  // The text written by the staff, always whole.
  text: string;
  // When the menu was last written (ISO 8601).
  updatedAt: string;
  // The courses read from the text, with only the dishes that suit the filter. Courses left
  // without dishes are not listed. null when the text is free text, not written by the menu
  // editor: it cannot be filtered, and the text is the menu.
  courses: MenuCourse[] | null;
}

// A meal time of the hut: a slot, with its menu.
export interface Meal {
  slotId: number;
  // Local time of the hut.
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  // null while the menu of the slot is not out.
  menu: MealMenu | null;
}
