import { describe, expect, it } from 'vitest';
import { mealsPath } from '../api/meals.ts';
import {
  defaultMeal,
  courseLabel,
  dishCountLine,
  dishCount,
  dishesLabel,
  mealName,
  mealsPageChoice,
  mealsPagePath,
  type Meal,
} from './meals.ts';
import type { MenuDish } from './menu.ts';

const dish = (marks: MenuDish['marks'] = []): MenuDish => ({
  name: 'Polenta',
  translation: 'Polenta',
  price: 12,
  description: '',
  marks,
});

const meal = (slotId: number, withMenu: boolean): Meal => ({
  slotId,
  date: '2026-11-28',
  startTime: '12:00',
  endTime: '14:00',
  menu: withMenu ? { text: 'Soup', updatedAt: '2026-11-20T10:00:00.000Z', courses: null } : null,
});

describe('mealName', () => {
  it.each([
    ['00:00', 'Breakfast'],
    ['07:30', 'Breakfast'],
    ['10:59', 'Breakfast'],
    ['11:00', 'Lunch'],
    ['16:59', 'Lunch'],
    ['17:00', 'Dinner'],
    ['23:30', 'Dinner'],
  ])('names a meal starting at %s %s', (start, name) => {
    expect(mealName(start)).toBe(name);
  });
});

describe('defaultMeal', () => {
  it('picks the first meal with a menu out', () => {
    expect(defaultMeal([meal(1, false), meal(2, true), meal(3, true)])?.slotId).toBe(2);
  });

  it('falls back to the first meal when no menu is out', () => {
    expect(defaultMeal([meal(1, false), meal(2, false)])?.slotId).toBe(1);
  });

  it('gives nothing for a day without meals', () => {
    expect(defaultMeal([])).toBeUndefined();
  });
});

describe('dish counts', () => {
  it('counts the dishes of every course', () => {
    expect(dishCount([])).toBe(0);
    expect(
      dishCount([
        { name: 'Primi', dishes: [dish(), dish()] },
        { name: 'Dolci', dishes: [dish()] },
      ]),
    ).toBe(3);
  });

  it.each([
    [0, '0 dishes'],
    [1, '1 dish'],
    [6, '6 dishes'],
  ])('writes %i as "%s"', (n, label) => {
    expect(dishesLabel(n)).toBe(label);
  });
});

describe('dishCountLine', () => {
  it('invites to filter when no filter is on', () => {
    expect(dishCountLine(1, false)).toBe(
      '1 dish · Choose a dietary preference to narrow your options.',
    );
    expect(dishCountLine(6, false)).toBe(
      '6 dishes · Choose a dietary preference to narrow your options.',
    );
  });

  it.each([
    [0, 'No dish suits your choices.'],
    [1, '1 dish suits your choices.'],
    [2, '2 dishes suit your choices.'],
  ])('with a filter, writes %i dishes as "%s"', (n, line) => {
    expect(dishCountLine(n, true)).toBe(line);
  });
});

describe('courseLabel', () => {
  it.each([
    ['Antipasti', 'Starters'],
    ['Primi', 'First courses'],
    ['Secondi', 'Main courses'],
    ['Dolci', 'Desserts'],
    ['  dolci ', 'Desserts'],
    ['PRIMI', 'First courses'],
  ])('names the editor course %j in English', (name, label) => {
    expect(courseLabel(name)).toBe(label);
  });

  it('keeps a course named otherwise as written', () => {
    expect(courseLabel('Colazione')).toBe('Colazione');
    expect(courseLabel('Cheese corner')).toBe('Cheese corner');
  });
});

describe('mealsPath', () => {
  it('sends only the date without a filter', () => {
    expect(mealsPath({ date: '2026-11-28', exclude: [], diet: null })).toBe(
      '/meals?date=2026-11-28',
    );
  });

  it('sends the allergens as one list and the diet', () => {
    expect(mealsPath({ date: '2026-11-28', exclude: ['GLUTEN', 'NUTS'], diet: 'VEGAN' })).toBe(
      '/meals?date=2026-11-28&exclude=GLUTEN%2CNUTS&diet=VEGAN',
    );
  });
});

describe('mealsPagePath', () => {
  it('opens the meals page on a day and a meal', () => {
    expect(mealsPagePath({ date: '2026-12-02', time: '12:00' })).toBe(
      '/meals?date=2026-12-02&time=12%3A00',
    );
  });
});

describe('mealsPageChoice', () => {
  const TODAY = '2026-12-02';
  const choice = (query: string) => mealsPageChoice(new URLSearchParams(query), TODAY);

  it('takes a valid day from today on, with its time', () => {
    expect(choice('date=2026-12-02&time=12:00')).toEqual({ date: '2026-12-02', time: '12:00' });
    expect(choice('date=2026-12-10&time=19:30')).toEqual({ date: '2026-12-10', time: '19:30' });
  });

  it('keeps the day without a valid time', () => {
    expect(choice('date=2026-12-10')).toEqual({ date: '2026-12-10', time: null });
    expect(choice('date=2026-12-10&time=25:00')).toEqual({ date: '2026-12-10', time: null });
    expect(choice('date=2026-12-10&time=12')).toEqual({ date: '2026-12-10', time: null });
  });

  it.each([
    ['nothing', ''],
    ['a past day', 'date=2026-12-01&time=12:00'],
    ['an impossible day', 'date=2026-02-30&time=12:00'],
    ['a malformed day', 'date=2/12/2026&time=12:00'],
  ])('falls back to today and the first menu out for %s', (_case, query) => {
    expect(choice(query)).toEqual({ date: TODAY, time: null });
  });
});
