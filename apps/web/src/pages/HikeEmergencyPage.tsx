import type { ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { isWarden } from '../api/roles.ts';
import { useCurrentUser } from '../api/useAuth.ts';
import { useStaffHikes } from '../api/useHikes.ts';
import { ErrorNotice } from '../components/ErrorNotice.tsx';
import { useToast } from '../components/useToast.ts';
import { dateFull, fromIsoDate } from '../lib/dates.ts';
import { apiErrorMessage } from '../lib/errors.ts';
import {
  formatRescueSummary,
  isHikeOverdue,
  memberDisplayName,
  overdueDuration,
  parseHikeId,
  type StaffHikeWithParty,
} from '../lib/hikeEmergency.ts';
import { useNow } from '../lib/useNow.ts';
import './MyBookingsPage.css';
import './StaffBookingPage.css';
import './HikeEmergencyPage.css';

const formatMoment = (date: string, time: string): string =>
  `${dateFull(fromIsoDate(date))}, ${time}`;

const formatCheckInTime = (iso: string): string => {
  const d = new Date(iso);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${dateFull(d)}, ${hh}:${mm}`;
};

function PartySection({ hike }: { hike: StaffHikeWithParty }) {
  const members = hike.partyMembers ?? [];
  const partySize = hike.partySize ?? null;
  const unnamedCount = partySize !== null ? Math.max(0, partySize - 1 - members.length) : 0;

  let summaryText: string;
  if (partySize !== null) {
    const sizeLabel = partySize === 1 ? '1 person' : `${partySize} people`;
    summaryText =
      unnamedCount > 0
        ? `Declared party size: ${sizeLabel} (${unnamedCount} additional unnamed ${unnamedCount === 1 ? 'member' : 'members'})`
        : `Declared party size: ${sizeLabel}`;
  } else if (members.length > 0) {
    summaryText = `Registered party members: ${members.length + 1} people listed`;
  } else {
    summaryText = 'Party size not specified; only the registering hiker is on record.';
  }

  return (
    <section className="card emergency-card emergency-card--full" aria-labelledby="emergency-party">
      <h2 id="emergency-party" className="card__title">
        Party members
      </h2>
      <p className="card__hint">{summaryText}</p>
      <ul className="emergency-members">
        <li className="emergency-member emergency-member--leader">
          <div className="emergency-member__head">
            <strong className="emergency-member__name">{hike.hiker.fullName}</strong>
            <span className="badge emergency-member__role">Registered hike</span>
          </div>
          <dl className="emergency-member__contacts">
            <div>
              <dt>Phone</dt>
              <dd>
                {hike.hiker.phone ? (
                  <a href={`tel:${hike.hiker.phone}`}>{hike.hiker.phone}</a>
                ) : (
                  'Not provided'
                )}
              </dd>
            </div>
            <div>
              <dt>Email</dt>
              <dd>
                {hike.hiker.email ? (
                  <a href={`mailto:${hike.hiker.email}`}>{hike.hiker.email}</a>
                ) : (
                  'Not provided'
                )}
              </dd>
            </div>
            <div>
              <dt>Emergency contact</dt>
              <dd>{hike.hiker.emergencyContact ?? 'Not provided'}</dd>
            </div>
          </dl>
        </li>
        {members.map((member, index) => (
          <li key={index} className="emergency-member">
            <div className="emergency-member__head">
              <strong className="emergency-member__name">{memberDisplayName(member)}</strong>
              <span className="badge emergency-member__role">Party member</span>
            </div>
            <dl className="emergency-member__contacts">
              <div>
                <dt>Phone</dt>
                <dd>
                  {member.phone ? (
                    <a href={`tel:${member.phone}`}>{member.phone}</a>
                  ) : (
                    'Phone not provided'
                  )}
                </dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
      {members.length === 0 && (
        <p className="emergency-members__empty">No additional party members were registered.</p>
      )}
    </section>
  );
}

function EmergencyDossier({ hike, now }: { hike: StaffHikeWithParty; now: Date }) {
  const toast = useToast();

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(formatRescueSummary(hike, now));
      toast.show({ message: 'Rescue summary copied to clipboard.' });
    } catch {
      toast.show({ kind: 'error', message: 'Could not copy the summary.' });
    }
  }

  return (
    <div className="emergency">
      <div className="emergency__actions">
        <Link to="/staff/hikes" className="pill pill--outline">
          Back to hikes
        </Link>
        <div className="emergency__actions-right">
          <button type="button" className="pill pill--outline" onClick={handleCopy}>
            Copy rescue summary
          </button>
          <button type="button" className="pill pill--outline" onClick={() => window.print()}>
            Print summary
          </button>
        </div>
      </div>

      <section className="emergency-banner" aria-label="Overdue status">
        <div className="emergency-banner__top">
          <span className="badge emergency-badge">Overdue</span>
          <span className="emergency-banner__duration">{overdueDuration(hike, now)}</span>
        </div>
        <h2 className="emergency-banner__title">{hike.destination}</h2>
        <p className="emergency-banner__meta">
          <span className="emergency-banner__meta-label">Expected return</span>
          <strong className="emergency-banner__meta-value">
            {formatMoment(hike.returnDate, hike.returnTime)}
          </strong>
        </p>
      </section>

      <div className="emergency__grid">
        <section
          className="card emergency-card emergency-card--urgent"
          aria-labelledby="emergency-contact-heading"
        >
          <h2 id="emergency-contact-heading" className="card__title">
            Emergency contact
          </h2>
          <div className="emergency-contact__box">
            <p className="emergency-contact__label">
              Primary emergency contact (registering hiker)
            </p>
            <p className="emergency-contact__value">
              {hike.hiker.emergencyContact ?? 'Not provided'}
            </p>
          </div>
          <dl className="emergency-dl">
            <div>
              <dt>Registering hiker</dt>
              <dd>{hike.hiker.fullName}</dd>
            </div>
            <div>
              <dt>Phone</dt>
              <dd>
                {hike.hiker.phone ? (
                  <a href={`tel:${hike.hiker.phone}`}>{hike.hiker.phone}</a>
                ) : (
                  'Not provided'
                )}
              </dd>
            </div>
            <div>
              <dt>Email</dt>
              <dd>
                {hike.hiker.email ? (
                  <a href={`mailto:${hike.hiker.email}`}>{hike.hiker.email}</a>
                ) : (
                  'Not provided'
                )}
              </dd>
            </div>
          </dl>
        </section>

        <section className="card emergency-card" aria-labelledby="emergency-route-heading">
          <h2 id="emergency-route-heading" className="card__title">
            Route and schedule
          </h2>
          <dl className="emergency-dl emergency-dl--route">
            <div>
              <dt>Destination</dt>
              <dd>{hike.destination}</dd>
            </div>
            <div>
              <dt>Planned route</dt>
              <dd>{hike.route}</dd>
            </div>
            <div>
              <dt>Passage points</dt>
              <dd>
                {hike.passagePoints.length > 0 ? (
                  <ol className="emergency-points">
                    {hike.passagePoints.map((point, index) => (
                      <li key={`${point}-${index}`}>{point}</li>
                    ))}
                  </ol>
                ) : (
                  'None specified'
                )}
              </dd>
            </div>
            <div>
              <dt>Departure</dt>
              <dd>{formatMoment(hike.departureDate, hike.departureTime)}</dd>
            </div>
            <div>
              <dt>Expected return</dt>
              <dd className="emergency-dl__return">
                {formatMoment(hike.returnDate, hike.returnTime)}
              </dd>
            </div>
            <div>
              <dt>Check-in</dt>
              <dd className={hike.checkedInAt ? undefined : 'emergency-dl__warning'}>
                {hike.checkedInAt
                  ? formatCheckInTime(hike.checkedInAt)
                  : 'No departure check-in recorded'}
              </dd>
            </div>
          </dl>
        </section>

        <PartySection hike={hike} />
      </div>
    </div>
  );
}

function HikeEmergencyView({ id }: { id: number }) {
  const hikesQuery = useStaffHikes();
  const now = useNow();

  if (hikesQuery.isPending) {
    return <p role="status">Loading emergency details…</p>;
  }

  if (hikesQuery.isError) {
    return (
      <div className="emergency__fallback">
        <ErrorNotice
          message={apiErrorMessage(
            hikesQuery.error,
            'Emergency details could not be loaded. Please try again.',
            [403, 404],
          )}
        />
        <Link to="/staff/hikes" className="pill pill--outline">
          Back to hikes
        </Link>
      </div>
    );
  }

  const hike = hikesQuery.data.find((h) => h.id === id) as StaffHikeWithParty | undefined;
  if (!hike) {
    return (
      <div className="emergency__fallback">
        <ErrorNotice message="Hike not found." />
        <Link to="/staff/hikes" className="pill pill--outline">
          Back to hikes
        </Link>
      </div>
    );
  }

  if (!isHikeOverdue(hike, now)) {
    const statusText =
      hike.completedAt !== null
        ? hike.cancelled
          ? 'This hike was cancelled before departure. Emergency details are only shown for overdue hikes.'
          : 'This hike has already been marked as safely completed. Emergency details are only shown for overdue hikes.'
        : 'This hike is not overdue yet. Emergency details become available once a party is at least 2 hours past its expected return.';

    return (
      <div className="emergency__fallback">
        <p className="notice notice--ok">{statusText}</p>
        <Link to="/staff/hikes" className="pill pill--outline">
          Back to hikes
        </Link>
      </div>
    );
  }

  return <EmergencyDossier hike={hike} now={now} />;
}

// MH-25: dedicated emergency dossier for the hut warden when a party is overdue.
export function HikeEmergencyPage() {
  const { id: rawId } = useParams();
  const id = parseHikeId(rawId);
  const { pathname } = useLocation();
  const { data: user, isPending } = useCurrentUser();

  let content: ReactNode;
  if (isPending) {
    content = <p role="status">Loading…</p>;
  } else if (!user) {
    content = (
      <p className="notice notice--ok">
        <Link to={`/login?next=${encodeURIComponent(pathname)}`}>Sign in</Link> with a warden
        account to access emergency details.
      </p>
    );
  } else if (!isWarden(user)) {
    content = <p className="notice notice--ok">This page is for the hut warden.</p>;
  } else if (id === null) {
    content = (
      <div className="emergency__fallback">
        <ErrorNotice message="Hike not found." />
        <Link to="/staff/hikes" className="pill pill--outline">
          Back to hikes
        </Link>
      </div>
    );
  } else {
    content = <HikeEmergencyView id={id} />;
  }

  return (
    <div className="staff-page">
      <header className="staff-hero">
        <div className="staff-hero__inner">
          <p className="staff-hero__breadcrumb">Staff area / Hikes / Emergency details</p>
          <h1 className="staff-hero__title">Emergency details</h1>
          <p className="staff-hero__subtitle">
            Route, party, and emergency contacts for rescue services.
          </p>
        </div>
      </header>
      <div className="staff-page__body staff-emergency">{content}</div>
    </div>
  );
}
