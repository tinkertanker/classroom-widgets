import React, { useEffect, useRef, useState } from 'react';
import { cn } from '@shared/utils/styles';
import { useWorkspaceStore } from '../../../store/workspaceStore';
import { drawAnimal, HEADROOM, prepareAnimal } from '../../scene3d/animals';
import { ANIMALS, blend, PLEASED, type Pose } from '../../scene3d/animalModels';
import { canPaint, useScene } from '../../scene3d/stage';
import { prefersReducedMotion } from '../../scene3d/webgl';
import { AnimalPicture, animalLabels, type AnimalType } from './AnimalPicture';

const BLEND_SECONDS = 0.12;
const PLEASED_MS = 1200;

// The canvas is larger than the sticker, so a jump is not cut off by its box.
const canvasClass = 'absolute bottom-0 max-w-none pointer-events-none transition-opacity duration-150';
const canvasStyle = { width: `${HEADROOM * 100}%`, height: `${HEADROOM * 100}%`, left: `${(1 - HEADROOM) * 50}%` };

const PleasedAnimal: React.FC<{ type: AnimalType; isShown: boolean }> = ({ type, isShown }) => {
  const theme = useWorkspaceStore((state) => state.theme);
  const { canvasRef, wake } = useScene((stage, width, height) => {
    drawAnimal(stage, width, height, type, PLEASED, theme);
    return false;
  });
  useEffect(wake, [wake, theme]);
  return <canvas ref={canvasRef} className={cn(canvasClass, !isShown && 'opacity-0')} style={canvasStyle} aria-hidden="true" />;
};

/** The living animal. Each poke starts its next trick, from whatever pose it is in. */
const Animal: React.FC<{ type: AnimalType; pokes: number; onDrawn: () => void }> = ({ type, pokes, onDrawn }) => {
  const theme = useWorkspaceStore((state) => state.theme);
  // Under reduced motion a poke fades to a pleased pose and back instead.
  const [isPleased, setIsPleased] = useState<boolean>();
  const motion = useRef<{ startedAt: number; from: Pose; pose: Pose; trick: number }>({
    startedAt: -Infinity, from: {}, pose: {}, trick: 0
  }).current;

  const { canvasRef, wake } = useScene((stage, width, height, now) => {
    const [seconds, at] = ANIMALS[type].moves[motion.trick];
    const time = Math.max(now - motion.startedAt, 0) / 1000;
    motion.pose = time >= seconds ? {}
      : time < BLEND_SECONDS ? blend(motion.from, at(time), time / BLEND_SECONDS)
        : at(time);
    drawAnimal(stage, width, height, type, motion.pose, theme);
    onDrawn();
    return time < seconds;
  });

  useEffect(wake, [wake, theme]);
  useEffect(() => {
    if (!pokes) return;
    if (prefersReducedMotion()) {
      setIsPleased(true);
      const timer = setTimeout(() => setIsPleased(false), PLEASED_MS);
      return () => clearTimeout(timer);
    }
    // A half-finished turn carries on by the shorter way round.
    const spin = motion.pose.spin ?? 0;
    motion.from = { ...motion.pose, spin: spin - Math.round(spin / (Math.PI * 2)) * Math.PI * 2 };
    motion.trick = pokes % ANIMALS[type].moves.length;
    motion.startedAt = performance.now();
    wake();
  }, [pokes, type, motion, wake]);

  return (
    <>
      <canvas ref={canvasRef} className={cn(canvasClass, isPleased && 'opacity-0')} style={canvasStyle} aria-hidden="true" />
      {isPleased !== undefined && <PleasedAnimal type={type} isShown={isPleased} />}
    </>
  );
};

const AnimalSticker: React.FC<{ type: AnimalType }> = ({ type }) => {
  const [isReady, setIsReady] = useState(false);
  const [isDrawn, setIsDrawn] = useState(false);
  const [pokes, setPokes] = useState(0);
  const pressedAt = useRef({ x: 0, y: 0 });

  useEffect(() => {
    let current = true;
    setIsReady(false);
    setIsDrawn(false);
    // Without WebGL the still picture stays.
    void prepareAnimal(type).then(() => { if (current) setIsReady(canPaint()); });
    return () => { current = false; };
  }, [type]);

  const poke = () => setPokes((count) => count + 1);

  return (
    // Not a <button>: the board does not let one be dragged.
    <div
      role="button"
      tabIndex={0}
      aria-label={`${animalLabels[type]} sticker`}
      title="Click to see a trick"
      className="relative w-full h-full rounded-2xl cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sage-500"
      onPointerDown={(event) => { pressedAt.current = { x: event.clientX, y: event.clientY }; }}
      onClick={(event) => {
        event.stopPropagation(); // Prevent widget selection
        // The click that ends a drag is not a poke.
        if (Math.hypot(event.clientX - pressedAt.current.x, event.clientY - pressedAt.current.y) < 5) poke();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        if (!event.repeat) poke();
      }}
    >
      {!isDrawn && <AnimalPicture type={type} className="w-full h-full" />}
      {isReady && <Animal key={type} type={type} pokes={pokes} onDrawn={() => setIsDrawn(true)} />}
    </div>
  );
};

export default AnimalSticker;
