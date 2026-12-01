import { describe, expect, it } from 'vitest';
import { MENU_ALLERGENS } from '@mountain-hut/shared';
import type { MealFilter, MenuCourse, MenuDish, MenuMark } from '@mountain-hut/shared';
import { filterCourses, isFilterActive, suitsFilter } from './meal-filter.js';

// MH-11 (R6-R8): which dishes suit a party. A dish is left out when it contains an excluded
// allergen; with a diet it must be marked for it, and a vegan dish is vegetarian too. A dish
// without marks contains none of the allergens and is neither vegetarian nor vegan.
// Black box: equivalence classes of the marks of a dish against each filter (no filter, each
// allergen, several allergens, each diet, both). White box: the order of the checks in
// suitsFilter (allergens first, then the diet), both conditions of isFilterActive, and the two
// steps of filterCourses (dishes filtered, empty courses dropped).

const dish = (name: string, marks: MenuMark[] = []): MenuDish => ({
  name,
  translation: name,
  price: 10,
  description: '',
  marks,
});
const none: MealFilter = { exclude: [] };

describe('suitsFilter', () => {
  describe('without a filter', () => {
    it.each<[string, MenuMark[]]>([
      ['without marks', []],
      ['with allergens', ['GLUTEN', 'DAIRY']],
      ['marked Vegetarian', ['VEGETARIAN']],
      ['with every mark', ['GLUTEN', 'DAIRY', 'EGG', 'NUTS', 'SOY', 'VEGETARIAN', 'VEGAN']],
    ])('keeps a dish %s', (_name, marks) => {
      expect(suitsFilter(dish('D', marks), none)).toBe(true);
    });
  });

  describe('excluded allergens (R6)', () => {
    it.each(MENU_ALLERGENS.map((a) => [a]))('leaves out a dish that contains %s', (allergen) => {
      expect(suitsFilter(dish('D', [allergen]), { exclude: [allergen] })).toBe(false);
    });

    it.each(MENU_ALLERGENS.map((a) => [a]))(
      'keeps a dish that contains every allergen but %s, when %s is excluded',
      (allergen) => {
        const others = MENU_ALLERGENS.filter((a) => a !== allergen);
        expect(suitsFilter(dish('D', others), { exclude: [allergen] })).toBe(true);
      },
    );

    it('leaves out a dish that contains any one of the excluded allergens', () => {
      expect(suitsFilter(dish('Strudel', ['NUTS']), { exclude: ['GLUTEN', 'NUTS'] })).toBe(false);
      expect(suitsFilter(dish('Pasta', ['GLUTEN']), { exclude: ['GLUTEN', 'NUTS'] })).toBe(false);
    });

    it('leaves out a dish that contains several of the excluded allergens', () => {
      expect(suitsFilter(dish('Torta', ['GLUTEN', 'EGG']), { exclude: ['GLUTEN', 'EGG'] })).toBe(
        false,
      );
    });

    it('keeps a dish that contains other allergens only', () => {
      expect(suitsFilter(dish('Polenta', ['DAIRY']), { exclude: ['GLUTEN', 'EGG'] })).toBe(true);
    });

    it('keeps a dish without marks when allergens are excluded (no mark: none of them)', () => {
      expect(suitsFilter(dish('Soup'), { exclude: [...MENU_ALLERGENS] })).toBe(true);
    });

    it('keeps a vegan dish without allergens when all five allergens are excluded', () => {
      expect(suitsFilter(dish('Salad', ['VEGAN']), { exclude: [...MENU_ALLERGENS] })).toBe(true);
    });
  });

  describe('diet (R7)', () => {
    it.each<[string, MenuMark[], boolean]>([
      ['marked Vegan', ['VEGAN'], true],
      ['marked Vegetarian and Vegan', ['VEGETARIAN', 'VEGAN'], true],
      ['marked Vegan, with an allergen', ['SOY', 'VEGAN'], true],
      ['marked Vegetarian only', ['VEGETARIAN'], false],
      ['without a diet mark', ['GLUTEN'], false],
      ['without marks', [], false],
    ])('for a vegan party, a dish %s suits: %s', (_name, marks, suits) => {
      expect(suitsFilter(dish('D', marks), { exclude: [], diet: 'VEGAN' })).toBe(suits);
    });

    it.each<[string, MenuMark[], boolean]>([
      ['marked Vegetarian', ['VEGETARIAN'], true],
      ['marked Vegan only (a vegan dish is vegetarian)', ['VEGAN'], true],
      ['marked Vegetarian and Vegan', ['VEGETARIAN', 'VEGAN'], true],
      ['marked Vegetarian, with an allergen', ['DAIRY', 'VEGETARIAN'], true],
      ['without a diet mark', ['DAIRY'], false],
      ['without marks', [], false],
    ])('for a vegetarian party, a dish %s suits: %s', (_name, marks, suits) => {
      expect(suitsFilter(dish('D', marks), { exclude: [], diet: 'VEGETARIAN' })).toBe(suits);
    });
  });

  describe('allergens and diet together', () => {
    const filter: MealFilter = { exclude: ['NUTS'], diet: 'VEGAN' };

    it('keeps a dish of the diet without the excluded allergens', () => {
      expect(suitsFilter(dish('Salad', ['VEGAN']), filter)).toBe(true);
    });

    it('leaves out a dish of the diet that contains an excluded allergen', () => {
      expect(suitsFilter(dish('Cake', ['NUTS', 'VEGAN']), filter)).toBe(false);
    });

    it('leaves out a dish without the excluded allergens that is not of the diet', () => {
      expect(suitsFilter(dish('Cheese', ['DAIRY', 'VEGETARIAN']), filter)).toBe(false);
    });

    it('leaves out a dish that fails both conditions', () => {
      expect(suitsFilter(dish('Nut bread', ['NUTS', 'GLUTEN']), filter)).toBe(false);
    });
  });
});

