import { getStroke } from 'perfect-freehand';
import type { DrawingPoint, DrawingShape, ShapeTool } from './drawingStore';

type Point = [number, number];

export const HIGHLIGHTER_SCALE = 4;

export function isFreehand(tool: ShapeTool) {
  return tool === 'pen' || tool === 'highlighter';
}

export function strokeWidth(shape: Pick<DrawingShape, 'tool' | 'size'>) {
  return shape.tool === 'highlighter' ? shape.size * HIGHLIGHTER_SCALE : shape.size;
}

/**
 * Moves the second corner so Shift draws squares, circles and lines in
 * 15° steps.
 */
export function constrainEnd(tool: ShapeTool, start: Point, end: Point): Point {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  if (tool === 'rectangle' || tool === 'ellipse') {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    return [start[0] + side * Math.sign(dx || 1), start[1] + side * Math.sign(dy || 1)];
  }
  const step = Math.PI / 12;
  const angle = Math.round(Math.atan2(dy, dx) / step) * step;
  const length = Math.hypot(dx, dy);
  return [start[0] + Math.cos(angle) * length, start[1] + Math.sin(angle) * length];
}

// Turns a perfect-freehand outline into a smooth closed SVG path.
function outlineToPath(outline: number[][]) {
  if (outline.length < 4) return '';
  const average = (a: number, b: number) => ((a + b) / 2).toFixed(2);
  const [first, second, third] = outline;
  let d = `M${first[0].toFixed(2)},${first[1].toFixed(2)} Q${second[0].toFixed(2)},${second[1].toFixed(2)} ${average(second[0], third[0])},${average(second[1], third[1])} T`;
  for (let i = 2; i < outline.length - 1; i++) {
    d += `${average(outline[i][0], outline[i + 1][0])},${average(outline[i][1], outline[i + 1][1])} `;
  }
  return `${d}Z`;
}

// `complete` tells perfect-freehand the stroke has ended, so its smoothing
// runs all the way to the last point.
function freehandPath(shape: DrawingShape, complete: boolean) {
  const highlighter = shape.tool === 'highlighter';
  // Mice report a flat 0.5; only pens and touch give real pressure.
  const simulatePressure = !highlighter && shape.points.every((point) => point[2] === 0.5);
  return outlineToPath(getStroke(shape.points, {
    size: highlighter ? strokeWidth(shape) : shape.size * 1.5,
    thinning: highlighter ? 0 : 0.5,
    smoothing: 0.5,
    streamline: 0.5,
    simulatePressure,
    last: complete
  }));
}

function arrowHead(start: Point, end: Point, size: number) {
  const length = Math.max(14, size * 3.5);
  const angle = Math.atan2(end[1] - start[1], end[0] - start[0]);
  const spread = Math.PI / 7;
  return [angle - spread, angle + spread].map((side) => [
    end[0] - Math.cos(side) * length,
    end[1] - Math.sin(side) * length
  ] as Point);
}

/** SVG path for a shape; `filled` paths use fill, the rest use stroke. */
export function shapePath(shape: DrawingShape, complete: boolean): { d: string; filled: boolean } {
  if (isFreehand(shape.tool)) return { d: freehandPath(shape, complete), filled: true };
  const [[x1, y1], [x2, y2]] = [shape.points[0], shape.points[shape.points.length - 1]];
  switch (shape.tool) {
    case 'line':
      return { d: `M${x1},${y1} L${x2},${y2}`, filled: false };
    case 'arrow': {
      const [left, right] = arrowHead([x1, y1], [x2, y2], shape.size);
      return { d: `M${x1},${y1} L${x2},${y2} M${left[0]},${left[1]} L${x2},${y2} L${right[0]},${right[1]}`, filled: false };
    }
    case 'rectangle':
      return { d: `M${x1},${y1} H${x2} V${y2} H${x1} Z`, filled: false };
    default: {
      const rx = Math.abs(x2 - x1) / 2;
      const ry = Math.abs(y2 - y1) / 2;
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      return { d: `M${cx - rx},${cy} a${rx},${ry} 0 1,0 ${rx * 2},0 a${rx},${ry} 0 1,0 ${-rx * 2},0`, filled: false };
    }
  }
}

// The polyline a shape's visible edge follows, for hit testing.
function edgePoints(shape: DrawingShape): Point[] {
  const points = shape.points.map(([x, y]) => [x, y] as Point);
  if (isFreehand(shape.tool)) return points;
  const [start, end] = [points[0], points[points.length - 1]];
  if (shape.tool === 'line') return [start, end];
  if (shape.tool === 'arrow') {
    const [left, right] = arrowHead(start, end, shape.size);
    return [start, end, left, end, right];
  }
  if (shape.tool === 'rectangle') {
    return [start, [end[0], start[1]], end, [start[0], end[1]], start];
  }
  const cx = (start[0] + end[0]) / 2;
  const cy = (start[1] + end[1]) / 2;
  const rx = Math.abs(end[0] - start[0]) / 2;
  const ry = Math.abs(end[1] - start[1]) / 2;
  return Array.from({ length: 49 }, (_, i) => {
    const t = (i / 48) * Math.PI * 2;
    return [cx + Math.cos(t) * rx, cy + Math.sin(t) * ry] as Point;
  });
}

function distanceToSegment(p: Point, a: Point, b: Point) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0
    ? 0
    : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSquared));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** True when an eraser of `radius` at `point` touches the shape's ink. */
export function shapeHitsPoint(shape: DrawingShape, point: Point, radius: number) {
  const edge = edgePoints(shape);
  const reach = radius + strokeWidth(shape) / 2;
  if (edge.length === 1) return Math.hypot(point[0] - edge[0][0], point[1] - edge[0][1]) <= reach;
  for (let i = 1; i < edge.length; i++) {
    if (distanceToSegment(point, edge[i - 1], edge[i]) <= reach) return true;
  }
  return false;
}

export function toPoint(x: number, y: number, pressure: number): DrawingPoint {
  return [Math.round(x * 10) / 10, Math.round(y * 10) / 10, Math.round(pressure * 100) / 100];
}
