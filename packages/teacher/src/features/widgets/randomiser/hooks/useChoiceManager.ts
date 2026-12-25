import { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import { normaliseChoiceList, stringifyChoiceList, getActiveChoices as getActiveChoicesFromList } from '../utils/choiceList';

interface UseChoiceManagerOptions {
  initialInput?: string;
  initialChoices?: string[];
  initialRemovedChoices?: string[];
  onStateChange?: (state: { input: string; choices: string[]; removedChoices: string[] }) => void;
}

/**
 * Hook to manage randomiser choices including processing, removal, and restoration
 */
export function useChoiceManager({
  initialInput = '',
  initialChoices = [],
  initialRemovedChoices = [],
  onStateChange
}: UseChoiceManagerOptions) {
  const initialInputValue = initialInput || stringifyChoiceList(initialChoices);
  const [input, setInput] = useState(initialInputValue);
  const [removedChoices, setRemovedChoices] = useState<string[]>(initialRemovedChoices);
  const choices = useMemo(() => normaliseChoiceList(input), [input]);

  // Track first render to skip initial state update
  const isFirstRender = useRef(true);

  const processChoices = useCallback((rawInput: string): string[] => {
    return normaliseChoiceList(rawInput);
  }, []);

  const getActiveChoices = useCallback(() => {
    return getActiveChoicesFromList(choices, removedChoices);
  }, [choices, removedChoices]);

  const removeChoice = useCallback((choice: string) => {
    if (!removedChoices.includes(choice)) {
      const newRemovedChoices = [...removedChoices, choice];
      const newChoices = choices.filter(c => c !== choice);
      setRemovedChoices(newRemovedChoices);
      setInput(stringifyChoiceList(newChoices));

      return {
        choices: newChoices,
        removedChoices: newRemovedChoices,
        activeChoices: getActiveChoicesFromList(newChoices, newRemovedChoices)
      };
    }
    return null;
  }, [choices, removedChoices]);

  const updateChoices = useCallback((newChoices: string[]) => {
    setInput(stringifyChoiceList(newChoices));
  }, []);

  const updateRemovedChoices = useCallback((newRemovedChoices: string[]) => {
    setRemovedChoices(newRemovedChoices);
  }, []);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    onStateChange?.({
      input,
      choices,
      removedChoices
    });
  }, [input, choices, removedChoices, onStateChange]);

  return {
    input,
    setInput,
    choices,
    removedChoices,
    processChoices,
    getActiveChoices,
    removeChoice,
    updateChoices,
    updateRemovedChoices
  };
}
