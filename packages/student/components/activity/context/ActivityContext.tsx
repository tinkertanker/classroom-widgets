import React, { createContext, useContext, useState, useCallback, useMemo } from 'react';
import type {
  ActivityDefinition,
  ActivityAction,
  ActivityResults,
  StudentAnswers,
  ItemPlacement
} from '@shared/types/activity.types';

interface ActivityContextValue {
  // Activity data
  activity: ActivityDefinition | null;
  isActive: boolean;
  actions: ActivityAction[];
  results: ActivityResults | null;
  correctAnswers: Record<string, string> | null;

  // Student answers
  textInputs: Record<string, string>;

  // Actions
  placeItem: (itemId: string, targetId: string) => void;
  removeItem: (itemId: string) => void;
  setTextInput: (targetId: string, value: string) => void;
  clearAnswers: () => void;
  getAnswers: () => StudentAnswers;

  // Helpers
  getItemInTarget: (targetId: string) => string | null;
  isItemPlaced: (itemId: string) => boolean;
  isTargetFilled: (targetId: string) => boolean;
  getTargetFeedback: (targetId: string) => 'correct' | 'incorrect' | null;
}

const ActivityContext = createContext<ActivityContextValue | null>(null);

interface ActivityProviderProps {
  children: React.ReactNode;
  activity: ActivityDefinition | null;
  isActive: boolean;
  actions: ActivityAction[];
  results: ActivityResults | null;
  correctAnswers: Record<string, string> | null;
}

export function ActivityProvider({
  children,
  activity,
  isActive,
  actions,
  results,
  correctAnswers
}: ActivityProviderProps) {
  const [placements, setPlacements] = useState<ItemPlacement[]>([]);
  const [textInputs, setTextInputs] = useState<Record<string, string>>({});

  const placeItem = useCallback((itemId: string, targetId: string) => {
    setPlacements(prev => {
      const newPlacements = prev.filter(p => p.itemId !== itemId && p.targetId !== targetId);
      return [...newPlacements, { itemId, targetId }];
    });
  }, []);

  const removeItem = useCallback((itemId: string) => {
    setPlacements(prev => prev.filter(p => p.itemId !== itemId));
  }, []);

  const setTextInput = useCallback((targetId: string, value: string) => {
    setTextInputs(prev => ({ ...prev, [targetId]: value }));
  }, []);

  const clearAnswers = useCallback(() => {
    setPlacements([]);
    setTextInputs({});
  }, []);

  const getAnswers = useCallback((): StudentAnswers => {
    return { placements, textInputs };
  }, [placements, textInputs]);

  const getItemInTarget = useCallback((targetId: string): string | null => {
    const placement = placements.find(p => p.targetId === targetId);
    return placement?.itemId ?? null;
  }, [placements]);

  const isItemPlaced = useCallback((itemId: string): boolean => {
    return placements.some(p => p.itemId === itemId);
  }, [placements]);

  const isTargetFilled = useCallback((targetId: string): boolean => {
    return placements.some(p => p.targetId === targetId) || !!textInputs[targetId];
  }, [placements, textInputs]);

  const getTargetFeedback = useCallback((targetId: string): 'correct' | 'incorrect' | null => {
    if (!results) return null;
    if (results.correct.includes(targetId)) return 'correct';
    if (results.incorrect.includes(targetId)) return 'incorrect';
    return null;
  }, [results]);

  const value = useMemo<ActivityContextValue>(() => ({
    activity,
    isActive,
    actions,
    results,
    correctAnswers,
    textInputs,
    placeItem,
    removeItem,
    setTextInput,
    clearAnswers,
    getAnswers,
    getItemInTarget,
    isItemPlaced,
    isTargetFilled,
    getTargetFeedback
  }), [
    activity,
    isActive,
    actions,
    results,
    correctAnswers,
    textInputs,
    placeItem,
    removeItem,
    setTextInput,
    clearAnswers,
    getAnswers,
    getItemInTarget,
    isItemPlaced,
    isTargetFilled,
    getTargetFeedback
  ]);

  return (
    <ActivityContext.Provider value={value}>
      {children}
    </ActivityContext.Provider>
  );
}

export function useActivity() {
  const context = useContext(ActivityContext);
  if (!context) {
    throw new Error('useActivity must be used within an ActivityProvider');
  }
  return context;
}

export function useActivityItem(itemId: string) {
  const { isItemPlaced } = useActivity();
  return { placed: isItemPlaced(itemId) };
}

export function useActivityTarget(targetId: string) {
  const {
    isTargetFilled,
    getItemInTarget,
    getTargetFeedback,
    activity,
    textInputs,
    correctAnswers
  } = useActivity();

  const filled = isTargetFilled(targetId);
  const itemId = getItemInTarget(targetId);
  const item = itemId ? activity?.items.find(i => i.id === itemId) : null;
  const feedback = getTargetFeedback(targetId);
  const textValue = textInputs[targetId] || '';
  const correctAnswer = correctAnswers?.[targetId];
  // The revealed answer is an item ID when the answer is an item; show that item's text
  const correctItem = correctAnswer ? activity?.items.find(i => i.id === correctAnswer) : null;
  const correctContent = correctItem?.content || correctAnswer;

  return { filled, itemId, item, feedback, textValue, correctAnswer, correctItem, correctContent };
}
