import React, { useLayoutEffect, useRef, useState } from 'react';
import { useWorkspaceStore } from '../../../../store/workspaceStore';
import type { AnimalName } from '../../../scene3d/animalModels';
import { animatedPng } from '../../../scene3d/animatedPng';
import { drawRunner, prepareRunner } from '../../../scene3d/runners';
import { paint } from '../../../scene3d/stage';

const FRAMES = 12;
const STRIDE_MS = 480;

/** The strides drawn last, so that a timer resumes with its animal already there. */
const strides = new Map<string, string[]>();
const MOST_STRIDES = 4;

function keep(key: string, urls: string[]) {
  strides.delete(key);
  strides.set(key, urls);
  if (strides.size <= MOST_STRIDES) return;
  // A picture already on screen stays there without its address.
  const [oldest, unused] = strides.entries().next().value!;
  strides.delete(oldest);
  unused.forEach((url) => URL.revokeObjectURL(url));
}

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

  useLayoutEffect(() => {
    const cell = cellRef.current!;
    const density = Math.min((devicePixelRatio || 1) * zoom, 2);
    let settled: ReturnType<typeof setTimeout> | undefined;
    // Drawn at the exact size it is shown, or it blurs. While the widget's
    // corner is dragged, the last picture is stretched.
    const measure = () => setSize(Math.min(Math.round(parseFloat(getComputedStyle(cell).width) * density), 256));
    if (!isSizedRef.current) measure();
    isSizedRef.current = true;
    const observer = new ResizeObserver(() => {
      clearTimeout(settled);
      settled = setTimeout(measure, 250);
    });
    observer.observe(cell);
    return () => { observer.disconnect(); clearTimeout(settled); };
  }, [zoom]);

  // Before the browser paints, so that a kept stride leaves no frame without a runner.
  useLayoutEffect(() => {
    if (!size) return;
    const key = [animal, theme, size, isStill].join();
    const show = (urls: string[]) => {
      keep(key, urls);
      setArt(urls);
      onDrawn();
    };
    const kept = strides.get(key);
    if (kept) { show(kept); return; }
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
      show(urls);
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
