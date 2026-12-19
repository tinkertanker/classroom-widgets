import { useState, useEffect, useCallback, useRef } from 'react';

interface UseSlotMachineAnimationOptions {
  onAnimationComplete?: (selectedItem: string, selectedIndex: number) => void;
  duration?: number;
}

/**
 * Hook to manage slot machine animation state and timing
 */
export function useSlotMachineAnimation({
  onAnimationComplete,
  duration = 3600 // 3.6 seconds default
}: UseSlotMachineAnimationOptions = {}) {
  const [selectedItemIndex, setSelectedItemIndex] = useState(0);
  const [isSpinning, setIsSpinning] = useState(false);
  const [displayChoices, setDisplayChoices] = useState<string[]>([]);
  // Callers pass an inline callback; keeping it out of the effect's deps stops
  // every re-render mid-spin from re-picking the winner and restarting the timer.
  const onAnimationCompleteRef = useRef(onAnimationComplete);
  onAnimationCompleteRef.current = onAnimationComplete;

  // Start the slot machine animation
  const startAnimation = useCallback((choices: string[]) => {
    if (choices.length === 0) return;

    // Randomize the order using Fisher-Yates shuffle
    const shuffledChoices = [...choices];
    for (let i = shuffledChoices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffledChoices[i], shuffledChoices[j]] = [shuffledChoices[j], shuffledChoices[i]];
    }

    setDisplayChoices(shuffledChoices);
    setSelectedItemIndex(Math.floor(Math.random() * shuffledChoices.length));
    setIsSpinning(true);
  }, []);

  // Handle animation lifecycle
  useEffect(() => {
    if (!isSpinning) return;
    const timer = setTimeout(() => {
      setIsSpinning(false);
      onAnimationCompleteRef.current?.(displayChoices[selectedItemIndex], selectedItemIndex);
    }, duration);
    return () => clearTimeout(timer);
  }, [isSpinning, displayChoices, selectedItemIndex, duration]);

  const replaceChoices = useCallback((choices: string[]) => {
    setDisplayChoices(choices);
    setIsSpinning(false);
    setSelectedItemIndex(0);
  }, []);

  return {
    selectedItemIndex,
    isSpinning,
    displayChoices,
    startAnimation,
    replaceChoices
  };
}
