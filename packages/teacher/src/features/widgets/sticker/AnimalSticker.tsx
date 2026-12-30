import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useWorkspaceStore } from '../../../store/workspaceStore';
import { AnimalStill, animalLabels, STILL_SIZE, type AnimalType } from './AnimalPicture';

const loadLiveAnimal = () => import('./LiveAnimal');
const LiveAnimal = lazy(loadLiveAnimal);
const HOVER_MS = 80;

const AnimalSticker: React.FC<{ type: AnimalType }> = ({ type }) => {
  // An animal is a picture until someone reaches for it, so a board full of
  // them loads as fast as a board of flat stickers.
  // Awake, it knows how many device pixels wide it woke, to be sculpted to suit.
  const [pixels, setPixels] = useState(0);
  const [isDrawn, setIsDrawn] = useState(false);
  const [pokes, setPokes] = useState(0);
  const pressedAt = useRef({ x: 0, y: 0 });
  const zoom = useWorkspaceStore((state) => state.scale) || 1;
  const hover = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(hover.current), []);
  const box = useRef<HTMLDivElement>(null);
  const width = useCallback(() => box.current!.offsetWidth * Math.min(zoom * devicePixelRatio, 2), [zoom]);
  const wake = () => setPixels((now) => now || width());
  const poke = () => {
    wake();
    setPokes((count) => count + 1);
  };
  // The click that ends a drag is not a poke.
  const isStill = (event: React.MouseEvent) =>
    Math.hypot(event.clientX - pressedAt.current.x, event.clientY - pressedAt.current.y) < 5;
  // An animal too large for its picture to stay sharp is drawn at once.
  useEffect(() => { if (width() > STILL_SIZE * 1.25) setPixels((now) => now || width()); }, [width]);

  return (
    // Not a <button>: the board does not let one be dragged.
    <div
      ref={box}
      role="button"
      tabIndex={0}
      aria-label={`${animalLabels[type]} sticker`}
      title="Click to see a trick"
      className="relative w-full h-full rounded-2xl cursor-pointer origin-bottom transition-transform duration-100 motion-safe:active:scale-y-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sage-500"
      onPointerEnter={() => { hover.current = setTimeout(wake, HOVER_MS); }}
      onPointerLeave={() => clearTimeout(hover.current)}
      onFocus={(event) => { if (event.currentTarget.matches(':focus-visible')) wake(); }}
      onPointerDown={(event) => {
        // A press may be the start of a drag, which needs only the picture.
        clearTimeout(hover.current);
        void loadLiveAnimal();
        pressedAt.current = { x: event.clientX, y: event.clientY };
      }}
      // Dragging cancels touches, so a tap never becomes a click.
      onPointerUp={(event) => { if (event.pointerType !== 'mouse' && isStill(event)) poke(); }}
      onClick={(event) => {
        event.stopPropagation(); // Prevent widget selection
        const { pointerType } = event.nativeEvent as PointerEvent;
        if (pointerType === 'touch' || pointerType === 'pen') return;
        if (event.detail === 0 || isStill(event)) poke();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        if (!event.repeat) poke();
      }}
    >
      {!isDrawn && <AnimalStill type={type} />}
      {pixels > 0 && (
        <Suspense fallback={null}>
          <LiveAnimal type={type} pixels={pixels} pokes={pokes} onDrawn={() => setIsDrawn(true)} />
        </Suspense>
      )}
    </div>
  );
};

export default AnimalSticker;
