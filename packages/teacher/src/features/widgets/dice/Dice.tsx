import React, { useEffect, useRef, useState } from 'react';
import { FaDiceFive, FaMinus, FaPlus } from 'react-icons/fa6';
import { useWidgetState } from '@shared/hooks/useWidgetState';
import { buttons, cn, widgetContainer, widgetWrapper } from '@shared/utils/styles';
import { WidgetControlBar } from '../shared/components';
import { canPaint, useScene } from '../../scene3d/stage';
import { diceProgram, drawDice } from '../../scene3d/dice';
import { layOutDice, throwDice } from '../../scene3d/diceThrow';
import { prefersReducedMotion } from '../../scene3d/webgl';
import { knock, readySound } from '../../scene3d/sound';

interface DiceState {
  /** The numbers last rolled, one for each die on the tray. */
  values: number[];
  hasRolled: boolean;
}

interface DiceProps {
  savedState?: DiceState;
  onStateChange?: (state: DiceState) => void;
}

const MOST_DICE = 6;
const FIRST: DiceState = { values: [5, 3], hasRolled: false };
/** A board saved by hand or by another version may hold anything. */
const isValid = ({ values }: DiceState) => Array.isArray(values) && values.length > 0 && values.length <= MOST_DICE
  && values.every((value) => Number.isInteger(value) && value >= 1 && value <= 6);
const roll = () => 1 + Math.floor(Math.random() * 6);
const stepper = 'p-2 rounded hover:bg-warm-gray-100 dark:hover:bg-warm-gray-700 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sage-500';

const Dice: React.FC<DiceProps> = ({ savedState, onStateChange }) => {
  const { state: { values, hasRolled }, setState } = useWidgetState<DiceState>({
    initialState: FIRST, savedState: savedState && isValid(savedState) ? savedState : undefined, onStateChange
  });
  const [works] = useState(() => canPaint(diceProgram));
  const [isRolling, setIsRolling] = useState(false);
  const [thrown, setThrown] = useState(() => layOutDice(values, hasRolled));
  // Minus infinity is a throw that was over long ago, so the dice just lie there.
  const motion = useRef({ startedAt: -Infinity, heard: 0 }).current;

  const { canvasRef, wake } = useScene((stage, width, height, now) => {
    const time = Math.min(Math.max(now - motion.startedAt, 0) / 1000, thrown.seconds);
    for (; isRolling && thrown.hits[motion.heard]?.time <= time; motion.heard++) knock(thrown.hits[motion.heard].force);
    drawDice(stage, width, height, thrown, time);
    return time < thrown.seconds;
  });

  useEffect(wake, [wake, thrown]);

  // The numbers are drawn before the throw, and a timer ends it, so neither
  // depends on how fast or whether the machine shows it.
  useEffect(() => {
    if (!isRolling) return;
    const timer = setTimeout(() => setIsRolling(false), motion.startedAt === -Infinity ? 250 : thrown.seconds * 1000);
    return () => clearTimeout(timer);
  }, [isRolling, thrown, motion]);

  const show = (next: number[], rolls: boolean) => {
    const still = !rolls || !works || prefersReducedMotion();
    if (!still) readySound();
    setThrown(still ? layOutDice(next, rolls) : throwDice(next));
    Object.assign(motion, { startedAt: still ? -Infinity : performance.now(), heard: 0 });
    setState({ values: next, hasRolled: rolls });
    setIsRolling(rolls);
  };

  const total = values.reduce((sum, value) => sum + value, 0);
  const result = values.length > 1 ? `${values.join(' + ')} = ` : '';
  const isShown = hasRolled && !isRolling;

  return (
    <div className={widgetWrapper}>
      <div className={cn(widgetContainer, 'relative [container-type:size]')}>
        {works ? (
          <canvas
            ref={canvasRef}
            className={cn('w-full flex-1 min-h-0', isRolling && motion.startedAt === -Infinity && 'animate-[fade-in_250ms_ease-out]')}
            aria-hidden="true"
          />
        ) : (
          <div className="flex-1 flex items-center justify-center gap-2 text-[min(18cqw,40cqh)] leading-none" aria-hidden="true">
            {values.map((value, die) => <span key={die}>{hasRolled ? String.fromCodePoint(0x267f + value) : '?'}</span>)}
          </div>
        )}
        <div
          className="flex items-baseline justify-center gap-2 pb-1 text-warm-gray-800 dark:text-warm-gray-100 whitespace-nowrap"
          style={{ height: 'max(44px, 22cqh)' }}
          data-testid="dice-total"
          aria-hidden="true"
        >
          {!hasRolled && !isRolling && (
            <span className="font-medium text-warm-gray-600 dark:text-warm-gray-300" style={{ fontSize: 'min(max(16px, 9cqh), 6cqw)' }}>Ready to roll</span>
          )}
          {isShown && (
            <>
              <span className="font-medium" style={{ fontSize: 'min(max(16px, 9cqh), 6cqw)' }}>{result}</span>
              <span className="font-bold leading-none" style={{ fontSize: 'max(34px, 17cqh)' }}>{total}</span>
            </>
          )}
        </div>
        <span className="sr-only" role="status">
          {isRolling ? 'Rolling' : isShown ? `${values.join(' and ')}${values.length > 1 ? `, total ${total}` : ''}` : ''}
        </span>
      </div>
      <WidgetControlBar>
        <button
          type="button"
          className={cn(buttons.primary, 'px-3 py-1.5 text-sm aria-disabled:opacity-50 aria-disabled:cursor-not-allowed flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sage-500')}
          // Not `disabled`, which would drop the keyboard's focus at every roll.
          onClick={() => { if (!isRolling) show(values.map(roll), true); }}
          aria-disabled={isRolling}
        >
          <FaDiceFive className="text-xs" aria-hidden="true" />
          Roll
        </button>
        <div className="flex items-center gap-1 text-sm text-warm-gray-700 dark:text-warm-gray-300" role="group" aria-label="Number of dice">
          <button type="button" className={stepper} aria-label="Fewer dice" disabled={isRolling || values.length === 1} onClick={() => show(values.slice(0, -1), false)}>
            <FaMinus aria-hidden="true" />
          </button>
          <span className="min-w-12 text-center">{values.length} {values.length === 1 ? 'die' : 'dice'}</span>
          <button type="button" className={stepper} aria-label="More dice" disabled={isRolling || values.length === MOST_DICE} onClick={() => show([...values, roll()], false)}>
            <FaPlus aria-hidden="true" />
          </button>
        </div>
      </WidgetControlBar>
    </div>
  );
};

export default Dice;
