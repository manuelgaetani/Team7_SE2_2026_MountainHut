import { useLayoutEffect, type RefObject } from 'react';

// A modal dialog keeps the keyboard, the mouse and screen readers to itself
// (guides/08-ui-conventions.md, section 8): while it is open, everything else on the page is
// inert. The toasts stay usable, since an action in the dialog can show one with an Undo
// ("Member removed."). Only what this hook made inert is made usable again, so a question shown
// above the dialog (ConfirmDialog) and the dialog do not undo each other's work.
export function useInertOutside(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    // The child of <body> that holds the dialog: its portal (the backdrop).
    let own: Element | null = ref.current;
    while (own && own.parentElement !== document.body) own = own.parentElement;
    const others = Array.from(document.body.children).filter(
      (el): el is HTMLElement =>
        el instanceof HTMLElement && el !== own && !el.inert && !el.classList.contains('toasts'),
    );
    others.forEach((el) => (el.inert = true));
    return () => others.forEach((el) => (el.inert = false));
  }, [ref]);
}
