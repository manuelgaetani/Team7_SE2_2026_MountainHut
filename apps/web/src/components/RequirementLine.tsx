import { dietaryOption, type PartyRequirement } from '@mountain-hut/shared';
import { DietaryIcon, OtherNeedIcon } from './DietaryIcons.tsx';
import { isWithoutCode } from '../lib/dietary.ts';

// One requirement as every page lists it: the needs of the list with their icon and name, then
// the free-text "Other" need in a rounded pill.
export function RequirementLine({ requirement }: { requirement: PartyRequirement }) {
  return (
    <>
      {requirement.restrictions.map((code) => (
        <span
          key={code}
          className={isWithoutCode(code) ? 'diet-tag diet-tag--without' : 'diet-tag'}
        >
          <DietaryIcon code={code} className="diet-tag__icon" />
          {dietaryOption(code).label}
        </span>
      ))}
      {requirement.description && (
        <span className={requirement.allergies ? 'diet-tag diet-tag--without' : 'diet-tag'}>
          <OtherNeedIcon className="diet-tag__icon" />
          {requirement.description}
        </span>
      )}
    </>
  );
}
