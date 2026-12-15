import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { updateHikePartySchema, type RegisteredHike } from '@mountain-hut/shared';
import { useSendHikeParty, useUpdateHikeParty } from '../api/useHikes.ts';
import { dateFull, fromIsoDate } from '../lib/dates.ts';
import { apiErrorMessage } from '../lib/errors.ts';
import { useInertOutside } from '../lib/useInertOutside.ts';
import {
  memberErrorIds,
  memberErrors as memberErrorsOf,
  partyInput,
  sameMembers,
  toMemberDrafts,
} from '../lib/partyMembers.ts';
import { ErrorNotice } from './ErrorNotice.tsx';
import { PartyFields } from './PartyFields.tsx';
import type { PartyMemberErrors } from './PartyMembersEditor.tsx';
import { useToast } from './useToast.ts';
import './ModifyBookingDialog.css';
import './ChangePartyDialog.css';

interface ChangePartyDialogProps {
  hike: RegisteredHike;
  onClose: () => void;
}

const NOTHING_CHANGED = 'Nothing has changed: the party is the same as before.';
const CHECK_PARTY = 'Check the party: there are more members than the party size allows.';

// MH-23 R5: the hiker changes who comes on a hike until its planned departure. The form is the one
// of the registration (PartyFields), filled with the party as stored; the whole party is sent and
// replaces the stored one. Built like ModifyBookingDialog (guides/08-ui-conventions.md, section 6):
// Close, Escape and the backdrop leave it, asking first when something was changed.
export function ChangePartyDialog({ hike, onClose }: ChangePartyDialogProps) {
  const update = useUpdateHikeParty();
  const sendParty = useSendHikeParty();
  const toast = useToast();
  const dialogRef = useRef<HTMLDivElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  // Tab, the mouse and screen readers stay in the dialog while it is open.
  useInertOutside(dialogRef);

  const storedSize = hike.partySize ?? null;
  const storedMembers = hike.partyMembers ?? [];
  const [size, setSize] = useState<number | null>(storedSize);
  const [members, setMembers] = useState(() => toMemberDrafts(storedMembers));
  const [memberErrors, setMemberErrors] = useState<PartyMemberErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);

  // A change undone by hand (a member added and removed) is no change.
  const dirty = size !== storedSize || !sameMembers(members, storedMembers);

  const requestClose = () => {
    if (update.isPending) return;
    if (dirty) setConfirmingDiscard(true);
    else onClose();
  };

  // The dialog takes the focus when it opens, the safe answer when the discard question shows.
  useEffect(() => {
    dialogRef.current?.focus();
  }, []);
  useEffect(() => {
    if (confirmingDiscard) keepRef.current?.focus();
  }, [confirmingDiscard]);

  // Escape closes the discard question first, then the dialog. The question "Remove this member?"
  // of the editor answers its own Escape before this one sees it.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || update.isPending) return;
      if (confirmingDiscard) setConfirmingDiscard(false);
      else if (dirty) setConfirmingDiscard(true);
      else onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose, dirty, confirmingDiscard, update.isPending]);

  // The first field to fix, focused once its error is on screen.
  const focusAfterRender = useRef<string | null>(null);
  useEffect(() => {
    if (focusAfterRender.current === null) return;
    document.getElementById(focusAfterRender.current)?.focus();
    focusAfterRender.current = null;
  });

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);

    const parsed = updateHikePartySchema.safeParse(partyInput(size, members));
    if (!parsed.success) {
      const found = memberErrorsOf(parsed.error.issues, members);
      setMemberErrors(found);
      const ids = memberErrorIds(members, found);
      focusAfterRender.current = ids[0] ?? null;
      // A rule with no field of its own (the form keeps it from happening): never a silent stop.
      if (ids.length === 0) setFormError(CHECK_PARTY);
      return;
    }
    setMemberErrors({});
    if (!dirty) {
      setFormError(NOTHING_CHANGED);
      return;
    }

    update.mutate(
      { id: hike.id, input: parsed.data },
      {
        onSuccess: (changed) => {
          // The party as it was, sent again by Undo (as after Modify booking).
          const previous = partyInput(storedSize, toMemberDrafts(storedMembers));
          toast.show({
            message: `Party updated: ${changed.destination}.`,
            action: {
              label: 'Undo',
              onClick: () => {
                sendParty(hike.id, previous).then(
                  () => toast.show({ message: 'Change undone: the party is as before.' }),
                  (err: unknown) =>
                    toast.show({
                      kind: 'error',
                      message: apiErrorMessage(
                        err,
                        'The change could not be undone. Please modify the party again.',
                        [403, 404, 409, 422],
                      ),
                    }),
                );
              },
            },
          });
          onClose();
        },
        // The API explains these: no hiker profile, hike gone, closed or already started.
        onError: (err) =>
          setFormError(
            apiErrorMessage(
              err,
              'The party could not be changed. Please try again.',
              [403, 404, 409, 422],
            ),
          ),
      },
    );
  }

  const departure = `${dateFull(fromIsoDate(hike.departureDate))} at ${hike.departureTime}`;

  return createPortal(
    <div
      className="dialog-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="dialog modify-dialog party-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="party-dialog-title"
      >
        <button type="button" className="dialog__close" aria-label="Close" onClick={requestClose}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" />
          </svg>
        </button>

        <p className="modify-dialog__eyebrow">{hike.destination}</p>
        <h2 id="party-dialog-title" className="dialog__title">
          Modify party
        </h2>
        <p className="modify-dialog__subtitle">Who is coming with you on this hike.</p>

        <form noValidate onSubmit={handleSubmit} className="modify-dialog__form">
          <PartyFields
            size={size}
            onSizeChange={(next) => {
              setSize(next);
              setFormError(null);
            }}
            members={members}
            onMembersChange={(next) => {
              setMembers(next);
              setFormError(null);
            }}
            memberErrors={memberErrors}
          />

          {formError && <ErrorNotice message={formError} />}

          {confirmingDiscard ? (
            <div className="modify-dialog__discard">
              <p className="modify-dialog__discard-title">Discard your changes?</p>
              <div className="modify-dialog__actions">
                <button
                  ref={keepRef}
                  type="button"
                  className="modify-dialog__secondary"
                  onClick={() => setConfirmingDiscard(false)}
                >
                  Keep editing
                </button>
                <button type="button" className="modify-dialog__danger" onClick={onClose}>
                  Discard
                </button>
              </div>
            </div>
          ) : (
            <div className="modify-dialog__actions">
              <button type="button" className="modify-dialog__secondary" onClick={requestClose}>
                Close
              </button>
              <button type="submit" className="modify-dialog__primary" disabled={update.isPending}>
                {update.isPending ? 'Saving changes…' : 'Confirm changes'}
              </button>
            </div>
          )}
        </form>

        <p className="modify-dialog__warning">
          <span aria-hidden="true">!</span>
          The party can be changed until the planned departure, {departure}.
        </p>
      </div>
    </div>,
    document.body,
  );
}
