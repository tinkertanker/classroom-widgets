// One hidden WebGL context that draws every wheel, die and animal on the board.
// Each picture is copied to its widget's own 2D canvas, so a widget at rest is
// a plain bitmap, and any number of widgets share one context (browsers allow
// about sixteen). The context is released soon after the last movement.
import { useCallback, useEffect, useRef } from 'react';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { Program } from './webgl';

export interface Stage {
  gl: WebGL2RenderingContext;
  /** Builds a mesh, program or texture once for this context. */
  once<T>(key: string, build: () => T): T;
}

let stage: (Stage & { canvas: HTMLCanvasElement; isSmooth: boolean }) | null = null;
let release: ReturnType<typeof setTimeout> | undefined;

let isSoftware: boolean | undefined;

/**
 * Whether the processor draws in place of a graphics card. Smoothing edges as
 * well then takes most of each frame, so only resting pictures are smoothed.
 */
function drawsInSoftware() {
  if (isSoftware === undefined) {
    const gl = document.createElement('canvas').getContext('webgl2');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    isSoftware = /swiftshader|llvmpipe|softpipe|basic render/i.test(String(gl?.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }
  return isSoftware;
}

function openStage() {
  if (stage && !stage.gl.isContextLost()) return stage;
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { antialias: !drawsInSoftware() });
  if (!gl) return null;
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const built = new Map<string, unknown>();
  stage = {
    canvas, gl, isSmooth: Boolean(gl.getContextAttributes()?.antialias),
    once<T>(key: string, build: () => T) {
      if (!built.has(key)) built.set(key, build());
      return built.get(key) as T;
    }
  };
  return stage;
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
  clearTimeout(release);
  release = setTimeout(closeStage, 10000);
}

/**
 * Draws one picture into a 2D canvas already sized in device pixels. One that
 * stays on show is `resting`, and has smooth edges on every machine.
 */
export function paint(target: HTMLCanvasElement, draw: (stage: Stage, width: number, height: number) => void, resting = false) {
  const { width, height } = target;
  const open = width && height ? openStage() : null;
  if (!open) return;
  const { canvas, gl } = open;
  // Grows to the largest picture and stays there, so it is not reallocated.
  // Halving a picture drawn at twice the size smooths its edges.
  const w = resting && !open.isSmooth ? width * 2 : width, h = (w / width) * height;
  if (canvas.width < w) canvas.width = w;
  if (canvas.height < h) canvas.height = h;
  gl.viewport(0, 0, w, h);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  draw(open, width, height);
  const context = target.getContext('2d')!;
  context.clearRect(0, 0, width, height);
  context.drawImage(canvas, 0, canvas.height - h, w, h, 0, 0, width, height);
  releaseSoon();
}

// The share of full resolution that moving pictures are drawn at. It falls on a
// machine that cannot keep up, such as one without a graphics card.
let resolution = 1;
let slowFrames = 0;

/** Copying a picture out costs as much as the whole hidden canvas, so it must not stay large. */
function shrinkStage() {
  if (stage) stage.canvas.width = stage.canvas.height = 1;
}

function judgeFrame(ms: number) {
  if (ms < 30) slowFrames = Math.max(slowFrames - 1, 0);
  // A very long gap is a hidden tab, not a slow machine.
  if (ms < 30 || ms > 500 || resolution < 0.45 || ++slowFrames < 4) return;
  resolution = Math.max(resolution * (ms > 50 ? 0.56 : 0.75), 0.4);
  slowFrames = 0;
  shrinkStage();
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

  const wake = useCallback(() => {
    if (frameRef.current) return;
    let last = 0;
    const loop = (now: number) => {
      frameRef.current = 0;
      const canvas = canvasRef.current;
      if (!canvas || hiddenRef.current) return;
      const paintAt = (share: number, resting = false) => {
        const width = Math.round(fullRef.current.width * share), height = Math.round(fullRef.current.height * share);
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        let again = false;
        paint(canvas, (open, w, h) => { again = drawRef.current(open, w, h, now); }, resting);
        if (resting || share > resolution) shrinkStage();
        return again;
      };
      if (last) judgeFrame(now - last);
      // Each movement first tries a little sharper than the last one ended.
      else if (resolution < 1) { resolution = Math.min(resolution / 0.75, 1); slowFrames = 0; }
      const share = last ? resolution : 1;
      last = now;
      if (paintAt(share)) frameRef.current = requestAnimationFrame(loop);
      else if (share < 1 || !stage?.isSmooth) paintAt(1, true);
    };
    frameRef.current = requestAnimationFrame(loop);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const density = Math.min((devicePixelRatio || 1) * zoom, 2);
    const observer = new ResizeObserver(([{ contentRect }]) => {
      const width = Math.round(contentRect.width * density), height = Math.round(contentRect.height * density);
      if (fullRef.current.width === width && fullRef.current.height === height) return;
      fullRef.current = { width, height };
      wake();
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
  }, [wake, zoom]);

  useEffect(() => () => {
    cancelAnimationFrame(frameRef.current);
    frameRef.current = 0;
  }, []);

  return { canvasRef, wake };
}
