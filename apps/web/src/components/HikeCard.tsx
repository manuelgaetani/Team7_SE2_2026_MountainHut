import { Link } from 'react-router';
import type { HikeHiker, RegisteredHike } from '@mountain-hut/shared';
import { useCheckInHike } from '../api/useHikes.ts';
import { dateFull, fromIsoDate, monthShort } from '../lib/dates.ts';
import { splitEmergencyContact } from '../lib/emergencyContact.ts';
import { apiErrorMessage } from '../lib/errors.ts';
import {
  HIKE_STATE_LABEL,
  isLate,
  lateBy,
  returnCountdown,
  type HikeState,
} from '../lib/hikeState.ts';
import '../pages/MyBookingsPage.css';
import { ChangePartyAction } from './ChangePartyAction.tsx';
import { CompleteHikeAction } from './CompleteHikeAction.tsx';
import { useToast } from './useToast.ts';
import './HikeCard.css';

interface HikeCardProps {
  hike: RegisteredHike;
  state: HikeState;
  /** The hiker, shown to the staff; the hiker's own list leaves it out. */
  hiker?: HikeHiker;
  /** MH-21: offer the check-in while the hike has started without one. */
  canCheckIn?: boolean;
  /** MH-21: the current time, to say how long is left until the expected return. */
  now?: Date;
  /** MH-22: offer the hiker to close the hike while it is open (safe arrival or cancellation). */
  canComplete?: boolean;
  /** MH-23 R5: offer the hiker to change the party while the hike has not started. */
  canChangeParty?: boolean;
  /** MH-25: allow the warden to open emergency details when the hike is overdue. */
  canAccessEmergency?: boolean;
  /** MH-24: the hike a "See hike" link of the alerts asks for, briefly highlighted (MyBookingsPage.css). */
  targeted?: boolean;
}

// MH-21: the check-in of one hike, with its own request: clicks on different cards do not share
// the pending state, and each gets its toast.
function CheckInButton({ hike }: { hike: RegisteredHike }) {
  const checkIn = useCheckInHike();
  const toast = useToast();
  const onClick = () =>
    checkIn.mutate(hike.id, {
      onSuccess: () => toast.show({ message: `Check-in recorded: ${hike.destination}.` }),
      onError: (e) =>
        toast.show({
          kind: 'error',
          message: apiErrorMessage(
            e,
            'The check-in could not be recorded. Please try again.',
            [403, 404, 409],
          ),
        }),
    });
  return (
    <button
      type="button"
      className="pill pill--solid"
      onClick={onClick}
      disabled={checkIn.isPending}
    >
      {checkIn.isPending ? 'Checking in…' : 'Check in'}
    </button>
  );
}

// The emergency contact with its number on a line of its own, to call it at a glance.
function EmergencyContact({ text }: { text: string }) {
  const { name, phone } = splitEmergencyContact(text);
  if (phone === null) return <>{name}</>;
  return (
    <>
      {name && <span className="hike-card__contact-name">{name}</span>}
      <a href={`tel:${phone.replace(/[^\d+]/g, '')}`}>{phone}</a>
    </>
  );
}

const clockTime = (iso: string): string =>
  new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

const moment = (date: string, time: string): string => `${dateFull(fromIsoDate(date))}, ${time}`;

// MH-21: the states of a hike the hut is watching, the ones that show the time left.
// MH-24: after the expected return they show how late the hiker is instead.
const ACTIVE_STATES: HikeState[] = ['NO_CHECK_IN', 'UNDER_WAY', 'LATE', 'OVERDUE'];

const pad = (n: number): string => String(n).padStart(2, '0');

