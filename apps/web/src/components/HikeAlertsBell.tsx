import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import {
  HIKE_OVERDUE_FIRST_HOUR,
  HIKE_OVERDUE_LAST_HOUR,
  type StaffHikeAlert,
} from '@mountain-hut/shared';
import { ApiError } from '../api/client.ts';
import { isStaff } from '../api/roles.ts';
import { useCurrentUser } from '../api/useAuth.ts';
import { useDismissHikeAlerts, useHikeAlerts } from '../api/useHikeAlerts.ts';
import { dateShort, fromIsoDate } from '../lib/dates.ts';
import { apiErrorMessage } from '../lib/errors.ts';
import { useToast } from './useToast.ts';
import './HikeAlertsBell.css';

const STAFF_HIKES_PATH = '/staff/hikes';

// How long the toast of a hiker back stays; the toast of an overdue hiker stays until dismissed,
// and the alerts themselves stay in the bell until closed.
export const HIKE_ALERT_TOAST_MS = 30 * 1000;

const pad = (n: number): string => String(n).padStart(2, '0');
const clockTime = (iso: string): string => {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

// One card per hike: the API keeps one alert per hour of the same hike, the latest first, so the
// card shows the latest and closes them all.
type Card = { alert: StaffHikeAlert; ids: number[] };

const hoursOf = (alert: StaffHikeAlert): number => alert.hoursOverdue ?? HIKE_OVERDUE_FIRST_HOUR;

// The most urgent first: the overdue hikers, the latest of them first, then the hikers back.
function byHike(alerts: StaffHikeAlert[]): Card[] {
  const cards = new Map<number, Card>();
  for (const alert of alerts) {
    const card = cards.get(alert.hike.id);
    if (card) card.ids.push(alert.id);
    else cards.set(alert.hike.id, { alert, ids: [alert.id] });
  }
  const urgency = ({ alert }: Card) => (alert.kind === 'OVERDUE' ? hoursOf(alert) : 0);
  return [...cards.values()].sort((a, b) => urgency(b) - urgency(a));
}

// The same words as the emails the staff get (MH-24).
const titleOf = (alert: StaffHikeAlert): string =>
  alert.kind === 'OVERDUE'
    ? `${alert.hiker.fullName} is ${hoursOf(alert)} hours late`
    : `${alert.hiker.fullName} has completed the hike`;

const toastOf = (alert: StaffHikeAlert): string =>
  `${alert.kind === 'OVERDUE' ? 'Overdue hiker' : 'Hiker back'}: ${titleOf(alert)}.`;

// The hikers back this staff member has already been told about in this browser tab, so a new
// page or a reload does not show their toast again.
const seenKey = (userId: number) => `mountain-hut:hike-alerts-seen:${userId}`;
function readSeen(userId: number): Set<number> {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(seenKey(userId)) ?? '[]');
    return new Set(Array.isArray(stored) ? stored.filter((id) => typeof id === 'number') : []);
  } catch {
    return new Set();
  }
}

// The message of a toast about one or more hikes.
const toastAbout = (cards: Card[], several: string): string =>
  cards.length === 1 ? toastOf(cards[0].alert) : several;

