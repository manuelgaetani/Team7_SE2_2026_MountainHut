import { useCallback, useEffect, useRef, useState } from 'react';
import { MAX_HIKE_MEMBER_NAME_LENGTH, MAX_HIKE_PARTY_MEMBERS } from '@mountain-hut/shared';
import { memberFullName } from '../lib/partyMembers.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { useToast } from './useToast.ts';

// One row of the editor: the key stays the same while the other rows come and go.
export interface PartyMemberDraft {
  key: number;
  firstName: string;
  lastName: string;
  phone: string;
}

export type PartyMemberField = 'firstName' | 'lastName' | 'phone';
export type PartyMemberErrors = Partial<Record<number, Partial<Record<PartyMemberField, string>>>>;

interface PartyMembersEditorProps {
  value: PartyMemberDraft[];
  onChange: (rows: PartyMemberDraft[]) => void;
  /** Error messages per row, keyed by PartyMemberDraft.key. */
  errors?: PartyMemberErrors;
  /** How many rows fit: the party size without the hiker, or the limit of a party. */
  max: number;
}

const FIELDS = [
  { field: 'firstName', label: 'first name', placeholder: 'First name', type: 'text' },
  { field: 'lastName', label: 'last name', placeholder: 'Last name', type: 'text' },
  { field: 'phone', label: 'phone', placeholder: 'Phone number', type: 'tel' },
] as const;

// MH-23: the other people of the party. The members are optional, but each member given has a
// first name and a last name; the phone is optional.
export function PartyMembersEditor({ value, onChange, errors = {}, max }: PartyMembersEditorProps) {
  const toast = useToast();
  // The latest rows, limit and handler, read by an Undo pressed after later edits.
  const latest = useRef({ value, onChange, max });
  useEffect(() => {
    latest.current = { value, onChange, max };
  });
  // Undo toasts of this editor: they make no sense once the form is gone.
  const undoToasts = useRef<number[]>([]);
  useEffect(() => {
    const ids = undoToasts.current;
    return () => ids.forEach((id) => toast.dismiss(id));
  }, [toast]);
  // The row just added takes the focus once shown.
  const focusKey = useRef<number | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (focusKey.current === null) return;
    listRef.current
      ?.querySelector<HTMLInputElement>(`#party-member-firstName-${focusKey.current}`)
      ?.focus();
    focusKey.current = null;
  });
  // Keys are never used again, so an Undo cannot replace a row added after the removal.
  const lastKey = useRef(0);

  // A row that waits for the answer to "Remove this member?".
  const [removing, setRemoving] = useState<{ row: PartyMemberDraft; index: number } | null>(null);
  // Stable, so the question does not register its Escape key again on every render.
  const keep = useCallback(() => setRemoving(null), []);

  function remove(row: PartyMemberDraft, index: number) {
    onChange(value.filter((r) => r.key !== row.key));
    const id = toast.show({
      message: 'Member removed.',
      action: {
        label: 'Undo',
        onClick: () => {
          const { value: rows, onChange: change, max: limit } = latest.current;
          if (rows.length >= limit) {
            toast.show({ kind: 'error', message: 'The party is full: the member was not added.' });
            return;
          }
          const restored = [...rows];
          restored.splice(Math.min(index, rows.length), 0, row);
          change(restored);
        },
      },
    });
    undoToasts.current.push(id);
  }

  function add() {
    lastKey.current = value.reduce((last, r) => Math.max(last, r.key), lastKey.current) + 1;
    focusKey.current = lastKey.current;
    onChange([...value, { key: lastKey.current, firstName: '', lastName: '', phone: '' }]);
  }

  const full = value.length >= max;
  let limitHint = '';
  if (full) {
    limitHint =
      max < MAX_HIKE_PARTY_MEMBERS
        ? ' Increase the party size to add more.'
        : ` At most ${MAX_HIKE_PARTY_MEMBERS} members.`;
  }

  return (
    <fieldset className="party-members">
      <legend className="field__label">Party members</legend>
      <p className="field__hint" id="party-members-hint">
        Optional. The people coming with you: first and last name, and a phone number{' '}
        {/* Stands out: the phone is the one detail of a member that may be left empty. */}
        <strong className="party-members__optional">if you have it</strong>.{limitHint}
      </p>
      {value.length > 0 && (
        <ol className="party-members__list" ref={listRef}>
          {value.map((row, index) => (
            <li key={row.key} className="party-members__row">
              <span className="party-members__index" aria-hidden="true">
                {index + 1}
              </span>
              {FIELDS.map(({ field, label, placeholder, type }) => {
                const id = `party-member-${field}-${row.key}`;
                const error = errors[row.key]?.[field];
                return (
                  <div key={field} className="party-members__field">
                    <label htmlFor={id} className="visually-hidden">
                      Member {index + 1} {label}
                    </label>
                    <input
                      id={id}
                      type={type}
                      className="party-members__input"
                      placeholder={placeholder}
                      maxLength={field === 'phone' ? undefined : MAX_HIKE_MEMBER_NAME_LENGTH}
                      aria-required={field === 'phone' ? undefined : true}
                      value={row[field]}
                      aria-invalid={error ? true : undefined}
                      aria-describedby={error ? `${id}-error` : undefined}
                      onChange={(e) =>
                        onChange(
                          value.map((r) =>
                            r.key === row.key ? { ...r, [field]: e.target.value } : r,
                          ),
                        )
                      }
                    />
                    {error && (
                      <p id={`${id}-error`} role="alert" className="field-error">
                        {error}
                      </p>
                    )}
                  </div>
                );
              })}
              <button
                type="button"
                className="pill pill--remove"
                aria-label={`Remove member ${index + 1}`}
                onClick={() => setRemoving({ row, index })}
              >
                Remove
              </button>
            </li>
          ))}
        </ol>
      )}
      <button
        type="button"
        className="pill pill--outline"
        onClick={add}
        disabled={full}
        aria-describedby="party-members-hint"
      >
        {value.length === 0 ? 'Add a member' : 'Add another member'}
      </button>
      {removing && (
        <ConfirmDialog
          title="Remove this member?"
          text={`${memberFullName(removing.row) || `Member ${removing.index + 1}`} will be removed from the party.`}
          keepLabel="Keep member"
          confirmLabel="Remove"
          onKeep={keep}
          onConfirm={() => {
            setRemoving(null);
            remove(removing.row, removing.index);
          }}
        />
      )}
    </fieldset>
  );
}
