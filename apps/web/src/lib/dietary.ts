import type { DietaryCode } from '@mountain-hut/shared';

// The needs whose icon carries a strikethrough: they say what a dish must not contain, and the
// pages that list them put a red border around them.
const WITHOUT: ReadonlySet<DietaryCode> = new Set([
  'GLUTEN_FREE',
  'LACTOSE_FREE',
  'EGG_FREE',
  'NUT_FREE',
  'SOY_FREE',
]);

export const isWithoutCode = (code: DietaryCode): boolean => WITHOUT.has(code);
