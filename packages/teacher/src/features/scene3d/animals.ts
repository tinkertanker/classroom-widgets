// Clay animals. Each is a few dozen ellipsoids whose surfaces are melted
// together when the animal is first shown, so the download is a table of
// numbers instead of a 3D model. Markings are painted by the shader.
import { createProgram } from './webgl';
import { createMesh, drawMesh, LIGHTING, multiply, perspective, rotate, scale, translate, type Mat4, type Vec3 } from './gl';
import { canPaint, compile, openStage, rehearse, type Stage } from './stage';
import { ANIMALS, type AnimalName, type MarkSpec, type Pose, type SolidSpec } from './animalModels';

export const JOINTS = ['body', 'head', 'earL', 'earR', 'armL', 'armR', 'tail', 'eyes', 'legL', 'legR'] as const;
const MARKS = 14;

const VERTEX = /* glsl */`
layout(location = 0) in vec3 aPosition; layout(location = 1) in vec3 aNormal; layout(location = 2) in vec3 aColour;
layout(location = 3) in vec4 aJoint;
uniform mat4 uCamera, uJoints[${JOINTS.length}]; uniform float uShadow, uWidth;
out vec3 vRest, vWorld, vNormal, vColour; out float vOcclusion; flat out float vPlain, vGloss, vOutline;
void main() {
  mat4 joint = uJoints[int(aJoint.x)] * aJoint.z + uJoints[int(aJoint.y)] * (1.0 - aJoint.z);
  vec4 world = joint * vec4(aPosition, 1.0);
  vRest = aPosition; vWorld = world.xyz; vNormal = mat3(joint) * aNormal; vColour = aColour;
  // The last number packs the occlusion with three flags.
  vOutline = step(7.5, aJoint.w); float rest = aJoint.w - 8.0 * vOutline;
  vGloss = step(3.5, rest); rest -= 4.0 * vGloss; vPlain = step(1.5, rest); vOcclusion = rest - 2.0 * vPlain;
  // A second skin, without eyes, is a little fatter and stands behind the first,
  // which leaves an outline around the whole animal.
  gl_Position = uCamera * vec4(world.xyz + normalize(vNormal) * uWidth * vOutline, 1.0);
  if (vOutline > 0.0) gl_Position.z = gl_Position.w * 0.9999;
}`;

const FRAGMENT = /* glsl */`
in vec3 vRest, vWorld, vNormal, vColour; in float vOcclusion; flat in float vPlain, vGloss, vOutline; out vec4 colour;
uniform vec3 uEye, uOutline; uniform int uMarks; uniform vec4 uAt[${MARKS}]; uniform vec3 uSize[${MARKS}], uInk[${MARKS}]; uniform vec4 uSmile[2]; uniform float uShadow;
${LIGHTING}
void main() {
  if (uShadow > 0.0) {
    float soft = max(0.0, 1.0 - length(vRest.xz));
    colour = vec4(0.0, 0.0, 0.0, soft * soft * (3.0 - 2.0 * soft) * uShadow);
    return;
  }
  if (vOutline > 0.0) { colour = vec4(uOutline, 1.0); return; }
  vec3 albedo = vColour;
  if (vPlain < 0.5) {
    float pixel = length(fwidth(vRest));
    for (int i = 0; i < uMarks; i++) {
      vec3 from = (vRest - uAt[i].xyz) / uSize[i];
      float d = dot(from, from);
      if (d > 1.0) continue;
      d = sqrt(d);
      float soft = uAt[i].w > 0.0 ? uAt[i].w : min(length(from / uSize[i]) / max(d, 0.01) * pixel, 1.0);
      albedo = mix(albedo, uInk[i], smoothstep(1.0, 1.0 - soft, d) * (uAt[i].w > 0.0 ? 0.62 : 1.0));
    }
    for (int i = 0; i < 2; i++) {
      // A smile is the lower part of a circle drawn on the front of the face.
      vec2 p = vRest.xy - uSmile[i].xy;
      float along = atan(p.x, -p.y);
      float d = abs(length(p) - uSmile[i].z);
      vec2 tip = vec2(sin(1.15), -cos(1.15)) * uSmile[i].z;
      if (abs(along) > 1.15) d = length(vec2(abs(p.x), p.y) - tip);
      // Never thinner than a pixel, or it breaks up on a small sticker.
      float w = uSmile[i].w > 0.0 ? max(uSmile[i].w, pixel * 0.75) : 0.0;
      if (vRest.z > 0.0 && w > 0.0) albedo = mix(albedo, vec3(0.2, 0.1, 0.11), smoothstep(w, w - fwidth(d) * 1.5, d));
    }
  }
  vec3 n = normalize(vNormal), v = normalize(uEye - vWorld);
  vec3 light = shade(albedo * albedo, n, v, 0.0, mix(0.32, 1.3, vGloss), vOcclusion);
  // Light carries a little way through soft clay at its edges.
  light += albedo * albedo * 0.2 * pow(1.0 - max(dot(n, v), 0.0), 2.0) * (1.0 - vGloss);
  colour = vec4(sqrt(light), 1.0);
}`;

