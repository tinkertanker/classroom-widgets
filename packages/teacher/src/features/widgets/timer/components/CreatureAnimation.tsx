import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '@shared/utils/styles';
import { ANIMAL_CREATURES, FLAT_CREATURES, flatStandIn, isAnimal, type CreatureId } from './creatures';
import type { RunningAnimalProps } from './RunningAnimal';

// If its code cannot be fetched, a flat creature runs and the timer carries on.
const Missing: React.FC<{ onUnavailable: () => void }> = ({ onUnavailable }) => {
  useEffect(onUnavailable, [onUnavailable]);
  return null;
};
const RunningAnimal = lazy<React.FC<RunningAnimalProps>>(() => import('./RunningAnimal').catch(() => ({ default: Missing })));

interface CreatureAnimationProps {
  progress: number;
  creature: CreatureId;
  onCreatureClick?: () => void;
}

// A speedFactor of 1 laps the ring every 3 s.
const DEGREES_PER_SECOND = 120;
// Wake just after the runner crosses an arc end so the art is checked past it.
const ARC_CROSSING_MARGIN_MS = 4;

export const isCreatureOnColoredArc = (angle: number, progress: number): boolean => {
  if (progress === 0) {
    return false;
  }

  if (progress >= 0.9999) {
    return true;
  }

  let creatureAngleInArcCoords = (angle - 90) % 360;
  if (creatureAngleInArcCoords < 0) {
    creatureAngleInArcCoords += 360;
  }

  const arcStartAngle = 270;
  let angleFromStart = creatureAngleInArcCoords - arcStartAngle;
  if (angleFromStart < 0) {
    angleFromStart += 360;
  }

  return angleFromStart <= progress * 360;
};

/** Milliseconds until the runner next crosses an end of the coloured arc, or null if it never will. */
export const msUntilArcCrossing = (angle: number, progress: number, speedFactor: number): number | null => {
  if (progress === 0 || progress >= 0.9999) {
    return null;
  }

  // Same position as isCreatureOnColoredArc: degrees from the top, and the
  // runner moves toward smaller values. On the arc it next leaves past the
  // top (0°); off the arc it next reaches the far end of the arc.
  const position = ((angle % 360) + 360) % 360;
  const arcEnd = progress * 360;
  const degrees = position <= arcEnd ? position : position - arcEnd;
  return (degrees / (DEGREES_PER_SECOND * speedFactor)) * 1000 + ARC_CROSSING_MARGIN_MS;
};

const runnerAngle = (animation: Animation | null): number => {
  const elapsed = animation?.currentTime;
  return typeof elapsed === 'number' ? -(elapsed / 1000) * DEGREES_PER_SECOND : 0;
};

