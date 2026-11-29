import { describe, expect, it } from 'vitest';
import { MEALS_ERRORS, listMealsQuerySchema } from './meals.js';

// Spec MH-11: View meal details. Anyone sees the meal times and their menus, for one day or for
// every meal not over yet, and can keep only the dishes that suit their party.
// Contract: query { date?: YYYY-MM-DD, exclude?: "GLUTEN,DAIRY" (allergens of the menu marks),
// diet?: VEGETARIAN | VEGAN }. Query strings carry strings only; unknown parameters are stripped.

const parse = (query: Record<string, unknown>) => listMealsQuerySchema.safeParse(query);

describe('listMealsQuerySchema', () => {
  it('accepts no parameter: every meal not over yet, no filter', () => {
    expect(parse({})).toEqual({ success: true, data: {} });
  });

  it('accepts a day, the allergens to leave out and a diet', () => {
    expect(parse({ date: '2035-06-15', exclude: 'GLUTEN,DAIRY', diet: 'VEGAN' })).toEqual({
      success: true,
      data: { date: '2035-06-15', exclude: ['GLUTEN', 'DAIRY'], diet: 'VEGAN' },
    });
  });

  it.each([['GLUTEN'], ['DAIRY'], ['EGG'], ['NUTS'], ['SOY']])('accepts the allergen %s', (a) => {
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

  it('counts an allergen written twice once', () => {
    expect(parse({ exclude: 'EGG,EGG' }).data?.exclude).toEqual(['EGG']);
  });

  it.each([['VEGETARIAN'], ['VEGAN']])('accepts the diet %s', (diet) => {
    expect(parse({ diet })).toEqual({ success: true, data: { diet } });
  });

  it.each([
    ['an unknown allergen', 'FISH'],
    ['a diet given as an allergen', 'VEGAN'],
    ['lower case', 'gluten'],
    ['an empty list', ''],
    ['an empty item', 'GLUTEN,'],
    ['spaces around an item', 'GLUTEN, DAIRY'],
    ['another separator', 'GLUTEN;DAIRY'],
  ])('rejects %s in exclude', (_name, exclude) => {
    const result = parse({ exclude });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(MEALS_ERRORS.exclude);
  });

  it('rejects exclude written twice in the query (an array)', () => {
    expect(parse({ exclude: ['GLUTEN', 'DAIRY'] }).success).toBe(false);
  });

  it.each([['vegan'], ['GLUTEN'], ['OMNIVORE'], ['']])('rejects the diet "%s"', (diet) => {
    expect(parse({ diet }).success).toBe(false);
  });

  it.each([['2035-6-15'], ['15/06/2035'], ['2035-02-30'], ['2035-13-01'], ['']])(
    'rejects the date "%s"',
    (date) => {
      expect(parse({ date }).success).toBe(false);
    },
  );

  it('strips the parameters it does not know', () => {
    expect(parse({ date: '2035-06-15', partySize: '4' })).toEqual({
      success: true,
      data: { date: '2035-06-15' },
    });
  });
});
