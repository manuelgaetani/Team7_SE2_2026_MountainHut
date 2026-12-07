import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router';
import { checkAvailabilityQuerySchema } from '@mountain-hut/shared';
import type { AvailabilityResult, CheckAvailabilityQuery } from '@mountain-hut/shared';
import { useCurrentUser } from '../api/useAuth.ts';
import { useAvailability } from '../api/useAvailability.ts';
import { DateField } from '../components/DateField.tsx';
import { UtensilsIcon } from '../components/MenuIcons.tsx';
import { GuestStepper } from '../components/GuestStepper.tsx';
import { TimeField } from '../components/TimeField.tsx';
import { toIsoDate } from '../lib/dates.ts';
import { normalizeTime } from '../lib/time.ts';
import { askedLabel, availabilityError, unavailableReason } from '../lib/availability.ts';
import { authPath, bookingPath } from '../lib/bookingRedirect.ts';
import { mealsPagePath } from '../lib/meals.ts';
import './BookingPage.css';
import './AvailabilityPage.css';

type Field = 'date' | 'time';

const FIELD_ERRORS: Record<Field, string> = {
  date: 'Choose a date.',
  time: 'Choose a time.',
};

function Result({ result }: { result: AvailabilityResult }) {
  const { data: user } = useCurrentUser();
  // The booking page with this check already filled in, also after signing in or registering.
  const booking = bookingPath({
    date: result.date,
    time: result.slot?.startTime ?? result.time,
    partySize: result.partySize,
  });

  if (!result.available) {
    return (
      <div className="summary availability-result availability-result--no" role="alert">
        <p className="availability-result__status">Not available</p>
        <p className="availability-result__asked">{askedLabel(result)}</p>
        <p>{unavailableReason(result)}</p>
      </div>
    );
  }

  return (
    <div className="summary availability-result availability-result--ok" aria-live="polite">
      <p className="availability-result__status">Available</p>
      {/* The slot and, next to it, a link to its menu on the meals page (MH-11). */}
      <div className="availability-result__slot">
        <p className="availability-result__asked">{askedLabel(result)}</p>
        {result.slot && (
          <Link
            to={mealsPagePath({ date: result.date, time: result.slot.startTime })}
            className="pill pill--outline availability-result__menu"
          >
            <UtensilsIcon className="availability-result__menu-icon" />
            See the menu
          </Link>
        )}
      </div>
      {result.breakdownText && <p>Table layout: {result.breakdownText}</p>}
      {result.tables && (
        <ul className="availability-result__tables" aria-label="Tables for the party">
          {result.tables.map((t) => (
            <li key={t.tableNumber}>
              Table {t.tableNumber} · {t.seats === 1 ? '1 seat' : `${t.seats} seats`}
            </li>
          ))}
        </ul>
      )}
      {user ? (
        <Link to={booking} className="pill pill--outline">
          Book a table
        </Link>
      ) : (
        <p className="availability-result__actions">
          <Link to={authPath('/register', booking)} className="pill pill--outline">
            Register to book a table
          </Link>
          <span>
            Already registered? <Link to={authPath('/login', booking)}>Sign in</Link>
          </span>
        </p>
      )}
    </div>
  );
}

// MH-04: anyone, logged in or not, checks if a slot has a table for their party.
export function AvailabilityPage() {
  const [date, setDate] = useState(() => toIsoDate(new Date()));
  const [time, setTime] = useState('');
  const [partySize, setPartySize] = useState(2);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [asked, setAsked] = useState<CheckAvailabilityQuery | null>(null);
  const check = useAvailability(asked);

  // A changed field hides the answer about the previous values.
  const edit =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setErrors({});
      setAsked(null);
    };

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const parsed = checkAvailabilityQuerySchema.safeParse({
      date,
      time: normalizeTime(time),
      partySize: String(partySize),
    });
    if (!parsed.success) {
      const found: Partial<Record<Field, string>> = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as Field;
        found[field] = FIELD_ERRORS[field];
      }
      setErrors(found);
      setAsked(null);
      return;
    }
    setErrors({});
    setAsked(parsed.data);
  }

  const image = `${import.meta.env.BASE_URL}Monte-Vettore2.webp`;

  return (
    <section className="availability-hero">
      <img className="availability-hero__image" src={image} alt="" />
      <div className="availability-hero__overlay" />

      <div className="availability-hero__content availability-page">
        <div className="availability-hero__text">
          <p className="eyebrow">Mountain hut · Monte Vettore</p>
          <h1 className="page__title">Check availability</h1>
          <p className="page__subtitle">
            See if the hut has a table for your party. No account needed.
          </p>
        </div>

        <div className="availability">
          <form className="summary availability-form" onSubmit={onSubmit} noValidate>
            <div className="availability-form__fields">
              <DateField
                id="availability-date"
                label="Date"
                min={toIsoDate(new Date())}
                value={date}
                error={errors.date}
                onChange={edit(setDate)}
              />
              <TimeField
                id="availability-time"
                label="Time"
                value={time}
                error={errors.time}
                onChange={edit(setTime)}
              />
            </div>
            <GuestStepper
              id="availability-party"
              label="Party size"
              hint={null}
              value={partySize}
              onChange={edit(setPartySize)}
            />
            <button type="submit" className="cta" disabled={check.isFetching}>
              {check.isFetching ? 'Checking…' : 'Check availability'}
              <span aria-hidden="true">→</span>
            </button>
          </form>

          {check.isPending && check.isFetching && <p role="status">Checking the slot…</p>}
          {check.isError && (
            <p role="alert" className="notice notice--error">
              {availabilityError(check.error)}
            </p>
          )}
          {check.isSuccess && <Result result={check.data} />}
        </div>
      </div>
    </section>
  );
}
