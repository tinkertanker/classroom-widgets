// WebGL2 set-up shared by every 3D element. Hand-written, like the rest of this
// folder, because a 3D library costs more to download than everything these
// elements replace.

const reduced = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
export const prefersReducedMotion = () => Boolean(reduced?.matches);

export interface Program {
  /** Whether the driver has finished compiling. Asking does not wait for it. */
  isReady(): boolean;
  /** Throws if the shaders do not work on this machine. */
  use(): void;
  uniform(name: string): WebGLUniformLocation | null;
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
  return {
    isReady: () => !parallel || gl.isContextLost() || gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR),
    // Status is read on first use, not after linking, so the driver can compile
    // in the background when a caller prepares a program ahead of time.
    use() {
      if (!locations.size && !gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
        const logs = gl.getAttachedShaders(program)?.map((shader) => gl.getShaderInfoLog(shader)) ?? [];
        throw new Error(`Shader failed: ${gl.getProgramInfoLog(program)} ${logs.join(' ')}`);
      }
      gl.useProgram(program);
    },
    uniform(name) {
      if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name));
      return locations.get(name)!;
    }
  };
}
