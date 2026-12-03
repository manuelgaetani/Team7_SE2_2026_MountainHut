// MH-10: the menu of a time slot. A few courses, a few dishes of quality: a mountain hut.
// The API stores a menu as one text (`@mountain-hut/shared`, `defineMenuSchema`); the web app
// writes the courses into that text and reads them back (`menuToText`, `textToCourses`).

import { MENU_MARKS, type MenuCourse, type MenuMark } from '@mountain-hut/shared';

// The marks, the courses and their text layout are shared with the API, which filters the dishes
// for MH-11.
export {
  cleanCourses,
  formatPrice,
  MENU_MARKS,
  sortMarks,
  type MenuCourse,
  type MenuDish,
  type MenuMark,
} from '@mountain-hut/shared';

export const markLabel = (mark: MenuMark): string =>
  MENU_MARKS.find((m) => m.mark === mark)?.label ?? mark;

export interface SlotMenu {
  slotId: number;
  // The text stored by the API.
  text: string;
  // The courses read from the text; null when the text was not written by the menu editor
  // (for example sent straight to the API), so it is shown as formatted free text.
  courses: MenuCourse[] | null;
  updatedAt: string; // ISO
}

// A menu already written, with its slot: the ones the staff can start from.
export interface PastMenu extends SlotMenu {
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  endTime: string; // HH:MM
}

export const MAX_COURSES = 4;
export const MAX_DISHES = 4;
export const MAX_DESCRIPTION = 280;
export const MAX_PRICE = 999;

export const DEFAULT_COURSES = ['Antipasti', 'Primi', 'Secondi', 'Dolci'] as const;

// A price as typed: "9", "9.5", "9,50". NaN for anything else ("", "1e2", "0x10", "9.505").
const PRICE = /^\d+(?:[.,]\d{1,2})?$/;
export const parsePrice = (text: string): number => {
  const value = text.trim();
  return PRICE.test(value) ? Number(value.replace(',', '.')) : Number.NaN;
};

export const courseKey = (c: number): string => `course-${c}`;
export const dishKey = (
  c: number,
  d: number,
  field: 'name' | 'translation' | 'price' | 'description',
) => `dish-${c}-${d}-${field}`;

// The messages of the fields that cannot be saved, keyed as above, plus "form" for the menu.
export function menuErrors(courses: MenuCourse[]): Partial<Record<string, string>> {
  const found: Partial<Record<string, string>> = {};
  courses.forEach((course, c) => {
    // A course with no dishes is left out on save, so its name does not matter.
    if (course.dishes.length > 0 && course.name.trim() === '') {
      found[courseKey(c)] = 'Name the course, or remove it.';
    }
    course.dishes.forEach((dish, d) => {
      if (dish.name.trim() === '') found[dishKey(c, d, 'name')] = 'Enter the name of the dish.';
      if (dish.translation.trim() === '') {
        found[dishKey(c, d, 'translation')] = 'Enter the English name.';
      }
      if (!Number.isFinite(dish.price) || dish.price <= 0) {
        found[dishKey(c, d, 'price')] = 'Enter a price above 0, such as 12 or 9.50.';
      } else if (dish.price > MAX_PRICE) {
        found[dishKey(c, d, 'price')] = `A price can be at most € ${MAX_PRICE}.`;
      }
      if (dish.description.length > MAX_DESCRIPTION) {
        found[dishKey(c, d, 'description')] =
          `A description can be at most ${MAX_DESCRIPTION} characters.`;
      }
    });
  });
  if (!courses.some((c) => c.dishes.length > 0)) found.form = 'Add at least one dish.';
  return found;
}

export const coursesLabel = (n: number): string => (n === 1 ? '1 course' : `${n} courses`);
