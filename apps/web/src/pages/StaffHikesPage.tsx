import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { hikeMoment, type StaffHike } from '@mountain-hut/shared';
import { isStaff, isWarden } from '../api/roles.ts';
import { useCurrentUser } from '../api/useAuth.ts';
import { useStaffHikes } from '../api/useHikes.ts';
import { ErrorNotice } from '../components/ErrorNotice.tsx';
import { HikeCard } from '../components/HikeCard.tsx';
import { HutHero } from '../components/HutHero.tsx';
import { apiErrorMessage } from '../lib/errors.ts';
import { useNow } from '../lib/useNow.ts';
import { staffHikeState, type HikeState } from '../lib/hikeState.ts';
import './MyBookingsPage.css';
import './StaffBookingPage.css';
import './StaffHikesPage.css';

type StaffTab = 'ACTIVE' | 'PLANNED' | 'PAST';

// MH-21: the active hikes are the ones under way and the ones started without a check-in.
// MH-24: also the ones still open after the expected return (late, then overdue), until the
// hiker marks the safe arrival.
const TABS: { id: StaffTab; label: string; empty: string; states: HikeState[] }[] = [
  {
    id: 'ACTIVE',
    label: 'Active',
    empty: 'No active hikes at the moment.',
    states: ['OVERDUE', 'LATE', 'NO_CHECK_IN', 'UNDER_WAY'],
  },
  { id: 'PLANNED', label: 'Planned', empty: 'No hike is planned.', states: ['PLANNED'] },
  // MH-22: the hikes closed by the hikers (completed or cancelled) are past, with their state.
  {
    id: 'PAST',
    label: 'Past',
    empty: 'No past hikes.',
    states: ['PAST', 'COMPLETED', 'CANCELLED'],
  },
];

type Row = { hike: StaffHike; state: HikeState };

// Active: the most urgent first (overdue, late, then without a check-in: the staff may have to
// call), then the soonest expected return, so the latest hiker leads. Planned: the soonest
// departure. Past: the API order, the latest first.
const URGENCY: Partial<Record<HikeState, number>> = { OVERDUE: 0, LATE: 1, NO_CHECK_IN: 2 };
function order(tab: StaffTab, rows: Row[]): Row[] {
  if (tab === 'PAST') return rows;
  if (tab === 'PLANNED') return [...rows].reverse();
  const returnOf = (r: Row) => hikeMoment(r.hike.returnDate, r.hike.returnTime);
  const urgency = (r: Row) => URGENCY[r.state] ?? 3;
  return [...rows].sort(
    (a, b) => urgency(a) - urgency(b) || returnOf(a).localeCompare(returnOf(b)),
  );
}

// The search matches the hiker, the destination, the route and the passage points.
function matches(hike: StaffHike, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (q === '') return true;
  return [hike.hiker.fullName, hike.destination, hike.route, ...hike.passagePoints].some((text) =>
    text.toLowerCase().includes(q),
  );
}

// MH-24: the hike a link asks for, e.g. "See hike" in the alerts: /staff/hikes?hike=42.
const HIKE_PARAM = 'hike';

function StaffHikesList({ canAccessEmergency }: { canAccessEmergency: boolean }) {
  const hikesQuery = useStaffHikes();
  const now = useNow();
  const [tab, setTab] = useState<StaffTab>('ACTIVE');
  const [query, setQuery] = useState('');
  const { key } = useLocation();
  const [params] = useSearchParams();
  const wanted = params.get(HIKE_PARAM);

  // Once per visit, as soon as the hikes are read: the tab of the hike the link asks for opens,
  // with no search, and its card is highlighted. A new click on the same link is a new visit.
  const [handledVisit, setHandledVisit] = useState<string | null>(null);
  const [target, setTarget] = useState<{ hikeId: number; visit: string } | null>(null);
  if (hikesQuery.data && handledVisit !== key) {
    setHandledVisit(key);
    const hike = hikesQuery.data.find((h) => String(h.id) === wanted);
    if (hike) {
      const state = staffHikeState(hike, now);
      setTab(TABS.find((t) => t.states.includes(state))?.id ?? 'ACTIVE');
      setQuery('');
      setTarget({ hikeId: hike.id, visit: key });
    }
  }

  // The card is on the screen now: scroll to it and take the focus there.
  useEffect(() => {
    if (!target) return;
    const card = document.getElementById(`hike-${target.hikeId}`);
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;
    card?.scrollIntoView?.({ behavior: still ? 'auto' : 'smooth', block: 'center' });
    card?.focus({ preventScroll: true });
  }, [target]);

  if (hikesQuery.isPending) return <p role="status">Loading the hikes…</p>;
  if (hikesQuery.isError) {
    return (
      <ErrorNotice
        message={apiErrorMessage(
          hikesQuery.error,
          'The hikes could not be loaded. Please try again.',
          [403],
        )}
      />
    );
  }

  const all = hikesQuery.data
    .filter((hike) => matches(hike, query))
    .map((hike): Row => ({ hike, state: staffHikeState(hike, now) }));
  const inTab = (t: (typeof TABS)[number]) => all.filter((h) => t.states.includes(h.state));
  const current = TABS.find((t) => t.id === tab) ?? TABS[0];
  const shown = order(current.id, inTab(current));

  return (
    <>
      <div className="field staff-hikes__search">
        <label htmlFor="staff-hikes-search">Search</label>
        <input
          id="staff-hikes-search"
          type="search"
          placeholder="Hiker, destination or place"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div role="tablist" aria-label="Hikes" className="my-bookings__tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`staff-hikes-tab-${t.id}`}
            aria-selected={t.id === tab}
            aria-controls="staff-hikes-panel"
            className="my-bookings__tab"
            onClick={() => setTab(t.id)}
          >
            {t.label} <span className="staff-hikes__count">{inTab(t).length}</span>
          </button>
        ))}
      </div>

      <div role="tabpanel" id="staff-hikes-panel" aria-labelledby={`staff-hikes-tab-${tab}`}>
        {shown.length === 0 ? (
          <p className="notice notice--ok">
            {query.trim() === '' ? current.empty : 'No hike matches the search.'}
          </p>
        ) : (
          <div className="my-bookings__list">
            {shown.map(({ hike, state }) => (
              <HikeCard
                key={hike.id}
                hike={hike}
                state={state}
                hiker={hike.hiker}
                canCheckIn
                canAccessEmergency={canAccessEmergency}
                now={now}
                targeted={hike.id === target?.hikeId}
              />
            ))}
          </div>
        )}
      </div>
    </>
  );
}

// MH-20: the hut staff see the hikes registered by the hikers, with whom to call.
// MH-21: the active hikes first, with the check-in of the hikes started without one.
export function StaffHikesPage() {
  const { data: user, isPending } = useCurrentUser();

  let content: ReactNode;
  if (isPending) {
    content = <p role="status">Loading…</p>;
  } else if (!user) {
    content = (
      <p className="notice notice--ok">
        <Link to="/login?next=%2Fstaff%2Fhikes">Sign in</Link> with a staff account to see the
        hikes.
      </p>
    );
  } else if (!isStaff(user)) {
    content = <p className="notice notice--ok">This page is for the hut staff.</p>;
  } else {
    content = <StaffHikesList canAccessEmergency={isWarden(user)} />;
  }

  return (
    <div className="staff-page">
      <HutHero
        eyebrow="Staff area / Hikes"
        title="Hikes"
        subtitle="Monitor active, planned, and past hikes, check in departing hikers, and review contact details."
      />
      <div className="staff-page__body staff-hikes">{content}</div>
    </div>
  );
}
