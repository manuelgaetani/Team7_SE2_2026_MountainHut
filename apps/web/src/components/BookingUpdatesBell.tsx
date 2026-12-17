import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import type { AuthUser, BookingUpdate } from '@mountain-hut/shared';
import { ApiError } from '../api/client.ts';
import { MY_BOOKINGS_KEY } from '../api/useBookings.ts';
import { useBookingUpdates, useDismissBookingUpdate } from '../api/useBookingUpdates.ts';
import { changedDetails, updatesMessage } from '../lib/bookingUpdates.ts';
import { dateLong, fromIsoDate, momentLabel } from '../lib/dates.ts';
import { apiErrorMessage } from '../lib/errors.ts';
import { AlertsMenu } from './AlertsMenu.tsx';
import { ErrorNotice } from './ErrorNotice.tsx';
import { RequirementLine } from './RequirementLine.tsx';
import { useToast } from './useToast.ts';
import './BookingUpdatesBell.css';

const MY_BOOKINGS_PATH = '/bookings';

// How long the toast of a change stays; the update itself stays in the bell until closed.
export const BOOKING_UPDATE_TOAST_MS = 30 * 1000;

// The hiker made the change and has just seen its outcome: no dot and no toast for their own.
const isFromHut = (update: BookingUpdate): boolean => update.changedBy === 'STAFF';

// The updates this hiker has already been told about in this browser tab, so a new page or a
// reload does not show their toast again.
const seenKey = (userId: number) => `mountain-hut:booking-updates-seen:${userId}`;
function readSeen(userId: number): Set<number> {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(seenKey(userId)) ?? '[]');
    return new Set(Array.isArray(stored) ? stored.filter((id) => typeof id === 'number') : []);
  } catch {
    return new Set();
  }
}

// MH-14: one green toast about the changes the hut has just made, with a Show button that opens
// the bell. It goes when its updates are closed or the hiker signs out.
function useUpdateToast(
  updates: BookingUpdate[] | undefined,
  userId: number,
  openPanel: () => void,
) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const shown = useRef<{ id: number; updateIds: number[] } | null>(null);

  const drop = useCallback(() => {
    const current = shown.current;
    shown.current = null;
    if (current) toast.dismiss(current.id);
  }, [toast]);

  // The bell leaves the page (sign out): its toast goes with it. Deferred, and cancelled when the
  // bell comes straight back (React's development double mount), so that does not drop it.
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    clearTimeout(leaving.current);
    return () => {
      leaving.current = setTimeout(drop, 0);
    };
  }, [drop]);

  useEffect(() => {
    if (!updates) {
      drop();
      return;
    }
    const open = new Set(updates.map((update) => update.id));
    if (shown.current && !shown.current.updateIds.some((id) => open.has(id))) drop();

    const fromHut = updates.filter(isFromHut);
    const seen = readSeen(userId);
    const fresh = fromHut.filter((update) => !seen.has(update.id));
    if (fresh.length === 0) return;
    // Only the updates still open need remembering: a closed one never comes back.
    sessionStorage.setItem(seenKey(userId), JSON.stringify(fromHut.map((update) => update.id)));

    // My bookings, if it is open, shows the new details too.
    void queryClient.invalidateQueries({ queryKey: MY_BOOKINGS_KEY });

    drop();
    const id = toast.show({
      message: updatesMessage(fresh),
      action: {
        label: 'Show',
        onClick: () => {
          shown.current = null;
          openPanel();
        },
      },
      durationMs: BOOKING_UPDATE_TOAST_MS,
      onExpire: () => {
        if (shown.current?.id === id) shown.current = null;
      },
    });
    shown.current = { id, updateIds: fresh.map((update) => update.id) };
  }, [updates, userId, toast, queryClient, openPanel, drop]);
}

interface UpdateCardProps {
  update: BookingUpdate;
  showLink: boolean;
  onClose: (id: number) => void;
}

