// The ink surface shared by the full-screen drawing layer and the Whiteboard
// widget: it draws the shapes it is given and reports finished strokes and
// erases through onCommit. Points are in the SVG's own coordinates, so ink
// stays put when the canvas moves or the board is zoomed.
import React, { forwardRef, memo, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { clsx } from 'clsx';
import type { DrawingShape, DrawingTool } from './drawingStore';
import { warmGray } from '@shared/constants/colors';
import { constrainEnd, isFreehand, shapeHitsPoint, shapePath, strokeWidth, toPoint } from './geometry';

const ERASER_RADIUS = 10;

// On a dark board, black ink would vanish, so black and white swap places.
export const DARK_SWAPS: Record<string, { value: string; name: string }> = {
  '#1e1e1e': { value: '#ffffff', name: 'White' },
  '#ffffff': { value: '#1e1e1e', name: 'Black' }
};

export function inkColour(value: string, dark: boolean) {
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

let nextShapeId = Date.now();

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

export interface DrawingCanvasHandle {
  /** True while a stroke or erase is in progress. */
  isDrawing: () => boolean;
  /** Drops the stroke or erase in progress. */
  cancel: () => void;
}

interface DrawingCanvasProps {
  shapes: DrawingShape[];
  onCommit: (shapes: DrawingShape[]) => void;
  tool: DrawingTool;
  color: string;
  size: number;
  /** When false the canvas only shows ink and lets pointer events through. */
  editing: boolean;
  dark: boolean;
  className?: string;
  onGestureStart?: () => void;
  /** Freehand points closer than this to the last one are dropped, for ink that is saved. */
  minPointGap?: number;
}

const DrawingCanvas = forwardRef<DrawingCanvasHandle, DrawingCanvasProps>(function DrawingCanvas(
  { shapes, onCommit, tool, color, size, editing, dark, className, onGestureStart, minPointGap = 0 },
  ref
) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [draft, setDraft] = useState<DrawingShape | null>(null);
  // While erasing, the shapes left so far; committed as one step on release.
  const [erasing, setErasing] = useState<DrawingShape[] | null>(null);
  const [eraserAt, setEraserAt] = useState<[number, number] | null>(null);
  const pointerRef = useRef<number | null>(null);
  const shiftRef = useRef(false);
  // Pointer events can arrive faster than React renders, so the stroke in
  // progress lives in refs and state only mirrors it for drawing.
  const draftRef = useRef<DrawingShape | null>(null);
  const erasingRef = useRef<DrawingShape[] | null>(null);
  const lastEraseRef = useRef<[number, number]>([0, 0]);

  const updateDraft = (shape: DrawingShape | null) => {
    draftRef.current = shape;
    setDraft(shape);
  };
  const updateErasing = (remaining: DrawingShape[] | null) => {
    erasingRef.current = remaining;
    setErasing(remaining);
  };
  const cancel = () => {
    pointerRef.current = null;
    updateDraft(null);
    updateErasing(null);
  };

  useImperativeHandle(ref, () => ({ isDrawing: () => pointerRef.current !== null, cancel }));

  // A stroke in progress ends when editing stops.
  useEffect(() => {
    if (editing) return;
    cancel();
    setEraserAt(null);
  }, [editing]);

  useEffect(() => {
    const track = (e: KeyboardEvent) => { shiftRef.current = e.shiftKey; };
    window.addEventListener('keydown', track, true);
    window.addEventListener('keyup', track, true);
    return () => {
      window.removeEventListener('keydown', track, true);
      window.removeEventListener('keyup', track, true);
    };
  }, []);

  // Client coordinates to the SVG's own units, undoing any board zoom.
  const local = (event: { clientX: number; clientY: number }): [number, number] => {
    const svg = svgRef.current;
    if (!svg) return [event.clientX, event.clientY];
    const box = svg.getBoundingClientRect();
    const scaleX = box.width ? svg.clientWidth / box.width : 1;
    const scaleY = box.height ? svg.clientHeight / box.height : 1;
    return [(event.clientX - box.left) * scaleX, (event.clientY - box.top) * scaleY];
  };

  const eraseAlong = (remaining: DrawingShape[], points: [number, number][]) => {
    const kept = remaining.filter((shape) => !points.some((point) => shapeHitsPoint(shape, point, ERASER_RADIUS)));
    return kept.length === remaining.length ? remaining : kept;
  };

  const eventsOf = (e: React.PointerEvent) => {
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
    return events.length > 0 ? events : [e.nativeEvent];
  };

  // Folds the pointer events since the last update into the shape in progress.
  const extendDraft = (shape: DrawingShape, e: React.PointerEvent) => {
    if (isFreehand(shape.tool)) {
      const points = [...shape.points];
      for (const event of eventsOf(e)) {
        const [x, y] = local(event);
        const last = points[points.length - 1];
        if (Math.hypot(x - last[0], y - last[1]) >= minPointGap) points.push(toPoint(x, y, pressureOf(event)));
      }
      return points.length === shape.points.length ? shape : { ...shape, points };
    }
    const start = shape.points[0];
    const pointer = local(e);
    const end: [number, number] = shiftRef.current || e.shiftKey
      ? constrainEnd(shape.tool, [start[0], start[1]], pointer)
      : pointer;
    return { ...shape, points: [start, toPoint(end[0], end[1], 0.5)] };
  };

  const eraseTo = (e: React.PointerEvent) => {
    const current = erasingRef.current;
    if (!current) return null;
    let remaining = current;
    for (const event of eventsOf(e)) {
      const point = local(event);
      remaining = eraseAlong(remaining, sweep(lastEraseRef.current, point));
      lastEraseRef.current = point;
    }
    return remaining;
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!editing || pointerRef.current !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerRef.current = e.pointerId;
    shiftRef.current = e.shiftKey;
    onGestureStart?.();
    const [x, y] = local(e);

    if (tool === 'eraser') {
      lastEraseRef.current = [x, y];
      updateErasing(eraseAlong(shapes, [[x, y]]));
      return;
    }
    const point = toPoint(x, y, pressureOf(e.nativeEvent));
    updateDraft({ id: nextShapeId++, tool, color, size, points: [point, point] });
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (editing && tool === 'eraser') setEraserAt(local(e));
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
    const erased = eraseTo(e);
    if (erased) {
      if (erased !== shapes) onCommit(erased);
      updateErasing(null);
      return;
    }
    const current = draftRef.current;
    if (!current) return;
    // Pens report zero pressure as they lift, so the release point keeps the
    // last pressure instead of ending the stroke in a blob.
    const [x, y] = local(e);
    const finished = isFreehand(current.tool)
      ? { ...current, points: [...current.points, toPoint(x, y, current.points[current.points.length - 1][2])] }
      : extendDraft(current, e);
    updateDraft(null);
    const [start, end] = [finished.points[0], finished.points[finished.points.length - 1]];
    const width = Math.abs(end[0] - start[0]);
    const height = Math.abs(end[1] - start[1]);
    // A click with a shape tool draws nothing, and a box or oval needs both
    // sides; a click with the pen leaves a dot.
    const visible = isFreehand(finished.tool)
      || (finished.tool === 'rectangle' || finished.tool === 'ellipse'
        ? width > 3 && height > 3
        : Math.hypot(width, height) > 3);
    if (visible) onCommit([...shapes, finished]);
  };

  const handlePointerCancel = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerId === pointerRef.current) cancel();
  };

  const visibleShapes = erasing ?? shapes;

  return (
    <svg
      ref={svgRef}
      className={clsx('select-none', editing && 'touch-none', className)}
      style={{ cursor: editing ? (tool === 'eraser' ? 'none' : 'crosshair') : undefined }}
      aria-label="Drawing canvas"
      role="img"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onLostPointerCapture={handlePointerCancel}
      onContextMenu={(e) => { if (editing) e.preventDefault(); }}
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
          stroke={dark ? warmGray[300] : warmGray[600]}
          strokeWidth={1}
          pointerEvents="none"
        />
      )}
    </svg>
  );
});

export default DrawingCanvas;