export const CreatureAnimation: React.FC<CreatureAnimationProps> = React.memo(
  ({ progress, creature, onCreatureClick }) => {
    // Without WebGL a flat creature runs in each 3D animal's place.
    const [has3D, setHas3D] = useState(true);
    const animal = has3D && isAnimal(creature) ? creature : null;
    const flat = FLAT_CREATURES[isAnimal(creature) ? flatStandIn(creature) : creature];
    const { name, speedFactor } = animal ? ANIMAL_CREATURES[animal] : flat;
    const runnerRef = useRef<HTMLDivElement>(null);
    const turnOff3D = useCallback(() => setHas3D(false), []);
    const animationRef = useRef<Animation | null>(null);
    const artOnColoredArcRef = useRef(isCreatureOnColoredArc(0, progress));
    const [isOnColoredArc, setIsOnColoredArc] = useState(artOnColoredArcRef.current);

    // The compositor turns the runner, so no script runs per frame. The
    // animation's current time is where the runner is drawn.
    useEffect(() => {
      const runner = runnerRef.current;
      if (!runner || typeof runner.animate !== 'function') {
        return;
      }

      const animation = runner.animate(
        [{ transform: 'rotate(0deg)' }, { transform: 'rotate(-360deg)' }],
        { duration: (360 / DEGREES_PER_SECOND) * 1000, iterations: Infinity, easing: 'linear' }
      );
      animationRef.current = animation;
      return () => {
        animation.cancel();
        animationRef.current = null;
      };
    }, []);

    // Changing the playback rate keeps the current position, so switching to
    // a creature with a different speedFactor mid-run doesn't make the runner jump.
    useEffect(() => {
      const animation = animationRef.current;
      if (!animation) {
        return;
      }
      if (typeof animation.updatePlaybackRate === 'function') {
        animation.updatePlaybackRate(speedFactor);
      } else {
        animation.playbackRate = speedFactor;
      }
    }, [speedFactor]);

    // Swap calm/shocked art when the runner crosses an end of the coloured
    // arc, waking only at those crossings and when the arc shrinks.
    useEffect(() => {
      let timeout: ReturnType<typeof setTimeout> | undefined;
      let active = true;
      const update = () => {
        if (!active) {
          return;
        }
        const animation = animationRef.current;
        const angle = runnerAngle(animation);
        const nextArtOnColoredArc = isCreatureOnColoredArc(angle, progress);
        // Only set state on a change: the countdown re-plans this every second.
        if (nextArtOnColoredArc !== artOnColoredArcRef.current) {
          artOnColoredArcRef.current = nextArtOnColoredArc;
          setIsOnColoredArc(nextArtOnColoredArc);
        }
        // Without an animation the runner stays at the top, so the art never
        // changes. A pending animation holds its time until it starts.
        if (!animation) {
          return;
        }
        if (animation.pending) {
          animation.ready.then(update, () => {});
          return;
        }
        const delay = msUntilArcCrossing(angle, progress, speedFactor);
        if (delay !== null) {
          timeout = setTimeout(update, delay);
        }
      };
      update();
      return () => {
        active = false;
        clearTimeout(timeout);
      };
    }, [progress, speedFactor]);

    const StateArt = isOnColoredArc ? flat.Calm : flat.Shocked;
    const clickProps = onCreatureClick && {
      className: 'no-drag',
      style: { pointerEvents: 'auto', cursor: 'pointer' } as const,
      onClick: onCreatureClick,
      onKeyDown: (event: React.KeyboardEvent) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onCreatureClick();
        }
      },
      role: 'button',
      tabIndex: 0,
      'aria-label': `Timer runner: ${name}. Click to change creature.`
    };

    // The runner is its own layer over the timer face, and an animated
    // transform turns it about the centre, which needs no layout or repaint,
    // unlike turning an element inside the face's SVG.
    return (
      <div
        ref={runnerRef}
        className="absolute inset-0 pointer-events-none"
        style={{ transform: 'rotate(0deg)', containerType: 'size' }}
      >
        {animal ? (
          // Sized in the face's units, of which its shorter side has 100. The
          // animal runs on the inside of the ring, so at the top it is upside down.
          <div className="absolute left-1/2" style={{ width: '22cqmin', height: '22cqmin', top: 'calc(50% - 43cqmin)', transform: 'translateX(-50%) rotate(180deg)' }}>
            <Suspense fallback={null}>
              <RunningAnimal animal={animal} isScared={!isOnColoredArc} onUnavailable={turnOff3D} />
            </Suspense>
            {/* As large as the flat creatures' hit area, and as far from the digits, which pause the timer. */}
            <div {...clickProps} className={cn('absolute inset-x-[11%] bottom-0 h-[78%] rounded-full', clickProps?.className)} />
          </div>
        ) : (
          <svg className="h-full w-full" viewBox="0 0 100 100">
            {/* Anchor sits 5 units inside the ring stroke so the runner rides the track. */}
            <g transform="translate(50, 13) scale(0.9, -0.9)" {...clickProps}>
              {/* Invisible hit area — the drawn shapes are too thin to be a fair click target. */}
              {onCreatureClick && <circle cx="0" cy="-1" r="9.5" fill="transparent" />}
              <StateArt />
            </g>
          </svg>
        )}
      </div>
    );
  }
);
