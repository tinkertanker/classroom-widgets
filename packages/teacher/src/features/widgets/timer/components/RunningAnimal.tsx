import React, { useEffect, useRef, useState } from 'react';
import { useWorkspaceStore } from '../../../../store/workspaceStore';
import type { AnimalName } from '../../../scene3d/animalModels';
import { animatedPng } from '../../../scene3d/animatedPng';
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
 * is drawn once, calm and startled, into two looping images that the browser
 * plays without script, WebGL or a second CSS animation.
 */
const RunningAnimal: React.FC<RunningAnimalProps> = ({ animal, isScared, isStill, onDrawn, onUnavailable }) => {
  const theme = useWorkspaceStore((state) => state.theme);
  const zoom = useWorkspaceStore((state) => state.scale) || 1;
  const cellRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(0);
  const isSizedRef = useRef(false);
  // The last animal keeps running until the next one is drawn.
  const [art, setArt] = useState<string[]>([]);
  useEffect(() => () => art.forEach((url) => URL.revokeObjectURL(url)), [art]);

  useEffect(() => {
    const density = Math.min((devicePixelRatio || 1) * zoom, 2);
    let settled: ReturnType<typeof setTimeout> | undefined;
    // Drawn at the exact size it is shown, or it blurs. While the widget's
    // corner is dragged, the last picture is stretched.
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
      const count = isStill ? 1 : FRAMES;
      const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
      const context = canvas.getContext('2d', { willReadFrequently: true })!;
      const frames: ImageData[] = [];
      let since = performance.now();
      for (let i = 0; i < count * 2; i++) {
        paint(canvas, (stage, width, height) => drawRunner(stage, width, height, animal, (i % count) / count, i >= count, theme));
        frames.push(context.getImageData(0, 0, size, size));
        // Spread out, so that starting a timer never holds up the page.
        if (performance.now() - since > 6) {
          await new Promise((done) => { setTimeout(done); });
          if (!current) return;
          since = performance.now();
        }
      }
      const urls = await Promise.all([frames.slice(0, count), frames.slice(count)].map(async (stride) => {
        const url = URL.createObjectURL(await animatedPng(stride, STRIDE_MS / FRAMES));
        // Decoded first, so that the new animal replaces the last one at once.
        await Object.assign(new Image(), { src: url }).decode();
        return url;
      })).catch(() => null);
      if (!current) { urls?.forEach((url) => URL.revokeObjectURL(url)); return; }
      if (!urls) { onUnavailable(); return; }
      setArt(urls);
      onDrawn();
    })();
    return () => { current = false; };
  }, [animal, theme, size, isStill, onDrawn, onUnavailable]);

  return (
    <div ref={cellRef} className="absolute inset-0">
      {art.map((url, i) => (
        <img
          key={i}
          src={url}
          alt=""
          draggable={false}
          className="absolute inset-0 h-full w-full max-w-none"
          style={{ visibility: isScared === Boolean(i) ? 'visible' : 'hidden' }}
        />
      ))}
    </div>
  );
};

export default RunningAnimal;
