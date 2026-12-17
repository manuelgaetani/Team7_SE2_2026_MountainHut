import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_HIKE_MEMBER_NAME_LENGTH, MAX_HIKE_PARTY_MEMBERS } from '@mountain-hut/shared';
import type { PartyMemberDraft, PartyMemberErrors } from '../lib/partyMembers.ts';
import { PartyMembersEditor } from './PartyMembersEditor.tsx';
import { ToastProvider } from './Toast.tsx';

// MH-23 R2: the other people of the party, each with a first name and a last name, and a phone
// number if known.

const TEXT = {
  legend: 'Party members',
  hint: 'Optional. The people coming with you: first and last name, and a phone number if you have it.',
  add: 'Add a member',
  addAnother: 'Add another member',
  increaseSize: 'Increase the party size to add more.',
  atMost: `At most ${MAX_HIKE_PARTY_MEMBERS} members.`,
  removeTitle: 'Remove this member?',
  keep: 'Keep member',
  remove: 'Remove',
  removed: 'Member removed.',
  undo: 'Undo',
  full: 'The party is full: the member was not added.',
  smaller: 'Make the party smaller',
} as const;

const firstName = (n: number) => screen.getByLabelText(`Member ${n} first name`);
const lastName = (n: number) => screen.getByLabelText(`Member ${n} last name`);
const phone = (n: number) => screen.getByLabelText(`Member ${n} phone`);
const rows = () => screen.queryAllByRole('listitem');
const question = () => screen.getByRole('alertdialog', { name: TEXT.removeTitle });

function askToRemove(n: number) {
  fireEvent.click(screen.getByRole('button', { name: `Remove member ${n}` }));
}
function removeMember(n: number) {
  askToRemove(n);
  fireEvent.click(within(question()).getByRole('button', { name: TEXT.remove }));
}

// The editor as the page uses it: the rows live in the parent, which also sets the limit.
function Harness({
  initial = [],
  max = MAX_HIKE_PARTY_MEMBERS,
  errors,
  onChange,
}: {
  initial?: PartyMemberDraft[];
  max?: number;
  errors?: PartyMemberErrors;
  onChange?: (rows: PartyMemberDraft[]) => void;
}) {
  const [value, setValue] = useState(initial);
  const [limit, setLimit] = useState(max);
  return (
    <>
      <PartyMembersEditor
        value={value}
        max={limit}
        errors={errors}
        onChange={(next) => {
          onChange?.(next);
          setValue(next);
        }}
      />
      {/* Like the stepper of the party size going down, from outside the editor. */}
      <button type="button" onClick={() => setLimit(value.length)}>
        {TEXT.smaller}
      </button>
    </>
  );
}

function renderEditor(props: Parameters<typeof Harness>[0] = {}) {
  return render(
    <ToastProvider>
      <Harness {...props} />
    </ToastProvider>,
  );
}

const marco: PartyMemberDraft = {
  key: 1,
  firstName: 'Marco',
  lastName: 'Bianchi',
  phone: '+39 333 999 8888',
};
const luca: PartyMemberDraft = { key: 2, firstName: 'Luca', lastName: 'Verdi', phone: '' };
// A row still being filled in: the editor keeps it, the page reports the missing names.
const noName: PartyMemberDraft = { key: 3, firstName: '', lastName: '', phone: '+39 347 000 1111' };

