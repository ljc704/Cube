import { useEffect, useRef } from 'react';

/**
 * Integrates any modal or full-screen overlay with the browser / Android / iOS
 * system Back button & swipe-back gesture via the History API.
 *
 * - Opening the overlay pushes a lightweight history entry.
 * - Pressing system Back pops that entry and invokes `onClose()` instead of leaving the app.
 * - Closing via an in-app button cleans up the pushed entry automatically.
 */
export function useOverlayBack(isOpen: boolean, onClose: () => void, overlayId: string) {
  const pushedRef = useRef(false);
  const closedByPopRef = useRef(false);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) {
      if (pushedRef.current && !closedByPopRef.current) {
        pushedRef.current = false;
        if (window.history.state?.__cubeOverlay === overlayId) {
          window.history.back();
        }
      }
      closedByPopRef.current = false;
      return;
    }

    // Push overlay state when opening
    if (!pushedRef.current) {
      const baseState =
        window.history.state && typeof window.history.state === 'object'
          ? window.history.state
          : {};
      window.history.pushState({ ...baseState, __cubeOverlay: overlayId }, '');
      pushedRef.current = true;
      closedByPopRef.current = false;
    }

    const handlePopState = () => {
      if (pushedRef.current && window.history.state?.__cubeOverlay !== overlayId) {
        pushedRef.current = false;
        closedByPopRef.current = true;
        onCloseRef.current();
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [isOpen, overlayId]);
}
