import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useScene, canPaint } from '../../scene3d/stage';
import { drawWheel, paintFace, pegCount } from '../../scene3d/wheel';
import { prefersReducedMotion } from '../../scene3d/webgl';
import { tick } from '../../scene3d/sound';

interface PrizeWheelProps {
  names: string[];
  /** The name the spin in progress, or the last one, lands on. */
  winner: string;
  isSpinning: boolean;
  /** Whether `winner` has been drawn, rather than still being to come. */
  isSettled: boolean;
  duration: number;
  /** Shown instead where the browser cannot draw 3D. */
  fallback: React.ReactNode;
}

const TAU = Math.PI * 2;
const FEWEST_WEDGES = 8;
const REVEAL_MS = 300;
/** Beside the wheel, a wider line than this (in ems) would be too small to read. */
const WIDEST_BESIDE = 4.2;

/** A quick push, then friction: most of the last second is spent on the last few names. */
function progressAt(time: number): number {
  const push = 0.07, friction = 3.3;
  const top = 1 / (push / 2 + (1 - push) / friction);
  if (time < push) return (top * time * time) / (2 * push);
  const left = (1 - time) / (1 - push);
  return (top * push) / 2 + (top * (1 - push) / friction) * (1 - left ** friction);
}

/** How wide a name's longest line is, in ems, when it is split evenly over one, two and three lines. */
function lineWidths(name: string, font: string): number[] {
  const context = document.createElement('canvas').getContext('2d')!;
  context.font = `700 100px ${font}`;
  const words = name.split(/(?<=-)|\s+/);
  const width = (from: number, to: number) => context.measureText(words.slice(from, to).join(' ')).width / 100;
  const split = (from: number, lines: number): number => {
    let best = width(from, words.length);
    for (let to = from + 1; lines > 1 && to < words.length; to++) {
      const line = width(from, to);
      if (line >= best) break;
      best = Math.min(best, Math.max(line, split(to, lines - 1)));
    }
    return best;
  };
  return [1, 2, 3].map((lines) => split(0, lines));
}

