import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import './Toast.css';
import { ToastContext, type ToastAction, type ToastInput, type ToastKind } from './useToast.ts';

export const TOAST_MS = 5000;
// A toast with an action (e.g. Undo) stays longer, so there is time to press it.
export const ACTION_TOAST_MS = 8000;
// The space kept between the toasts and a panel above them.
const TOASTS_GAP_PX = 12;

type ToastItem = {
  id: number;
  kind: ToastKind;
  message: string;
  actionLabel?: string;
  durationMs?: number | null;
};

interface ToastViewProps {
  toast: ToastItem;
  onClose: (id: number) => void;
  onAction: (id: number) => void;
}

function ToastView({ toast, onClose, onAction }: ToastViewProps) {
  const [paused, setPaused] = useState(false);
  const { id, actionLabel, durationMs } = toast;

  useEffect(() => {
    // null: the toast stays until it is dismissed.
    if (paused || durationMs === null) return;
    const timer = setTimeout(
      () => onClose(id),
      durationMs ?? (actionLabel ? ACTION_TOAST_MS : TOAST_MS),
    );
    return () => clearTimeout(timer);
  }, [paused, id, actionLabel, durationMs, onClose]);

  return (
    <div
      className={`toast toast--${toast.kind}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <span className="toast__icon" aria-hidden="true">
        {toast.kind === 'error' ? '!' : '✓'}
      </span>
      <span className="toast__message" role={toast.kind === 'error' ? 'alert' : 'status'}>
        {toast.message}
      </span>
      {actionLabel && (
        <button type="button" className="toast__action" onClick={() => onAction(id)}>
          {actionLabel}
        </button>
      )}
      <button
        type="button"
        className="toast__close"
        aria-label="Dismiss notification"
        onClick={() => onClose(id)}
      >
        <span aria-hidden="true">×</span>
      </button>
    </div>
  );
}

type Callbacks = { action?: ToastAction; onExpire?: () => void };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(0);
  // Kept out of the state: they run once, when the toast goes away.
  const callbacks = useRef(new Map<number, Callbacks>());

  const remove = useCallback((id: number): Callbacks | undefined => {
    const found = callbacks.current.get(id);
    callbacks.current.delete(id);
    setToasts((list) => list.filter((t) => t.id !== id));
    return found;
  }, []);

  const close = useCallback((id: number) => remove(id)?.onExpire?.(), [remove]);

  const act = useCallback(
    (id: number) => {
      const action = callbacks.current.get(id)?.action;
      if (action?.keep) action.onClick();
      else remove(id)?.action?.onClick();
    },
    [remove],
  );

  const show = useCallback(({ kind = 'ok', message, action, onExpire, durationMs }: ToastInput) => {
    nextId.current += 1;
    const id = nextId.current;
    callbacks.current.set(id, { action, onExpire });
    setToasts((list) => [...list, { id, kind, message, actionLabel: action?.label, durationMs }]);
    return id;
  }, []);

  // Leaving the page settles what is waiting for its toast (e.g. a cancellation not undone).
  useEffect(() => {
    const flush = () => {
      for (const id of [...callbacks.current.keys()]) close(id);
    };
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [close]);

  // The room the toasts take at the bottom of the window (--toasts-height), so that a panel can end
  // above them instead of covering them (the hiker alerts of the staff, MH-24).
  const stackRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const stack = stackRef.current;
    if (!stack || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() => {
      const height = stack.offsetHeight;
      root.style.setProperty('--toasts-height', `${height > 0 ? height + TOASTS_GAP_PX : 0}px`);
    });
    observer.observe(stack);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--toasts-height');
    };
  }, []);

  const api = useMemo(() => ({ show, dismiss: close }), [show, close]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      {createPortal(
        <div className="toasts" aria-live="polite" ref={stackRef}>
          {toasts.map((t) => (
            <ToastView key={t.id} toast={t} onClose={close} onAction={act} />
          ))}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}
