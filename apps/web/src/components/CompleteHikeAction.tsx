import { useState } from 'react';
import type { RegisteredHike } from '@mountain-hut/shared';
import { ApiError } from '../api/client.ts';
import { useCompleteHike } from '../api/useHikes.ts';
import { dateFull, fromIsoDate } from '../lib/dates.ts';
import { apiErrorMessage } from '../lib/errors.ts';
import type { HikeState } from '../lib/hikeState.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { ErrorNotice } from './ErrorNotice.tsx';
import { useToast } from './useToast.ts';
import './CompleteHikeAction.css';

interface CompleteHikeActionProps {
  hike: RegisteredHike;
  /** The state of the open hike: while it is still planned, closing it cancels it. */
  state: HikeState;
  /** The title of the card, so the button is read together with its hike. */
  titleId: string;
}

// MH-22: the hiker closes an open hike, once they confirm it (it cannot be undone). From the
// departure on it is the safe arrival, also after the expected return; before the departure the
// hike is cancelled (story clarification). The server decides from the hut time, so the toast
// follows its answer, not the button that was pressed.
export function CompleteHikeAction({ hike, state, titleId }: CompleteHikeActionProps) {
  const complete = useCompleteHike();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancels = state === 'PLANNED';

  const open = () => {
    setError(null);
    setConfirming(true);
  };

  // The card leaves the list of open hikes as soon as the answer arrives: the toast is shown from
  // here, not from a callback of the card that is no longer there.
  const confirm = async () => {
    try {
      const closed = await complete.mutateAsync(hike.id);
      toast.show({
        message: closed.cancelled
          ? `Hike cancelled: ${closed.destination}.`
          : `Safe arrival confirmed: ${closed.destination}.`,
      });
    } catch (e) {
      const message = apiErrorMessage(
        e,
        cancels
          ? 'The hike could not be cancelled. Please try again.'
          : 'Your safe arrival could not be recorded. Please try again.',
        [403, 404, 409],
      );
      // A hike closed meanwhile (409, e.g. from another tab) or gone (404) leaves the list when it
      // is loaded again, and the card with it: the reason goes in a toast, which stays. Otherwise
      // the card stays, with the error next to its button.
      if (e instanceof ApiError && (e.status === 404 || e.status === 409)) {
        toast.show({ kind: 'error', message });
      } else {
        setError(message);
      }
    } finally {
      setConfirming(false);
    }
  };

  const departure = `${dateFull(fromIsoDate(hike.departureDate))} at ${hike.departureTime}`;

  return (
    <div className="booking-card__actions hike-card__complete">
      {error && <ErrorNotice message={error} />}
      <button
        type="button"
        className={cancels ? 'pill pill--danger' : 'pill pill--outline'}
        aria-describedby={titleId}
        onClick={open}
      >
        {cancels ? 'Cancel hike' : 'Confirm safe arrival'}
      </button>

      {confirming &&
        (cancels ? (
          <ConfirmDialog
            title="Cancel this hike?"
            text={`Your hike to ${hike.destination}, leaving ${departure}, will be cancelled. This cannot be undone.`}
            keepLabel="Keep hike"
            confirmLabel="Cancel hike"
            busy={complete.isPending}
            busyLabel="Cancelling…"
            onKeep={() => setConfirming(false)}
            onConfirm={() => void confirm()}
          />
        ) : (
          <ConfirmDialog
            title="Confirm your safe arrival?"
            text={`Your hike to ${hike.destination} will be marked as completed, so the hut knows no follow-up is needed. This cannot be undone.`}
            keepLabel="Keep hike open"
            confirmLabel="Confirm safe arrival"
            busy={complete.isPending}
            busyLabel="Confirming…"
            tone="primary"
            onKeep={() => setConfirming(false)}
            onConfirm={() => void confirm()}
          />
        ))}
    </div>
  );
}
