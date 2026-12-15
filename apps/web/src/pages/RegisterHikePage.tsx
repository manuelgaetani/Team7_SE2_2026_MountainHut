import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  hikeMoment,
  MAX_HIKE_DESTINATION_LENGTH,
  MAX_HIKE_MEMBER_NAME_LENGTH,
  MAX_HIKE_PARTY_MEMBERS,
  MAX_HIKE_PARTY_SIZE,
  MAX_HIKE_PASSAGE_POINT_LENGTH,
  MAX_HIKE_ROUTE_LENGTH,
  registerHikeSchema,
  type PredefinedHike,
  type RegisterHikeInput,
} from '@mountain-hut/shared';
import { isStaff } from '../api/roles.ts';
import { useCurrentUser } from '../api/useAuth.ts';
import { usePredefinedHikes, useRegisterHike } from '../api/useHikes.ts';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { DateField } from '../components/DateField.tsx';
import { ErrorNotice } from '../components/ErrorNotice.tsx';
import { FormField } from '../components/FormField.tsx';
import { GuestStepper, MIN_GUESTS } from '../components/GuestStepper.tsx';
import { HutHero } from '../components/HutHero.tsx';
import {
  PartyMembersEditor,
  type PartyMemberDraft,
  type PartyMemberErrors,
} from '../components/PartyMembersEditor.tsx';
import { PassagePointsEditor, type PassagePointDraft } from '../components/PassagePointsEditor.tsx';
import { TimeField } from '../components/TimeField.tsx';
import { useToast } from '../components/useToast.ts';
import { dateFull, fromIsoDate, toIsoDate } from '../lib/dates.ts';
import { apiErrorMessage } from '../lib/errors.ts';
import { hikeDuration } from '../lib/hikeDuration.ts';
import { nowMoment } from '../lib/hikeState.ts';
import { memberFullName } from '../lib/partyMembers.ts';
import { normalizeTime } from '../lib/time.ts';
import './BookingPage.css';
import './RegisterHikePage.css';

type Field =
  'destination' | 'route' | 'departureDate' | 'departureTime' | 'returnDate' | 'returnTime';
type FieldErrors = Partial<Record<Field, string>>;

const REQUIRED: Record<Field, string> = {
  destination: 'Enter the destination of the hike.',
  route: 'Describe the route you will take.',
  departureDate: 'Choose the departure date.',
  departureTime: 'Enter the departure time as hh:mm.',
  returnDate: 'Choose the expected return date.',
  returnTime: 'Enter the expected return time as hh:mm.',
};
const TOO_LONG: Partial<Record<Field, string>> = {
  destination: `Use at most ${MAX_HIKE_DESTINATION_LENGTH} characters.`,
  route: `Use at most ${MAX_HIKE_ROUTE_LENGTH} characters.`,
};
const RETURN_BEFORE_DEPARTURE = 'The expected return must be after the planned departure.';
const DEPARTURE_PAST = 'The planned departure must be in the future.';
const POINT_EMPTY = 'Enter the name of the place, or remove this passage point.';
// MH-23: both names of a member are required, the phone is optional.
const MEMBER_FIRST_NAME_EMPTY = 'Enter the first name, or remove this member.';
const MEMBER_LAST_NAME_EMPTY = 'Enter the last name, or remove this member.';
const MEMBER_NAME = `Use letters, at most ${MAX_HIKE_MEMBER_NAME_LENGTH} characters.`;
const MEMBER_PHONE = 'Enter a phone number with 7-15 digits (digits, spaces, dashes).';
const CHECK_PARTY = 'Check the party: there are more members than the party size allows.';
// Next to the button: the red fields may be out of sight, and the button must not look dead.
const FIX_FIELDS = 'Some fields need a fix: see the messages in the form.';

// The fields in the order of the form, to bring the first one with an error into view.
const FIELD_IDS: Record<Field, string> = {
  destination: 'hike-destination',
  route: 'hike-route',
  departureDate: 'hike-departure-date',
  departureTime: 'hike-departure-time',
  returnDate: 'hike-return-date',
  returnTime: 'hike-return-time',
};
const POINT_TOO_LONG = `Use at most ${MAX_HIKE_PASSAGE_POINT_LENGTH} characters.`;

