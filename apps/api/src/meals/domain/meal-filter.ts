import type { MealFilter, MenuCourse, MenuDish } from '@mountain-hut/shared';

// MH-11: a dish suits a party when it contains none of the allergens the party excludes and, if
// the party asks for a diet, it is marked for it. A vegan dish is vegetarian too.
export function suitsFilter(dish: MenuDish, filter: MealFilter): boolean {
  if (filter.exclude.some((allergen) => dish.marks.includes(allergen))) return false;
  if (filter.diet === 'VEGAN') return dish.marks.includes('VEGAN');
  if (filter.diet === 'VEGETARIAN') {
    return dish.marks.includes('VEGETARIAN') || dish.marks.includes('VEGAN');
  }
  return true;
}

// True when the filter leaves out at least one kind of dish.
export const isFilterActive = (filter: MealFilter): boolean =>
  filter.exclude.length > 0 || filter.diet !== undefined;

// The courses with only the dishes that suit the filter, in the same order. A course left
// without dishes is not listed.
export function filterCourses(courses: MenuCourse[], filter: MealFilter): MenuCourse[] {
  return courses
    .map((course) => ({
      name: course.name,
      dishes: course.dishes.filter((dish) => suitsFilter(dish, filter)),
    }))
    .filter((course) => course.dishes.length > 0);
}
