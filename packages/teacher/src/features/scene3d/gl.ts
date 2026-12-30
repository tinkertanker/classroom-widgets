// Meshes, matrices and lighting for the 3D elements that show solid objects.

export type Vec3 = readonly [number, number, number];
/** Column-major, as WebGL reads it. */
export type Mat4 = Float32Array;

export interface Mesh {
  vao: WebGLVertexArrayObject;
  count: number;
}

/** Interleaved float attributes, bound to locations 0, 1, 2… in order. */
export function createMesh(gl: WebGL2RenderingContext, data: ArrayLike<number>, index: ArrayLike<number>, sizes: number[]): Mesh {
  const vao = gl.createVertexArray()!;
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
  const stride = sizes.reduce((sum, size) => sum + size, 0) * 4;
  let offset = 0;
  sizes.forEach((size, location) => {
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset);
    offset += size * 4;
  });
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(index), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return { vao, count: index.length };
}

export function drawMesh(gl: WebGL2RenderingContext, mesh: Mesh, instances = 1) {
  gl.bindVertexArray(mesh.vao);
  gl.drawElementsInstanced(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0, instances);
}

// ---------------------------------------------------------------- matrices

export function multiply(...matrices: Mat4[]): Mat4 {
  return matrices.reduce((a, b) => {
    const out = new Float32Array(16);
    for (let column = 0; column < 4; column++) {
      for (let row = 0; row < 4; row++) {
        let sum = 0;
        for (let k = 0; k < 4; k++) sum += a[k * 4 + row] * b[column * 4 + k];
        out[column * 4 + row] = sum;
      }
    }
    return out;
  });
}

export const translate = (x: number, y: number, z: number): Mat4 =>
  new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);

export const scale = (x: number, y = x, z = x): Mat4 =>
  new Float32Array([x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]);

/** Rotation about x, then y, then z (radians). */
export function rotate(x: number, y = 0, z = 0): Mat4 {
  const [sx, cx, sy, cy, sz, cz] = [Math.sin(x), Math.cos(x), Math.sin(y), Math.cos(y), Math.sin(z), Math.cos(z)];
  return new Float32Array([
    cy * cz, cy * sz, -sy, 0,
    sx * sy * cz - cx * sz, sx * sy * sz + cx * cz, sx * cy, 0,
    cx * sy * cz + sx * sz, cx * sy * sz - sx * cz, cx * cy, 0,
    0, 0, 0, 1
  ]);
}

/** `fov` is the vertical field of view in radians. */
export function perspective(fov: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fov / 2);
  return new Float32Array([
    f / aspect, 0, 0, 0, 0, f, 0, 0,
    0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0
  ]);
}

// ---------------------------------------------------------------- lighting

/** A small studio: a warm key light, a soft box overhead and a cool floor bounce. */
export const LIGHTING = `
const vec3 KEY = normalize(vec3(-0.45, 0.75, 0.62));
vec3 studio(vec3 r) {
  vec3 room = mix(vec3(0.34, 0.31, 0.36), vec3(0.86, 0.9, 1.0), smoothstep(-0.5, 0.7, r.y));
  float box = smoothstep(0.62, 0.8, dot(r, KEY)) + 0.5 * smoothstep(0.86, 0.95, dot(r, normalize(vec3(0.8, 0.3, 0.5))));
  return room + box * vec3(1.0, 0.96, 0.88);
}
// metal 0 is plastic or clay, 1 is polished metal. gloss scales the reflections.
vec3 shade(vec3 albedo, vec3 n, vec3 v, float metal, float gloss, float occlusion) {
  vec3 r = reflect(-v, n);
  float fresnel = pow(1.0 - max(dot(n, v), 0.0), 4.0);
  float key = max((dot(n, KEY) + 0.25) / 1.25, 0.0);
  vec3 ambient = mix(vec3(0.42, 0.36, 0.38), vec3(0.62, 0.66, 0.74), n.y * 0.5 + 0.5) * occlusion;
  vec3 clay = albedo * (ambient + key * vec3(0.78, 0.74, 0.68) * mix(0.6, 1.0, occlusion));
  vec3 light = mix(clay, albedo * studio(r) * 1.05, metal);
  light += (1.0 - metal) * gloss * (fresnel * 0.45 + 0.55 * pow(max(dot(r, KEY), 0.0), 48.0)) * studio(r) * occlusion;
  return light;
}`;
