import React, { lazy, Suspense, useCallback, useRef, useState } from 'react';
import { useWorkspaceStore } from '../../../store/workspaceStore';
import { AnimalStill, animalLabels, STILL_SIZE, type AnimalType } from './AnimalPicture';

const LiveAnimal = lazy(() => import('./LiveAnimal'));

const AnimalSticker: React.FC<{ type: AnimalType }> = ({ type }) => {
  // An animal is a picture until someone reaches for it, so a board full of
  // them loads as fast as a board of flat stickers.
  const [isAwake, setIsAwake] = useState(false);
  const [isDrawn, setIsDrawn] = useState(false);
  const [pokes, setPokes] = useState(0);
  const pressedAt = useRef({ x: 0, y: 0 });
  const zoom = useWorkspaceStore((state) => state.scale) || 1;
  const wake = () => setIsAwake(true);
  const poke = () => {
    wake();
    setPokes((count) => count + 1);
  };
  // An animal too large for its picture to stay sharp is drawn at once.
  const measure = useCallback((element: HTMLDivElement | null) => {
    if (element && element.offsetWidth * zoom * devicePixelRatio > STILL_SIZE * 1.25) setIsAwake(true);
  }, [zoom]);

  return (
    // Not a <button>: the board does not let one be dragged.
    <div
      ref={measure}
      role="button"
      tabIndex={0}
      aria-label={`${animalLabels[type]} sticker`}
      title="Click to see a trick"
      className="relative w-full h-full rounded-2xl cursor-pointer origin-bottom transition-transform duration-100 motion-safe:active:scale-y-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sage-500"
      onPointerEnter={wake}
      onFocus={wake}
      onPointerDown={(event) => {
        wake();
        pressedAt.current = { x: event.clientX, y: event.clientY };
      }}
      onClick={(event) => {
        event.stopPropagation(); // Prevent widget selection
        // The click that ends a drag is not a poke.
        if (event.detail === 0 || Math.hypot(event.clientX - pressedAt.current.x, event.clientY - pressedAt.current.y) < 5) poke();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        if (!event.repeat) poke();
      }}
    >
      {!isDrawn && <AnimalStill type={type} />}
      {isAwake && (
        <Suspense fallback={null}>
          <LiveAnimal type={type} pokes={pokes} onDrawn={() => setIsDrawn(true)} />
        </Suspense>
      )}
    </div>
  );
};

export default AnimalSticker;