// MH-22: an instant (ISO timestamp) in local time, written like the departure and the return.
const instant = (iso: string): string => {
  const d = new Date(iso);
  return `${dateFull(d)}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

// MH-20: one registered hike, as a card like the bookings of the personal area.
export function HikeCard({
  hike,
  state,
  hiker,
  canCheckIn = false,
  now,
  canComplete = false,
  canChangeParty = false,
  canAccessEmergency = false,
  targeted = false,
}: HikeCardProps) {
  const day = fromIsoDate(hike.departureDate);
  const titleId = `hike-${hike.id}-title`;
  const partySize = hike.partySize ?? null;
  const members = hike.partyMembers ?? [];
  // The party changes until the departure (a planned hike is neither started nor closed).
  const changesParty = canChangeParty && state === 'PLANNED';
  const completes = canComplete && hike.completedAt === null;
  // For the staff the expected return of an open hike is the time to watch, so it stands out.
  const highlightReturn = hiker !== undefined && hike.completedAt === null;
  const showCheckIn = state === 'NO_CHECK_IN' && canCheckIn;
  // MH-25: the emergency details are for the warden, once the staff state of the hike is overdue.
  const showEmergency = canAccessEmergency && state === 'OVERDUE';

  return (
    <article
      id={`hike-${hike.id}`}
      className={[
        'booking-card',
        state === 'OVERDUE' && 'hike-card--overdue',
        targeted && 'booking-card--targeted',
      ]
        .filter(Boolean)
        .join(' ')}
      aria-labelledby={titleId}
      // The link of an alert moves the focus here, so the keyboard goes on from this hike.
      tabIndex={targeted ? -1 : undefined}
    >
      <div className="booking-card__main">
        <p className="booking-card__date" aria-hidden="true">
          <span className="booking-card__month">{monthShort(day)}</span>
          <span className="booking-card__day">{String(day.getDate()).padStart(2, '0')}</span>
        </p>
        <div className="booking-card__info">
          <div className="booking-card__heading">
            <h3 id={titleId} className="booking-card__title">
              {hike.destination}
            </h3>
            <span className={`badge hike-badge--${state.toLowerCase()}`}>
              {HIKE_STATE_LABEL[state]}
            </span>
            {now && ACTIVE_STATES.includes(state) && (
              <span
                className={isLate(state) ? 'hike-card__due hike-card__due--late' : 'hike-card__due'}
              >
                {isLate(state) ? lateBy(hike, now) : returnCountdown(hike, now)}
              </span>
            )}
          </div>
          <p className="booking-card__meta">{hike.route}</p>
          {hike.passagePoints.length > 0 && (
            <p className="hike-card__points">Via {hike.passagePoints.join(' → ')}</p>
          )}
        </div>
      </div>
      <dl
        className={
          highlightReturn ? 'hike-card__times hike-card__times--watch' : 'hike-card__times'
        }
      >
        <div>
          <dt>Departure</dt>
          <dd>{moment(hike.departureDate, hike.departureTime)}</dd>
        </div>
        <div>
          <dt>Expected return</dt>
          <dd>
            {highlightReturn ? (
              <span className="hike-card__return">
                {dateFull(fromIsoDate(hike.returnDate))}, <strong>{hike.returnTime}</strong>
              </span>
            ) : (
              moment(hike.returnDate, hike.returnTime)
            )}
          </dd>
        </div>
        {hike.checkedInAt && (
          <div>
            <dt>Checked in</dt>
            <dd>{clockTime(hike.checkedInAt)}</dd>
          </div>
        )}
        {hike.completedAt && (
          <div>
            <dt>{hike.cancelled ? 'Cancelled' : 'Completed'}</dt>
            <dd>{instant(hike.completedAt)}</dd>
          </div>
        )}
        {/* MH-23: the size counts the hiker, so it is a fact of the hike, not a title of the list. */}
        {partySize !== null && (
          <div>
            <dt>Party size</dt>
            <dd>{partySize === 1 ? '1 person' : `${partySize} people`}</dd>
          </div>
        )}
      </dl>
      {members.length > 0 && (
        <div className="hike-card__party" role="group" aria-labelledby={`${titleId}-party`}>
          <p id={`${titleId}-party`} className="hike-card__party-title">
            Party members
          </p>
          <ul>
            {members.map((member, i) => (
              // The members never change on a card and have no id of their own.
              <li key={i}>
                <span>
                  {member.firstName} {member.lastName}
                </span>
                {member.phone && <a href={`tel:${member.phone}`}>{member.phone}</a>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {(showCheckIn || showEmergency) && (
        <div className="hike-card__actions">
          {showCheckIn && <CheckInButton hike={hike} />}
          {showEmergency && (
            <Link to={`/staff/hikes/${hike.id}/emergency`} className="pill pill--remove">
              Emergency details
            </Link>
          )}
        </div>
      )}
      {(changesParty || completes) && (
        <div className="booking-card__actions hike-card__actions">
          {changesParty && <ChangePartyAction hike={hike} titleId={titleId} />}
          {completes && <CompleteHikeAction hike={hike} state={state} titleId={titleId} />}
        </div>
      )}
      {hiker && (
        <dl className="hike-card__hiker" role="group" aria-label="Hiker">
          <div>
            <dt>Hiker</dt>
            <dd>{hiker.fullName}</dd>
          </div>
          <div>
            <dt>Phone</dt>
            <dd>{hiker.phone ? <a href={`tel:${hiker.phone}`}>{hiker.phone}</a> : '—'}</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>{hiker.email ? <a href={`mailto:${hiker.email}`}>{hiker.email}</a> : '—'}</dd>
          </div>
          <div>
            <dt>Emergency contact</dt>
            <dd>
              {hiker.emergencyContact ? <EmergencyContact text={hiker.emergencyContact} /> : '—'}
            </dd>
          </div>
        </dl>
      )}
    </article>
  );
}
