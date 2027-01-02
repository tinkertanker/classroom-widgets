// One canvas over the whole page for confetti and fireworks. It exists only
// while something is in the air: an idle board has no canvas and no frames.
import { createPacer, createProgram, openWebGL, prefersReducedMotion, type Program } from './webgl';

/** Draws one frame and returns whether the effect needs another. */
type Effect = (frame: {
  gl: WebGL2RenderingContext;
  /** Seconds since the last frame, held short so a hidden tab resumes where it was. */
  step: number;
  width: number;
  height: number;
  still: boolean;
}, program: Program) => boolean;

/** GLSL: three random numbers for each particle, fixed by a seed. */
export const RANDOM = /* glsl */`
vec3 random(int id, int salt, float seed) {
  uvec3 v = uvec3(id, salt, int(seed)) * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return vec3(v >> 8u) / 16777215.0;
}`;

let canvas: HTMLCanvasElement | null = null;
let gl: WebGL2RenderingContext | null = null;
let programs = new Map<string, Program>();
let effects: { draw: Effect; program: Program }[] = [];
let frame = 0;
let release: ReturnType<typeof setTimeout> | undefined;
let pacer = createPacer();
let lastFrame = 0;

function close() {
  canvas?.remove();
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  canvas = gl = null;
  programs = new Map();
}

/** Fits the canvas to the page, with never more pixels than a full-HD projector shows. */
function fit(target: HTMLCanvasElement) {
  const density = Math.min(devicePixelRatio || 1, 1920 / innerWidth, 1080 / innerHeight) * pacer.share;
  const width = Math.round(innerWidth * density), height = Math.round(innerHeight * density);
  if (target.width !== width) target.width = width;
  if (target.height !== height) target.height = height;
}

function open() {
  if (gl?.isContextLost()) close();
  if (gl) return gl;
  canvas = document.createElement('canvas');
  // Sized before it has a context: resizing a drawing buffer holds up the page.
  fit(canvas);
  gl = openWebGL(canvas, { antialias: false, depth: false });
  if (!gl) return null;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:9999';
  gl.enable(gl.BLEND);
  gl.bindVertexArray(gl.createVertexArray());
  return gl;
}

function programOf(vertex: string, fragment: string): Program {
  let found = programs.get(vertex);
  if (!found) programs.set(vertex, found = createProgram(gl!, vertex, fragment));
  return found;
}

// Kept briefly for the next winner, then nothing stays on the GPU.
function releaseSoon() {
  clearTimeout(release);
  release = setTimeout(close, 10000);
}

/** Compiles an effect's shaders ahead of time, such as while the wheel spins. */
export function prepare(vertex: string, fragment: string) {
  if (!open()) return;
  const program = programOf(vertex, fragment);
  if (!frame) releaseSoon();
  // Asking whether the shaders work can take several milliseconds, so it is
  // done before the moment they are needed. `run` reports any fault.
  const check = () => {
    if (!program.isReady()) setTimeout(check, 50);
    else try { program.use(); } catch { /* reported by run */ }
  };
  setTimeout(check, 50);
}

/**
 * Runs an effect. Returns false, before anything is on the page, where there is
 * no WebGL or the shaders do not work, so that the caller can fall back.
 */
export function run(vertex: string, fragment: string, draw: Effect): boolean {
  if (!open()) return false;
  const program = programOf(vertex, fragment);
  try {
    program.use();
  } catch (error) {
    console.warn('3D is off:', error);
    if (!frame) releaseSoon();
    return false;
  }
  effects.push({ draw, program });
  if (!frame) {
    clearTimeout(release);
    document.body.append(canvas!);
    pacer = createPacer();
    lastFrame = 0;
    frame = requestAnimationFrame(tick);
  }
  return true;
}

function tick(now: number) {
  const gap = now - (lastFrame || now), step = Math.min(gap / 1000, 0.05);
  // Trade sharpness for smoothness on a machine that cannot keep up.
  pacer.judge(gap);
  lastFrame = now;
  const width = innerWidth, height = innerHeight;
  fit(canvas!);
  gl!.viewport(0, 0, canvas!.width, canvas!.height);
  gl!.clear(gl!.COLOR_BUFFER_BIT);
  const still = prefersReducedMotion();
  effects = effects.filter(({ draw, program }) => draw({ gl: gl!, step, width, height, still }, program) && !gl!.isContextLost());
  if (effects.length) {
    frame = requestAnimationFrame(tick);
  } else {
    frame = 0;
    canvas!.remove();
    releaseSoon();
  }
}
