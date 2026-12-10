import { useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { createBookingSchema } from '@mountain-hut/shared';
import { isStaff } from '../api/roles.ts';
import { useCurrentUser } from '../api/useAuth.ts';
import { useBookableSlots, useCreateBooking } from '../api/useBookings.ts';
import { BookingSummary } from '../components/BookingSummary.tsx';
import { DayPicker } from '../components/DayPicker.tsx';
import { GuestStepper, MIN_GUESTS } from '../components/GuestStepper.tsx';
import { HutHero } from '../components/HutHero.tsx';
import { TimeSlotPicker } from '../components/TimeSlotPicker.tsx';
import { RequirementsEditor } from '../components/RequirementsEditor.tsx';
import { MenuPreviewDialog } from '../components/MenuPreviewDialog.tsx';
import {
  draftErrors,
  isFilled,
  toRequirement,
  type RequirementDraft,
} from '../lib/requirements.ts';
import { isBookable } from '../lib/availability.ts';
import { authPath, draftFromSearch } from '../lib/bookingRedirect.ts';
import { dateShort, fromIsoDate } from '../lib/dates.ts';
import { BookingSentDialog } from '../components/BookingSentDialog.tsx';
import './BookingPage.css';
import { apiErrorMessage } from '../lib/errors.ts';
import { ErrorNotice } from '../components/ErrorNotice.tsx';

// The API explains these cases: slot not found, full or started, not a hiker.
const bookingError = (e: unknown): string =>
  apiErrorMessage(e, 'Booking failed. Please try again.', [403, 404, 409, 422]);

const plural = (n: number): string => (n === 1 ? '1 person' : `${n} people`);

// The rows that already say something. The key of each row is kept: it identifies the
// requirement in the lists of the summary and of the dialog.
const filledRequirements = (rows: RequirementDraft[]): RequirementDraft[] => rows.filter(isFilled);

function BookingFlow() {
  const slotsQuery = useBookableSlots();
  const book = useCreateBooking();

  // A booking chosen in the availability check (MH-04) arrives in the address.
  const draft = draftFromSearch(useSearchParams()[0]);
  const [chosenDate, setChosenDate] = useState<string | null>(() => draft?.date ?? null);
  const [requestedGuests, setRequestedGuests] = useState(() => draft?.partySize ?? 2);
  // undefined: nothing chosen yet, so the slot of the address is taken.
  const [chosenSlotId, setChosenSlotId] = useState<number | null | undefined>(undefined);
  const [requirements, setRequirements] = useState<RequirementDraft[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [requirementErrors, setRequirementErrors] = useState<Partial<Record<number, string>>>({});
  const [showingMenu, setShowingMenu] = useState(false);
  const [sent, setSent] = useState<{
    summary: string;
    requirements: RequirementDraft[];
  } | null>(null);

  const slots = slotsQuery.data;
  const dates = useMemo(
    () => [...new Set((slots ?? []).map((s) => s.date))].sort((a, b) => a.localeCompare(b)),
    [slots],
  );
  const date = chosenDate && dates.includes(chosenDate) ? chosenDate : (dates[0] ?? null);

  const daySlots = useMemo(
    () =>
      (slots ?? [])
        .filter((s) => s.date === date)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [slots, date],
  );

  const maxGuests = Math.max(
    MIN_GUESTS,
    ...daySlots.filter((s) => s.availability === 'AVAILABLE').map((s) => s.freeSeats),
  );
  const guests = Math.min(requestedGuests, maxGuests);

  const linkedSlotId = draft
    ? (slots?.find((s) => s.date === draft.date && s.startTime === draft.time)?.id ?? null)
    : null;
  const selectedId = chosenSlotId === undefined ? linkedSlotId : chosenSlotId;
  const slot = daySlots.find((s) => s.id === selectedId && isBookable(s, guests)) ?? null;

  const handle =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setError(null);
      setRequirementErrors({});
      book.reset();
    };

  function handleSubmit() {
    if (!slot) return;
    setError(null);
    const rowErrors = draftErrors(requirements);
    setRequirementErrors(rowErrors);
    if (Object.keys(rowErrors).length > 0) return;
    const parsed = createBookingSchema.safeParse({
      slotId: slot.id,
      partySize: guests,
      ...(requirements.length > 0 && {
        requirements: requirements.map(toRequirement),
      }),
    });
    if (!parsed.success) {
      setError('Choose a date, time, and number of people.');
      return;
    }
    const filled = filledRequirements(requirements);
    const summary = `${dateShort(fromIsoDate(date))} · ${slot.startTime} · ${plural(guests)}`;
    book.mutate(parsed.data, {
      // The API stores the requirements as sent: the dialog shows the same rows.
      onSuccess: () => setSent({ summary, requirements: filled }),
      onError: (e) => setError(bookingError(e)),
    });
  }

  if (slotsQuery.isPending) return <p role="status">Loading time slots…</p>;
  if (slotsQuery.isError) {
    return <ErrorNotice message={bookingError(slotsQuery.error)} />;
  }
  if (date === null) {
    return <p className="notice notice--ok">At the moment there are no available time slots.</p>;
  }

  return (
    <>
      <div className="layout">
        <div className="layout__form booking-form">
          <DayPicker dates={dates} value={date} onChange={handle(setChosenDate)} />
          <GuestStepper
            value={guests}
            max={maxGuests}
            editable
            onChange={handle(setRequestedGuests)}
          />
          <TimeSlotPicker
            slots={daySlots}
            guests={guests}
            value={slot?.id ?? null}
            onChange={handle(setChosenSlotId)}
          />
          <RequirementsEditor
            value={requirements}
            onChange={handle(setRequirements)}
            errors={requirementErrors}
          />
        </div>

        <div className="layout__side">
          <BookingSummary
            dateLabel={dateShort(fromIsoDate(date))}
            time={slot?.startTime ?? null}
            guests={guests}
            tables={book.isSuccess ? book.data.tables : null}
            requirements={filledRequirements(requirements)}
            onShowMenu={slot ? () => setShowingMenu(true) : undefined}
          >
            {error && <ErrorNotice message={error} />}
            <button
              type="button"
              className="cta"
              disabled={!slot || book.isPending}
              onClick={handleSubmit}
            >
              {book.isPending ? 'Booking in progress…' : 'Book your table'}
              <span aria-hidden="true">→</span>
            </button>
          </BookingSummary>
        </div>

        {showingMenu && slot && (
          <MenuPreviewDialog
            slot={slot}
            eyebrow="Time slot menu"
            onClose={() => setShowingMenu(false)}
          />
        )}

        {sent && (
          <BookingSentDialog
            summary={sent.summary}
            requirements={sent.requirements}
            onClose={() => {
              setSent(null);
              setChosenSlotId(null);
              setRequirements([]);
            }}
          />
        )}
      </div>
    </>
  );
}

export function BookingPage() {
  const { data: user, isPending } = useCurrentUser();
  const { pathname, search } = useLocation();

  let content = null;
  if (!isPending) {
    if (!user) {
      content = (
        <section className="summary booking-guest" aria-labelledby="booking-guest-title">
          <h3 id="booking-guest-title" className="booking-guest__title">
            Sign in to reserve your table
          </h3>
          <p className="booking-guest__text">
            Sign in to book a table. With a hiker account you can reserve up to 2 hours before
            service, add dietary needs, and change or cancel anytime from My bookings.
          </p>
          <div className="booking-guest__actions">
            {/* Back here after signing in or registering, with any chosen date/time (MH-04, MH-11). */}
            <Link
              to={authPath('/login', pathname + search)}
              className="button-primary button-primary--inline"
            >
              <span>Sign in</span>
              <span aria-hidden="true">→</span>
            </Link>
            <Link to={authPath('/register', pathname + search)} className="pill pill--outline">
              Register
            </Link>
          </div>
          <hr className="summary__rule" />
          <div className="booking-guest__explore">
            <p className="booking-guest__hint">Just looking around? No account needed:</p>
            <div className="booking-guest__links">
              <Link to="/availability" className="pill pill--outline">
                Check availability
              </Link>
              <Link to="/meals" className="pill pill--outline">
                Meal times &amp; menu
              </Link>
            </div>
          </div>
        </section>
      );
    } else if (isStaff(user)) {
      content = <p className="notice notice--ok">Staff accounts cannot book a table.</p>;
    } else {
      content = <BookingFlow />;
    }
  }

  return (
    <div className="page">
      <HutHero
        eyebrow="At the hut · Book a table"
        title="We'll hold a table for you."
        subtitle="Mountain cuisine, best enjoyed at a leisurely pace."
      />
      <div className="page__body page__body--hero">
        <h2 className="visually-hidden">Your visit</h2>
        {content}
      </div>
    </div>
  );
}
