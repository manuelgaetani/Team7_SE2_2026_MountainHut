import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  changeStaffBookingSchema,
  type ChangeStaffBookingInput,
  type FloorTable,
} from '@mountain-hut/shared';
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
import { ErrorNotice } from './ErrorNotice.tsx';
import { GuestStepper } from './GuestStepper.tsx';
import { RequirementsEditor } from './RequirementsEditor.tsx';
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

// MH-13: the staff change the people, the tables and the dietary requirements of a reservation.
export function ChangeReservationDialog({
  bookingId,
  tables,
  onClose,
}: ChangeReservationDialogProps) {
  const query = useStaffReservation(bookingId);
  const change = useChangeStaffBooking();
  const toast = useToast();
  const dialogRef = useRef<HTMLDivElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);

  // Only what the staff edited is kept: null or a missing table means "as it is".
  const [partySize, setPartySize] = useState<number | null>(null);
  const [rows, setRows] = useState<RequirementDraft[] | null>(null);
  const [manual, setManual] = useState(false);
  const [seats, setSeats] = useState<Partial<Record<number, number>>>({});
  const [errors, setErrors] = useState<Partial<Record<number, string>>>({});
  const [tablesError, setTablesError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);

  const reservation = query.data;
  const ordered = [...tables].sort((a, b) => a.tableNumber - b.tableNumber);
  const ownSeats = (tableNumber: number): number =>
    reservation?.tables.find((t) => t.tableNumber === tableNumber)?.assignedSeats ?? 0;
  const seatsAt = (tableNumber: number): number => seats[tableNumber] ?? ownSeats(tableNumber);

  const guests = partySize ?? reservation?.partySize ?? 0;
  // The seats of the reservation itself count as free.
  const maxGuests = ordered.reduce((sum, t) => sum + t.freeSeats, reservation?.partySize ?? 0);
  const draftRows = rows ?? reservation?.requirements.map((r, i) => toDraft(r, i + 1)) ?? [];
  const requirements = draftRows.map(toRequirement);
  const seated = ordered.reduce((sum, t) => sum + seatsAt(t.tableNumber), 0);

  // A seat can be added only for a person who has none yet.
  const unseated = Math.max(0, guests - seated);

  const guestsChanged = reservation !== undefined && guests !== reservation.partySize;
  const requirementsChanged =
    reservation !== undefined && !sameRequirements(requirements, reservation.requirements);
  const tablesChanged =
    manual && ordered.some((t) => seatsAt(t.tableNumber) !== ownSeats(t.tableNumber));
  // Edits that were reverted to the original values do not count.
  const dirty = guestsChanged || requirementsChanged || tablesChanged;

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

  useEffect(() => {
    if (confirmingDiscard) keepRef.current?.focus();
  }, [confirmingDiscard]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || change.isPending) return;
      if (confirmingDiscard) setConfirmingDiscard(false);
      else if (dirty) setConfirmingDiscard(true);
      else onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose, dirty, confirmingDiscard, change.isPending]);

  function edited() {
    setTablesError(null);
    setFormError(null);
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!reservation) return;
    const found = draftErrors(draftRows);
    setErrors(found);
    setFormError(null);
    const mismatch = manual && seated !== guests;
    setTablesError(
      mismatch ? `Seat all ${guests} people: ${seated} are seated at the tables now.` : null,
    );
    if (mismatch || Object.keys(found).length > 0) return;

    // Only the details that change are sent.
    const input: ChangeStaffBookingInput = {};
    if (guestsChanged) input.partySize = guests;
    if (requirementsChanged) input.requirements = requirements;
    if (tablesChanged) {
      input.tables = ordered
        .map((t) => ({ tableNumber: t.tableNumber, assignedSeats: seatsAt(t.tableNumber) }))
        .filter((t) => t.assignedSeats > 0);
    }
    if (Object.keys(input).length === 0) {
      setFormError('Nothing has changed: the reservation is the same as before.');
      return;
    }
    const parsed = changeStaffBookingSchema.safeParse(input);
    if (!parsed.success) {
      setFormError('Check the people, the tables and the requirements.');
      return;
    }

    const emailed = reservation.hiker.email !== null;
    change.mutate(
      { id: bookingId, input: parsed.data },
      {
        onSuccess: () => {
          toast.show({
            message: emailed
              ? 'Reservation updated. The hiker will get an email.'
              : 'Reservation updated.',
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
              hint={`Up to ${maxGuests} in this slot`}
            />

            <fieldset className="reservation-tables">
              <legend className="field__label">Tables</legend>
              <label className="reservation-tables__mode">
                <input
                  type="radio"
                  name="seating"
                  checked={!manual}
                  onChange={() => {
                    setManual(false);
                    edited();
                  }}
                />
                Keep or assign automatically
              </label>
              <label className="reservation-tables__mode">
                <input
                  type="radio"
                  name="seating"
                  checked={manual}
                  onChange={() => {
                    setManual(true);
                    edited();
                  }}
                />
                Choose the tables
              </label>
              {manual && (
                <>
                  {ordered.map((t) => {
                    const available = t.freeSeats + ownSeats(t.tableNumber);
                    return (
                      <GuestStepper
                        key={t.tableNumber}
                        value={seatsAt(t.tableNumber)}
                        min={0}
                        max={Math.min(available, seatsAt(t.tableNumber) + unseated)}
                        editable
                        onChange={(n) => {
                          setSeats((current) => ({ ...current, [t.tableNumber]: n }));
                          edited();
                        }}
                        label={`Table ${t.tableNumber}`}
                        hint={`${available} of ${t.capacity} seats available`}
                        fewerLabel={`Fewer seats at table ${t.tableNumber}`}
                        moreLabel={`More seats at table ${t.tableNumber}`}
                      />
                    );
                  })}
                  <p role="status" className="reservation-tables__count">
                    {seated} of {guests} seated
                  </p>
                </>
              )}
              {tablesError && (
                <p role="alert" className="field-error">
                  {tablesError}
                </p>
              )}
            </fieldset>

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

            {confirmingDiscard ? (
              <div>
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
                <button
                  type="submit"
                  className="modify-dialog__primary"
                  disabled={change.isPending}
                >
                  {change.isPending ? 'Saving changes…' : 'Save changes'}
                </button>
              </div>
            )}
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}
