import { useState, useCallback, useRef, useEffect } from 'react';

interface UseCooldownTimerOptions {
  duration?: number;
  onCooldownStart?: () => void;
}

/**
 * Hook to manage cooldown timer functionality
 * Used to prevent alert spam by enforcing a cooldown period
 */
export function useCooldownTimer({
  duration = 5,
  onCooldownStart
}: UseCooldownTimerOptions = {}) {
  const [cooldownTime, setCooldownTime] = useState(0);
  const [isInCooldown, setIsInCooldown] = useState(false);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  const startCooldown = useCallback(() => {
    if (isInCooldown) return;

    setIsInCooldown(true);
    setCooldownTime(duration);
    onCooldownStart?.();

    intervalRef.current = setInterval(() => {
      setCooldownTime(prevTime => {
        if (prevTime <= 1) {
          if (intervalRef.current) {
            clearInterval(intervalRef.current);
            intervalRef.current = null;
          }
          setIsInCooldown(false);
          return 0;
        }
        return prevTime - 1;
      });
    }, 1000);
  }, [duration, isInCooldown, onCooldownStart]);

  // Stop the countdown if the widget is removed mid-cooldown.
  useEffect(() => () => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  return {
    cooldownTime,
    isInCooldown,
    startCooldown
  };
}