// MH-24: the toasts of the alerts, each with a Show button that opens the bell.
// - The summary: one red toast, at the bottom, while hikers are overdue: `4 hiker alerts need
//   attention.` (with one hiker, their alert). It stays until the alerts are gone (closed in the
//   bell, or the hikers are back); its × hides it until the next new overdue hiker or the next load
//   of the app (sign in, reload).
// - The latest: a new overdue hiker, while the summary also counts others, gets a red toast above
//   it, until dismissed; the next new one replaces it.
// - A hiker back: a green toast for 30 seconds, once per browser tab.
// Show, from any of them, leaves only the summary.
function useAlertToasts(
  alerts: StaffHikeAlert[] | undefined,
  userId: number | undefined,
  openPanel: () => void,
) {
  const toast = useToast();
  const summary = useRef<{ id: number; message: string } | null>(null);
  // Hidden with its ×, until a new overdue hiker.
  const summaryHidden = useRef(false);
  const latest = useRef<{ id: number; alertIds: number[] } | null>(null);
  const backs = useRef(new Set<number>());
  // The overdue alerts announced since the bell appeared (this load of the app).
  const announced = useRef(new Set<number>());
  const loaded = useRef(false);

  // The ref is cleared before the toast goes, so its onExpire knows it was not the × button.
  const dropSummary = useCallback(() => {
    const shown = summary.current;
    summary.current = null;
    if (shown) toast.dismiss(shown.id);
  }, [toast]);
  const dropLatest = useCallback(() => {
    const shown = latest.current;
    latest.current = null;
    if (shown) toast.dismiss(shown.id);
  }, [toast]);
  const dropBacks = useCallback(() => {
    const ids = [...backs.current];
    backs.current.clear();
    for (const id of ids) toast.dismiss(id);
  }, [toast]);

  const show = useCallback(() => {
    dropLatest();
    dropBacks();
    openPanel();
  }, [dropLatest, dropBacks, openPanel]);

  // The bell leaves the page (sign out): its toasts go with it. Deferred, and cancelled when the
  // bell comes straight back (React's development double mount), so that does not drop them.
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    clearTimeout(leaving.current);
    return () => {
      leaving.current = setTimeout(() => {
        dropSummary();
        dropLatest();
        dropBacks();
      }, 0);
    };
  }, [dropSummary, dropLatest, dropBacks]);

  useEffect(() => {
    // Signed out (or no more a staff member): no toast of an alert stays behind.
    if (!alerts || userId === undefined) {
      dropSummary();
      dropLatest();
      dropBacks();
      return;
    }

    const open = new Set(alerts.map((alert) => alert.id));
    if (latest.current && !latest.current.alertIds.some((id) => open.has(id))) dropLatest();

    const firstLoad = !loaded.current;
    loaded.current = true;
    const seen = readSeen(userId);
    const freshOverdue = alerts.filter(
      (alert) => alert.kind === 'OVERDUE' && !announced.current.has(alert.id),
    );
    const freshBack = alerts.filter((alert) => alert.kind === 'RETURNED' && !seen.has(alert.id));
    for (const alert of freshOverdue) announced.current.add(alert.id);
    if (freshBack.length > 0) {
      // Only the hikers back still open need remembering: a closed alert never comes back.
      const back = alerts.filter((alert) => alert.kind === 'RETURNED').map((alert) => alert.id);
      sessionStorage.setItem(seenKey(userId), JSON.stringify(back));
    }

    const overdue = byHike(alerts.filter((alert) => alert.kind === 'OVERDUE'));
    const freshHikes = new Set(freshOverdue.map((alert) => alert.hike.id));
    let added = false;

    // The latest, when the summary also counts other hikers (on a load, the summary says it all).
    if (!firstLoad && freshHikes.size > 0 && overdue.length > freshHikes.size) {
      const cards = overdue.filter(({ alert }) => freshHikes.has(alert.hike.id));
      dropLatest();
      const id = toast.show({
        kind: 'error',
        message: toastAbout(cards, `${cards.length} new hiker alerts.`),
        action: { label: 'Show', onClick: show },
        durationMs: null,
        onExpire: () => {
          if (latest.current?.id === id) latest.current = null;
        },
      });
      latest.current = { id, alertIds: freshOverdue.map((alert) => alert.id) };
      added = true;
    }

    if (freshBack.length > 0) {
      const cards = byHike(freshBack);
      const id = toast.show({
        kind: 'ok',
        message: toastAbout(cards, `${cards.length} hikers are back.`),
        action: { label: 'Show', onClick: show },
        durationMs: HIKE_ALERT_TOAST_MS,
        onExpire: () => backs.current.delete(id),
      });
      backs.current.add(id);
      added = true;
    }

    if (freshHikes.size > 0) summaryHidden.current = false;
    const message = toastAbout(overdue, `${overdue.length} hiker alerts need attention.`);
    if (overdue.length === 0 || summaryHidden.current) dropSummary();
    else if (added || summary.current?.message !== message) {
      // Shown again, so that it stays at the bottom, under the newer toasts.
      dropSummary();
      const id = toast.show({
        kind: 'error',
        message,
        action: { label: 'Show', onClick: show, keep: true },
        durationMs: null,
        onExpire: () => {
          if (summary.current?.id !== id) return;
          summary.current = null;
          summaryHidden.current = true;
        },
      });
      summary.current = { id, message };
    }
  }, [alerts, userId, toast, show, dropSummary, dropLatest, dropBacks]);
}

// MH-24: how far the alert has gone, from the first hour (2) to the last (6): the ring fills up
// with each new alert of the same hike.
function OverdueDial({ hours }: { hours: number }) {
  const radius = 19;
  const length = 2 * Math.PI * radius;
  const filled = Math.min(1, hours / HIKE_OVERDUE_LAST_HOUR);
  return (
    <span className="hike-alert__dial" aria-hidden="true">
      <svg viewBox="0 0 48 48">
        <circle className="hike-alert__dial-track" cx="24" cy="24" r={radius} />
        <circle
          className="hike-alert__dial-fill"
          cx="24"
          cy="24"
          r={radius}
          strokeDasharray={`${filled * length} ${length}`}
        />
      </svg>
      <span className="hike-alert__dial-text">{hours}h</span>
    </span>
  );
}

