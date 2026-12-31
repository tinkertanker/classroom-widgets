// Dice in a felt-lined wooden tray. Pips are drawn by the shader from the
// die's own coordinates, so they stay crisp however large the widget is.
import { createProgram } from './webgl';
import { createMesh, drawMesh, LIGHTING, multiply, perspective, rotate, translate, type Mat4 } from './gl';
import { diePose, TRAY, type Throw } from './diceThrow';
import type { Stage } from './stage';

const COLOURS = [[0.62, 0.05, 0.12], [0.05, 0.23, 0.57], [0.02, 0.36, 0.2], [0.42, 0.15, 0.64], [0.58, 0.22, 0.01], [0.0, 0.33, 0.41]];

const VERTEX = /* glsl */`
layout(location = 0) in vec3 aPosition; layout(location = 1) in vec3 aNormal;
uniform mat4 uCamera, uModel;
out vec3 vWorld, vNormal, vLocal, vLocalNormal;
void main() {
  vec4 world = uModel * vec4(aPosition, 1.0);
  vWorld = world.xyz; vNormal = mat3(uModel) * aNormal; vLocal = aPosition; vLocalNormal = aNormal;
  gl_Position = uCamera * world;
}`;

const FRAGMENT = /* glsl */`
in vec3 vWorld, vNormal, vLocal, vLocalNormal; out vec4 colour;
uniform vec3 uEye, uColour; uniform int uKind, uDice; uniform mat4 uModel; uniform vec3 uAt[6];
${LIGHTING}
// How far p is inside the nearest pip of a face; the ace is larger, as on real dice.
float pip(vec2 p, int value) {
  float d = 9.0;
  if (value % 2 == 1) d = length(p) - (value == 1 ? 0.17 : 0.114);
  if (value > 1) d = min(d, min(length(p - 0.258), length(p + 0.258)) - 0.114);
  if (value > 3) d = min(d, length(abs(p) - 0.258) - 0.114);
  if (value == 6) d = min(d, length(vec2(abs(p.x) - 0.258, p.y)) - 0.114);
  return -d;
}
void main() {
  vec3 n = normalize(vNormal), v = normalize(uEye - vWorld), albedo = uColour;
  float occlusion = 1.0, gloss = 0.8;
  if (uKind == 0) {
    vec3 side = abs(vLocal);
    int axis = side.x > side.y && side.x > side.z ? 0 : side.y > side.z ? 1 : 2;
    bool front = vLocal[axis] > 0.0;
    int value = front ? axis + 1 : 6 - axis;
    vec2 face = vec2(vLocal[(axis + 1) % 3], vLocal[(axis + 2) % 3]);
    float inside = pip(face, value), blur = fwidth(inside);
    // The rim of each pip catches the light the way a drilled hollow does.
    vec2 slope = vec2(dFdx(inside), dFdy(inside)) / max(blur, 1e-5);
    n = normalize(n + (vec3(slope.x, slope.y, 0.0)) * 0.55 * smoothstep(0.035, 0.0, abs(inside - 0.012)));
    albedo = mix(albedo, vec3(0.98, 0.97, 0.94), smoothstep(-blur, blur, inside));
    // Sides stand in shade, so the face on top is the one that is read.
    albedo *= mix(0.62, 1.0, smoothstep(0.35, 0.8, n.y));
  } else if (uKind == 1) {
    vec2 weave = fract(vWorld.xz * 19.0) - 0.5;
    albedo *= 0.94 + 0.1 * smoothstep(0.5, 0.1, length(weave));
    gloss = 0.0;
    vec2 edge = vec2(${TRAY.x + 0.02}, ${TRAY.z + 0.02}) - abs(vWorld.xz);
    occlusion = mix(0.55, 1.0, smoothstep(0.0, 0.7, min(edge.x, edge.y)));
    for (int i = 0; i < uDice; i++) {
      float lift = max(uAt[i].y - 0.5, 0.0);
      vec2 away = vWorld.xz - uAt[i].xz - vec2(0.32, 0.3) * (0.5 + lift);
      occlusion *= 1.0 - 0.62 / (1.0 + lift * 1.4) * smoothstep(0.86 + lift * 0.5, 0.28, length(away));
    }
  } else {
    float grain = sin(vWorld.x * 3.0 + sin(vWorld.z * 7.0) * 0.8 + vWorld.y * 14.0) * 0.5 + 0.5;
    albedo *= 0.84 + 0.2 * grain;
    gloss = 0.35;
  }
  colour = vec4(sqrt(shade(albedo * albedo, n, v, 0.0, gloss, occlusion)), 1.0);
}`;