function UpdateCard({ update, showLink, onClose }: UpdateCardProps) {
  const { booking, changes } = update;
  const titleId = `booking-update-${update.id}-title`;
  const fromHut = isFromHut(update);

  return (
    <article
      className={`alerts-menu__card booking-update--${fromHut ? 'staff' : 'hiker'}`}
      aria-labelledby={titleId}
    >
      <div className="booking-update__top">
        <p className="alerts-menu__eyebrow">{fromHut ? 'Changed by the hut' : 'Changed by you'}</p>
        <time className="booking-update__when" dateTime={update.createdAt}>
          {momentLabel(update.createdAt)}
        </time>
      </div>
      <h3 className="alerts-menu__title" id={titleId}>
        {dateLong(fromIsoDate(booking.date))}, {booking.startTime}
      </h3>
      <dl className="booking-update__details">
        {changedDetails(update).map(({ label, before, after }) => (
          <div key={label} className="booking-update__detail">
            <dt>{label}</dt>
            <dd>
              <span className="booking-update__before">
                <span className="visually-hidden">from </span>
                {before}
              </span>
              <span aria-hidden="true"> → </span>
              <span className="booking-update__after">
                <span className="visually-hidden"> to </span>
                {after}
              </span>
            </dd>
          </div>
        ))}
        {changes.requirements && (
          <div className="booking-update__detail">
            <dt>Dietary requirements</dt>
            <dd>
              {changes.requirements.after.length === 0 ? (
                'All removed'
              ) : (
                <ul className="booking-update__needs">
                  {changes.requirements.after.map((requirement, i) => (
                    <li key={i}>
                      <RequirementLine requirement={requirement} />
                    </li>
                  ))}
                </ul>
              )}
            </dd>
          </div>
        )}
      </dl>
      <div className="alerts-menu__actions">
        {showLink && (
          <Link className="alerts-menu__action" to={MY_BOOKINGS_PATH} aria-describedby={titleId}>
            See booking
          </Link>
        )}
        <button
          type="button"
          className="alerts-menu__action"
          aria-describedby={titleId}
          onClick={() => onClose(update.id)}
        >
          Close
        </button>
      </div>
    </article>
  );
}

// MH-14: what changed in the bookings of the hiker, beside the account menu. A change made by the
// hut is announced by a toast and keeps a dot on the bell until the hiker closes it; the changes
// made by the hiker are only listed.
export function BookingUpdatesBell({ user }: { user: AuthUser }) {
  // A hiker who must replace the generated password sees only that page (MH-07).
  const enabled = !user.mustChangePassword;
  const updatesQuery = useBookingUpdates(enabled);
  const dismiss = useDismissBookingUpdate();
  const toast = useToast();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);

  const show = useCallback(() => setOpen(true), []);
  useUpdateToast(enabled ? updatesQuery.data : undefined, user.id, show);

  if (!enabled) return null;

  const close = (id: number) =>
    dismiss.mutate(id, {
      onError: (e) => {
        // Already gone: the list read again drops it.
        if (e instanceof ApiError && e.status === 404) return;
        toast.show({
          kind: 'error',
          message: apiErrorMessage(e, 'The update could not be closed. Please try again.'),
        });
      },
    });

  const updates = updatesQuery.data;
  const news = updates?.filter(isFromHut).length ?? 0;

  let content;
  if (updates === undefined) {
    content = updatesQuery.isError ? (
      <div className="alerts-menu__empty">
        <ErrorNotice
          message={apiErrorMessage(
            updatesQuery.error,
            'Your booking updates could not be loaded. Please try again later.',
          )}
        />
      </div>
    ) : (
      <p role="status" className="alerts-menu__empty">
        Loading your booking updates…
      </p>
    );
  } else if (updates.length === 0) {
    content = <p className="alerts-menu__empty">No updates about your bookings.</p>;
  } else {
    content = (
      <div className="alerts-menu__list">
        {updates.map((update) => (
          <UpdateCard
            key={update.id}
            update={update}
            showLink={pathname !== MY_BOOKINGS_PATH}
            onClose={close}
          />
        ))}
      </div>
    );
  }

  return (
    <AlertsMenu
      title="Booking updates"
      count={news > 0 ? `${news} new` : null}
      dot={news > 0 ? 'on' : 'off'}
      open={open}
      onOpenChange={setOpen}
    >
      {content}
    </AlertsMenu>
  );
}