describe('isFilterActive', () => {
  it('is off with nothing excluded and no diet', () => {
    expect(isFilterActive(none)).toBe(false);
    expect(isFilterActive({ exclude: [], diet: undefined })).toBe(false);
  });

  it('is on with one excluded allergen', () => {
    expect(isFilterActive({ exclude: ['SOY'] })).toBe(true);
  });

  it('is on with a diet alone', () => {
    expect(isFilterActive({ exclude: [], diet: 'VEGETARIAN' })).toBe(true);
    expect(isFilterActive({ exclude: [], diet: 'VEGAN' })).toBe(true);
  });

  it('is on with allergens and a diet', () => {
    expect(isFilterActive({ exclude: ['GLUTEN', 'EGG'], diet: 'VEGAN' })).toBe(true);
  });
});

describe('filterCourses (R8)', () => {
  const courses: MenuCourse[] = [
    { name: 'Primi', dishes: [dish('Pasta', ['GLUTEN']), dish('Risotto', ['DAIRY'])] },
    { name: 'Secondi', dishes: [dish('Cervo'), dish('Tofu', ['SOY', 'VEGAN'])] },
    { name: 'Dolci', dishes: [dish('Torta', ['GLUTEN', 'EGG'])] },
  ];

  it('keeps every course and dish when the filter leaves nothing out', () => {
    expect(filterCourses(courses, none)).toEqual(courses);
  });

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

  it('drops the courses left empty at the start, in the middle and at the end', () => {
    expect(filterCourses(courses, { exclude: [], diet: 'VEGAN' })).toEqual([
      { name: 'Secondi', dishes: [dish('Tofu', ['SOY', 'VEGAN'])] },
    ]);
  });

  it('gives no course when no dish suits', () => {
    expect(filterCourses(courses, { exclude: ['GLUTEN', 'DAIRY', 'SOY'], diet: 'VEGAN' })).toEqual(
      [],
    );
  });

  it('gives no course for no course', () => {
    expect(filterCourses([], { exclude: ['GLUTEN'] })).toEqual([]);
  });

  it('does not change the courses it is given', () => {
    const copy = structuredClone(courses);
    filterCourses(courses, { exclude: ['GLUTEN'] });
    expect(courses).toEqual(copy);
  });

  it('gives new course objects, not the ones it is given', () => {
    const [first] = filterCourses(courses, none);
    expect(first).toEqual(courses[0]);
    expect(first).not.toBe(courses[0]);
  });
});