const PrizeWheel: React.FC<PrizeWheelProps> = ({ names, winner, isSpinning, isSettled, duration, fallback }) => {
  const [works] = useState(canPaint);
  const captionRef = useRef<HTMLSpanElement>(null);
  // A short list goes round more than once. Every name keeps an equal share.
  const wedges = useMemo(
    () => Array.from({ length: Math.ceil(FEWEST_WEDGES / names.length) }, () => names).flat(),
    [names]
  );
  const wedge = TAU / wedges.length;
  const pegGap = TAU / pegCount(wedges.length);

  // Everything that moves lives here, so that a spin renders nothing in React.
  const motion = useRef({
    turn: 0, from: 0, to: 0, startedAt: 0, last: 0, settledAt: 0,
    bend: 0, swing: 0, winner: 0, heard: 0, named: 0, still: false
  }).current;
  const face = useRef<{ canvas: HTMLCanvasElement; wedges: string[]; size: number } | null>(null);

  const { canvasRef, wake } = useScene((stage, width, height, now) => {
    const size = height > 900 ? 1600 : height > 420 ? 1024 : 768;
    if (face.current?.wedges !== wedges || face.current.size !== size) {
      const font = getComputedStyle(canvasRef.current!).fontFamily;
      face.current = { canvas: paintFace(wedges, size, font), wedges, size };
    }
    const elapsed = isSpinning ? Math.min((now - motion.startedAt) / duration, 1) : 1;
    const before = motion.turn;
    if (isSpinning && !motion.still) {
      motion.turn = motion.from + (motion.to - motion.from) * progressAt(elapsed);
    }
    const step = Math.min((now - (motion.last || now)) / 1000, 0.04);
    motion.last = now;

    // Pegs sit between wedges. One in reach of the pointer pushes it aside;
    // otherwise it springs back and quivers.
    const pegs = (motion.turn - wedge / 2) / pegGap;
    const passed = Math.floor(pegs) - Math.floor((before - wedge / 2) / pegGap);
    const height3d = (pegs - Math.floor(pegs)) * pegGap * 0.9;
    const pushed = height3d < 0.055 ? -Math.max(height3d, 0.012) / 0.26 : 0;
    if (passed > 0 && now - motion.heard > 45) {
      tick();
      motion.heard = now;
    }
    if (passed > 1) motion.bend = -0.12 - 0.07 * (passed % 2);
    else if (pushed && isSpinning && motion.bend > pushed) { motion.bend = pushed; motion.swing = 0; }
    else {
      motion.swing += (-motion.bend * 900 - motion.swing * 16) * step;
      motion.bend = Math.min(motion.bend + motion.swing * step, 0.12);
    }
    const quivering = Math.abs(motion.bend) > 0.004 || Math.abs(motion.swing) > 0.05;
    if (!quivering) motion.bend = 0;

    // Names that pass faster than this cannot be read, so they are not shown.
    if (isSpinning && captionRef.current && !motion.still && (now - motion.named > 90 || elapsed === 1)) {
      motion.named = now;
      const at = ((Math.round(motion.turn / wedge) % wedges.length) + wedges.length) % wedges.length;
      if (captionRef.current.textContent !== wedges[at]) captionRef.current.textContent = wedges[at];
    }
    const reveal = isSettled ? Math.min((now - motion.settledAt) / REVEAL_MS, 1) : 0;
    drawWheel(stage, width, height, {
      face: face.current.canvas, names: wedges.length, turn: motion.turn, bend: motion.bend,
      lamps: isSpinning && !motion.still ? now / 2400 : 0.2, reveal, winner: motion.winner
    });
    return isSpinning ? elapsed < 1 && !motion.still : reveal < (isSettled ? 1 : 0) || quivering;
  });

  // The turn is planned once, when the draw starts, from wherever the wheel is.
  useEffect(() => {
    if (!isSpinning) return;
    motion.still = prefersReducedMotion();
    motion.startedAt = performance.now();
    motion.last = 0;
    motion.from = motion.turn;
    // Any of the winner's wedges will do, and any point well inside one.
    const copies = wedges.length / names.length;
    motion.winner = names.indexOf(winner) + names.length * Math.floor(Math.random() * copies);
    const within = (Math.random() - 0.5) * 0.66;
    const turns = Math.ceil(motion.turn / TAU) + 4 + Math.floor(Math.random() * 2);
    motion.to = (turns + (motion.winner + within) / wedges.length) * TAU;
    wake();
    return () => {
      // The draw's own timer decides when it ends; the wheel is there by then,
      // even if its tab was hidden or motion is reduced.
      motion.turn = motion.to % TAU;
      motion.settledAt = performance.now();
    };
    // Names and winner are fixed for the length of a spin.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSpinning]);

  useEffect(wake, [wake, wedges, isSpinning, isSettled]);
  useEffect(() => {
    // The first face may have been painted before the web font arrived.
    let current = true;
    void document.fonts?.ready.then(() => {
      if (!current) return;
      face.current = null;
      wake();
    });
    return () => { current = false; };
  }, [wake]);

  const lines = useMemo(
    () => (works && isSettled ? lineWidths(winner, getComputedStyle(document.body).fontFamily) : []),
    [works, isSettled, winner]
  );

  if (!works) return <>{fallback}</>;

  // While the wheel turns, the scene writes each passing name itself.
  const isBeside = !isSettled || lines[2] <= WIDEST_BESIDE;
  const caption = isSettled ? winner : isSpinning ? (prefersReducedMotion() ? 'Choosing…' : ' ') : '';
  return (
    <div className="w-full h-full [container-type:size]">
      {/* A wide widget puts the name beside the wheel, where the pointer
          points; a squarer one puts it over the wheel's foot, and so does
          any widget when the winner's name is long. */}
      <div className="relative w-full h-full [--wheel:100cqw] [--room:100cqw] [@container(min-aspect-ratio:3/2)]:[--wheel:108cqh] [@container(min-aspect-ratio:3/2)]:[--room:calc(100cqw-108cqh)]">
        <canvas ref={canvasRef} className="absolute left-0 inset-y-0 h-full w-[var(--wheel)]" aria-hidden="true" />
        {caption ? (
          <div
            className={`absolute right-0 bottom-0 flex justify-center px-1 pb-1 pointer-events-none [--tall:36cqh] ${isBeside
              ? 'w-[var(--room)] [--wide:calc(var(--room)-28px)] [@container(min-aspect-ratio:3/2)]:[--tall:88cqh] [@container(min-aspect-ratio:3/2)]:top-0 [@container(min-aspect-ratio:3/2)]:items-center'
              : 'w-full [--wide:calc(100cqw-28px)]'}`}
            aria-hidden={isSpinning}
          >
            <span
              // A spin writes to this node directly, so each state gets a node of its own.
              key={isSettled ? 'winner' : 'passing'}
              ref={captionRef}
              data-testid="wheel-caption"
              data-winner={isSettled || undefined}
              dir="auto"
              className={`max-w-full rounded-xl text-center font-bold ${isSettled
                ? 'px-2 break-words [text-wrap:balance] bg-white text-warm-gray-900 shadow-lg ring-4 ring-amber-400 motion-safe:animate-[wheel-winner_300ms_ease-out]'
                : 'px-3 bg-white/85 text-warm-gray-700 truncate'}`}
              style={{
                // As large as fits on one, two or three lines, for the back row.
                fontSize: isSettled
                  ? `clamp(14px, max(${lines.map((width, i) => `min(var(--wide) / ${(width * 1.03).toFixed(2)}, var(--tall) / ${((i + 1) * 1.25).toFixed(2)})`).join(', ')}), max(40px, 19cqh))`
                  : 'max(16px, 10cqh)',
                lineHeight: 1.25
              }}
            >
              {caption}
            </span>
          </div>
        ) : (
          <div className="absolute right-0 inset-y-0 w-[var(--room)] hidden [@container(min-aspect-ratio:3/2)]:flex items-center justify-center text-center font-medium text-warm-gray-600 dark:text-warm-gray-300" style={{ fontSize: 'max(16px, 10cqh)' }}>
            Ready to spin
          </div>
        )}
      </div>
      <span className="sr-only" role="status">{isSpinning ? 'Spinning' : isSettled ? `${winner} was picked` : ''}</span>
    </div>
  );
};

export default PrizeWheel;
