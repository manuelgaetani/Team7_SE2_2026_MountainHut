import { describe, expect, it } from 'vitest';
import type { MealFilter, MenuCourse, MenuDish, MenuMark } from '@mountain-hut/shared';
import { filterCourses, isFilterActive, suitsFilter } from './meal-filter.js';

// MH-11 white box: which dishes suit a party. A dish is left out when it contains an excluded
// allergen; with a diet it must be marked for it, and a vegan dish is vegetarian too.

const dish = (name: string, marks: MenuMark[] = []): MenuDish => ({
  name,
  translation: name,
  price: 10,
  description: '',
  marks,
});
const none: MealFilter = { exclude: [] };

describe('suitsFilter', () => {
  it('keeps every dish when nothing is excluded and no diet is asked', () => {
    expect(suitsFilter(dish('Polenta', ['GLUTEN', 'DAIRY']), none)).toBe(true);
    expect(suitsFilter(dish('Water'), none)).toBe(true);
  });

  it('leaves out a dish that contains an excluded allergen', () => {
    expect(suitsFilter(dish('Polenta', ['DAIRY']), { exclude: ['DAIRY'] })).toBe(false);
  });

  it('leaves out a dish that contains any one of the excluded allergens', () => {
    expect(suitsFilter(dish('Strudel', ['NUTS']), { exclude: ['GLUTEN', 'NUTS'] })).toBe(false);
  });

  it('keeps a dish that contains other allergens only', () => {
    expect(suitsFilter(dish('Polenta', ['DAIRY']), { exclude: ['GLUTEN', 'EGG'] })).toBe(true);
  });

  it('keeps a dish without marks when allergens are excluded (no mark: none of them)', () => {
    expect(suitsFilter(dish('Soup'), { exclude: ['GLUTEN'] })).toBe(true);
  });

  it.each<[string, MenuMark[], boolean]>([
    ['marked Vegan', ['VEGAN'], true],
    ['marked Vegetarian and Vegan', ['VEGETARIAN', 'VEGAN'], true],
    ['marked Vegetarian only', ['VEGETARIAN'], false],
    ['without a diet mark', ['GLUTEN'], false],
  ])('for a vegan party, a dish %s suits: %s', (_name, marks, suits) => {
    expect(suitsFilter(dish('D', marks), { exclude: [], diet: 'VEGAN' })).toBe(suits);
  });

  it.each<[string, MenuMark[], boolean]>([
    ['marked Vegetarian', ['VEGETARIAN'], true],
    ['marked Vegan only', ['VEGAN'], true],
    ['without a diet mark', ['DAIRY'], false],
    ['without marks', [], false],
  ])('for a vegetarian party, a dish %s suits: %s', (_name, marks, suits) => {
    expect(suitsFilter(dish('D', marks), { exclude: [], diet: 'VEGETARIAN' })).toBe(suits);
  });

  it('needs both: the diet and none of the excluded allergens', () => {
    const filter: MealFilter = { exclude: ['NUTS'], diet: 'VEGAN' };
    expect(suitsFilter(dish('Salad', ['VEGAN']), filter)).toBe(true);
    expect(suitsFilter(dish('Cake', ['NUTS', 'VEGAN']), filter)).toBe(false);
  });
});

describe('isFilterActive', () => {
  it('is off with nothing excluded and no diet', () => {
    expect(isFilterActive(none)).toBe(false);
  });

  it('is on with an excluded allergen or with a diet', () => {
    expect(isFilterActive({ exclude: ['SOY'] })).toBe(true);
    expect(isFilterActive({ exclude: [], diet: 'VEGETARIAN' })).toBe(true);
  });
});

describe('filterCourses', () => {
  const courses: MenuCourse[] = [
    { name: 'Primi', dishes: [dish('Pasta', ['GLUTEN']), dish('Risotto', ['DAIRY'])] },
    { name: 'Secondi', dishes: [dish('Cervo'), dish('Tofu', ['SOY', 'VEGAN'])] },
    { name: 'Dolci', dishes: [dish('Torta', ['GLUTEN', 'EGG'])] },
  ];

  it('keeps only the dishes that suit, in the same order, and the course names', () => {
    expect(filterCourses(courses, { exclude: ['DAIRY'] })).toEqual([
      { name: 'Primi', dishes: [dish('Pasta', ['GLUTEN'])] },
      courses[1],
      courses[2],
    ]);
  });

  it('does not list a course left without dishes', () => {
    expect(filterCourses(courses, { exclude: ['GLUTEN'] }).map((c) => c.name)).toEqual([
      'Primi',
      'Secondi',
    ]);
  });

  it('gives no course when no dish suits', () => {
    expect(filterCourses(courses, { exclude: ['GLUTEN', 'DAIRY', 'SOY'], diet: 'VEGAN' })).toEqual(
      [],
    );
  });

  it('does not change the courses it is given', () => {
    const copy = structuredClone(courses);
    filterCourses(courses, { exclude: ['GLUTEN'] });
    expect(courses).toEqual(copy);
  });
});
