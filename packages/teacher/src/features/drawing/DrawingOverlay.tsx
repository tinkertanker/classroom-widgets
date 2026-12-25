import React, { memo, useEffect, useRef, useState } from 'react';
import { clsx } from 'clsx';
import {
  FaPen, FaHighlighter, FaMinus, FaArrowRightLong, FaRegSquare, FaRegCircle, FaEraser,
  FaRotateLeft, FaRotateRight, FaTrashCan, FaKeyboard
} from 'react-icons/fa6';
import { dropdownContainer, zIndex } from '@shared/utils/styles';
import { isTypingTarget } from '../widgets/shared/utils/keyboard';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  DRAWING_COLORS, DRAWING_SIZES, useDrawingStore,
  type DrawingShape, type DrawingTool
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
  ['W', 'Show or hide widgets'],
  ['⌘/Ctrl + Z', 'Undo'],
  ['⌘/Ctrl + Shift + Z', 'Redo'],
  ['Delete', 'Clear everything'],
  ['?', 'Show or hide shortcuts'],
  ['Esc', 'Stop drawing']
];

// On the dark board, black ink would vanish, so black and white swap places.
const DARK_SWAPS: Record<string, { value: string; name: string }> = {
  '#1e1e1e': { value: '#ffffff', name: 'White' },
  '#ffffff': { value: '#1e1e1e', name: 'Black' }
};

function inkColour(value: string, dark: boolean) {
  return dark ? DARK_SWAPS[value]?.value ?? value : value;
}

const ShapePath = memo(function ShapePath({ shape, dark, complete = true }: { shape: DrawingShape; dark: boolean; complete?: boolean }) {
  const { d, filled } = shapePath(shape, complete);
  const colour = inkColour(shape.color, dark);
  return (
    <path
      d={d}
      fill={filled ? colour : 'none'}
      stroke={filled ? 'none' : colour}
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

const DrawingOverlay: React.FC = () => {
  // Closed, the layer only shows the ink, and clicks pass through to widgets.
  const { isOpen: editing, tool, color, size, shapes, past, future } = useDrawingStore();
  const { setTool, setColor, setSize, commit, undo, redo } = useDrawingStore.getState();
  const dark = useWorkspaceStore((state) => state.theme === 'dark');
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

  // The ink covers the widgets, so they leave the tab order while drawing and
  // focus moves to the palette; the top controls stay usable. Focus returns
  // to where it was when drawing closes, or to Draw on screen if that control
  // has gone.
  useEffect(() => {
    if (!editing) return;
    const board = document.querySelector('[data-board-area]');
    const coverBoard = board !== null && !board.hasAttribute('inert');
    if (coverBoard) board.setAttribute('inert', '');
    const previous = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
      ? document.activeElement
      : null;
    toolbarRef.current?.focus();

    // Pasting would otherwise add a widget to the board underneath.
    const blockPaste = (e: ClipboardEvent) => {
      if (isTypingTarget(e.target)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('paste', blockPaste, true);

    return () => {
      window.removeEventListener('paste', blockPaste, true);
      if (coverBoard) board.removeAttribute('inert');
      // The layer can stay mounted to show the ink, so a stroke in progress
      // and the shortcut list end with the palette.
      pointerRef.current = null;
      updateDraft(null);
      updateErasing(null);
      setEraserAt(null);
      setShowHelp(false);
      if (!previous) return;
      const target = previous.isConnected
        ? previous
        : document.querySelector<HTMLElement>('button[aria-label="Draw on screen"]');
      target?.focus({ preventScroll: true });
    };
  }, [editing]);

  // Every key goes to the drawing layer first, so widget shortcuts underneath
  // (sound effect numbers, Snake arrows, Cmd+K) stay quiet while it is open.
  useEffect(() => {
    if (!editing) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || isTypingTarget(e.target)) return;
      // An open top-bar menu (workspaces, volume) closes before drawing does.
      if (e.key === 'Escape' && document.querySelector('[data-dashboard-chrome] [aria-expanded="true"]')) return;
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
      } else if (key === 'w') {
        store.toggleWidgets();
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
  }, [editing, showHelp]);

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
      className={clsx('fixed inset-0', zIndex.drawing, !editing && 'pointer-events-none')}
      data-testid="drawing-layer"
      data-editing={editing}
    >
      <svg
        className={clsx('absolute inset-0 h-full w-full select-none', editing && 'touch-none')}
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
        {visibleShapes.map((shape) => <ShapePath key={shape.id} shape={shape} dark={dark} />)}
        {draft && <ShapePath shape={draft} dark={dark} complete={false} />}
        {editing && tool === 'eraser' && eraserAt && (
          <circle
            cx={eraserAt[0]}
            cy={eraserAt[1]}
            r={ERASER_RADIUS}
            fill="rgba(255,255,255,0.5)"
            className="stroke-warm-gray-600 dark:stroke-warm-gray-300"
            strokeWidth={1}
            pointerEvents="none"
          />
        )}
      </svg>

      {/* The palette takes the widget bar's place at the bottom, and wraps on
          narrow screens. Draw, Widgets and Ink live together in the top bar. */}
      {editing && (
        <div className="pointer-events-none absolute inset-x-2 bottom-3 flex justify-center select-none">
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
                  title={`${(dark && DARK_SWAPS[value]?.name) || name} (${index + 1})`}
                  aria-label={(dark && DARK_SWAPS[value]?.name) || name}
                  aria-pressed={color === value}
                  onClick={() => setColor(value)}
                >
                  <span
                    className={clsx(
                      'block h-5 w-5 rounded-full border border-warm-gray-400/70',
                      color === value && 'ring-2 ring-sage-500 ring-offset-1 ring-offset-soft-white dark:ring-offset-warm-gray-800'
                    )}
                    style={{ backgroundColor: inkColour(value, dark) }}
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
            </div>

            {showHelp && (
              <section
                aria-label="Drawing shortcuts"
                className={clsx('pointer-events-auto absolute bottom-full right-0 mb-2 max-h-[calc(100vh-6rem)] w-80 max-w-full overflow-y-auto p-3 text-sm text-warm-gray-800 dark:text-warm-gray-100', dropdownContainer)}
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
      )}
    </div>
  );
};

export default DrawingOverlay;
