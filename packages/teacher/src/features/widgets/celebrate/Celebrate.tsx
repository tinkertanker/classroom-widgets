import React, { useState } from 'react';
import { buttons, cn, widgetContainer } from '@shared/utils/styles';

const loadConfetti = () => import('../../scene3d/confetti');
const loadFireworks = () => import('../../scene3d/fireworks');

const button = 'flex-1 min-w-0 rounded-lg flex flex-col items-center justify-center gap-1 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sage-500 active:scale-95 motion-reduce:active:scale-100';

/** Two cannons in the lower corners, or paper squares where there is no WebGL. */
async function fireConfetti() {
  const { popConfetti } = await loadConfetti();
  const corners = [[0, 0.5], [innerWidth, -0.5]];
  if (corners.map(([x, aim]) => popConfetti(x, innerHeight * 0.95, aim)).includes(false)) {
    const { popFlatConfetti } = await import('../../scene3d/flatConfetti');
    popFlatConfetti(innerWidth / 2, innerHeight / 2);
  }
}

const Celebrate: React.FC = () => {
  const [isShowing, setIsShowing] = useState(false);

  const fireFireworks = async () => {
    const { launchFireworks } = await loadFireworks();
    if (launchFireworks(() => setIsShowing(false))) setIsShowing(true);
    else await fireConfetti();
  };

  return (
    <div
      className={widgetContainer}
      // The first press should not wait for the download.
      onPointerEnter={() => { void loadConfetti(); void loadFireworks(); }}
    >
      <div className="flex-1 flex gap-2 p-3">
        <button type="button" className={cn(buttons.primary, button)} onClick={() => void fireConfetti()}>
          <span className="text-3xl" aria-hidden="true">🎉</span>
          Confetti
        </button>
        <button type="button" className={cn(buttons.primary, button)} onClick={() => void fireFireworks()}>
          <span className="text-3xl" aria-hidden="true">🎆</span>
          {isShowing ? 'One more!' : 'Fireworks'}
        </button>
      </div>
    </div>
  );
};

export default Celebrate;
