import { useEffect, useRef, useCallback } from 'react';

interface UseAnimationFrameOptions {
  isActive?: boolean;
  fps?: number;
}

/**
 * Hook to manage requestAnimationFrame loops
 * Provides a consistent way to run animation loops with automatic cleanup
 * 
 * @param callback - Function to call on each animation frame
 * @param options - Configuration options
 * @param options.isActive - Whether the animation should be running (default: true)
 * @param options.fps - Target frames per second (default: 60, use null for max FPS)
 */
export function useAnimationFrame(
  callback: (deltaTime: number, timestamp: number) => void,
  { isActive = true, fps = 60 }: UseAnimationFrameOptions = {}
) {
  const requestRef = useRef<number | null>(null);
  const previousTimeRef = useRef<number | null>(null);
  const nextDueRef = useRef(0);
  const callbackRef = useRef(callback);
  
  // Update callback ref to avoid stale closures
  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  const animate = useCallback((timestamp: number) => {
    const frameTime = fps ? 1000 / fps : 0;

    if (previousTimeRef.current === null) {
      previousTimeRef.current = timestamp;
      nextDueRef.current = timestamp + frameTime;
    } else if (timestamp >= nextDueRef.current - frameTime * 0.1) {
      // Frame timestamps jitter around the display's interval, so accept a
      // frame up to 10% early. The schedule advances by whole intervals from
      // its own due time, not from this frame, so displays whose rate is not
      // a multiple of the cap still average it.
      callbackRef.current(timestamp - previousTimeRef.current, timestamp);
      previousTimeRef.current = timestamp;
      nextDueRef.current += frameTime;
      // After a long pause (hidden tab) start a fresh schedule rather than
      // firing a burst of catch-up callbacks.
      if (timestamp > nextDueRef.current) nextDueRef.current = timestamp + frameTime;
    }

    requestRef.current = requestAnimationFrame(animate);
  }, [fps]);

  useEffect(() => {
    if (isActive) {
      requestRef.current = requestAnimationFrame(animate);
    } else {
      if (requestRef.current !== null) {
        cancelAnimationFrame(requestRef.current);
        requestRef.current = null;
      }
      previousTimeRef.current = null;
    }

    return () => {
      if (requestRef.current !== null) {
        cancelAnimationFrame(requestRef.current);
        requestRef.current = null;
      }
    };
  }, [isActive, animate]);
}