// ---------------------------------------------------------------- modelling

interface Solid {
  at: Vec3;
  size: Vec3;
  /** Inverse rotation, applied to a point before measuring. */
  turn: Mat4 | null;
  taper: number;
  colour: Vec3;
  joint: number;
  /** Stands on its own instead of melting into its neighbours: eyes and noses. */
  separate: boolean;
  gloss: boolean;
}

const hex = (colour: string): Vec3 => [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16) / 255) as unknown as Vec3;

/**
 * Approximate distance from a point to an ellipsoid that narrows towards its
 * top. Called about half a million times per animal, so it allocates nothing.
 */
function distanceTo(solid: Solid, x: number, y: number, z: number): number {
  x -= solid.at[0]; y -= solid.at[1]; z -= solid.at[2];
  const m = solid.turn;
  if (m) {
    const [ox, oy, oz] = [x, y, z];
    x = m[0] * ox + m[1] * oy + m[2] * oz;
    y = m[4] * ox + m[5] * oy + m[6] * oz;
    z = m[8] * ox + m[9] * oy + m[10] * oz;
  }
  const ry = solid.size[1];
  const narrow = solid.taper ? 1 - solid.taper * Math.min(Math.max(y / ry, -1), 1) : 1;
  const rx = solid.size[0] * narrow, rz = solid.size[2] * narrow;
  const a = x / rx, b = y / ry, c = z / rz;
  const k0 = Math.sqrt(a * a + b * b + c * c);
  if (k0 < 1e-4) return -Math.min(rx, ry, rz);
  const u = a / rx, v = b / ry, w = c / rz;
  return (k0 * (k0 - 1)) / Math.sqrt(u * u + v * v + w * w);
}

const MELT = 0.075;
function surface(solids: Solid[], x: number, y: number, z: number): number {
  let result = 9;
  for (const solid of solids) {
    const d = distanceTo(solid, x, y, z);
    const h = Math.max(MELT - Math.abs(result - d), 0) / MELT;
    result = Math.min(result, d) - h * h * MELT * 0.25;
  }
  return result;
}

const HIDDEN = new Array<number>(13).fill(0);

type Sculpture = { data: Float32Array; index: Uint16Array };

