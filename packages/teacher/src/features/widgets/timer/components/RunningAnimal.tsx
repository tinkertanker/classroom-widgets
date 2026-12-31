import React, { useEffect, useRef, useState } from 'react';
import { useWorkspaceStore } from '../../../../store/workspaceStore';
import type { AnimalName } from '../../../scene3d/animalModels';
import { drawRunner, prepareRunner } from '../../../scene3d/runners';
import { paint } from '../../../scene3d/stage';

const FRAMES = 12;
const STRIDE_MS = 480;

export interface RunningAnimalProps {
  animal: AnimalName;
  isScared: boolean;
  /** Stands instead of striding, for reduced motion. */
  isStill: boolean;
  onDrawn: () => void;
  onUnavailable: () => void;
}

/**
 * A 3D animal for the timer's ring. A timer can run all lesson, so its stride
 * is drawn once, frame by frame, onto a strip, and the compositor then steps
 * through the strip without any script or WebGL. The strip is shown as an image,
 * because a canvas on screen makes Chrome update the page on every frame.
 */
const RunningAnimal: React.FC<RunningAnimalProps> = ({ animal, isScared, isStill, onDrawn, onUnavailable }) => {
  const theme = useWorkspaceStore((state) => state.theme);
  const zoom = useWorkspaceStore((state) => state.scale) || 1;
  const cellRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLImageElement>(null);
  const [size, setSize] = useState(0);
  const isSizedRef = useRef(false);
  // The last animal keeps running until the next one is drawn.
  const [stripUrl, setStripUrl] = useState<string>();
  useEffect(() => () => { if (stripUrl) URL.revokeObjectURL(stripUrl); }, [stripUrl]);

  useEffect(() => {
    const density = Math.min((devicePixelRatio || 1) * zoom, 2);
    let settled: ReturnType<typeof setTimeout> | undefined;
    // Drawn at the exact size it is shown, or it blurs. While the widget's
    // corner is dragged, the last strip is stretched.
    const observer = new ResizeObserver(([{ contentRect }]) => {
      clearTimeout(settled);
      const show = () => setSize(Math.min(Math.round(contentRect.width * density), 256));
      if (isSizedRef.current) settled = setTimeout(show, 250);
      else show();
      isSizedRef.current = true;
    });
    observer.observe(cellRef.current!);
    return () => { observer.disconnect(); clearTimeout(settled); };
  }, [zoom]);

  useEffect(() => {
    if (!size) return;
    let current = true;
    void (async () => {
      const canDraw = await prepareRunner(animal);
      if (!current) return;
      if (!canDraw) { onUnavailable(); return; }
      const frame = Object.assign(document.createElement('canvas'), { width: size, height: size });
      const strip = Object.assign(document.createElement('canvas'), { width: size * FRAMES, height: size * 2 });
      let since = performance.now();
      for (let i = 0; i < FRAMES * 2; i++) {
        paint(frame, (stage, width, height) => drawRunner(stage, width, height, animal, (i % FRAMES) / FRAMES, i >= FRAMES, theme));
        strip.getContext('2d')!.drawImage(frame, (i % FRAMES) * size, Math.floor(i / FRAMES) * size);
        // Spread out, so that starting a timer never holds up the page.
        if (performance.now() - since > 6) {
          await new Promise((done) => { setTimeout(done); });
          if (!current) return;
          since = performance.now();
        }
      }
      const file = await new Promise<Blob | null>((done) => { strip.toBlob(done); });
      if (!current) return;
      if (!file) { onUnavailable(); return; }
      const url = URL.createObjectURL(file);
      // Decoded first, so that the new animal replaces the last one at once.
      await Object.assign(new Image(), { src: url }).decode().catch(() => {});
      if (!current) { URL.revokeObjectURL(url); return; }
      setStripUrl(url);
      onDrawn();
    })();
    return () => { current = false; };
  }, [animal, theme, size, onDrawn, onUnavailable]);

  useEffect(() => {
    if (isStill) return;
    const steps = stripRef.current!.animate(
      [{ transform: 'translateX(0)' }, { transform: 'translateX(-100%)' }],
      { duration: STRIDE_MS, iterations: Infinity, easing: `steps(${FRAMES})` }
    );
    return () => steps.cancel();
  }, [isStill]);

  return (
    <div ref={cellRef} className="absolute inset-0 overflow-hidden">
      <img
        ref={stripRef}
        src={stripUrl}
        alt=""
        draggable={false}
        className="absolute left-0 top-0 max-w-none"
        style={{ width: `${FRAMES * 100}%`, height: '200%', translate: isScared ? '0 -50%' : undefined, opacity: stripUrl ? 1 : 0 }}
      />
    </div>
  );
};

export default RunningAnimal;
