import { createContext, useContext } from 'react';

// The toasts of the app: what a page shows, and the hook that shows it. The ToastProvider in
// Toast.tsx holds them.
export type ToastKind = 'ok' | 'error';

export interface ToastAction {
  label: string;
  onClick: () => void;
  /** Keeps the toast after the press, e.g. a summary that stays on screen. */
  keep?: boolean;
}

export interface ToastInput {
  kind?: ToastKind;
  message: string;
  /**
   * A button in the toast, e.g. Undo. Pressing it closes the toast without calling onExpire,
   * unless the action keeps it.
   */
  action?: ToastAction;
  /**
   * How long the toast stays, in ms; by default TOAST_MS, or ACTION_TOAST_MS with an action.
   * null keeps it until it is dismissed.
   */
  durationMs?: number | null;
  /** Called when the toast goes away for any other reason: timeout, × button, dismiss, page left. */
  onExpire?: () => void;
}

export type ToastApi = {
  /** Shows a toast and returns its id. */
  show: (t: ToastInput) => number;
  /** Closes a toast as if it had timed out. */
  dismiss: (id: number) => void;
};

export const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast must be used inside a ToastProvider');
  return api;
}
