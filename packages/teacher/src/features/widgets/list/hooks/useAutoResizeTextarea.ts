import { useCallback, useRef } from 'react';

export function useAutoResizeTextarea() {
  const textareaRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());
  const cursorPositions = useRef<Map<string, number>>(new Map());

  const adjustHeight = useCallback((element: HTMLTextAreaElement) => {
    // Temporarily set to auto to get the true scrollHeight
    element.style.height = 'auto';
    element.style.height = element.scrollHeight + 'px';
  }, []);

  const handleInput = useCallback((e: React.FormEvent<HTMLTextAreaElement>) => {
    const target = e.target as HTMLTextAreaElement;
    adjustHeight(target);
    // Save cursor position after input
    const id = target.getAttribute('data-item-id');
    if (id) {
      cursorPositions.current.set(id, target.selectionStart);
    }
  }, [adjustHeight]);

  const handleFocus = useCallback((e: React.FocusEvent<HTMLTextAreaElement>) => {
    const target = e.target as HTMLTextAreaElement;
    adjustHeight(target);
  }, [adjustHeight]);

  const handleClick = useCallback((e: React.MouseEvent<HTMLTextAreaElement>) => {
    const target = e.target as HTMLTextAreaElement;
    const id = target.getAttribute('data-item-id');
    if (id) {
      // Use setTimeout to get position after click event completes
      setTimeout(() => {
        cursorPositions.current.set(id, target.selectionStart);
      }, 0);
    }
  }, []);

  // Stable ref callback for all textareas
  const textareaRef = useCallback((el: HTMLTextAreaElement | null) => {
    if (el) {
      const id = el.getAttribute('data-item-id');
      if (!id) return;

      const wasAlreadyMounted = textareaRefs.current.has(id);
      textareaRefs.current.set(id, el);

      if (!wasAlreadyMounted) {
        // Just entered edit mode - focus and position cursor
        el.focus();
        const cursorPos = el.value.length; // End of text
        el.setSelectionRange(cursorPos, cursorPos);
        cursorPositions.current.set(id, cursorPos);
        // Adjust height on mount to handle existing multi-line content
        adjustHeight(el);
      } else {
        // Re-render during editing - restore cursor position
        const savedPosition = cursorPositions.current.get(id);
        if (savedPosition !== undefined) {
          el.setSelectionRange(savedPosition, savedPosition);
        }
        // Adjust height on re-render to maintain correct size
        adjustHeight(el);
      }
    }
  }, [adjustHeight]);

  // Cleanup function to call when exiting edit mode
  const cleanupTextarea = useCallback((id: string) => {
    textareaRefs.current.delete(id);
    // Keep cursorPositions for next edit session
  }, []);

  return {
    handleInput,
    handleFocus,
    handleClick,
    textareaRef,
    cleanupTextarea
  };
}