/** A cube with rounded edges: a flat grid per face, pulled in to a smaller core. */
function roundedCube(gl: WebGL2RenderingContext) {
  const data: number[] = [], index: number[] = [];
  const cuts = [-0.5, -0.47, -0.43, -0.38, 0.38, 0.43, 0.47, 0.5], core = 0.38;
  for (let axis = 0; axis < 3; axis++) {
    for (const side of [-1, 1]) {
      const base = data.length / 6;
      cuts.forEach((a, i) => cuts.forEach((b, j) => {
        const p = [0, 0, 0];
        p[axis] = side * 0.5; p[(axis + 1) % 3] = a; p[(axis + 2) % 3] = b;
        const inner = p.map((n) => Math.min(Math.max(n, -core), core));
        const out = p.map((n, k) => n - inner[k]);
        const length = Math.hypot(...out);
        data.push(...inner.map((n, k) => n + (out[k] / length) * (0.5 - core)), ...out.map((n) => n / length));
        if (i && j) {
          const at = base + i * cuts.length + j;
          index.push(at, at - 1, at - cuts.length, at - 1, at - cuts.length - 1, at - cuts.length);
        }
      }));
    }
  }
  return createMesh(gl, data, index, [3, 3]);
}

/** The tray's wall: a rounded profile carried around a rounded rectangle. */
function trayWall(gl: WebGL2RenderingContext) {
  const profile = [[0, 0, -1, 0], [0, 0.26, -1, 0.2], [0.05, 0.36, -0.6, 0.8], [0.14, 0.4, 0, 1], [0.25, 0.36, 0.6, 0.8], [0.32, 0.24, 1, 0.2], [0.34, -0.25, 1, 0]];
  const data: number[] = [], index: number[] = [], corner = 0.35, around = 40;
  for (let s = 0; s <= around; s++) {
    // Ten steps to a corner; the straight sides join one corner to the next.
    const quarter = Math.floor((s % around) / 10), angle = (quarter + ((s % around) % 10) / 9) * Math.PI / 2;
    const c = Math.cos(angle), i = Math.sin(angle);
    const cx = (quarter === 0 || quarter === 3 ? 1 : -1) * (TRAY.x - corner), cz = (quarter < 2 ? 1 : -1) * (TRAY.z - corner);
    profile.forEach(([out, y, nOut, ny], row) => {
      const length = Math.hypot(nOut, ny);
      data.push(cx + c * (corner + out), y, cz + i * (corner + out), (c * nOut) / length, ny / length, (i * nOut) / length);
      if (s && row) {
        const at = s * profile.length + row, before = at - profile.length;
        index.push(at, at - 1, before, at - 1, before - 1, before);
      }
    });
  }
  return createMesh(gl, data, index, [3, 3]);
}

export const diceProgram = ({ gl, once }: Stage) => once('dice', () => createProgram(gl, VERTEX, FRAGMENT));

export function drawDice(stage: Stage, width: number, height: number, thrown: Throw, time: number) {
  const { gl, once } = stage, shader = diceProgram(stage);
  const { cube, wall, floor } = once('dice-meshes', () => ({
    cube: roundedCube(gl),
    wall: trayWall(gl),
    floor: createMesh(gl, [-1, 1].flatMap((x) => [-1, 1].flatMap((z) => [x * TRAY.x, 0, z * TRAY.z, 0, 1, 0])), [0, 1, 2, 1, 3, 2], [3, 3])
  }));
  const aspect = width / height, fov = 0.5, pitch = 1.24;
  const reach = Math.max((TRAY.x + 0.75) / aspect, TRAY.z * Math.sin(pitch) + 0.62) / Math.tan(fov / 2) + 0.9;
  const camera = multiply(perspective(fov, aspect, 0.5, 60), translate(0, -0.08, -reach), rotate(pitch, 0, 0));
  const poses = thrown.dice.map((_, die) => diePose(thrown, die, time));

  shader.use();
  gl.uniformMatrix4fv(shader.uniform('uCamera'), false, camera);
  gl.uniform3f(shader.uniform('uEye'), 0, Math.sin(pitch) * reach, Math.cos(pitch) * reach);
  gl.uniform1i(shader.uniform('uDice'), poses.length);
  gl.uniform3fv(shader.uniform('uAt'), poses.flatMap((pose) => [pose[12], pose[13], pose[14]]));
  const part = (mesh: typeof cube, kind: number, model: Mat4, colour: number[]) => {
    gl.uniform1i(shader.uniform('uKind'), kind);
    gl.uniformMatrix4fv(shader.uniform('uModel'), false, model);
    gl.uniform3fv(shader.uniform('uColour'), colour);
    drawMesh(gl, mesh);
  };
  const still = translate(0, 0, 0);
  part(floor, 1, still, [0.16, 0.43, 0.38]);
  part(wall, 2, still, [0.76, 0.5, 0.29]);
  poses.forEach((pose, die) => part(cube, 0, pose, COLOURS[die]));
}
