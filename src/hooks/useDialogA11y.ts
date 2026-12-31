import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter((el) => {
    if (el.getAttribute('aria-hidden') === 'true') return false;
    return el.offsetParent !== null || el.getClientRects().length > 0;
  });
}

const NATIVE_FULLSCREEN_EXIT_GUARD_MS = 200;
let lastNativeFullscreenExitAt = 0;

/**
 * Marks that native browser fullscreen just exited (often via browser-handled Esc).
 * Open dialogs check this window so they don't accidentally close and lose unsaved input.
 */
export function markNativeFullscreenExit(): void {
  lastNativeFullscreenExitAt = Date.now();
}

export function isWithinNativeFullscreenExitWindow(
  windowMs = NATIVE_FULLSCREEN_EXIT_GUARD_MS,
): boolean {
  return Date.now() - lastNativeFullscreenExitAt < windowMs;
}

export function useDialogA11y(
  isOpen: boolean,
  containerRef: RefObject<HTMLElement | null>,
  onClose: () => void,
  options?: { paused?: boolean },
): void {
  const pausedRef = useRef(Boolean(options?.paused));
  pausedRef.current = Boolean(options?.paused);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;

    const previousActive = document.activeElement as HTMLElement | null;

    const raf = requestAnimationFrame(() => {
      const container = containerRef.current;
      if (!container) return;
      if (container.contains(document.activeElement)) return;
      const focusable = getFocusableElements(container);
      if (focusable[0]) {
        focusable[0].focus();
      } else {
        if (!container.hasAttribute('tabindex')) {
          container.setAttribute('tabindex', '-1');
        }
        container.focus();
      }
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (pausedRef.current) return;
      const container = containerRef.current;
      if (!container) return;

      if (e.key === 'Escape') {
        // Browser Esc exits native fullscreen even while a dialog is open.
        // Do not close the dialog or lose unsaved form input during that exit.
        if (
          (typeof document !== 'undefined' &&
            Boolean(document.fullscreenElement)) ||
          isWithinNativeFullscreenExitWindow()
        ) {
          return;
        }
        e.preventDefault();
        onCloseRef.current();
        return;
      }

      if (e.key === 'Tab') {
        const focusable = getFocusableElements(container);
        if (focusable.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusable[0]!;
        const last = focusable[focusable.length - 1]!;
        const active = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (!active || active === first || !container.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (!active || active === last || !container.contains(active)) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', handleKeyDown);
      if (previousActive && previousActive.isConnected) {
        previousActive.focus();
      }
    };
  }, [isOpen, containerRef]);
}