/** Pauses after each solid, so the work can be spread over several frames. */
function* sculpt(solids: Solid[]): Generator<void, Sculpture> {
  const melted = solids.filter((solid) => !solid.separate);
  const data: number[] = [], index: number[] = [];
  for (const solid of solids) {
    const group = solid.separate ? [solid] : melted;
    const near = group.filter((other) => other === solid
      || Math.hypot(...other.at.map((n, i) => n - solid.at[i])) < Math.max(...other.size) + Math.max(...solid.size) + 0.15);
    const biggest = Math.max(...solid.size);
    const rows = biggest > 0.4 ? 13 : biggest > 0.25 ? 9 : biggest > 0.17 || (solid.gloss && biggest > 0.08) ? 7 : biggest > 0.08 ? 5 : 4, columns = rows * 2;
    const base = data.length / 13;
    const rooms: number[] = [];
    const hidden = new Set<number>();
    for (let row = 0; row <= rows; row++) {
      for (let column = 0; column <= columns; column++) {
        const polar = (row / rows) * Math.PI, around = (column / columns) * Math.PI * 2;
        const ly = Math.cos(polar), narrow = 1 - solid.taper * ly;
        const local = [
          Math.sin(polar) * Math.cos(around) * solid.size[0] * narrow, ly * solid.size[1],
          Math.sin(polar) * Math.sin(around) * solid.size[2] * narrow
        ];
        const m = solid.turn;
        let [x, y, z] = m ? [0, 1, 2].map((i) => m[i] * local[0] + m[4 + i] * local[1] + m[8 + i] * local[2]) : local;
        x += solid.at[0]; y += solid.at[1]; z += solid.at[2];
        let room = 9;
        for (const other of near) if (other !== solid) room = Math.min(room, distanceTo(other, x, y, z));
        rooms.push(room);
        // Well out of sight, so it needs no surface.
        if (room < -0.2) { hidden.add(base + row * (columns + 1) + column); data.push(...HIDDEN); continue; }
        let nx = 0, ny = 0, nz = 0;
        if (room > MELT && !solid.taper) {
          // Too far from its neighbours to melt: the plain ellipsoid will do.
          const [u, v, w] = local.map((n, i) => n / (solid.size[i] * solid.size[i]));
          [nx, ny, nz] = m ? [0, 1, 2].map((i) => m[i] * u + m[4 + i] * v + m[8 + i] * w) : [u, v, w];
          const length = Math.sqrt(nx * nx + ny * ny + nz * nz);
          nx /= length; ny /= length; nz /= length;
        } else {
          // Two steps along the slope take the vertex onto the melted surface.
          for (let step = 0; step < 3; step++) {
            const e = 0.006;
            const a = surface(near, x + e, y - e, z - e), b = surface(near, x - e, y - e, z + e);
            const c = surface(near, x - e, y + e, z - e), d = surface(near, x + e, y + e, z + e);
            nx = a - b - c + d; ny = -a - b + c + d; nz = -a + b - c + d;
            const length = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
            nx /= length; ny /= length; nz /= length;
            if (step === 2) break;
            const above = (a + b + c + d) / 4;
            x -= nx * above; y -= ny * above; z -= nz * above;
          }
        }
        // Colour and joint follow whichever solids are closest, so the seam
        // between two of them is the same from either side.
        let total = 0;
        const colour = [0, 0, 0], pull = new Array<number>(JOINTS.length).fill(0);
        for (const other of near) {
          const d = Math.max(distanceTo(other, x, y, z), 0);
          const paint = Math.exp(-d / 0.02);
          total += paint;
          for (let i = 0; i < 3; i++) colour[i] += other.colour[i] * paint;
          pull[other.joint] += Math.exp(-d / 0.05);
        }
        let first = 0, second = 1;
        if (pull[1] > pull[0]) { first = 1; second = 0; }
        for (let i = 2; i < pull.length; i++) {
          if (pull[i] > pull[first]) { second = first; first = i; } else if (pull[i] > pull[second]) second = i;
        }
        const open = solid.separate || room > 0.5 ? 1 : Math.min(1, Math.max(0.35, 0.35
          + 2.6 * surface(near, x + nx * 0.1, y + ny * 0.1, z + nz * 0.1)
          + 1.6 * surface(near, x + nx * 0.24, y + ny * 0.24, z + nz * 0.24)));
        const shade = open * Math.min(1, 0.62 + y * 0.9);
        data.push(x, y, z, nx, ny, nz, ...colour.map((n) => n / total), first, second, pull[first] / (pull[first] + pull[second]), shade + (solid.separate ? 2 : 0) + (solid.gloss ? 4 : 0));
      }
    }
    const copies = new Map<number, number>();
    const outlined = (vertex: number) => {
      if (!copies.has(vertex)) {
        copies.set(vertex, data.length / 13);
        const from = (base + vertex) * 13;
        data.push(...data.slice(from, from + 12), data[from + 12] + 8);
      }
      return copies.get(vertex)!;
    };
    for (const outline of solid.gloss ? [false] : [false, true]) {
      for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
          const a = row * (columns + 1) + column, b = a + columns + 1;
          // At either pole one of the two has no area.
          const pair = [...(row > 0 ? [[a, a + 1, b]] : []), ...(row + 1 < rows ? [[a + 1, b + 1, b]] : [])];
          for (const triangle of pair) {
            if (triangle.every((vertex) => rooms[vertex] < (outline ? -0.02 : -0.05)) || triangle.some((vertex) => hidden.has(base + vertex))) continue;
            // Only the far side of the outline's skin is drawn.
            index.push(...(outline ? triangle.map(outlined).reverse() : triangle.map((vertex) => base + vertex)));
          }
        }
      }
    }
    yield;
  }
  // Kept for the page's life, so it is packed.
  return { data: new Float32Array(data), index: new Uint16Array(index) };
}

/** What a sculpted animal is made of. `key` names it in the caches. */
export interface Figure {
  key: string;
  solids: SolidSpec[];
  marks: MarkSpec[];
  smiles: number[][];
}

const sittingFigure = (name: AnimalName): Figure => ({ ...ANIMALS[name], key: name });

