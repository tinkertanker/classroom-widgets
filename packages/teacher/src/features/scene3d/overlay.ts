// One canvas over the whole page for confetti and fireworks. It exists only
// while something is in the air: an idle board has no canvas and no frames.
import { createProgram, prefersReducedMotion, type Program } from './webgl';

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
let resolution = 1;
let slowFrames = 0;
let lastFrame = 0;

function close() {
  canvas?.remove();
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  canvas = gl = null;
  programs = new Map();
}

function open() {
  if (gl?.isContextLost()) close();
  if (gl) return gl;
  canvas = document.createElement('canvas');
  gl = canvas.getContext('webgl2', { antialias: false, depth: false });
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
  programOf(vertex, fragment);
  if (!frame) releaseSoon();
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
    resolution = 1;
    slowFrames = lastFrame = 0;
    frame = requestAnimationFrame(tick);
  }
  return true;
}

function tick(now: number) {
  const step = Math.min((now - (lastFrame || now)) / 1000, 0.05);
  // Trade sharpness for smoothness on a machine that cannot keep up.
  if (step > 0.024 && resolution > 0.4 && ++slowFrames > 4) {
    resolution *= 0.75;
    slowFrames = 0;
  }
  lastFrame = now;
  const width = innerWidth, height = innerHeight;
  // Never more pixels than a full-HD projector shows.
  const density = Math.min(devicePixelRatio || 1, 1920 / width, 1080 / height) * resolution;
  const w = Math.round(width * density), h = Math.round(height * density);
  if (canvas!.width !== w || canvas!.height !== h) { canvas!.width = w; canvas!.height = h; }
  gl!.viewport(0, 0, w, h);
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
