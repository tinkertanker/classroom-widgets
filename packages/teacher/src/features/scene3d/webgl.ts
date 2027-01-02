// WebGL2 set-up shared by every 3D element. Hand-written, like the rest of this
// folder, because a 3D library costs more to download than everything these
// elements replace.

const reduced = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
export const prefersReducedMotion = () => Boolean(reduced?.matches);

let isSoftware = false;

/**
 * A WebGL2 context, or null where there is none or the processor would draw in
 * place of a graphics card. That costs several times what the flat versions do.
 */
export function openWebGL(canvas: HTMLCanvasElement, attributes?: WebGLContextAttributes): WebGL2RenderingContext | null {
  const gl = isSoftware ? null : canvas.getContext('webgl2', attributes);
  if (!gl) return null;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  isSoftware = /swiftshader|llvmpipe|softpipe|basic render/i.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
  if (!isSoftware) return gl;
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return null;
}

/**
 * The share of full resolution to draw moving pictures at. It falls when frames
 * come slower than 30 a second, the steady rate of some screens and of laptops
 * saving power.
 */
export function createPacer() {
  let slowFrames = 0;
  return {
    share: 1,
    /** Takes the time since the last frame, and returns whether the share fell. */
    judge(ms: number) {
      if (ms < 36) slowFrames = Math.max(slowFrames - 1, 0);
      // A very long gap is a hidden tab, not a slow machine.
      if (ms < 36 || ms > 500 || this.share < 0.45 || ++slowFrames < 4) return false;
      this.share = Math.max(this.share * (ms > 50 ? 0.56 : 0.75), 0.4);
      slowFrames = 0;
      return true;
    },
    /** Tries a little sharper than the last movement ended. */
    retry() {
      this.share = Math.min(this.share / 0.75, 1);
      slowFrames = 0;
    }
  };
}

export interface Program {
  /** Whether the driver has finished compiling. Asking does not wait for it. */
  isReady(): boolean;
  /** Throws if the shaders do not work on this machine. */
  use(): void;
  uniform(name: string): WebGLUniformLocation | null;
  /** Sets a float uniform, if it has changed since this last set it. */
  number(name: string, value: number): void;
}

export function createProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string): Program {
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, `#version 300 es\nprecision highp float;\n${source}`);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  const locations = new Map<string, WebGLUniformLocation | null>();
  const numbers = new Map<string, number>();
  let works = false;
  return {
    isReady: () => !parallel || gl.isContextLost() || gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR),
    // Status is read on first use, not after linking, so the driver can compile
    // in the background when a caller prepares a program ahead of time.
    use() {
      works ||= Boolean(gl.getProgramParameter(program, gl.LINK_STATUS)) || gl.isContextLost();
      if (!works) {
        const logs = gl.getAttachedShaders(program)?.map((shader) => gl.getShaderInfoLog(shader)) ?? [];
        throw new Error(`Shader failed: ${gl.getProgramInfoLog(program)} ${logs.join(' ')}`);
      }
      gl.useProgram(program);
    },
    uniform(name) {
      if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name));
      return locations.get(name)!;
    },
    number(name, value) {
      if (numbers.get(name) === value) return;
      numbers.set(name, value);
      gl.uniform1f(this.uniform(name), value);
    }
  };
}
