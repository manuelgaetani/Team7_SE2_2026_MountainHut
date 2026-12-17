import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import './AlertsMenu.css';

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

interface AlertsMenuProps {
  // The heading of the panel and the name of the button, e.g. "Hiker alerts".
  title: string;
  // How many items ask for attention, e.g. "2 open"; null when none does.
  count: string | null;
  dot: 'off' | 'on' | 'urgent';
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}

// A bell beside the account menu that opens a panel: the alerts of the staff (MH-24) and the
// booking updates of the hikers (MH-14). Escape, a click outside and any navigation close it, also a
// link to the page already open (MH-24 "See hike"). The parent keeps the open state, because a toast
// can open the panel too.
export function AlertsMenu({ title, count, dot, open, onOpenChange, children }: AlertsMenuProps) {
  const { key } = useLocation();
  const rootRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const shownFor = useRef(key);
  useEffect(() => {
    if (shownFor.current === key) return;
    shownFor.current = key;
    onOpenChange(false);
  }, [key, onOpenChange]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) onOpenChange(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onOpenChange]);

  return (
    <div className="alerts-menu" ref={rootRef}>
      <button
        type="button"
        className="alerts-menu__toggle"
        aria-label={count === null ? title : `${title}, ${count}`}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => onOpenChange(!open)}
      >
        <BellIcon />
        {dot !== 'off' && (
          <span
            className={
              dot === 'urgent' ? 'alerts-menu__dot alerts-menu__dot--urgent' : 'alerts-menu__dot'
            }
            aria-hidden="true"
          />
        )}
      </button>
      {open && (
        <section id={panelId} className="alerts-menu__panel" aria-label={title}>
          <header className="alerts-menu__head">
            <h2 className="alerts-menu__heading">{title}</h2>
            {count !== null && <span className="alerts-menu__count">{count}</span>}
          </header>
          {children}
        </section>
      )}
    </div>
  );
}
