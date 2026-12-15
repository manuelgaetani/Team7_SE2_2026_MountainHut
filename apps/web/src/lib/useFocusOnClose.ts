import { useEffect, useRef, type RefObject } from 'react';

// The focus goes back to the button that opened a dialog once the dialog has closed
// (guides/08-ui-conventions.md, section 8). After the dialog is gone, not when it is asked to
// close: until then the page is inert (useInertOutside) and the button cannot take the focus.
export function useFocusOnClose(open: boolean, opener: RefObject<HTMLElement | null>) {
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current && !open) opener.current?.focus();
    wasOpen.current = open;
  }, [open, opener]);
}
