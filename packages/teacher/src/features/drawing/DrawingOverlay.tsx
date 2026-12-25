import React, { memo, useEffect, useRef, useState } from 'react';
import { clsx } from 'clsx';
import {
  FaPen, FaHighlighter, FaMinus, FaArrowRightLong, FaRegSquare, FaRegCircle, FaEraser,
  FaRotateLeft, FaRotateRight, FaTrashCan, FaKeyboard, FaXmark
} from 'react-icons/fa6';
import { dropdownContainer, zIndex } from '@shared/utils/styles';
import { isTypingTarget } from '../widgets/shared/utils/keyboard';
import {
  DRAWING_BACKGROUNDS, DRAWING_COLORS, DRAWING_SIZES, useDrawingStore,
  type DrawingBackground, type DrawingShape, type DrawingTool
} from './drawingStore';
import { constrainEnd, isFreehand, shapeHitsPoint, shapePath, strokeWidth, toPoint } from './geometry';

const TOOLS: { tool: DrawingTool; label: string; keys: string[]; icon: React.ComponentType<{ className?: string }> }[] = [
  { tool: 'pen', label: 'Pen', keys: ['P', 'D'], icon: FaPen },
  { tool: 'highlighter', label: 'Highlighter', keys: ['H'], icon: FaHighlighter },
  { tool: 'line', label: 'Line', keys: ['L'], icon: FaMinus },
  { tool: 'arrow', label: 'Arrow', keys: ['A'], icon: FaArrowRightLong },
  { tool: 'rectangle', label: 'Rectangle', keys: ['R'], icon: FaRegSquare },
  { tool: 'ellipse', label: 'Oval', keys: ['O'], icon: FaRegCircle },
  { tool: 'eraser', label: 'Eraser', keys: ['E'], icon: FaEraser }
];

const BACKGROUND_LABELS: Record<DrawingBackground, string> = {
  white: 'White',
  clear: 'See-through',
  black: 'Black'
};

const BACKGROUND_CLASSES: Record<DrawingBackground, string> = {
  white: 'bg-white',
  clear: 'bg-transparent',
  black: 'bg-[#1e1e1e]'
};

const ERASER_RADIUS = 10;

const SHORTCUTS: [string, string][] = [
  ['P or D', 'Pen'],
  ['H', 'Highlighter'],
  ['L', 'Line'],
  ['A', 'Arrow'],
  ['R', 'Rectangle'],
  ['O', 'Oval'],
  ['E', 'Eraser'],
  ['1 – 8', 'Colour'],
  ['[ and ]', 'Thinner or thicker'],
  ['Shift + drag', 'Straight lines, squares, circles'],
  ['B', 'Background: white, see-through, black'],
  ['⌘/Ctrl + Z', 'Undo'],
  ['⌘/Ctrl + Shift + Z', 'Redo'],
  ['Delete', 'Clear everything'],
  ['?', 'Show or hide shortcuts'],
  ['Esc', 'Stop drawing']
];

const ShapePath = memo(function ShapePath({ shape, complete = true }: { shape: DrawingShape; complete?: boolean }) {
  const { d, filled } = shapePath(shape, complete);
  return (
    <path
      d={d}
      fill={filled ? shape.color : 'none'}
      stroke={filled ? 'none' : shape.color}
      strokeWidth={filled ? undefined : strokeWidth(shape)}
      strokeLinecap="round"
      strokeLinejoin="round"
      opacity={shape.tool === 'highlighter' ? 0.4 : 1}
    />
  );
});

let nextShapeId = 1;

// Mice and touch screens report a flat or meaningless pressure; only pens taper.
function pressureOf(event: PointerEvent) {
  return event.pointerType === 'pen' ? event.pressure || 0.5 : 0.5;
}

// Points every half eraser radius from `from` to `to`, so a fast sweep that
// jumps over a thin line still touches it.
function sweep(from: [number, number], to: [number, number]): [number, number][] {
  const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / (ERASER_RADIUS / 2)));
  return Array.from({ length: steps }, (_, i) => {
    const t = (i + 1) / steps;
    return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
  });
}

