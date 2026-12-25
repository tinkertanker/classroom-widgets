import { useState, useCallback, useRef } from 'react';

/** The height of the element given to `ref`, kept current with a ResizeObserver */
function useObservedHeight() {
  const [height, setHeight] = useState(0);
  // Store the ResizeObserver to clean up on node change
  const observerRef = useRef<ResizeObserver | null>(null);

  const ref = useCallback((node: HTMLElement | null) => {
    if (observerRef.current) {
      observerRef.current.disconnect();
      observerRef.current = null;
    }

    if (node !== null) {
      const updateHeight = () => {
        setHeight(node.getBoundingClientRect().height);
      };

      updateHeight();

      const resizeObserver = new ResizeObserver(updateHeight);
      resizeObserver.observe(node);
      observerRef.current = resizeObserver;
    }
  }, []);

  return [height, ref] as const;
}

/**
 * Hook to manage responsive height calculations with ResizeObserver
 */
export function useResponsiveHeight() {
  const [textHeight, textRef] = useObservedHeight();
  const [boxHeight, boxRef] = useObservedHeight();

  return {
    textHeight,
    boxHeight,
    textRef,
    boxRef,
    shouldAlignTop: textHeight > boxHeight
  };
}
