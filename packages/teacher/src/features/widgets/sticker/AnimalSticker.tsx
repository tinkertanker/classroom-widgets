import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useWorkspaceStore } from '../../../store/workspaceStore';
import { animalLabels, type AnimalType } from './CustomStickerIcons';

// Pictures of the animals at rest, drawn by `packages/teacher/scripts/animalPictures.mjs`.
const stills = import.meta.glob<string>('./animals/*.webp', { eager: true, query: '?url&no-inline', import: 'default' });
const STILL_SIZE = 320;
const loadLiveAnimal = () => import('./LiveAnimal');
const LiveAnimal = lazy(loadLiveAnimal);
const HOVER_MS = 80;
/** After a board has loaded, its animals get ready to be tapped. */
const REHEARSE_MS = 3000;

const AnimalSticker: React.FC<{ type: AnimalType }> = ({ type }) => {
  // An animal is a picture until someone reaches for it, so a board full of
  // them loads as fast as a board of flat stickers.
  const [isAwake, setIsAwake] = useState(false);
  const [isDrawn, setIsDrawn] = useState(false);
  const [pokes, setPokes] = useState(0);
  const pressedAt = useRef({ x: 0, y: 0 });
  const zoom = useWorkspaceStore((state) => state.scale) || 1;
  const theme = useWorkspaceStore((state) => state.theme);
  const hover = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(hover.current), []);
  const box = useRef<HTMLDivElement>(null);
  const wake = () => setIsAwake(true);
  const poke = () => {
    wake();
    setPokes((count) => count + 1);
  };
  // The click that ends a drag is not a poke.
  const isStill = (event: React.MouseEvent) =>
    Math.hypot(event.clientX - pressedAt.current.x, event.clientY - pressedAt.current.y) < 5;
  // An animal too large for its picture to stay sharp is drawn at once.
  useEffect(() => {
    if (box.current!.offsetWidth * Math.min(zoom * devicePixelRatio, 2) > STILL_SIZE * 1.25) setIsAwake(true);
  }, [zoom]);
  useEffect(() => {
    const timer = setTimeout(() => { void loadLiveAnimal().then(({ prepareAnimal }) => prepareAnimal(type)); }, REHEARSE_MS);
    return () => clearTimeout(timer);
  }, [type]);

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
        void loadLiveAnimal().then(({ prepareAnimal }) => prepareAnimal(type));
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
      {isAwake && (
        <Suspense fallback={null}>
          <LiveAnimal type={type} pokes={pokes} onDrawn={() => setIsDrawn(true)} />
        </Suspense>
      )}
      {/* The picture fades over the live animal, which stands in the same pose behind it. */}
      <img
        src={stills[`./animals/${type}-${theme === 'dark' ? 'dark' : 'light'}.webp`]}
        alt=""
        draggable={false}
        className={`relative w-full h-full transition-opacity duration-150 ${isDrawn ? 'opacity-0' : ''}`}
      />
    </div>
  );
};

export default AnimalSticker;
