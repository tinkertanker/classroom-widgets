import { useEffect, type Dispatch, type RefObject, type SetStateAction } from 'react';

/**
 * While open, closes on a pointer press outside `containerRef`, and on Escape
 * closes and returns focus to `buttonRef`. `suppressFocusRef` is set while that
 * focus moves, for controls that open on focus.
 */
export function useDismissOnOutsideOrEscape(
  isOpen: boolean,
  setIsOpen: Dispatch<SetStateAction<boolean>>,
  containerRef: RefObject<HTMLElement | null>,
  buttonRef: RefObject<HTMLElement | null>,
  suppressFocusRef?: { current: boolean }
) {
  useEffect(() => {
    if (!isOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setIsOpen(false);
        if (suppressFocusRef) suppressFocusRef.current = true;
        buttonRef.current?.focus();
        if (suppressFocusRef) suppressFocusRef.current = false;
      }
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape, true);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape, true);
    };
  }, [isOpen, setIsOpen, containerRef, buttonRef, suppressFocusRef]);
}
