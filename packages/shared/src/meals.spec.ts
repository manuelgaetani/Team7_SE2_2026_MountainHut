import { describe, expect, it } from 'vitest';
import { MENU_ALLERGENS } from './menu-format.js';
import { MEALS_ERRORS, listMealsQuerySchema } from './meals.js';

// Spec MH-11: View meal details. Anyone sees the meal times and their menus, for one day or for
// every meal not over yet, and can keep only the dishes that suit their party.
// Contract: query { date?: YYYY-MM-DD, exclude?: "GLUTEN,DAIRY" (allergens of the menu marks),
// diet?: VEGETARIAN | VEGAN }. Query strings carry strings only; unknown parameters are stripped.
// Black box (R4, R6, R7, R10): equivalence classes of each parameter, boundary values of the
// calendar (month and day bounds, leap years) and of the allergen list (one, five, repeated),
// error guessing on the forms a query string can take (empty, spaces, case, arrays).

const parse = (query: Record<string, unknown>) => listMealsQuerySchema.safeParse(query);

const issuesOf = (query: Record<string, unknown>) => {
  const result = parse(query);
  expect(result.success).toBe(false);
  return result.error?.issues ?? [];
};

describe('listMealsQuerySchema', () => {
  describe('no parameter', () => {
    it('accepts no parameter: every meal not over yet, no filter', () => {
      expect(parse({})).toEqual({ success: true, data: {} });
    });

    it('accepts a day, the allergens to leave out and a diet together', () => {
      expect(parse({ date: '2035-06-15', exclude: 'GLUTEN,DAIRY', diet: 'VEGAN' })).toEqual({
        success: true,
        data: { date: '2035-06-15', exclude: ['GLUTEN', 'DAIRY'], diet: 'VEGAN' },
      });
    });

    it('strips the parameters it does not know', () => {
      expect(parse({ date: '2035-06-15', partySize: '4', slotId: '3' })).toEqual({
        success: true,
        data: { date: '2035-06-15' },
      });
    });
  });

  describe('date (R4)', () => {
    it.each([
      ['a day in summer', '2035-06-15'],
      ['the first day of the year', '2035-01-01'],
      ['the last day of the year', '2035-12-31'],
      ['the last day of a 30-day month', '2035-04-30'],
      ['February 29 of a leap year', '2036-02-29'],
      ['February 28 of a common year', '2035-02-28'],
      ['a day in the past', '2020-01-01'],
    ])('accepts %s (%s)', (_name, date) => {
      expect(parse({ date })).toEqual({ success: true, data: { date } });
    });

    it.each([
      ['February 29 of a common year', '2035-02-29'],
      ['February 30', '2035-02-30'],
      ['day 31 of a 30-day month', '2035-04-31'],
      ['day 32', '2035-01-32'],
      ['day 00', '2035-01-00'],
      ['month 00', '2035-00-10'],
      ['month 13', '2035-13-01'],
    ])('rejects %s (%s): not a calendar day', (_name, date) => {
      expect(issuesOf({ date })[0]?.message).toBe('Not a valid calendar date');
    });

    it.each([
      ['month and day without leading zero', '2035-6-15'],
      ['day first', '15-06-2035'],
      ['slashes', '15/06/2035'],
      ['a date with a time', '2035-06-15T12:00'],
      ['spaces around', ' 2035-06-15 '],
      ['an empty value', ''],
      ['a word', 'today'],
    ])('rejects %s ("%s"): not YYYY-MM-DD', (_name, date) => {
      expect(issuesOf({ date })[0]?.message).toBe('Expected a date as YYYY-MM-DD');
    });

    it('rejects the date written twice in the query (an array)', () => {
      expect(issuesOf({ date: ['2035-06-15', '2035-06-16'] })[0]?.path).toEqual(['date']);
    });
  });

  describe('exclude (R6)', () => {
    it.each(MENU_ALLERGENS.map((a) => [a]))('accepts the allergen %s alone', (a) => {
      expect(parse({ exclude: a })).toEqual({ success: true, data: { exclude: [a] } });
    });

    it('accepts all five allergens at once, in the order of the legend', () => {
      expect(parse({ exclude: 'SOY,NUTS,EGG,DAIRY,GLUTEN' }).data?.exclude).toEqual([
        'GLUTEN',
        'DAIRY',
        'EGG',
        'NUTS',
        'SOY',
      ]);
    });

    it('gives two allergens in the order of the legend, whatever the order written', () => {
      expect(parse({ exclude: 'NUTS,GLUTEN' }).data?.exclude).toEqual(['GLUTEN', 'NUTS']);
    });

    it('counts an allergen written twice once', () => {
      expect(parse({ exclude: 'EGG,EGG' }).data?.exclude).toEqual(['EGG']);
      expect(parse({ exclude: 'SOY,GLUTEN,SOY' }).data?.exclude).toEqual(['GLUTEN', 'SOY']);
    });

    it.each([
      ['an unknown allergen', 'FISH'],
      ['an unknown allergen after a known one', 'GLUTEN,FISH'],
      ['a diet given as an allergen', 'VEGAN'],
      ['lower case', 'gluten'],
      ['mixed case', 'Gluten'],
      ['an empty list', ''],
      ['an empty item at the end', 'GLUTEN,'],
      ['an empty item at the start', ',GLUTEN'],
      ['an empty item in the middle', 'GLUTEN,,DAIRY'],
      ['commas only', ','],
      ['spaces around an item', 'GLUTEN, DAIRY'],
      ['a space alone', ' '],
      ['another separator', 'GLUTEN;DAIRY'],
      ['the label of the mark', 'Gluten,Dairy'],
    ])('rejects %s in exclude ("%s"), with the list of allergens', (_name, exclude) => {
      const issues = issuesOf({ exclude });
      expect(issues).toHaveLength(1);
      expect(issues[0]?.message).toBe(MEALS_ERRORS.exclude);
      expect(issues[0]?.path).toEqual(['exclude']);
    });

    it('names every allergen in the message of the error', () => {
      expect(MEALS_ERRORS.exclude).toBe(
        'Expected allergens separated by commas: GLUTEN, DAIRY, EGG, NUTS, SOY',
      );
    });

    it('rejects exclude written twice in the query (an array)', () => {
      expect(issuesOf({ exclude: ['GLUTEN', 'DAIRY'] })[0]?.path).toEqual(['exclude']);
    });

    it('rejects exclude given as something other than text', () => {
      expect(parse({ exclude: 1 }).success).toBe(false);
      expect(parse({ exclude: null }).success).toBe(false);
    });
  });

  describe('diet (R7)', () => {
    it.each([['VEGETARIAN'], ['VEGAN']])('accepts the diet %s', (diet) => {
      expect(parse({ diet })).toEqual({ success: true, data: { diet } });
    });

    it.each([['vegan'], ['Vegetarian'], ['GLUTEN'], ['OMNIVORE'], [''], [' VEGAN']])(
      'rejects the diet "%s"',
      (diet) => {
        expect(issuesOf({ diet })[0]?.path).toEqual(['diet']);
      },
    );

    it('rejects two diets: one comma-separated value or the parameter written twice', () => {
      expect(parse({ diet: 'VEGETARIAN,VEGAN' }).success).toBe(false);
      expect(parse({ diet: ['VEGETARIAN', 'VEGAN'] }).success).toBe(false);
    });
  });

  it('reports each invalid parameter on its own path', () => {
    const paths = issuesOf({ date: '2035-02-30', exclude: 'FISH', diet: 'OMNIVORE' }).map(
      (issue) => issue.path[0],
    );
    expect(paths).toEqual(expect.arrayContaining(['date', 'exclude', 'diet']));
  });
});