const solidsOf = (figure: Figure) => figure.solids.flatMap(([at, size, colour, options = {}]): Solid[] => {
  const joint = options.joint ?? 'body';
  return (options.pair ? [1, -1] : [1]).map((side) => {
    // The animal faces the class, so its left ear is on the viewer's right.
    const sided = options.pair && (joint === 'ear' || joint === 'arm' || joint === 'leg') ? `${joint}${side > 0 ? 'L' : 'R'}` : joint;
    const [tx, ty, tz] = options.turn ?? [0, 0, 0];
    return {
      at: [at[0] * side, at[1], at[2]], size, taper: options.taper ?? 0, colour: hex(colour),
      turn: options.turn ? rotate(tx, ty * side, tz * side) : null,
      joint: Math.max(JOINTS.indexOf(sided as typeof JOINTS[number]), 0),
      separate: options.separate ?? false, gloss: options.gloss ?? false
    };
  });
});

// Kept for the page's life, so a released context costs an upload, not a sculpt.
const sculptures = new Map<string, Sculpture>();

function sculptureOf(figure: Figure): Sculpture {
  let made = sculptures.get(figure.key);
  if (!made) {
    const work = sculpt(solidsOf(figure));
    let step = work.next();
    while (!step.done) step = work.next();
    sculptures.set(figure.key, made = step.value);
  }
  return made;
}

/** Sculpts an animal in short slices ahead of its first move. */
async function sculptAhead(figure: Figure) {
  const work = sculpt(solidsOf(figure));
  let since = performance.now();
  while (!sculptures.has(figure.key)) {
    const step = work.next();
    if (step.done) sculptures.set(figure.key, step.value);
    else if (performance.now() - since > 5) {
      await new Promise((done) => { setTimeout(done); });
      since = performance.now();
    }
  }
}

const marksOf = (figure: Figure) => {
  const marks = figure.marks.flatMap(([at, size, ink, options = {}]) => (options.pair ? [1, -1] : [1]).map((side) => ({
    at: [at[0] * side, at[1], at[2], options.soft ?? 0], size, ink: hex(ink)
  })));
  return { at: marks.flatMap((m) => m.at), size: marks.flatMap((m) => [...m.size]), ink: marks.flatMap((m) => [...m.ink]), count: marks.length };
};

/** Rotation (and scale) about a pivot. */
export const hinge = ([x, y, z]: Vec3, turn: Mat4) => multiply(translate(x, y, z), turn, translate(-x, -y, -z));

/** Dark on a light board and light on a dark one, so white and black fur both show. */
export const OUTLINE = { light: [0.27, 0.19, 0.15], dark: [0.93, 0.89, 0.84] };

/** The height a sticker's box shows, from under the feet to over the tallest ears. */
const BOX = 2.72;
/** The picture's height as a multiple of the box's, which leaves room to jump. */
export const HEADROOM = 1.5;

export const animalProgram = ({ gl, once }: Stage) => once('animals', () => createProgram(gl, VERTEX, FRAGMENT));

export function drawAnimal(stage: Stage, width: number, height: number, name: AnimalName, pose: Pose, theme: keyof typeof OUTLINE) {
  const { pivots, facing: rest = 0.42 } = ANIMALS[name];
  const facing = (pose.spin ?? 0) - rest;
  const { squash = 0, y = 0, x = 0 } = pose;
  const centre: Vec3 = [0, 0.75, 0];
  const root = multiply(
    translate(x, y, 0), rotate(0, facing, 0), rotate(0, 0, pose.lean ?? 0), hinge(centre, rotate(pose.roll ?? 0)),
    scale(1 + squash * 0.5, 1 - squash, 1 + squash * 0.5)
  );
  const turned = (key: 'head' | 'ears' | 'arms' | 'tail', side = 1) => {
    const [a, b, c] = pose[key] ?? [0, 0, 0];
    return rotate(a, b * side, c * side);
  };
  const mirror = ([px, py, pz]: Vec3): Vec3 => [-px, py, pz];
  const head = multiply(root, hinge(pivots.head, turned('head')));
  const joints: Joints = {
    body: root, head,
    earL: multiply(head, hinge(pivots.ear, turned('ears'))), earR: multiply(head, hinge(mirror(pivots.ear), turned('ears', -1))),
    armL: multiply(root, hinge(pivots.arm, turned('arms'))), armR: multiply(root, hinge(mirror(pivots.arm), turned('arms', -1))),
    tail: multiply(pivots.tailOnHead ? head : root, hinge(pivots.tail, turned('tail'))),
    eyes: multiply(head, hinge(pivots.eyes, scale(1, 1 - (pose.blink ?? 0) * 0.92, 1))),
    legL: root, legR: root
  };
  // The shadow shrinks and pales as the animal leaves the ground.
  const spread = 0.98 / (1 + y * 0.25);
  drawFigure(stage, width, height, sittingFigure(name), joints, {
    // The picture is HEADROOM boxes tall, which leaves room to jump.
    tall: BOX * HEADROOM, pitch: 0.2, foot: 0.44, theme,
    shadow: 0.42 / (1 + y * 1.6), ground: multiply(translate(x, 0, 0), scale(spread, 1, spread * 0.85))
  });
}

