import { describe, expect, it } from 'vitest';
import { formatPrice, MENU_ALLERGENS, MENU_DIETS, MENU_MARKS, sortMarks } from './menu-format.js';

// MH-11: the marks and prices of the menu layout, shared by the web app and the API. The layout
// itself (menuToText, textToCourses) is tested in apps/web/src/lib/menuFormat.test.ts (MH-10).

describe('formatPrice', () => {
  it('writes whole euros without decimals and cents with two digits', () => {
    expect(formatPrice(9)).toBe('€ 9');
    expect(formatPrice(9.5)).toBe('€ 9.50');
    expect(formatPrice(12.05)).toBe('€ 12.05');
  });
});

describe('sortMarks', () => {
  it('puts the marks in the order of the legend: allergens first, then diets', () => {
    expect(sortMarks(['VEGAN', 'SOY', 'GLUTEN', 'VEGETARIAN'])).toEqual([
      'GLUTEN',
      'SOY',
      'VEGETARIAN',
      'VEGAN',
    ]);
  });

  it('lists the legend as the five allergens and the two diets', () => {
    expect(MENU_MARKS.map((m) => m.mark)).toEqual([...MENU_ALLERGENS, ...MENU_DIETS]);
  });
});
