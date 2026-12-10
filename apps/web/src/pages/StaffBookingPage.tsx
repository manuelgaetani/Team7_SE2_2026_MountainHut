import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  createStaffBookingSchema,
  MAX_REQUIREMENTS_LENGTH,
  type PartyRequirement,
  type SlotSummary,
  type StaffBookingHiker,
  type StaffBookingResult,
} from '@mountain-hut/shared';
import type { SlotDetails } from '../api/slots.ts';
import { isStaff } from '../api/roles.ts';
import { useCurrentUser } from '../api/useAuth.ts';
import { useBookableSlots } from '../api/useBookings.ts';
import { useSchedule } from '../api/useSlots.ts';
import { useCreateStaffBooking } from '../api/useStaffBookings.ts';
import { DateField } from '../components/DateField.tsx';
import { GuestStepper } from '../components/GuestStepper.tsx';
import { HikerPicker } from '../components/HikerPicker.tsx';
import { UtensilsIcon } from '../components/MenuIcons.tsx';
import { MenuPreviewDialog } from '../components/MenuPreviewDialog.tsx';
import { RequirementsEditor } from '../components/RequirementsEditor.tsx';
import { StaffBookingDoneDialog } from '../components/StaffBookingDoneDialog.tsx';
import { StaffBookingErrorDialog } from '../components/StaffBookingErrorDialog.tsx';
import { TimeSlotPicker } from '../components/TimeSlotPicker.tsx';
import { dateLong, fromIsoDate, toIsoDate } from '../lib/dates.ts';
import {
  emptyHikerDraft,
  type FieldErrors,
  type HikerDraft,
  type HikerMode,
} from '../lib/hikerDraft.ts';
import './BookingPage.css';
import '../components/ModifyBookingDialog.css';
import './StaffBookingPage.css';
import { apiErrorMessage } from '../lib/errors.ts';
import { RequirementLine } from '../components/RequirementLine.tsx';
import {
  draftErrors,
  isFilled,
  toRequirement,
  type RequirementDraft,
} from '../lib/requirements.ts';
import { ErrorNotice } from '../components/ErrorNotice.tsx';

const FOOTER_TEXT: Record<HikerMode, string> = {
  EXISTING: 'This booking will be linked to the selected hiker.',
  TEMPORARY: 'A temporary hiker will be saved with this booking.',
  ACCOUNT: 'A regular hiker profile will be created with this booking.',
};

// Clearer than the generic Zod messages for these fields.
const FIELD_MESSAGES: FieldErrors = {
  slotId: 'Choose a time slot.',
  partySize: 'Enter at least 1 person.',
  email: 'Enter a valid email address.',
  requirements: `Describe each requirement in at most ${MAX_REQUIREMENTS_LENGTH} characters.`,
};

const DEFAULT_PARTY = 2;

const people = (n: number): string => (n === 1 ? '1 person' : `${n} people`);
const seats = (n: number): string => (n === 1 ? '1 free seat' : `${n} free seats`);

// MH-05: one entry per subset of the party. The list is left out when there are no needs.
const toRequirements = (rows: RequirementDraft[]): PartyRequirement[] | undefined =>
  rows.length === 0 ? undefined : rows.map(toRequirement);

// Empty optional fields are left out of the request.
const optional = (s: string): string | undefined => (s.trim() === '' ? undefined : s);

// The only time limit for the staff: a slot cannot be booked once it has started.
function hasStarted(slot: SlotDetails, now: Date): boolean {
  const [hours, minutes] = slot.startTime.split(':').map(Number);
  const start = fromIsoDate(slot.date);
  start.setHours(hours, minutes);
  return start <= now;
}

// Why a slot cannot be chosen; empty when it can. freeSeats is unknown until GET /slots answers.
function slotNote(slot: SlotDetails, now: Date, freeSeats: number | undefined): string {
  if (hasStarted(slot, now)) return 'Already started';
  if (slot.totalSeats === 0) return 'No tables';
  if (freeSeats === 0) return 'Full';
  return '';
}

// The schedule slots in the shape of the time buttons of the booking page.
function toPickable(slot: SlotDetails, freeSeats: number | undefined, note: string): SlotSummary {
  return {
    id: slot.id,
    date: slot.date,
    startTime: slot.startTime,
    endTime: slot.endTime,
    freeSeats: freeSeats ?? 0,
    availability: note === '' ? 'AVAILABLE' : 'FULL',
  };
}

function toHiker(draft: HikerDraft): StaffBookingHiker | null {
  if (draft.mode === 'EXISTING') {
    return draft.selected ? { kind: 'EXISTING', hikerId: draft.selected.id } : null;
  }
  if (draft.mode === 'TEMPORARY') {
    return { kind: 'TEMPORARY', fullName: draft.fullName, phone: optional(draft.phone) };
  }
  return {
    kind: 'ACCOUNT',
    fullName: draft.fullName,
    email: draft.email,
    phone: draft.phone,
    notes: optional(draft.notes),
    emergencyContact: optional(draft.emergencyContact),
  };
}

