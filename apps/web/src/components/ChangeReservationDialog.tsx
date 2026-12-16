import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  changeStaffBookingSchema,
  type ChangeStaffBookingInput,
  type FloorTable,
  type SlotSummary,
} from '@mountain-hut/shared';
import { useBookableSlots } from '../api/useBookings.ts';
import { useChangeStaffBooking, useStaffReservation } from '../api/useStaffBookings.ts';
import { dateFull, fromIsoDate } from '../lib/dates.ts';
import { apiErrorMessage } from '../lib/errors.ts';
import {
  draftErrors,
  sameRequirements,
  toDraft,
  toRequirement,
  type RequirementDraft,
} from '../lib/requirements.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { DayPicker } from './DayPicker.tsx';
import { ErrorNotice } from './ErrorNotice.tsx';
import { GuestStepper } from './GuestStepper.tsx';
import { RequirementsEditor } from './RequirementsEditor.tsx';
import { TimeSlotPicker } from './TimeSlotPicker.tsx';
import { useToast } from './useToast.ts';
import './ModifyBookingDialog.css';
import './ChangeReservationDialog.css';

interface ChangeReservationDialogProps {
  bookingId: number;
  // The tables of the slot, for their free seats.
  tables: FloorTable[];
  onClose: () => void;
}

const REFUSALS = [403, 404, 409, 422] as const;

const seats = (n: number): string => `${n} ${n === 1 ? 'seat' : 'seats'}`;

