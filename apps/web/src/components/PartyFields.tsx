import { useEffect, useRef } from 'react';
import { MAX_HIKE_PARTY_MEMBERS, MAX_HIKE_PARTY_SIZE } from '@mountain-hut/shared';
import { GuestStepper, MIN_GUESTS } from './GuestStepper.tsx';
import type { PartyMemberDraft, PartyMemberErrors } from '../lib/partyMembers.ts';
import { PartyMembersEditor } from './PartyMembersEditor.tsx';
import './PartyFields.css';

interface PartyFieldsProps {
  /** The party size, the hiker included; null while not specified. */
  size: number | null;
  onSizeChange: (size: number | null) => void;
  members: PartyMemberDraft[];
  onMembersChange: (rows: PartyMemberDraft[]) => void;
  /** Error messages per row of the members, keyed by PartyMemberDraft.key. */
  memberErrors?: PartyMemberErrors;
}

// MH-23: who comes on a hike, when it is registered (R1, R2) and when its party is changed (R5).
// The size is optional: "Add the party size" shows the stepper (the number can also be typed), "Clear" hides it again. With a
// size, the members are at most the size without the hiker, and the size at least the members
// plus the hiker.
export function PartyFields({
  size,
  onSizeChange,
  members,
  onMembersChange,
  memberErrors,
}: PartyFieldsProps) {
  // The button pressed gives way to the other one: the focus follows it once it is on screen.
  const focusNext = useRef<'stepper' | 'add' | null>(null);
  useEffect(() => {
    if (focusNext.current === 'stepper') {
      // The first button of the stepper that can be pressed ("+" at the minimum).
      document
        .getElementById('hike-party-size')
        ?.querySelector<HTMLButtonElement>('button:not(:disabled)')
        ?.focus();
    } else if (focusNext.current === 'add') {
      document.getElementById('hike-party-add')?.focus();
    }
    focusNext.current = null;
  });

  return (
    <>
      {size === null ? (
        <div className="hike-party__size">
          <p className="field__hint">Optional. Party size: not specified.</p>
          <button
            type="button"
            id="hike-party-add"
            className="pill pill--outline"
            onClick={() => {
              focusNext.current = 'stepper';
              onSizeChange(members.length + 1);
            }}
          >
            Add the party size
          </button>
        </div>
      ) : (
        <div className="hike-party__size">
          <GuestStepper
            id="hike-party-size"
            label="People in your party"
            hint="You included"
            value={size}
            min={Math.max(MIN_GUESTS, members.length + 1)}
            max={MAX_HIKE_PARTY_SIZE}
            onChange={onSizeChange}
            editable
          />
          {/* Red like every other removal of the form: it is not a control of the counter. */}
          <button
            type="button"
            className="pill pill--remove"
            id="hike-party-clear"
            aria-label="Clear the party size"
            onClick={() => {
              focusNext.current = 'add';
              onSizeChange(null);
            }}
          >
            Clear
          </button>
        </div>
      )}
      <PartyMembersEditor
        value={members}
        onChange={onMembersChange}
        errors={memberErrors}
        max={size === null ? MAX_HIKE_PARTY_MEMBERS : size - 1}
      />
    </>
  );
}
