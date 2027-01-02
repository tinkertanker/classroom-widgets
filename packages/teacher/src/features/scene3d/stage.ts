// One hidden WebGL context that draws every wheel, die and animal on the board.
// Each picture is copied to its widget's own 2D canvas, so a widget at rest is
// a plain bitmap, and any number of widgets share one context (browsers allow
// about sixteen). The context is released soon after the last movement.
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { createPacer, openWebGL, type Program } from './webgl';

export interface Stage {
  gl: WebGL2RenderingContext;
  /** Builds a mesh, program or texture once for this context. */
  once<T>(key: string, build: () => T): T;
}

let stage: (Stage & { canvas: HTMLCanvasElement }) | null = null;
let release: ReturnType<typeof setTimeout> | undefined;
let lastUsed = 0;
const KEEP_MS = 10000;

export function openStage() {
  if (stage && !stage.gl.isContextLost()) return stage;
  const canvas = document.createElement('canvas');
  const gl = openWebGL(canvas, { antialias: true });
  if (!gl) return null;
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const built = new Map<string, unknown>();
  stage = {
    canvas, gl,
    once<T>(key: string, build: () => T) {
      if (!built.has(key)) built.set(key, build());
      return built.get(key) as T;
    }
  };
  return stage;
}

/** Whether this machine draws 3D at all. */
export function has3D() {
  if (!openStage()) return false;
  releaseSoon();
  return true;
}

/** Whether this machine can run a scene's shaders. If not, its widget stays flat. */
export function canPaint(program: (stage: Stage) => Program): boolean {
  try {
    const open = openStage();
    if (open) program(open).use();
    return Boolean(open);
  } catch (error) {
    console.warn('3D is off:', error);
    return false;
  }
}

/** Compiles a scene's shaders without holding up the page. */
export async function compile(program: (stage: Stage) => Program) {
  const open = openStage();
  if (!open) return;
  releaseSoon();
  const compiling = program(open);
  while (!compiling.isReady()) await new Promise((done) => { setTimeout(done, 8); });
}

/**
 * Draws a scene once, unseen. Drivers finish building a shader at its first
 * draw, and copying that picture out would hold up the page until they are done.
 */
export async function rehearse(draw: (stage: Stage, width: number, height: number) => void) {
  const open = openStage();
  if (!open) return;
  releaseSoon();
  const { gl } = open;
  gl.viewport(0, 0, 64, 64);
  draw(open, 64, 64);
  const drawn = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  while (drawn && !gl.isContextLost() && gl.getSyncParameter(drawn, gl.SYNC_STATUS) !== gl.SIGNALED) {
    await new Promise((done) => { setTimeout(done, 8); });
  }
  gl.deleteSync(drawn);
}

function closeStage() {
  stage?.gl.getExtension('WEBGL_lose_context')?.loseContext();
  stage = null;
}

function releaseSoon() {
  // Called for every picture, so it notes the time instead of moving the timer.
  lastUsed = performance.now();
  release ??= setTimeout(function check() {
    const left = lastUsed + KEEP_MS - performance.now();
    release = left > 0 ? setTimeout(check, left) : undefined;
    if (!release) closeStage();
  }, KEEP_MS);
}

/**
 * Draws one picture into a 2D canvas already sized in device pixels.
 */
export function paint(target: HTMLCanvasElement, draw: (stage: Stage, width: number, height: number) => void) {
  const { width, height } = target;
  const open = width && height ? openStage() : null;
  if (!open) return;
  const { canvas, gl } = open;
  // Grows to the largest picture and stays there, so it is not reallocated.
  if (canvas.width < width) canvas.width = width;
  if (canvas.height < height) canvas.height = height;
  gl.viewport(0, 0, width, height);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  draw(open, width, height);
  const context = target.getContext('2d')!;
  context.globalCompositeOperation = 'copy';
  context.drawImage(canvas, 0, canvas.height - height, width, height, 0, 0, width, height);
  releaseSoon();
}

const pacer = createPacer();

/** Copying a picture out costs as much as the whole hidden canvas, so it must not stay large. */
function shrinkStage() {
  if (stage) stage.canvas.width = stage.canvas.height = 1;
}

/**
 * Keeps a canvas painted. `draw` gets the frame's time and returns whether it
 * needs another frame; when it does not, the loop stops on a picture at full
 * resolution and nothing runs until `wake` is called, the canvas is resized or the board is zoomed.
 */
export function useScene(draw: (stage: Stage, width: number, height: number, now: number) => boolean) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;
  const frameRef = useRef(0);
  const fullRef = useRef({ width: 0, height: 0 });
  const hiddenRef = useRef(false);
  const zoom = useWorkspaceStore((state) => state.scale) || 1;

  const start = useCallback((isFirst: boolean) => {
    if (frameRef.current) return;
    let last = 0;
    const loop = (now: number) => {
      frameRef.current = 0;
      const canvas = canvasRef.current;
      if (!canvas || !fullRef.current.width || hiddenRef.current) return;
      const paintAt = (share: number) => {
        const width = Math.round(fullRef.current.width * share), height = Math.round(fullRef.current.height * share);
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        let again = false;
        paint(canvas, (open, w, h) => { again = drawRef.current(open, w, h, now); });
        if (share > pacer.share) shrinkStage();
        return again;
      };
      if (!last) pacer.retry();
      else if (pacer.judge(now - last)) shrinkStage();
      const share = last ? pacer.share : 1;
      last = now;
      if (paintAt(share)) frameRef.current = requestAnimationFrame(loop);
      else if (share < 1) paintAt(1);
    };
    if (isFirst) loop(performance.now());
    else frameRef.current = requestAnimationFrame(loop);
  }, []);
  const wake = useCallback(() => start(false), [start]);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const density = Math.min((devicePixelRatio || 1) * zoom, 2);
    const observer = new ResizeObserver(([{ contentRect }]) => {
      const width = Math.round(contentRect.width * density), height = Math.round(contentRect.height * density);
      const isFirst = !fullRef.current.width;
      if (fullRef.current.width === width && fullRef.current.height === height) return;
      fullRef.current = { width, height };
      // The first picture is drawn before the page shows the canvas, so it is never seen empty.
      start(isFirst);
    });
    observer.observe(canvas);
    // Scrolled off the board, a scene stops, and catches up when it returns.
    const sight = new IntersectionObserver(([{ isIntersecting }]) => {
      const returned = hiddenRef.current && isIntersecting;
      hiddenRef.current = !isIntersecting;
      if (returned) wake();
    });
    sight.observe(canvas);
    return () => { observer.disconnect(); sight.disconnect(); };
  }, [start, wake, zoom]);

  useEffect(() => () => {
    cancelAnimationFrame(frameRef.current);
    frameRef.current = 0;
  }, []);

  return { canvasRef, wake };
}
