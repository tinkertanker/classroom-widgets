import React, { createContext, useContext } from 'react';

// Loaded on demand: most sessions never celebrate anything.
const loadConfetti = () => import('../features/scene3d/confetti');

interface ConfettiContextType {
  triggerConfetti: (element?: HTMLElement | null) => void;
  /** Fetches the confetti ahead of time, so that it lands on the beat. */
  prepareConfetti: () => void;
}

const ConfettiContext = createContext<ConfettiContextType | undefined>(undefined);

export const useConfetti = () => {
  const context = useContext(ConfettiContext);
  if (!context) {
    throw new Error('useConfetti must be used within a ConfettiProvider');
  }
  return context;
};

const confetti: ConfettiContextType = {
  triggerConfetti: (element) => {
    const rect = element?.getBoundingClientRect();
    const x = rect ? rect.left + rect.width / 2 : innerWidth / 2;
    const y = rect ? rect.top : innerHeight / 2;
    void loadConfetti().then(({ popConfetti }) => {
      if (!popConfetti(x, y, 0, element)) {
        void import('../features/scene3d/flatConfetti').then(({ popFlatConfetti }) => popFlatConfetti(x, y));
      }
    });
  },
  prepareConfetti: () => {
    void loadConfetti().then(({ prepareConfetti }) => prepareConfetti());
  }
};

export const ConfettiProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <ConfettiContext.Provider value={confetti}>{children}</ConfettiContext.Provider>
);