interface AlertCardProps {
  card: Card;
  showLink: boolean;
  onClose: (ids: number[]) => void;
}

function AlertCard({ card, showLink, onClose }: AlertCardProps) {
  const { alert, ids } = card;
  const overdue = alert.kind === 'OVERDUE';
  const titleId = `hike-alert-${alert.hike.id}-title`;
  const { hike, hiker } = alert;

  return (
    <article
      className={`hike-alert hike-alert--${overdue ? 'overdue' : 'returned'}`}
      aria-labelledby={titleId}
    >
      <div className="hike-alert__head">
        {overdue ? (
          <OverdueDial hours={hoursOf(alert)} />
        ) : (
          <span className="hike-alert__check" aria-hidden="true">
            ✓
          </span>
        )}
        <div className="hike-alert__text">
          <p className="hike-alert__eyebrow">{overdue ? 'Overdue hiker' : 'Hiker back'}</p>
          <h3 className="hike-alert__title" id={titleId}>
            {titleOf(alert)}
          </h3>
          <p className="hike-alert__meta">
            {hike.destination} ·{' '}
            {overdue || hike.completedAt === null
              ? `expected back ${dateShort(fromIsoDate(hike.returnDate))}, ${hike.returnTime}`
              : `completed at ${clockTime(hike.completedAt)}`}
          </p>
          {overdue && !hiker.phone && <p className="hike-alert__meta">No phone number</p>}
        </div>
      </div>
      <div className="hike-alert__actions">
        {overdue && hiker.phone && (
          <a className="hike-alert__call" href={`tel:${hiker.phone}`}>
            Call {hiker.phone}
          </a>
        )}
        {showLink && (
          <Link className="hike-alert__action" to={STAFF_HIKES_PATH}>
            See hikes
          </Link>
        )}
        <button
          type="button"
          className="hike-alert__action"
          aria-describedby={titleId}
          onClick={() => onClose(ids)}
        >
          Close
        </button>
      </div>
    </article>
  );
}

function BellIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// MH-24: the alerts about overdue hikers, for the staff, beside the account menu. A new alert is
// announced by a toast; the bell keeps a red dot while this staff member has alerts they have not
// closed, and opens the list of them. Closing one does not close it for the other staff.
export function HikeAlertsBell() {
  const { data: user } = useCurrentUser();
  // A staff member who must replace the generated password sees only that page (MH-07).
  const enabled = isStaff(user) && user?.mustChangePassword !== true;
  const alertsQuery = useHikeAlerts(enabled);
  const dismiss = useDismissHikeAlerts();
  const toast = useToast();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const show = useCallback(() => setOpen(true), []);
  useAlertToasts(enabled ? alertsQuery.data : undefined, user?.id, show);

  // A new page closes the panel.
  const [shownFor, setShownFor] = useState(pathname);
  if (shownFor !== pathname) {
    setShownFor(pathname);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!enabled) return null;

  const close = (ids: number[]) =>
    dismiss.mutate(ids, {
      onError: (e) => {
        // Already gone for this staff member: the list read again drops it.
        if (e instanceof ApiError && e.status === 404) return;
        toast.show({
          kind: 'error',
          message: apiErrorMessage(e, 'The alert could not be closed. Please try again.'),
        });
      },
    });

  const cards = byHike(alertsQuery.data ?? []);
  const urgent = cards.some(({ alert }) => alert.kind === 'OVERDUE');

  return (
    <div className="alerts-menu" ref={rootRef}>
      <button
        type="button"
        className="alerts-menu__toggle"
        aria-label={cards.length > 0 ? `Hiker alerts, ${cards.length} open` : 'Hiker alerts'}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
      >
        <BellIcon />
        {cards.length > 0 && (
          <span
            className={urgent ? 'alerts-menu__dot alerts-menu__dot--urgent' : 'alerts-menu__dot'}
            aria-hidden="true"
          />
        )}
      </button>
      {open && (
        <section id={panelId} className="alerts-menu__panel" aria-label="Hiker alerts">
          <header className="alerts-menu__head">
            <h2 className="alerts-menu__heading">Hiker alerts</h2>
            {cards.length > 0 && <span className="alerts-menu__count">{cards.length} open</span>}
          </header>
          {cards.length === 0 ? (
            <p className="alerts-menu__empty">No alerts. Every hiker is accounted for.</p>
          ) : (
            <div className="alerts-menu__list">
              {cards.map((card) => (
                <AlertCard
                  key={card.alert.hike.id}
                  card={card}
                  showLink={pathname !== STAFF_HIKES_PATH}
                  onClose={close}
                />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