describe('PartyMembersEditor (MH-23)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('empty', () => {
    it('says the members are optional and offers to add one, with no rows', () => {
      renderEditor();
      expect(screen.getByRole('group', { name: TEXT.legend })).toBeInTheDocument();
      const hint = screen.getByRole('group', { name: TEXT.legend }).querySelector('.field__hint');
      expect(hint).toHaveTextContent(TEXT.hint);
      // The phone is the optional detail: its words stand out in the hint.
      expect(within(hint as HTMLElement).getByText('if you have it').tagName).toBe('STRONG');
      expect(screen.queryByRole('list')).not.toBeInTheDocument();
      const add = screen.getByRole('button', { name: TEXT.add });
      expect(add).toBeEnabled();
      expect(add).toHaveAttribute('type', 'button');
    });
  });

  describe('adding', () => {
    it('adds an empty row, focused on the first name, and renames the button', () => {
      const onChange = vi.fn();
      renderEditor({ onChange });

      fireEvent.click(screen.getByRole('button', { name: TEXT.add }));

      expect(rows()).toHaveLength(1);
      expect(firstName(1)).toHaveValue('');
      expect(lastName(1)).toHaveValue('');
      expect(phone(1)).toHaveValue('');
      expect(firstName(1)).toHaveFocus();
      expect(screen.getByRole('button', { name: TEXT.addAnother })).toBeInTheDocument();
      expect(onChange).toHaveBeenCalledWith([
        expect.objectContaining({ firstName: '', lastName: '', phone: '' }),
      ]);
    });

    it('adds the rows at the end, numbered in order', () => {
      renderEditor({ initial: [marco] });
      fireEvent.click(screen.getByRole('button', { name: TEXT.addAnother }));

      expect(rows()).toHaveLength(2);
      expect(firstName(1)).toHaveValue('Marco');
      expect(firstName(2)).toHaveValue('');
      expect(firstName(2)).toHaveFocus();
    });

    it('gives the new row a key not used by the rows already there', () => {
      const onChange = vi.fn();
      renderEditor({ initial: [{ ...marco, key: 7 }], onChange });
      fireEvent.click(screen.getByRole('button', { name: TEXT.addAnother }));

      const [[added]] = onChange.mock.calls as [[PartyMemberDraft[]]];
      expect(added.map((r) => r.key)).toEqual([7, 8]);
    });

    it('never reuses the key of a removed row', () => {
      renderEditor();
      fireEvent.click(screen.getByRole('button', { name: TEXT.add }));
      const firstId = firstName(1).id;
      removeMember(1);
      fireEvent.click(screen.getByRole('button', { name: TEXT.add }));

      expect(firstName(1).id).not.toBe(firstId);
    });
  });

  describe('fields', () => {
    it('shows the details of each member in its row', () => {
      renderEditor({ initial: [marco, noName] });
      expect(firstName(1)).toHaveValue('Marco');
      expect(lastName(1)).toHaveValue('Bianchi');
      expect(phone(1)).toHaveValue('+39 333 999 8888');
      expect(firstName(2)).toHaveValue('');
      expect(lastName(2)).toHaveValue('');
      expect(phone(2)).toHaveValue('+39 347 000 1111');
    });

    it('changes only the detail typed, of the row typed in', () => {
      const onChange = vi.fn();
      renderEditor({ initial: [marco, luca], onChange });

      fireEvent.change(phone(2), { target: { value: '3470001111' } });

      expect(onChange).toHaveBeenLastCalledWith([marco, { ...luca, phone: '3470001111' }]);
    });

    it('changes the first name and the last name separately', () => {
      const onChange = vi.fn();
      renderEditor({ initial: [luca], onChange });

      fireEvent.change(lastName(1), { target: { value: 'Rossi' } });
      expect(onChange).toHaveBeenLastCalledWith([{ ...luca, lastName: 'Rossi' }]);

      fireEvent.change(firstName(1), { target: { value: 'Paolo' } });
      expect(onChange).toHaveBeenLastCalledWith([
        { ...luca, firstName: 'Paolo', lastName: 'Rossi' },
      ]);
    });

    it('uses a phone keyboard for the phone and limits both names to the maximum', () => {
      renderEditor({ initial: [marco] });
      expect(phone(1)).toHaveAttribute('type', 'tel');
      for (const field of [firstName(1), lastName(1)]) {
        expect(field).toHaveAttribute('type', 'text');
        expect(field).toHaveAttribute('maxLength', String(MAX_HIKE_MEMBER_NAME_LENGTH));
      }
      expect(phone(1)).not.toHaveAttribute('maxLength');
    });

    it('marks both names as required and the phone as optional', () => {
      renderEditor({ initial: [marco] });
      expect(firstName(1)).toHaveAttribute('aria-required', 'true');
      expect(lastName(1)).toHaveAttribute('aria-required', 'true');
      expect(phone(1)).not.toHaveAttribute('aria-required');
    });
  });

  describe('limit', () => {
    it('stops adding when the party size is reached, and says how to add more', () => {
      renderEditor({ initial: [marco, luca], max: 2 });
      expect(screen.getByRole('button', { name: TEXT.addAnother })).toBeDisabled();
      expect(screen.getByText(new RegExp(TEXT.increaseSize))).toBeInTheDocument();
    });

    it('stops at the most members a party can have', () => {
      const all = Array.from({ length: MAX_HIKE_PARTY_MEMBERS }, (_, i) => ({
        key: i + 1,
        firstName: 'Member',
        lastName: String(i + 1),
        phone: '',
      }));
      renderEditor({ initial: all });
      expect(screen.getByRole('button', { name: TEXT.addAnother })).toBeDisabled();
      expect(screen.getByText(new RegExp(TEXT.atMost))).toBeInTheDocument();
      expect(screen.queryByText(new RegExp(TEXT.increaseSize))).not.toBeInTheDocument();
    });

    it('allows one more row below the limit, without a hint about it', () => {
      renderEditor({ initial: [marco], max: 2 });
      expect(screen.getByRole('button', { name: TEXT.addAnother })).toBeEnabled();
      expect(screen.queryByText(new RegExp(TEXT.increaseSize))).not.toBeInTheDocument();
    });

    it('offers nothing to add when no member fits (a party of one)', () => {
      renderEditor({ max: 0 });
      expect(screen.getByRole('button', { name: TEXT.add })).toBeDisabled();
      expect(screen.getByText(new RegExp(TEXT.increaseSize))).toBeInTheDocument();
    });
  });

  describe('removing asks first', () => {
    it('names the member in the question and keeps it with Keep member', () => {
      renderEditor({ initial: [marco, luca] });
      askToRemove(1);

      expect(
        within(question()).getByText('Marco Bianchi will be removed from the party.'),
      ).toBeVisible();
      fireEvent.click(within(question()).getByRole('button', { name: TEXT.keep }));

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(rows()).toHaveLength(2);
    });

    it('names a member without a name by its number', () => {
      renderEditor({ initial: [marco, noName] });
      askToRemove(2);
      expect(
        within(question()).getByText('Member 2 will be removed from the party.'),
      ).toBeVisible();
    });

    it('names a member by the part of the name typed so far', () => {
      renderEditor({ initial: [{ ...luca, lastName: '' }] });
      askToRemove(1);
      expect(within(question()).getByText('Luca will be removed from the party.')).toBeVisible();
    });

    it('names by its number a member whose names are only spaces', () => {
      renderEditor({ initial: [{ ...luca, firstName: '   ', lastName: ' ' }] });
      askToRemove(1);
      expect(
        within(question()).getByText('Member 1 will be removed from the party.'),
      ).toBeVisible();
    });

    it('removes the member, renumbers the others and confirms with a toast', () => {
      const onChange = vi.fn();
      renderEditor({ initial: [marco, luca, noName], onChange });

      removeMember(1);

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(onChange).toHaveBeenLastCalledWith([luca, noName]);
      expect(rows()).toHaveLength(2);
      expect(firstName(1)).toHaveValue('Luca');
      expect(phone(2)).toHaveValue('+39 347 000 1111');
      expect(screen.getByRole('status')).toHaveTextContent(TEXT.removed);
    });
  });

  describe('undo', () => {
    it('puts the removed member back in its place', () => {
      const onChange = vi.fn();
      renderEditor({ initial: [marco, luca, noName], onChange });
      removeMember(2);

      fireEvent.click(screen.getByRole('button', { name: TEXT.undo }));

      expect(onChange).toHaveBeenLastCalledWith([marco, luca, noName]);
      expect(firstName(2)).toHaveValue('Luca');
    });

    it('keeps a row added after the removal, adding the removed one back next to it', () => {
      renderEditor({ initial: [marco, luca] });
      removeMember(1);
      fireEvent.click(screen.getByRole('button', { name: TEXT.addAnother }));
      fireEvent.change(firstName(2), { target: { value: 'Giulia' } });

      fireEvent.click(screen.getByRole('button', { name: TEXT.undo }));

      expect(rows()).toHaveLength(3);
      expect(firstName(1)).toHaveValue('Marco');
      expect(firstName(2)).toHaveValue('Luca');
      expect(firstName(3)).toHaveValue('Giulia');
    });

    it('puts the member at the end when the rows before its place are gone', () => {
      renderEditor({ initial: [marco, luca, noName] });
      removeMember(3);
      removeMember(2);

      // The Undo of the first removal: its place (third) no longer exists.
      fireEvent.click(screen.getAllByRole('button', { name: TEXT.undo })[0]);

      expect(rows()).toHaveLength(2);
      expect(phone(2)).toHaveValue('+39 347 000 1111');
    });

    it('does not add the member back when the party became full meanwhile', () => {
      const onChange = vi.fn();
      renderEditor({ initial: [marco, luca], onChange });
      removeMember(1);
      // The party size goes down to the one member left.
      fireEvent.click(screen.getByRole('button', { name: TEXT.smaller }));
      onChange.mockClear();

      fireEvent.click(screen.getByRole('button', { name: TEXT.undo }));

      expect(screen.getByRole('alert')).toHaveTextContent(TEXT.full);
      expect(onChange).not.toHaveBeenCalled();
      expect(rows()).toHaveLength(1);
    });

    it('closes its toasts when the editor goes away', () => {
      const { rerender } = renderEditor({ initial: [marco] });
      removeMember(1);
      expect(screen.getByText(TEXT.removed)).toBeInTheDocument();

      // The editor goes away, the toasts of the page stay: its Undo would have nothing to undo.
      rerender(<ToastProvider>{null}</ToastProvider>);
      expect(screen.queryByText(TEXT.removed)).not.toBeInTheDocument();
    });
  });

  describe('errors', () => {
    it('shows the error under the field, marks it invalid and links it', () => {
      renderEditor({
        initial: [marco, noName],
        errors: { 3: { phone: 'Enter a phone number with 7-15 digits (digits, spaces, dashes).' } },
      });

      const field = phone(2);
      const error = screen.getByRole('alert');
      expect(error).toHaveTextContent('Enter a phone number with 7-15 digits');
      expect(field).toHaveAttribute('aria-invalid', 'true');
      expect(field).toHaveAttribute('aria-describedby', error.id);
      expect(firstName(2)).not.toHaveAttribute('aria-invalid');
      expect(lastName(2)).not.toHaveAttribute('aria-describedby');
      expect(phone(1)).not.toHaveAttribute('aria-invalid');
    });

    it('follows the row by its key, not by its position', () => {
      renderEditor({
        initial: [marco, luca],
        errors: { 2: { lastName: 'Enter the last name, or remove this member.' } },
      });
      removeMember(1);

      expect(lastName(1)).toHaveAttribute('aria-invalid', 'true');
      expect(firstName(1)).not.toHaveAttribute('aria-invalid');
      expect(screen.getByRole('alert')).toHaveTextContent('Enter the last name');
    });

    it('can show an error on every detail of a row, in the order of the fields', () => {
      renderEditor({
        initial: [luca],
        errors: {
          2: { phone: 'Bad phone', lastName: 'Bad last name', firstName: 'Bad first name' },
        },
      });
      expect(screen.getAllByRole('alert').map((e) => e.textContent)).toEqual([
        'Bad first name',
        'Bad last name',
        'Bad phone',
      ]);
    });
  });
});