// Both names are always sent, so that a missing one is reported next to its field; the phone
// only when typed.
const toMember = ({ firstName, lastName, phone }: PartyMemberDraft) => ({
  firstName: firstName.trim(),
  lastName: lastName.trim(),
  ...(phone.trim() ? { phone: phone.trim() } : {}),
});

// The message of a name of a member: missing, or present but not valid.
const memberNameError = (value: string, empty: string): string =>
  value.trim() ? MEMBER_NAME : empty;

const people = (n: number): string => (n === 1 ? '1 person' : `${n} people`);

const shownMoment = (date: string, time: string): string | null =>
  date && /^\d{2}:\d{2}$/.test(time) ? `${dateFull(fromIsoDate(date))}, ${time}` : null;

// The API explains these: no hiker profile, unknown predefined hike, overlap, departure come.
const registerError = (e: unknown): string =>
  apiErrorMessage(e, 'The hike could not be registered. Please try again.', [403, 404, 409, 422]);

interface PredefinedChooserProps {
  chosenId: number | null;
  onChoose: (hike: PredefinedHike) => void;
  onClear: () => void;
}

// MH-20 (issue #49): start from one of the hut's popular hikes, then change what you need.
function PredefinedChooser({ chosenId, onChoose, onClear }: PredefinedChooserProps) {
  const predefined = usePredefinedHikes();

  if (predefined.isPending) return <p role="status">Loading the hut&apos;s hikes…</p>;
  if (predefined.isError) return <ErrorNotice message={registerError(predefined.error)} />;
  if (predefined.data.length === 0) return null;

  return (
    <section className="hike-presets" aria-labelledby="hike-presets-title">
      <div className="field__head">
        <h3 id="hike-presets-title" className="field__label">
          Start from a popular hike
        </h3>
        {chosenId !== null && (
          <button
            type="button"
            className="pill pill--outline hike-presets__clear"
            onClick={onClear}
          >
            Start from scratch
          </button>
        )}
      </div>
      <p className="field__hint">Choosing one fills the form below: you can still change it.</p>
      <ul className="hike-presets__list">
        {predefined.data.map((hike) => (
          <li key={hike.id}>
            <button
              type="button"
              className="hike-presets__option"
              aria-pressed={hike.id === chosenId}
              onClick={() => onChoose(hike)}
            >
              <strong>{hike.destination}</strong>
              <span>{hike.route}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RegisterHikeForm({ onReset }: { onReset: () => void }) {
  const registerHike = useRegisterHike();
  const toast = useToast();
  const navigate = useNavigate();
  const [today] = useState(() => toIsoDate(new Date()));
  const [predefinedHikeId, setPredefinedHikeId] = useState<number | null>(null);
  const [destination, setDestination] = useState('');
  const [route, setRoute] = useState('');
  const [points, setPoints] = useState<PassagePointDraft[]>([]);
  const [departureDate, setDepartureDate] = useState('');
  const [departureTime, setDepartureTime] = useState('');
  const [returnDate, setReturnDate] = useState('');
  const [returnTime, setReturnTime] = useState('');
  // MH-23: null while the hiker does not say how many they are.
  const [partySize, setPartySize] = useState<number | null>(null);
  const [members, setMembers] = useState<PartyMemberDraft[]>([]);
  const [memberErrors, setMemberErrors] = useState<PartyMemberErrors>({});
  const [errors, setErrors] = useState<FieldErrors>({});
  const [pointErrors, setPointErrors] = useState<Partial<Record<number, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  // The hike that waits for the answer to "Register this hike?": nothing is sent before it.
  const [confirming, setConfirming] = useState<RegisterHikeInput | null>(null);
  // Stable, so the question does not register its Escape key again on every render.
  const keepEditing = useCallback(() => setConfirming(null), []);
  // The field to focus once the errors are on screen.
  const focusAfterRender = useRef<string | null>(null);
  useEffect(() => {
    if (focusAfterRender.current === null) return;
    const target = document.getElementById(focusAfterRender.current);
    // A group (the party size stepper) passes the focus to its first enabled button.
    const focusable = target?.matches('input, textarea, button')
      ? target
      : (target?.querySelector<HTMLElement>('button:not(:disabled)') ??
        document.getElementById('hike-party-clear'));
    focusable?.focus();
    focusAfterRender.current = null;
  });
  // Only messages on screen count: choosing a popular hike clears some errors to undefined.
  const needsFix =
    Object.values(errors).some(Boolean) ||
    Object.values(pointErrors).some(Boolean) ||
    members.some((m) => memberErrors[m.key]);

  function choose(hike: PredefinedHike) {
    setPredefinedHikeId(hike.id);
    setDestination(hike.destination);
    setRoute(hike.route);
    setPoints(hike.passagePoints.map((value, i) => ({ key: i + 1, value })));
    setErrors((e) => ({ ...e, destination: undefined, route: undefined }));
    setPointErrors({});
  }

  function clearChoice() {
    setPredefinedHikeId(null);
    setDestination('');
    setRoute('');
    setPoints([]);
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrors({});
    setPointErrors({});
    setMemberErrors({});
    setFormError(null);

    const input = {
      destination,
      route,
      passagePoints: points.map((p) => p.value),
      departureDate,
      departureTime: normalizeTime(departureTime),
      returnDate,
      returnTime: normalizeTime(returnTime),
      ...(predefinedHikeId === null ? {} : { predefinedHikeId }),
      ...(partySize === null ? {} : { partySize }),
      ...(members.length === 0 ? {} : { partyMembers: members.map(toMember) }),
    };
    const parsed = registerHikeSchema.safeParse(input);

    const found: FieldErrors = {};
    const foundPoints: Partial<Record<number, string>> = {};
    const foundMembers: PartyMemberErrors = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const [field, index, detail] = issue.path;
        if (field === 'partyMembers' && typeof index === 'number') {
          const member = members[index];
          const row = (foundMembers[member.key] ??= {});
          if (detail === 'phone') row.phone = MEMBER_PHONE;
          else if (detail === 'firstName')
            row.firstName ??= memberNameError(member.firstName, MEMBER_FIRST_NAME_EMPTY);
          else if (detail === 'lastName')
            row.lastName ??= memberNameError(member.lastName, MEMBER_LAST_NAME_EMPTY);
        } else if (field === 'passagePoints' && typeof index === 'number') {
          foundPoints[points[index].key] ??=
            issue.code === 'too_big' ? POINT_TOO_LONG : POINT_EMPTY;
        } else if (issue.code === 'custom' && field === 'returnTime') {
          found.returnTime ??= RETURN_BEFORE_DEPARTURE;
        } else if (field in REQUIRED) {
          const key = field as Field;
          found[key] ??= (issue.code === 'too_big' ? TOO_LONG[key] : undefined) ?? REQUIRED[key];
        }
      }
    }
    // The hut checks it too (in its own time zone); here it saves a round trip.
    if (!found.departureDate && !found.departureTime) {
      if (hikeMoment(departureDate, input.departureTime) <= nowMoment(new Date())) {
        found.departureTime = DEPARTURE_PAST;
      }
    }
    if (Object.keys(found).length > 0 || Object.keys(foundPoints).length > 0 || !parsed.success) {
      setErrors(found);
      setPointErrors(foundPoints);
      setMemberErrors(foundMembers);
      // The focus goes to the first field to fix, which also scrolls it into view.
      const order: string[] = [
        ...(['destination', 'route'] as const).filter((f) => found[f]).map((f) => FIELD_IDS[f]),
        ...points.filter((p) => foundPoints[p.key]).map((p) => `passage-point-${p.key}`),
        ...(['departureDate', 'departureTime', 'returnDate', 'returnTime'] as const)
          .filter((f) => found[f])
          .map((f) => FIELD_IDS[f]),
        ...members
          .filter((m) => foundMembers[m.key])
          .map((m) => {
            const row = foundMembers[m.key] ?? {};
            const detail = (['firstName', 'lastName', 'phone'] as const).find((f) => row[f]);
            return `party-member-${detail ?? 'firstName'}-${m.key}`;
          }),
      ];
      focusAfterRender.current = order[0] ?? null;
      // A rule with no field of its own (the form keeps it from happening): never a silent stop.
      if (order.length === 0) setFormError(CHECK_PARTY);
      return;
    }

    // Registering tells the hut where someone is going: it is confirmed before it is sent, so a
    // stray Enter in a field cannot register a hike on its own.
    setConfirming(parsed.data);
  }

  function registerNow(input: RegisterHikeInput) {
    registerHike.mutate(input, {
      // A short outcome: a toast, with the way to the hike in the personal area.
      onSuccess: (hike) => {
        setConfirming(null);
        toast.show({
          message: `Hike registered: ${hike.destination}, ${dateFull(fromIsoDate(hike.departureDate))} at ${hike.departureTime}.`,
          action: { label: 'View my hikes', onClick: () => void navigate('/hikes') },
        });
        onReset();
      },
      onError: (err) => {
        setConfirming(null);
        setFormError(registerError(err));
      },
    });
  }

  const departure = shownMoment(departureDate, normalizeTime(departureTime));
  const expectedReturn = shownMoment(returnDate, normalizeTime(returnTime));
  const away =
    departure && expectedReturn
      ? hikeDuration(
          hikeMoment(departureDate, normalizeTime(departureTime)),
          hikeMoment(returnDate, normalizeTime(returnTime)),
        )
      : null;
  const filledPoints = points.map((p) => p.value.trim()).filter(Boolean);

  // The members in the recap, one per line with their phone; a row with no name yet is left out.
  const namedMembers = members
    .map((m) => ({ key: m.key, name: memberFullName(m), phone: m.phone.trim() }))
    .filter((m) => m.name);

  return (
    <>
      <form className="layout" onSubmit={onSubmit} noValidate>
        <div className="layout__form">
          <PredefinedChooser chosenId={predefinedHikeId} onChoose={choose} onClear={clearChoice} />

          <section className="hike-section" aria-labelledby="hike-where-title">
            <h3 id="hike-where-title" className="field__label">
              Where you are going
            </h3>
            <FormField
              id="hike-destination"
              label="Destination *"
              placeholder="e.g. Monte Vettore"
              maxLength={MAX_HIKE_DESTINATION_LENGTH}
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              error={errors.destination}
            />
            <div className="field">
              <label htmlFor="hike-route">Route *</label>
              <textarea
                id="hike-route"
                placeholder="e.g. From Forca di Presta via Rifugio Zilioli"
                maxLength={MAX_HIKE_ROUTE_LENGTH}
                value={route}
                aria-invalid={errors.route ? true : undefined}
                aria-describedby="hike-route-hint"
                onChange={(e) => setRoute(e.target.value)}
              />
              <p id="hike-route-hint" className="field__hint">
                How you will get there, in a few words.
              </p>
              {errors.route && (
                <p role="alert" className="field-error">
                  {errors.route}
                </p>
              )}
            </div>
            <PassagePointsEditor value={points} onChange={setPoints} errors={pointErrors} />
          </section>

          <section className="hike-section" aria-labelledby="hike-when-title">
            <h3 id="hike-when-title" className="field__label">
              When
            </h3>
            <div className="hike-section__row">
              <DateField
                id="hike-departure-date"
                label="Departure date *"
                min={today}
                value={departureDate}
                onChange={(iso) => {
                  setDepartureDate(iso);
                  // Most hikes come back on the same day.
                  if (!returnDate || returnDate < iso) setReturnDate(iso);
                }}
                error={errors.departureDate}
              />
              <TimeField
                id="hike-departure-time"
                label="Departure time *"
                value={departureTime}
                onChange={setDepartureTime}
                error={errors.departureTime}
              />
            </div>
            <div className="hike-section__row">
              <DateField
                id="hike-return-date"
                label="Expected return date *"
                min={departureDate || today}
                value={returnDate}
                onChange={setReturnDate}
                error={errors.returnDate}
              />
              <TimeField
                id="hike-return-time"
                label="Expected return time *"
                value={returnTime}
                onChange={setReturnTime}
                error={errors.returnTime}
              />
            </div>
            <p className="field__hint">Times are the hut&apos;s local time.</p>
          </section>

          <section className="hike-section" aria-labelledby="hike-party-title">
            <h3 id="hike-party-title" className="field__label">
              Who is coming
            </h3>
            {partySize === null ? (
              <div className="hike-party__size">
                <p className="field__hint">Optional. Party size: not specified.</p>
                <button
                  type="button"
                  id="hike-party-add"
                  className="pill pill--outline"
                  onClick={() => {
                    // The button gives way to the stepper: the focus follows it.
                    focusAfterRender.current = 'hike-party-size';
                    setPartySize(members.length + 1);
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
                  value={partySize}
                  min={Math.max(MIN_GUESTS, members.length + 1)}
                  max={MAX_HIKE_PARTY_SIZE}
                  onChange={setPartySize}
                />
                {/* Red like every other removal of the form: it is not a control of the counter. */}
                <button
                  type="button"
                  className="pill pill--remove"
                  id="hike-party-clear"
                  aria-label="Clear the party size"
                  onClick={() => {
                    focusAfterRender.current = 'hike-party-add';
                    setPartySize(null);
                  }}
                >
                  Clear
                </button>
              </div>
            )}
            <PartyMembersEditor
              value={members}
              onChange={setMembers}
              errors={memberErrors}
              max={partySize === null ? MAX_HIKE_PARTY_MEMBERS : partySize - 1}
            />
          </section>
        </div>

        <aside className="layout__side">
          <div className="summary hike-summary">
            <p className="summary__title">Your hike</p>
            <dl className="hike-summary__list">
              <div>
                <dt>Destination</dt>
                <dd>{destination.trim() || '—'}</dd>
              </div>
              <div>
                <dt>Route</dt>
                <dd>{route.trim() || '—'}</dd>
              </div>
              {filledPoints.length > 0 && (
                <div>
                  <dt>Passage points</dt>
                  <dd>{filledPoints.join(' → ')}</dd>
                </div>
              )}
              <div>
                <dt>Departure</dt>
                <dd>{departure ?? '—'}</dd>
              </div>
              <div>
                <dt>Expected return</dt>
                <dd>{expectedReturn ?? '—'}</dd>
              </div>
              {partySize !== null && (
                <div>
                  <dt>Party size</dt>
                  <dd>{people(partySize)}</dd>
                </div>
              )}
              {namedMembers.length > 0 && (
                <div>
                  <dt>Party members</dt>
                  <dd>
                    <ul className="hike-summary__members">
                      {namedMembers.map((m) => (
                        <li key={m.key}>
                          <span>{m.name}</span>
                          {m.phone && <span className="hike-summary__phone">{m.phone}</span>}
                        </li>
                      ))}
                    </ul>
                  </dd>
                </div>
              )}
              {away && (
                <div>
                  <dt>Away for</dt>
                  <dd>{away}</dd>
                </div>
              )}
            </dl>
            <hr className="summary__rule" />
            {formError && <ErrorNotice message={formError} className="hike-summary__error" />}
            <button type="submit" className="cta cta--center" disabled={registerHike.isPending}>
              {registerHike.isPending ? 'Registering…' : 'Register the hike'}
            </button>
            {needsFix && (
              <p role="alert" className="field-error hike-summary__fix">
                {FIX_FIELDS}
              </p>
            )}
            <p className="field__hint hike-summary__note">
              The hut uses these details only if you do not return as expected. * Required fields
            </p>
          </div>
        </aside>
      </form>
      {confirming && (
        <ConfirmDialog
          title="Register this hike?"
          text={`${confirming.destination.trim()}, departure ${dateFull(fromIsoDate(confirming.departureDate))} at ${confirming.departureTime}${confirming.partySize ? `, party of ${confirming.partySize}` : ''}.`}
          keepLabel="Keep editing"
          confirmLabel="Register the hike"
          busy={registerHike.isPending}
          busyLabel="Registering…"
          tone="primary"
          onKeep={keepEditing}
          onConfirm={() => registerNow(confirming)}
        />
      )}
    </>
  );
}

// MH-20: a hiker registers a planned hike before departure.
export function RegisterHikePage() {
  const { data: user, isPending } = useCurrentUser();
  // A new key empties the form after each registration.
  const [formKey, setFormKey] = useState(0);

  let content: ReactNode;
  if (isPending) {
    content = <p role="status">Loading…</p>;
  } else if (!user) {
    content = (
      <p className="notice notice--ok">
        <Link to="/login?next=%2Fhikes%2Fnew">Sign in</Link> to register a hike.
      </p>
    );
  } else if (isStaff(user)) {
    content = <p className="notice notice--ok">Staff accounts cannot register a hike.</p>;
  } else {
    content = <RegisterHikeForm key={formKey} onReset={() => setFormKey((k) => k + 1)} />;
  }

  return (
    <div className="page">
      <HutHero
        eyebrow="On the trail · Register a hike"
        title="Tell us where you're heading."
        subtitle="Tell the hut where you are going and when you expect to be back."
      />
      <div className="page__body page__body--hero">
        <h2 className="visually-hidden">Hike details</h2>
        {content}
      </div>
    </div>
  );
}
