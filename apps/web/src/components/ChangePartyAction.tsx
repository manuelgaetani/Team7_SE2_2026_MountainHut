import { useCallback, useRef, useState } from 'react';
import type { RegisteredHike } from '@mountain-hut/shared';
import { useFocusOnClose } from '../lib/useFocusOnClose.ts';
import { ChangePartyDialog } from './ChangePartyDialog.tsx';

interface ChangePartyActionProps {
  hike: RegisteredHike;
  /** The title of the card, so the button is read together with its hike. */
  titleId: string;
}

// MH-23 R5: on a planned hike the hiker opens the dialog that changes its party. The focus goes
// back to the button when the dialog closes.
export function ChangePartyAction({ hike, titleId }: ChangePartyActionProps) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useFocusOnClose(open, buttonRef);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="pill pill--outline"
        aria-describedby={titleId}
        onClick={() => setOpen(true)}
      >
        Modify party
      </button>
      {open && <ChangePartyDialog hike={hike} onClose={close} />}
    </>
  );
}
