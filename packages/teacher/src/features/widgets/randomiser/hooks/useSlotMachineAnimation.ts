import { useState, useEffect, useCallback, useRef } from 'react';

const SPIN_DURATION_MS = 3600;

interface UseSlotMachineAnimationOptions {
  onAnimationComplete?: (selectedItem: string, selectedIndex: number) => void;
}

/**
 * Hook to manage slot machine animation state and timing
 */
export function useSlotMachineAnimation({
  onAnimationComplete
}: UseSlotMachineAnimationOptions = {}) {
  const [selectedItemIndex, setSelectedItemIndex] = useState(0);
  const [isSpinning, setIsSpinning] = useState(false);
  const [displayChoices, setDisplayChoices] = useState<string[]>([]);
  const [spinDuration, setSpinDuration] = useState(SPIN_DURATION_MS);
  // Callers pass an inline callback; keeping it out of the effect's deps stops
  // every re-render mid-spin from re-picking the winner and restarting the timer.
  const onAnimationCompleteRef = useRef(onAnimationComplete);
  onAnimationCompleteRef.current = onAnimationComplete;

  // Start the slot machine animation
  const startAnimation = useCallback((choices: string[], duration = SPIN_DURATION_MS) => {
    if (choices.length === 0) return;

    // Randomize the order using Fisher-Yates shuffle
    const shuffledChoices = [...choices];
    for (let i = shuffledChoices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffledChoices[i], shuffledChoices[j]] = [shuffledChoices[j], shuffledChoices[i]];
    }

    setDisplayChoices(shuffledChoices);
    setSelectedItemIndex(Math.floor(Math.random() * shuffledChoices.length));
    setSpinDuration(duration);
    setIsSpinning(true);
  }, []);

  // Handle animation lifecycle
  useEffect(() => {
    if (!isSpinning) return;
    const timer = setTimeout(() => {
      setIsSpinning(false);
      onAnimationCompleteRef.current?.(displayChoices[selectedItemIndex], selectedItemIndex);
    }, spinDuration);
    return () => clearTimeout(timer);
  }, [isSpinning, spinDuration, displayChoices, selectedItemIndex]);

  const replaceChoices = useCallback((choices: string[]) => {
    setDisplayChoices(choices);
    setIsSpinning(false);
    setSelectedItemIndex(0);
  }, []);

  return {
    selectedItemIndex,
    isSpinning,
    spinDuration,
    displayChoices,
    startAnimation,
    replaceChoices
  };
}