// MH-13: the staff change the date and time, the people and the dietary requirements of a
// reservation. The tables are always left to the seat assignment of the system (MH-01): the party is
// seated again when its slot or its size changes, and stays where it is otherwise.
export function ChangeReservationDialog({
  bookingId,
  tables,
  onClose,
}: ChangeReservationDialogProps) {
  const query = useStaffReservation(bookingId);
  const slotsQuery = useBookableSlots();
  const change = useChangeStaffBooking();
  const toast = useToast();
  const dialogRef = useRef<HTMLDivElement>(null);

  // Only what the staff edited is kept: null means "as it is".
  const [editedDate, setEditedDate] = useState<string | null>(null);
  const [editedSlotId, setEditedSlotId] = useState<number | null>(null);
  const [partySize, setPartySize] = useState<number | null>(null);
  const [rows, setRows] = useState<RequirementDraft[] | null>(null);
  const [errors, setErrors] = useState<Partial<Record<number, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);

  const reservation = query.data;
  const date = editedDate ?? reservation?.date ?? '';
  const slotId = editedSlotId ?? reservation?.slotId;
  const slotChanged = reservation !== undefined && slotId !== reservation.slotId;
  const slots = slotsQuery.data ?? [];
  const chosen = slots.find((s) => s.id === slotId);
  const isOwn = (s: SlotSummary): boolean => s.id === reservation?.slotId;
  // The only time limit of the staff is the start of the slot (the list has no started slots), so
  // a slot that is closed for the hikers can be chosen. The reservation can always stay in its own.
  const canChoose = (s: SlotSummary): boolean => isOwn(s) || s.freeSeats > 0;
  // In its own slot the seats of the reservation itself count as free.
  const ownMax = tables.reduce((sum, t) => sum + t.freeSeats, reservation?.partySize ?? 0);
  const maxGuests = slotChanged ? chosen && Math.max(1, chosen.freeSeats) : ownMax;
  // A smaller slot lowers the party only on screen: going back to a bigger one restores it.
  const wanted = partySize ?? reservation?.partySize ?? 0;
  const guests = maxGuests === undefined ? wanted : Math.min(wanted, maxGuests);
  const reason = (s: SlotSummary): string | null => {
    const free = isOwn(s) ? ownMax : s.freeSeats;
    if (free === 0) return 'Full';
    return free < wanted ? `Only ${seats(free)}` : null;
  };
  // Only the days with a slot that can be chosen, and the day of the reservation.
  const dates = [...new Set(slots.filter(canChoose).map((s) => s.date))].sort((a, b) =>
    a.localeCompare(b),
  );
  const daySlots = slots
    .filter((s) => s.date === date)
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
  const draftRows = rows ?? reservation?.requirements.map((r, i) => toDraft(r, i + 1)) ?? [];
  const requirements = draftRows.map(toRequirement);
  const guestsChanged = reservation !== undefined && guests !== reservation.partySize;
  const requirementsChanged =
    reservation !== undefined && !sameRequirements(requirements, reservation.requirements);
  // Edits that were reverted to the original values do not count.
  const dirty = slotChanged || guestsChanged || requirementsChanged;

  // While the change is being saved the dialog stays open, so its outcome is seen.
  const requestClose = () => {
    if (change.isPending) return;
    if (dirty) setConfirmingDiscard(true);
    else onClose();
  };

  // The dialog takes the focus and gives it back to the button that opened it.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    return () => opener?.focus();
  }, []);

  // While "Discard your changes?" is open, Escape answers it instead (ConfirmDialog).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || change.isPending || confirmingDiscard) return;
      if (dirty) setConfirmingDiscard(true);
      else onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose, dirty, confirmingDiscard, change.isPending]);

  function edited() {
    setFormError(null);
  }

  function chooseDate(newDate: string) {
    setEditedDate(newDate);
    const first = slots
      .filter((s) => s.date === newDate && canChoose(s))
      .sort((a, b) => a.startTime.localeCompare(b.startTime))[0];
    setEditedSlotId(newDate === reservation?.date ? null : (first?.id ?? null));
    edited();
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!reservation) return;
    const found = draftErrors(draftRows);
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) return;

    // Only the details that change are sent.
    const input: ChangeStaffBookingInput = {};
    if (slotChanged) input.slotId = slotId;
    if (guestsChanged) input.partySize = guests;
    if (requirementsChanged) input.requirements = requirements;
    if (Object.keys(input).length === 0) {
      setFormError('Nothing has changed: the reservation is the same as before.');
      return;
    }
    const parsed = changeStaffBookingSchema.safeParse(input);
    if (!parsed.success) {
      setFormError('Check the time, the people and the requirements.');
      return;
    }

    const emailed = reservation.hiker.email !== null;
    // A moved party leaves the floor plan on the page: say where it went.
    const done =
      slotChanged && chosen
        ? `Reservation moved to ${dateFull(fromIsoDate(chosen.date))}, ${chosen.startTime}.`
        : 'Reservation updated.';
    change.mutate(
      { id: bookingId, input: parsed.data },
      {
        onSuccess: () => {
          toast.show({
            message: emailed ? `${done} The hiker will get an email.` : done,
          });
          onClose();
        },
        onError: (err) =>
          setFormError(
            apiErrorMessage(
              err,
              'The reservation could not be changed. Please try again.',
              REFUSALS,
            ),
          ),
      },
    );
  }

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
        className="dialog modify-dialog change-reservation"
        role="dialog"
        aria-modal="true"
        aria-labelledby="change-reservation-title"
      >
        <button type="button" className="dialog__close" aria-label="Close" onClick={requestClose}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" />
          </svg>
        </button>

        <h2 id="change-reservation-title" className="dialog__title">
          Change reservation
        </h2>
        {reservation && (
          <p className="modify-dialog__subtitle">
            {reservation.hiker.fullName}
            {reservation.hiker.phone && ` · ${reservation.hiker.phone}`}
            <br />
            {dateFull(fromIsoDate(reservation.date))}, {reservation.startTime}–{reservation.endTime}
          </p>
        )}
        {query.isPending && <p role="status">Loading the reservation…</p>}
        {query.isError && (
          <ErrorNotice
            message={apiErrorMessage(
              query.error,
              'The reservation could not be loaded. Please try again.',
              REFUSALS,
            )}
          />
        )}

        {reservation && (
          <form noValidate onSubmit={handleSubmit} className="modify-dialog__form">
            {slotsQuery.isPending && <p role="status">Loading time slots…</p>}
            {slotsQuery.isError && (
              <ErrorNotice message="Time slots could not be loaded. Please try again." />
            )}
            {slotsQuery.isSuccess && (
              <>
                <DayPicker dates={dates} value={date} onChange={chooseDate} label="Date" />
                <TimeSlotPicker
                  slots={daySlots}
                  guests={guests}
                  value={slotId ?? null}
                  onChange={(id) => {
                    setEditedSlotId(id);
                    edited();
                  }}
                  label="Time"
                  canChoose={canChoose}
                  reason={reason}
                />
              </>
            )}

            <GuestStepper
              value={guests}
              max={maxGuests}
              onChange={(size) => {
                setPartySize(size);
                edited();
              }}
              id="reservation-people"
              editable
              label="Number of people"
              hint={maxGuests === undefined ? null : `Up to ${maxGuests} in this slot`}
            />

            <RequirementsEditor
              value={draftRows}
              errors={errors}
              onChange={(next) => {
                setRows(next);
                setErrors({});
                setFormError(null);
              }}
            />

            {formError && <ErrorNotice message={formError} />}

            <div className="modify-dialog__actions">
              <button type="button" className="modify-dialog__secondary" onClick={requestClose}>
                Close
              </button>
              <button type="submit" className="modify-dialog__primary" disabled={change.isPending}>
                {change.isPending ? 'Saving changes…' : 'Save changes'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Above the dialog: the reservation cannot be edited until the question is answered. */}
      {confirmingDiscard && (
        <ConfirmDialog
          title="Discard your changes?"
          text="The changes you made to this reservation will be lost."
          keepLabel="Keep editing"
          confirmLabel="Discard"
          onKeep={() => setConfirmingDiscard(false)}
          onConfirm={onClose}
        />
      )}
    </div>,
    document.body,
  );
}
