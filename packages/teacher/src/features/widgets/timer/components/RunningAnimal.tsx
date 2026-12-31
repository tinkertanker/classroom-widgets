import React, { useEffect, useRef, useState } from 'react';
import { useWorkspaceStore } from '../../../../store/workspaceStore';
import { animalProgram, drawAnimal, sculptAhead } from '../../../scene3d/animals';
import { ANIMALS, type AnimalName, type Pose } from '../../../scene3d/animalModels';
import { canPaint, compile, paint } from '../../../scene3d/stage';
import { prefersReducedMotion } from '../../../scene3d/webgl';

const FRAMES = 12;
const STRIDE_MS = 480;

/** How high each animal bounds, and how far it rocks from foot to foot. */
const GAITS: Record<AnimalName, [bound: number, sway: number]> = {
  cat: [0.42, 0], dog: [0.42, 0], bunny: [0.62, 0], panda: [0.24, 0.12],
  penguin: [0.12, 0.24], elephant: [0.2, 0.1], frog: [0.7, 0], chick: [0.3, 0.12]
};

/** One stride, from 0 to 1. Off the coloured arc it runs wide-eyed with its arms in the air. */
function stride(name: AnimalName, at: number, isScared: boolean): Pose {
  const [bound, sway] = GAITS[name];
  const landed = 0.24, flight = Math.max(at - landed, 0) / (1 - landed);
  const onGround = Math.sin(Math.PI * Math.min(at / landed, 1)), inAir = Math.sin(Math.PI * flight);
  const turn = Math.sin(at * Math.PI * 2), flap = Math.sin(at * Math.PI * 4);
  return {
    // Three quarters on, facing the way it runs.
    spin: 1.1 + (ANIMALS[name].facing ?? 0.42),
    // A little above the ground, or leaning forward dips its toes out of the frame.
    y: 0.08 + bound * 4 * flight * (1 - flight),
    squash: 0.2 * onGround - 0.1 * inAir,
    roll: 0.12 - 0.2 * turn,
    lean: sway * turn,
    ...(isScared
      ? { arms: [-0.5, 0, 1.9 + 0.35 * flap], ears: [-0.2, 0, 0.3 * flap], head: [-0.25, 0, 0.1 * flap], blink: -0.45 }
      : { arms: [-0.5 - 0.7 * turn, 0, 0.3 + 0.3 * inAir], ears: [-0.45 * inAir, 0, 0], head: [-0.1 + 0.1 * turn, 0, 0] }),
    tail: name === 'elephant' ? [0.25 * turn, 0, 0] : [0, 0, 0.4 * flap]
  };
}

export interface RunningAnimalProps {
  animal: AnimalName;
  isScared: boolean;
  onUnavailable: () => void;
}

/**
 * A 3D animal for the timer's ring. A timer can run all lesson, so its stride
 * is drawn once, frame by frame, onto a strip, and the compositor then steps
 * through the strip without any script or WebGL.
 */
const RunningAnimal: React.FC<RunningAnimalProps> = ({ animal, isScared, onUnavailable }) => {
  const theme = useWorkspaceStore((state) => state.theme);
  const zoom = useWorkspaceStore((state) => state.scale) || 1;
  const cellRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState(0);
  // The last animal keeps running until the next one is drawn.
  const [isDrawn, setIsDrawn] = useState(false);

  useEffect(() => {
    const density = Math.min((devicePixelRatio || 1) * zoom, 2);
    // In coarse steps, so dragging the widget's corner redraws the strip rarely.
    const observer = new ResizeObserver(([{ contentRect }]) => setSize(Math.min(Math.ceil(contentRect.width * density / 64) * 64, 256)));
    observer.observe(cellRef.current!);
    return () => observer.disconnect();
  }, [zoom]);

  useEffect(() => {
    if (!size) return;
    let current = true;
    void (async () => {
      // A shader that fails to compile is reported by canPaint.
      await Promise.all([compile(animalProgram).catch(() => {}), sculptAhead(animal)]);
      if (!current) return;
      if (!canPaint(animalProgram)) { onUnavailable(); return; }
      const frame = Object.assign(document.createElement('canvas'), { width: size, height: size });
      const strip = Object.assign(document.createElement('canvas'), { width: size * FRAMES, height: size * 2 });
      for (let i = 0; i < FRAMES * 2; i++) {
        paint(frame, (stage, width, height) => drawAnimal(stage, width, height, animal, stride(animal, (i % FRAMES) / FRAMES, i >= FRAMES), theme));
        strip.getContext('2d')!.drawImage(frame, (i % FRAMES) * size, Math.floor(i / FRAMES) * size);
        // Spread out, so that starting a timer never holds up the page.
        await new Promise((done) => { setTimeout(done); });
        if (!current) return;
      }
      const shown = stripRef.current!;
      shown.width = strip.width;
      shown.height = strip.height;
      shown.getContext('2d')!.drawImage(strip, 0, 0);
      setIsDrawn(true);
    })();
    return () => { current = false; };
  }, [animal, theme, size, onUnavailable]);

  useEffect(() => {
    if (prefersReducedMotion()) return;
    const steps = stripRef.current!.animate(
      [{ transform: 'translateX(0)' }, { transform: 'translateX(-100%)' }],
      { duration: STRIDE_MS, iterations: Infinity, easing: `steps(${FRAMES})` }
    );
    return () => steps.cancel();
  }, []);

  return (
    <div ref={cellRef} className="absolute inset-0 overflow-hidden">
      <canvas
        ref={stripRef}
        aria-hidden="true"
        className="absolute left-0 max-w-none"
        style={{ width: `${FRAMES * 100}%`, height: '200%', top: isScared ? '-100%' : 0, opacity: isDrawn ? 1 : 0 }}
      />
    </div>
  );
};

export default RunningAnimal;
