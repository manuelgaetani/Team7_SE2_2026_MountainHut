import { describe, expect, it } from 'vitest';
import { DIETARY_OPTIONS } from '@mountain-hut/shared';
import { isWithoutCode } from './DietaryIcons.tsx';

// The needs drawn with a strikethrough say what a dish must not contain: they are marked in red.
describe('isWithoutCode', () => {
  it('holds for every need whose icon is struck through', () => {
    expect(
      (['GLUTEN_FREE', 'LACTOSE_FREE', 'EGG_FREE', 'NUT_FREE', 'SOY_FREE'] as const).every(
        isWithoutCode,
      ),
    ).toBe(true);
  });

  it('does not hold for a need that excludes nothing', () => {
    expect(isWithoutCode('VEGAN')).toBe(false);
    expect(isWithoutCode('VEGETARIAN')).toBe(false);
  });

  it('answers for every need of the hut', () => {
    expect(DIETARY_OPTIONS.filter((o) => isWithoutCode(o.code))).toHaveLength(5);
  });
});