// The API explains these cases: slot started or full, email already used, not a staff account.
const bookingError = (e: unknown): string =>
  apiErrorMessage(e, 'The booking could not be created. Please try again.', [403, 404, 409, 422]);

function StaffBookingForm({ onReset }: { onReset: () => void }) {
  const navigate = useNavigate();
  const createBooking = useCreateStaffBooking();
  const [hiker, setHiker] = useState<HikerDraft>(emptyHikerDraft);
  const [today] = useState(() => toIsoDate(new Date()));
  const [date, setDate] = useState(today);
  const [chosenSlotId, setChosenSlotId] = useState<number | null>(null);
  const [partySize, setPartySize] = useState(DEFAULT_PARTY);
  const [requirements, setRequirements] = useState<RequirementDraft[]>([]);
  const [requirementErrors, setRequirementErrors] = useState<Partial<Record<number, string>>>({});
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const keepRef = useRef<HTMLButtonElement>(null);
  const [showingMenu, setShowingMenu] = useState(false);
  const [done, setDone] = useState<{ summary: string; result: StaffBookingResult } | null>(null);

  const schedule = useSchedule(date);
  // The schedule has only the capacity: the free seats come from the slots that can be booked.
  const upcoming = useBookableSlots();
  const freeSeats = new Map(upcoming.data?.map((s) => [s.id, s.freeSeats]));
  const now = new Date();
  const slots = schedule.data ?? [];
  const notes = new Map(slots.map((s) => [s.id, slotNote(s, now, freeSeats.get(s.id))]));
  const bookable = slots.filter((s) => notes.get(s.id) === '');
  const pickable = slots.map((s) => toPickable(s, freeSeats.get(s.id), notes.get(s.id) ?? ''));
  const slot = bookable.find((s) => s.id === chosenSlotId) ?? bookable[0] ?? null;
  const summary = slot ? `${dateLong(fromIsoDate(date))} · ${slot.startTime}` : null;
  const slotFree = slot ? freeSeats.get(slot.id) : undefined;
  // A slot with fewer free seats than the party lowers the party to them.
  const guests = slotFree === undefined ? partySize : Math.max(1, Math.min(partySize, slotFree));
  // Edits that were reverted to the initial values do not count. A party lowered by a small slot
  // is not an edit of the user.
  const dirty =
    JSON.stringify(hiker) !== JSON.stringify(emptyHikerDraft()) ||
    date !== today ||
    chosenSlotId !== null ||
    partySize !== DEFAULT_PARTY ||
    requirements.length > 0;

  useEffect(() => {
    if (confirmingDiscard) keepRef.current?.focus();
  }, [confirmingDiscard]);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrors({});
    setRequirementErrors({});
    setFormError(null);

    const chosenHiker = toHiker(hiker);
    if (!chosenHiker) {
      setErrors({ hikerId: 'Select a hiker, or add a new one with Quick entry or Full profile.' });
      return;
    }
    const rowErrors = draftErrors(requirements);
    if (Object.keys(rowErrors).length > 0) {
      setRequirementErrors(rowErrors);
      return;
    }

    const parsed = createStaffBookingSchema.safeParse({
      slotId: slot?.id,
      partySize: guests,
      requirements: toRequirements(requirements),
      hiker: chosenHiker,
    });
    if (!parsed.success) {
      const found: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        // Hiker fields are under "hiker"; a requirement error belongs to the whole list.
        const field = String(issue.path[0] === 'hiker' ? issue.path[1] : issue.path[0]);
        found[field] ??= FIELD_MESSAGES[field] ?? issue.message;
      }
      setErrors(found);
      return;
    }

    const sentSummary = `${summary ?? ''} · ${people(guests)}`;
    createBooking.mutate(parsed.data, {
      onSuccess: (result) => setDone({ summary: sentSummary, result }),
      onError: (err) => setFormError(bookingError(err)),
    });
  }

  return (
    <form className="staff-booking" onSubmit={onSubmit} noValidate>
      <div className="staff-booking__grid">
        <HikerPicker value={hiker} onChange={setHiker} errors={errors} />

        <div className="staff-booking__column">
          <section className="card" aria-labelledby="reservation-title">
            <h2 id="reservation-title" className="card__title">
              2. Reservation details
            </h2>
            <p className="card__hint">Plan the visit to the hut.</p>

            <DateField
              id="booking-date"
              label="Date *"
              min={toIsoDate(now)}
              value={date}
              onChange={(iso) => {
                setDate(iso);
                setChosenSlotId(null);
              }}
            />

            {/* The same time buttons as the booking page of the hikers. */}
            <TimeSlotPicker
              slots={pickable}
              guests={guests}
              value={slot?.id ?? null}
              onChange={setChosenSlotId}
              label="Time *"
              canChoose={(s) => notes.get(s.id) === ''}
              reason={(s) => {
                const note = notes.get(s.id) ?? '';
                if (note !== '') return note;
                const free = freeSeats.get(s.id);
                return free === undefined ? null : seats(free);
              }}
            />
            {errors.slotId && (
              <p role="alert" className="field-error">
                {errors.slotId}
              </p>
            )}
            {slot && (
              <button
                type="button"
                className="pill pill--outline summary__menu staff-booking__menu"
                aria-haspopup="dialog"
                onClick={() => setShowingMenu(true)}
              >
                <UtensilsIcon className="summary__menu-icon" />
                See the menu
              </button>
            )}
            <GuestStepper
              id="booking-party"
              label="Number of people"
              hint={null}
              value={guests}
              max={slotFree}
              editable
              onChange={setPartySize}
            />
            {errors.partySize && (
              <p role="alert" className="field-error">
                {errors.partySize}
              </p>
            )}

            {schedule.isPending && <p role="status">Loading the slots of the day…</p>}
            {schedule.isError && <ErrorNotice message={bookingError(schedule.error)} />}
            {schedule.isSuccess && bookable.length === 0 && (
              <p className="notice notice--ok">No time slots can be booked on this day.</p>
            )}

            <RequirementsEditor
              value={requirements}
              onChange={setRequirements}
              errors={requirementErrors}
            />
            {errors.requirements && (
              <p role="alert" className="field-error">
                {errors.requirements}
              </p>
            )}

            <p className="card__hint">* Required fields</p>
          </section>

          {/* The same summary card and main button as Book a table. */}
          <aside className="summary" aria-label="Booking Summary">
            <h2 className="summary__title">Your booking</h2>
            <dl className="summary__list">
              <div>
                <dt>Date</dt>
                <dd>{dateLong(fromIsoDate(date))}</dd>
              </div>
              <div>
                <dt>Time</dt>
                <dd>{slot?.startTime ?? '—'}</dd>
              </div>
              <div>
                <dt>Guests</dt>
                <dd>{people(guests)}</dd>
              </div>
            </dl>
            {requirements.some(isFilled) && (
              <div className="summary__requirements">
                <h3 className="summary__requirements-title">Requirements:</h3>
                <ul aria-label="Requirements of the party">
                  {requirements.filter(isFilled).map((r) => (
                    <li key={r.key}>
                      <RequirementLine requirement={toRequirement(r)} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="summary__footer">
              {confirmingDiscard ? (
                <>
                  <p className="staff-booking__discard">Discard this booking?</p>
                  <button
                    ref={keepRef}
                    type="button"
                    className="modify-dialog__secondary"
                    onClick={() => setConfirmingDiscard(false)}
                  >
                    Keep editing
                  </button>
                  <button
                    type="button"
                    className="modify-dialog__danger"
                    onClick={() => void navigate('/')}
                  >
                    Discard
                  </button>
                </>
              ) : (
                <>
                  <p className="card__hint">{FOOTER_TEXT[hiker.mode]}</p>
                  <button type="submit" className="cta" disabled={createBooking.isPending}>
                    {createBooking.isPending ? 'Creating…' : 'Create booking'}
                    <span aria-hidden="true">→</span>
                  </button>
                  <button
                    type="button"
                    className="modify-dialog__secondary"
                    onClick={() => (dirty ? setConfirmingDiscard(true) : void navigate('/'))}
                  >
                    Cancel
                  </button>
                </>
              )}
            </div>
          </aside>
        </div>
      </div>

      {showingMenu && slot && (
        <MenuPreviewDialog
          slot={slot}
          eyebrow="Time slot menu"
          onClose={() => setShowingMenu(false)}
        />
      )}
      {done && <StaffBookingDoneDialog {...done} onClose={onReset} />}
      {formError && (
        <StaffBookingErrorDialog message={formError} onClose={() => setFormError(null)} />
      )}
    </form>
  );
}

// MH-07: the staff enter a booking for a hiker who reserves by phone or at the hut.
export function StaffBookingPage() {
  const { data: user, isPending } = useCurrentUser();
  // A new key empties the form after each booking.
  const [formKey, setFormKey] = useState(0);

  let content = null;
  if (!isPending) {
    if (!user) {
      content = (
        <p className="notice notice--ok">
          <Link to="/login">Sign in</Link> with a staff account to enter a booking.
        </p>
      );
    } else if (!isStaff(user)) {
      content = <p className="notice notice--ok">This page is for the hut staff.</p>;
    } else {
      content = <StaffBookingForm key={formKey} onReset={() => setFormKey((k) => k + 1)} />;
    }
  }

  return (
    <div className="staff-page">
      <header className="staff-hero">
        <div className="staff-hero__inner">
          <p className="staff-hero__breadcrumb">Staff area / Bookings</p>
          <h1 className="staff-hero__title">New booking</h1>
          <p className="staff-hero__subtitle">
            Book a visit on behalf of a hiker. Find an existing profile or add someone new.
          </p>
        </div>
      </header>
      <div className="staff-page__body">{content}</div>
    </div>
  );
}