export type Joints = Record<typeof JOINTS[number], Mat4>;

interface View {
  /** How many units the picture shows from top to bottom. */
  tall: number;
  /** How far the feet stand above its lower edge. */
  foot: number;
  /** How far the eye looks down, in radians. */
  pitch: number;
  theme: keyof typeof OUTLINE;
  /** The shadow's strength, and where and how large it lies. */
  shadow: number;
  ground: Mat4;
}

export function drawFigure(stage: Stage, width: number, height: number, figure: Figure, joints: Joints, view: View) {
  const { gl, once } = stage, shader = animalProgram(stage);
  const { mesh, marks } = once(figure.key, () => {
    const { data, index } = sculptureOf(figure);
    return { mesh: createMesh(gl, data, index, [3, 3, 3, 4]), marks: marksOf(figure) };
  });
  const ground = once('ground', () => createMesh(gl, [-1, 1].flatMap((x) => [-1, 1].flatMap((z) => [x, 0, z, 0, 1, 0, 0, 0, 0, 0, 0, 1, 1])), [0, 1, 2, 1, 3, 2], [3, 3, 3, 4]));
  const { pitch } = view, fov = 0.42, distance = 8.2;
  const tall = 2 * distance * Math.tan(fov / 2), zoom = tall / view.tall;
  const camera = multiply(
    perspective(fov, width / height, 1, 30), translate(0, -tall * 0.5 + view.foot * zoom, -distance), scale(zoom), rotate(pitch, 0, 0)
  );
  shader.use();
  gl.uniformMatrix4fv(shader.uniform('uCamera'), false, camera);
  gl.uniform3f(shader.uniform('uEye'), 0, Math.sin(pitch) * distance, Math.cos(pitch) * distance);

  gl.uniform1f(shader.uniform('uShadow'), view.shadow);
  gl.uniformMatrix4fv(shader.uniform('uJoints'), false, JOINTS.flatMap(() => [...view.ground]));
  gl.depthMask(false);
  drawMesh(gl, ground);
  gl.depthMask(true);

  gl.enable(gl.CULL_FACE);
  gl.uniform1f(shader.uniform('uShadow'), 0);
  gl.uniformMatrix4fv(shader.uniform('uJoints'), false, JOINTS.flatMap((joint) => [...joints[joint]]));
  gl.uniform3fv(shader.uniform('uOutline'), OUTLINE[view.theme]);
  // Never thinner than a line that a small sticker can show.
  gl.uniform1f(shader.uniform('uWidth'), Math.max(0.066, (2 * view.tall) / height));
  gl.uniform1i(shader.uniform('uMarks'), marks.count);
  gl.uniform4fv(shader.uniform('uAt'), marks.at);
  gl.uniform3fv(shader.uniform('uSize'), marks.size);
  gl.uniform3fv(shader.uniform('uInk'), marks.ink);
  gl.uniform4fv(shader.uniform('uSmile'), [...figure.smiles.flat(), 0, 0, 0, 0, 0, 0, 0, 0].slice(0, 8));
  drawMesh(gl, mesh);
  gl.disable(gl.CULL_FACE);
}

/**
 * Everything an animal's first frame needs, done without holding up the page.
 * Returns whether this machine can draw it.
 */
export const prepareAnimal = (name: AnimalName) =>
  prepareFigure(sittingFigure(name), (stage, width, height) => drawAnimal(stage, width, height, name, {}, 'light'));

export async function prepareFigure(figure: Figure, draw: (stage: Stage, width: number, height: number) => void): Promise<boolean> {
  if (!openStage()) return false;
  // A shader that fails to compile is reported by canPaint.
  await Promise.all([compile(animalProgram).catch(() => {}), sculptAhead(figure)]);
  if (!canPaint(animalProgram)) return false;
  await rehearse((stage, width, height) => {
    // Once for each context: later calls find the shader built.
    stage.once(`rehearsed ${figure.key}`, () => { draw(stage, width, height); return true; });
  });
  return true;
}
