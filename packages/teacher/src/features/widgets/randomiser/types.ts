/** The reel is the default, so only the wheel is ever saved. */
export type RandomiserView = 'wheel';

interface RandomiserState {
  input: string;
  choices: string[];
  removedChoices: string[];
  view?: RandomiserView;
}

interface RandomiserSavedState {
  input: string;
  choices: string[];
  removedChoices?: string[];
  view?: RandomiserView;
}

export interface RandomiserProps {
  savedState?: RandomiserSavedState;
  onStateChange?: (state: RandomiserState) => void;
}

