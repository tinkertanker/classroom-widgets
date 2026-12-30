import React, { useEffect, useRef, useState } from 'react';
import { cn } from '@shared/utils/styles';
import { useWorkspaceStore } from '../../../store/workspaceStore';
import { animalProgram, drawAnimal, HEADROOM, sculptAhead } from '../../scene3d/animals';
import { ANIMALS, blend, PLEASED, type Pose } from '../../scene3d/animalModels';
import { canPaint, compile, useScene } from '../../scene3d/stage';
import { prefersReducedMotion } from '../../scene3d/webgl';
import type { AnimalType } from './CustomStickerIcons';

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

const Tricks: React.FC<{ type: AnimalType; pokes: number; onDrawn: () => void }> = ({ type, pokes, onDrawn }) => {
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

/** Everything a first trick needs, done in slices too short to notice. */
export const prepareAnimal = (type: AnimalType) => Promise.all([compile(animalProgram), sculptAhead(type)]);

/**
 * The living animal, which takes over from its still picture. Each poke starts
 * its next trick, from whatever pose it is in.
 */
const LiveAnimal: React.FC<{ type: AnimalType; pokes: number; onDrawn: () => void }> = (props) => {
  const { type } = props;
  const [isReady, setIsReady] = useState(false);
  useEffect(() => {
    let current = true;
    // Without WebGL the still picture stays.
    void prepareAnimal(type).then(() => { if (current) setIsReady(canPaint(animalProgram)); });
    return () => { current = false; };
  }, [type]);
  return isReady ? <Tricks {...props} /> : null;
};

export default LiveAnimal;