function stepSize(size: number, direction: 1 | -1) {
  const index = DRAWING_SIZES.findIndex((option) => option.value === size);
  const next = Math.min(DRAWING_SIZES.length - 1, Math.max(0, index + direction));
  return DRAWING_SIZES[next].value;
}

function nextBackground(background: DrawingBackground) {
  return DRAWING_BACKGROUNDS[(DRAWING_BACKGROUNDS.indexOf(background) + 1) % DRAWING_BACKGROUNDS.length];
}

const DrawingOverlay: React.FC = () => {
  const { tool, color, size, background, shapes, past, future } = useDrawingStore();
  const { setOpen, setTool, setColor, setSize, setBackground, commit, undo, redo } = useDrawingStore.getState();
  const [draft, setDraft] = useState<DrawingShape | null>(null);
  // While erasing, the shapes left so far; committed as one step on release.
  const [erasing, setErasing] = useState<DrawingShape[] | null>(null);
  const [eraserAt, setEraserAt] = useState<[number, number] | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const pointerRef = useRef<number | null>(null);
  const shiftRef = useRef(false);
  // Pointer events can arrive faster than React renders, so the stroke in
  // progress lives in refs and state only mirrors it for drawing.
  const draftRef = useRef<DrawingShape | null>(null);
  const erasingRef = useRef<DrawingShape[] | null>(null);
  const lastEraseRef = useRef<[number, number]>([0, 0]);
  const layerRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  // Undo, redo and clear wait until the stroke or erase in progress ends;
  // otherwise releasing it would commit the shapes from before the edit.
  const gestureActive = () => pointerRef.current !== null;
  const updateDraft = (shape: DrawingShape | null) => {
    draftRef.current = shape;
    setDraft(shape);
  };
  const updateErasing = (remaining: DrawingShape[] | null) => {
    erasingRef.current = remaining;
    setErasing(remaining);
  };

  // The rest of the app is covered, so it leaves the tab order, including
  // controls that mount while drawing (such as after a resize), and focus moves
  // to the panel. Focus returns to where it was when drawing closes, or to the
  // Draw on screen button if that control has gone.
  useEffect(() => {
    const layer = layerRef.current;
    const parent = layer?.parentElement;
    if (!layer || !parent) return;
    const previous = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
      ? document.activeElement
      : null;
    const covered = new Set<Element>();
    const cover = () => {
      for (const element of Array.from(parent.children)) {
        if (element !== layer && !covered.has(element) && !element.hasAttribute('inert')) {
          element.setAttribute('inert', '');
          covered.add(element);
        }
      }
    };
    cover();
    const observer = new MutationObserver(cover);
    observer.observe(parent, { childList: true });
    toolbarRef.current?.focus();

    // Pasting would otherwise add a widget to the covered board.
    const blockPaste = (e: ClipboardEvent) => {
      if (isTypingTarget(e.target)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('paste', blockPaste, true);

    return () => {
      observer.disconnect();
      window.removeEventListener('paste', blockPaste, true);
      covered.forEach((element) => element.removeAttribute('inert'));
      const target = previous?.isConnected
        ? previous
        : document.querySelector<HTMLElement>('button[aria-label="Draw on screen"]');
      target?.focus({ preventScroll: true });
    };
  }, []);

  // Every key goes to the drawing layer first, so widget shortcuts underneath
  // (sound effect numbers, Snake arrows, Cmd+K) stay quiet while it is open.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || isTypingTarget(e.target)) return;
      e.stopImmediatePropagation();
      shiftRef.current = e.shiftKey;
      const store = useDrawingStore.getState();
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      let handled = true;

      if (mod && key === 'z') {
        if (gestureActive()) { /* wait for the gesture to end */ }
        else if (e.shiftKey) store.redo();
        else store.undo();
      } else if (mod && key === 'y') {
        if (!gestureActive()) store.redo();
      } else if (mod || e.altKey) {
        handled = false;
      } else if (e.key === 'Escape') {
        if (pointerRef.current !== null) {
          pointerRef.current = null;
          updateDraft(null);
          updateErasing(null);
        } else if (showHelp) {
          setShowHelp(false);
        } else {
          store.setOpen(false);
        }
      } else if (e.key === '?') {
        setShowHelp((open) => !open);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (!gestureActive() && store.shapes.length > 0) store.commit([]);
      } else if (e.key === '[' || e.key === '-') {
        store.setSize(stepSize(store.size, -1));
      } else if (e.key === ']' || e.key === '=' || e.key === '+') {
        store.setSize(stepSize(store.size, 1));
      } else if (key === 'b') {
        store.setBackground(nextBackground(store.background));
      } else if (/^[1-8]$/.test(e.key)) {
        store.setColor(DRAWING_COLORS[Number(e.key) - 1].value);
      } else {
        const match = TOOLS.find((entry) => entry.keys.some((k) => k.toLowerCase() === key));
        if (match) store.setTool(match.tool);
        else handled = false;
      }

      if (handled) e.preventDefault();
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      shiftRef.current = e.shiftKey;
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
    };
  }, [showHelp]);

  const eraseAlong = (remaining: DrawingShape[], points: [number, number][]) => {
    const kept = remaining.filter((shape) => !points.some((point) => shapeHitsPoint(shape, point, ERASER_RADIUS)));
    return kept.length === remaining.length ? remaining : kept;
  };

  // Folds the pointer events since the last update into the shape in progress.
  const extendDraft = (draft: DrawingShape, e: React.PointerEvent) => {
    if (isFreehand(draft.tool)) {
      const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
      const added = (events.length > 0 ? events : [e.nativeEvent])
        .map((event) => toPoint(event.clientX, event.clientY, pressureOf(event)));
      return { ...draft, points: [...draft.points, ...added] };
    }
    const start = draft.points[0];
    const end: [number, number] = shiftRef.current || e.shiftKey
      ? constrainEnd(draft.tool, [start[0], start[1]], [e.clientX, e.clientY])
      : [e.clientX, e.clientY];
    return { ...draft, points: [start, toPoint(end[0], end[1], 0.5)] };
  };

  const eraseTo = (e: React.PointerEvent) => {
    const erasing = erasingRef.current;
    if (!erasing) return null;
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
    let remaining = erasing;
    for (const event of events.length > 0 ? events : [e.nativeEvent]) {
      const point: [number, number] = [event.clientX, event.clientY];
      remaining = eraseAlong(remaining, sweep(lastEraseRef.current, point));
      lastEraseRef.current = point;
    }
    return remaining;
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (pointerRef.current !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerRef.current = e.pointerId;
    shiftRef.current = e.shiftKey;
    setShowHelp(false);

    if (tool === 'eraser') {
      lastEraseRef.current = [e.clientX, e.clientY];
      updateErasing(eraseAlong(shapes, [[e.clientX, e.clientY]]));
      return;
    }
    const point = toPoint(e.clientX, e.clientY, pressureOf(e.nativeEvent));
    updateDraft({ id: nextShapeId++, tool, color, size, points: [point, point] });
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (tool === 'eraser') setEraserAt([e.clientX, e.clientY]);
    if (e.pointerId !== pointerRef.current) return;

    const remaining = eraseTo(e);
    if (remaining) {
      if (remaining !== erasingRef.current) updateErasing(remaining);
      return;
    }
    if (draftRef.current) updateDraft(extendDraft(draftRef.current, e));
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerId !== pointerRef.current) return;
    pointerRef.current = null;

    // The release position counts too, so fast strokes end under the pointer.
    const erasing = eraseTo(e);
    if (erasing) {
      if (erasing !== shapes) commit(erasing);
      updateErasing(null);
      return;
    }
    if (!draftRef.current) return;
    // Pens report zero pressure as they lift, so the release point keeps the
    // last pressure instead of ending the stroke in a blob.
    const current = draftRef.current;
    const draft = isFreehand(current.tool)
      ? { ...current, points: [...current.points, toPoint(e.clientX, e.clientY, current.points[current.points.length - 1][2])] }
      : extendDraft(current, e);
    updateDraft(null);
    const [start, end] = [draft.points[0], draft.points[draft.points.length - 1]];
    const width = Math.abs(end[0] - start[0]);
    const height = Math.abs(end[1] - start[1]);
    // A click with a shape tool draws nothing, and a box or oval needs both
    // sides; a click with the pen leaves a dot.
    const visible = isFreehand(draft.tool)
      || (draft.tool === 'rectangle' || draft.tool === 'ellipse'
        ? width > 3 && height > 3
        : Math.hypot(width, height) > 3);
    if (visible) commit([...shapes, draft]);
  };

  const handlePointerCancel = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerId !== pointerRef.current) return;
    pointerRef.current = null;
    updateDraft(null);
    updateErasing(null);
  };

  const visibleShapes = erasing ?? shapes;
  const panelButton = (active: boolean) => clsx(
    'flex h-9 w-9 items-center justify-center rounded-md transition-colors',
    'focus-visible:outline focus-visible:outline-2 focus-visible:outline-sage-500',
    active
      ? 'bg-sage-500 text-white'
      : 'text-warm-gray-700 hover:bg-warm-gray-200 dark:text-warm-gray-200 dark:hover:bg-warm-gray-700'
  );
  const divider = <div className="mx-1 h-6 w-px bg-warm-gray-300 dark:bg-warm-gray-600" aria-hidden="true" />;

  return (
    <div
      ref={layerRef}
      className={clsx('fixed inset-0', zIndex.drawing, BACKGROUND_CLASSES[background])}
      data-testid="drawing-layer"
      data-background={background}
    >
      <svg
        className="absolute inset-0 h-full w-full touch-none select-none"
        style={{ cursor: tool === 'eraser' ? 'none' : 'crosshair' }}
        aria-label="Drawing canvas"
        role="img"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onLostPointerCapture={handlePointerCancel}
        onContextMenu={(e) => e.preventDefault()}
        onPointerLeave={() => setEraserAt(null)}
      >
        {visibleShapes.map((shape) => <ShapePath key={shape.id} shape={shape} />)}
        {draft && <ShapePath shape={draft} complete={false} />}
        {tool === 'eraser' && eraserAt && (
          <circle
            cx={eraserAt[0]}
            cy={eraserAt[1]}
            r={ERASER_RADIUS}
            fill="rgba(255,255,255,0.5)"
            stroke={background === 'black' ? '#ddd' : '#555'}
            strokeWidth={1}
            pointerEvents="none"
          />
        )}
      </svg>

      {/* The panel wraps on narrow screens so Stop drawing stays reachable by touch. */}
      <div className="pointer-events-none absolute inset-x-2 top-3 flex justify-center select-none">
        <div className="relative max-w-full">
          <div
            ref={toolbarRef}
            tabIndex={-1}
            role="toolbar"
            aria-label="Drawing tools"
            className={clsx('pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-0.5 p-1 shadow-lg outline-none', dropdownContainer)}
          >
            {TOOLS.map(({ tool: option, label, keys, icon: Icon }) => (
              <button
                key={option}
                type="button"
                className={panelButton(tool === option)}
                title={`${label} (${keys.join(' or ')})`}
                aria-label={label}
                aria-pressed={tool === option}
                onClick={() => setTool(option)}
              >
                <Icon className="h-4 w-4" />
              </button>
            ))}
            {divider}
            {DRAWING_COLORS.map(({ name, value }, index) => (
              <button
                key={value}
                type="button"
                className="flex h-9 w-7 items-center justify-center rounded-md hover:bg-warm-gray-200 dark:hover:bg-warm-gray-700"
                title={`${name} (${index + 1})`}
                aria-label={name}
                aria-pressed={color === value}
                onClick={() => setColor(value)}
              >
                <span
                  className={clsx(
                    'block h-5 w-5 rounded-full border border-warm-gray-400/70',
                    color === value && 'ring-2 ring-sage-500 ring-offset-1 ring-offset-soft-white dark:ring-offset-warm-gray-800'
                  )}
                  style={{ backgroundColor: value }}
                />
              </button>
            ))}
            {divider}
            {DRAWING_SIZES.map(({ name, value }) => (
              <button
                key={value}
                type="button"
                className={panelButton(size === value)}
                title={`${name} ([ and ])`}
                aria-label={`${name} stroke`}
                aria-pressed={size === value}
                onClick={() => setSize(value)}
              >
                <span className="block rounded-full bg-current" style={{ width: 3 + value * 0.6, height: 3 + value * 0.6 }} />
              </button>
            ))}
            {divider}
            <button
              type="button"
              className={clsx(panelButton(false), 'w-auto gap-2 whitespace-nowrap px-2 text-xs font-medium')}
              title="Change background (B)"
              aria-label={`Background: ${BACKGROUND_LABELS[background]}`}
              onClick={() => setBackground(nextBackground(background))}
            >
              <span
                className={clsx(
                  'block h-4 w-4 rounded border border-warm-gray-400',
                  background === 'clear' ? 'bg-[linear-gradient(45deg,#ccc_25%,transparent_25%,transparent_75%,#ccc_75%),linear-gradient(45deg,#ccc_25%,#fff_25%,#fff_75%,#ccc_75%)] bg-[length:8px_8px] bg-[position:0_0,4px_4px]' : BACKGROUND_CLASSES[background]
                )}
              />
              {BACKGROUND_LABELS[background]}
            </button>
            {divider}
            <button type="button" className={panelButton(false)} title="Undo (⌘/Ctrl+Z)" aria-label="Undo" disabled={past.length === 0} onClick={() => { if (!gestureActive()) undo(); }}>
              <FaRotateLeft className={clsx('h-4 w-4', past.length === 0 && 'opacity-30')} />
            </button>
            <button type="button" className={panelButton(false)} title="Redo (⌘/Ctrl+Shift+Z)" aria-label="Redo" disabled={future.length === 0} onClick={() => { if (!gestureActive()) redo(); }}>
              <FaRotateRight className={clsx('h-4 w-4', future.length === 0 && 'opacity-30')} />
            </button>
            <button type="button" className={panelButton(false)} title="Clear everything (Delete)" aria-label="Clear drawing" disabled={shapes.length === 0} onClick={() => { if (!gestureActive()) commit([]); }}>
              <FaTrashCan className={clsx('h-4 w-4', shapes.length === 0 && 'opacity-30')} />
            </button>
            <button
              type="button"
              className={panelButton(showHelp)}
              title="Keyboard shortcuts (?)"
              aria-label="Keyboard shortcuts"
              aria-expanded={showHelp}
              onClick={() => setShowHelp((open) => !open)}
            >
              <FaKeyboard className="h-4 w-4" />
            </button>
            <button type="button" className={panelButton(false)} title="Stop drawing (Esc)" aria-label="Stop drawing" onClick={() => setOpen(false)}>
              <FaXmark className="h-4 w-4" />
            </button>
          </div>

          {showHelp && (
            <section
              aria-label="Drawing shortcuts"
              className={clsx('pointer-events-auto absolute right-0 top-full mt-2 max-h-[calc(100vh-6rem)] w-80 max-w-full overflow-y-auto p-3 text-sm text-warm-gray-800 dark:text-warm-gray-100', dropdownContainer)}
            >
              <h2 className="mb-2 font-semibold">Keyboard shortcuts</h2>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                {SHORTCUTS.map(([keys, action]) => (
                  <React.Fragment key={keys}>
                    <dt><kbd className="rounded bg-warm-gray-200 px-1.5 py-0.5 font-mono text-xs dark:bg-warm-gray-700">{keys}</kbd></dt>
                    <dd className="text-warm-gray-600 dark:text-warm-gray-300">{action}</dd>
                  </React.Fragment>
                ))}
              </dl>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};

export default DrawingOverlay;
