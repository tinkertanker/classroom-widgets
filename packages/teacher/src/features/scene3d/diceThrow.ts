// Simulates a throw of dice before it is shown. The numbers are drawn first;
// the simulation then decides only how each die gets there, and the die is
// turned at the start so that the face it happens to land on is its number.
import type { Mat4, Vec3 } from './gl';

/** Outward direction of faces 1 to 6 on the die. */
export const DIE_FACES: Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0], [-1, 0, 0]];
/** Half the tray's inside width and depth, in dice. */
export const TRAY = { x: 2.9, z: 1.9 };

type Quat = [x: number, y: number, z: number, w: number];
interface Body { p: number[]; v: number[]; q: Quat; w: number[]; still: number; inside: boolean }

export interface Throw {
  seconds: number;
  /** Per die: position and rotation at each step, then the turn that shows its number. */
  dice: { path: number[][]; print: Quat }[];
  hits: { time: number; force: number }[];
}

const STEP = 1 / 180;
const RECORD = 3;
const GRAVITY = 34;
const CORE = 0.38;
const ROUND = 0.12;
/** Centres this far apart cannot overlap, however the dice are turned. */
const APART = 1.42;
const SETTLE_SECONDS = 0.16;
/** About one throw in three is thrown again, so this many in a row means something is wrong. */
const MOST_THROWS = 40;

const cross = (a: readonly number[], b: readonly number[]) =>
  [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const times = ([ax, ay, az, aw]: Quat, [bx, by, bz, bw]: Quat): Quat => [
  aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
  aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz
];
const unit = (q: number[]): Quat => {
  const length = Math.hypot(...q);
  return q.map((n) => n / length) as Quat;
};
const turnVector = (q: Quat, v: readonly number[]) => {
  const t = cross(q, v).map((n) => n * 2);
  const u = cross(q, t);
  return v.map((n, i) => n + q[3] * t[i] + u[i]);
};
/** The shortest turn that takes direction a to direction b. */
const between = (a: readonly number[], b: readonly number[]): Quat => {
  const d = dot(a, b);
  if (d < -0.9999) {
    const side = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    return unit([...cross(a, side), 0]);
  }
  return unit([...cross(a, b), 1 + d]);
};

/**
 * Stops a body moving into a surface at a contact point, with bounce and
 * friction, and returns how hard it struck. (ax, ay, az) runs from the body's
 * centre to the contact; (nx, ny, nz) points out of the surface. Runs tens of
 * thousands of times a throw, so this and `simulate` allocate nothing per step.
 */
function collide({ p, v, w }: Body, ax: number, ay: number, az: number, nx: number, ny: number, nz: number, depth: number): number {
  const sx = v[0] + w[1] * az - w[2] * ay, sy = v[1] + w[2] * ax - w[0] * az, sz = v[2] + w[0] * ay - w[1] * ax;
  const into = sx * nx + sy * ny + sz * nz;
  p[0] += nx * depth * 0.5; p[1] += ny * depth * 0.5; p[2] += nz * depth * 0.5;
  if (into >= 0) return 0;
  // A cube turns equally easily about every axis, so its inertia is one number.
  const inertia = 6;
  const push = (dx: number, dy: number, dz: number, amount: number) => {
    const lx = ay * dz - az * dy, ly = az * dx - ax * dz, lz = ax * dy - ay * dx;
    const impulse = amount / (1 + inertia * (lx * lx + ly * ly + lz * lz));
    v[0] += dx * impulse; v[1] += dy * impulse; v[2] += dz * impulse;
    w[0] += lx * impulse * inertia; w[1] += ly * impulse * inertia; w[2] += lz * impulse * inertia;
    return impulse;
  };
  const press = push(nx, ny, nz, -into * (into < -1.2 ? 1.42 : 1));
  const tx = sx - nx * into, ty = sy - ny * into, tz = sz - nz * into;
  const pace = Math.sqrt(tx * tx + ty * ty + tz * tz);
  if (pace > 1e-4) push(-tx / pace, -ty / pace, -tz / pace, Math.min(pace, press * 0.5 * (1 + inertia * 0.4)));
  return -into;
}

function simulate(count: number, random: () => number) {
  const side = random() < 0.5 ? -1 : 1;
  const bodies: Body[] = Array.from({ length: count }, (_, i) => ({
    p: [side * (TRAY.x + 0.6 + (i % 2) * 1.5), 1.7 + (i % 3) * 0.5 + random() * 0.3, (((i * 0.618) % 1) - 0.5) * 2],
    v: [-side * (8.5 + random() * 4.5), -1 - random() * 2, (random() - 0.5) * 6],
    q: unit([random() - 0.5, random() - 0.5, random() - 0.5, random() - 0.5]),
    w: [(random() - 0.5) * 18, (random() - 0.5) * 14, side * (8 + random() * 14)],
    still: 0,
    inside: false
  }));
  const paths: number[][][] = bodies.map(() => []);
  const hits: Throw['hits'] = [];
  // One die that rolls for as long as six feels slow.
  const longest = (count === 1 ? 2.5 : 3) - SETTLE_SECONDS;
  for (let step = 0; step < longest / STEP; step++) {
    if (step % RECORD === 0) bodies.forEach((body, i) => paths[i].push([...body.p, ...body.q]));
    let force = 0;
    for (const body of bodies) {
      const { p, v, q, w } = body;
      v[1] -= GRAVITY * STEP;
      const [x, y, z, s] = q;
      // The die's three axes in the room.
      const ax = 1 - 2 * (y * y + z * z), ay = 2 * (x * y + z * s), az = 2 * (x * z - y * s);
      const bx = 2 * (x * y - z * s), by = 1 - 2 * (x * x + z * z), bz = 2 * (y * z + x * s);
      const cx = 2 * (x * z + y * s), cy = 2 * (y * z - x * s), cz = 1 - 2 * (x * x + y * y);
      let touching = false;
      // Nothing is within reach of a die in mid-air.
      const clear = p[1] > 0.88 && Math.abs(p[2]) < TRAY.z - 0.88 && (!body.inside || Math.abs(p[0]) < TRAY.x - 0.88);
      for (let corner = clear ? 8 : 0; corner < 8; corner++) {
        const i = corner & 1 ? CORE : -CORE, j = corner & 2 ? CORE : -CORE, k = corner & 4 ? CORE : -CORE;
        const mx = ax * i + bx * j + cx * k, my = ay * i + by * j + cy * k, mz = az * i + bz * j + cz * k;
        const px = mx + p[0], py = my + p[1], pz = mz + p[2];
        if (py < ROUND) {
          force = Math.max(force, collide(body, mx, my - ROUND, mz, 0, 1, 0, ROUND - py));
          touching = true;
        }
        // Dice fly in over a side wall, which holds them once they are inside.
        if (body.inside && Math.abs(px) > TRAY.x - ROUND) {
          const out = Math.sign(px);
          force = Math.max(force, collide(body, mx + out * ROUND, my, mz, -out, 0, 0, Math.abs(px) - TRAY.x + ROUND));
        }
        if (Math.abs(pz) > TRAY.z - ROUND) {
          const out = Math.sign(pz);
          force = Math.max(force, collide(body, mx, my, mz + out * ROUND, 0, 0, -out, Math.abs(pz) - TRAY.z + ROUND));
        }
      }
      body.inside ||= Math.abs(p[0]) < TRAY.x - 0.87;
      if (touching) {
        for (let i = 0; i < 3; i++) { v[i] *= 0.9953; w[i] *= 0.99; }
      }
      const speed = v[0] * v[0] + v[1] * v[1] + v[2] * v[2], spin = w[0] * w[0] + w[1] * w[1] + w[2] * w[2];
      const flat = Math.max(Math.abs(ay), Math.abs(by), Math.abs(cy));
      body.still = speed < 0.25 && spin < 0.81 && flat > 0.985 && p[1] < 0.56 ? body.still + 1 : 0;
    }
    for (let i = 0; i < count; i++) {
      for (let j = i + 1; j < count; j++) {
        const a = bodies[i], b = bodies[j];
        const dx = a.p[0] - b.p[0], dy = a.p[1] - b.p[1], dz = a.p[2] - b.p[2];
        const distance = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        if (distance > APART) continue;
        const normal = [dx / distance, dy / distance, dz / distance];
        const closing = (a.v[0] - b.v[0]) * normal[0] + (a.v[1] - b.v[1]) * normal[1] + (a.v[2] - b.v[2]) * normal[2];
        // Dice at different heights part sideways, so neither rests on the other.
        const shove = ((APART - distance) * 0.12) / (Math.sqrt(dx * dx + dz * dz) || 1);
        a.p[0] += dx * shove; b.p[0] -= dx * shove;
        a.p[2] += dz * shove; b.p[2] -= dz * shove;
        if (closing >= 0) continue;
        force = Math.max(force, -closing);
        for (let axis = 0; axis < 3; axis++) {
          a.v[axis] -= normal[axis] * closing * 0.7;
          b.v[axis] += normal[axis] * closing * 0.7;
        }
      }
    }
    for (const { p, v, q, w } of bodies) {
      for (let i = 0; i < 3; i++) p[i] += v[i] * STEP;
      const [x, y, z, s] = q, h = STEP / 2;
      q[0] = x + (w[0] * s + w[1] * z - w[2] * y) * h;
      q[1] = y + (w[1] * s + w[2] * x - w[0] * z) * h;
      q[2] = z + (w[2] * s + w[0] * y - w[1] * x) * h;
      q[3] = s - (w[0] * x + w[1] * y + w[2] * z) * h;
      const length = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
      for (let i = 0; i < 4; i++) q[i] /= length;
    }
    if (force > 1.5) hits.push({ time: step * STEP, force: Math.min(1, force / 12) });
    if (bodies.every((body) => body.still > 9)) {
      // Too short a throw looks dropped rather than rolled.
      return step * STEP > 1 && bodies.every((body) => body.inside) ? { bodies, paths, hits } : null;
    }
  }
  return null;
}

export function throwDice(values: number[], random: () => number = Math.random): Throw {
  // A throw that ends on an edge, drags on or stops dead is thrown again, unseen.
  let result = null;
  for (let tries = 0; !result && tries < MOST_THROWS; tries++) result = simulate(values.length, random);
  if (!result) return layOutDice(values, true);
  const { bodies, paths, hits } = result;
  const dice = bodies.map((body, i) => {
    const ups = DIE_FACES.map((face) => turnVector(body.q, face)[1]);
    const landed = DIE_FACES[ups.indexOf(Math.max(...ups))];
    const flat = times(between(turnVector(body.q, landed), [0, 1, 0]), body.q);
    return {
      path: [...paths[i], [body.p[0], 0.5, body.p[2], ...unit(flat)]],
      print: between(DIE_FACES[values[i] - 1], landed)
    };
  });
  return { dice, hits, seconds: ((paths[0].length - 1) * RECORD * STEP) + SETTLE_SECONDS };
}

/**
 * Dice at rest in rows, without a throw. Until they are rolled each is poised on
 * a corner, with no face on top to be taken for a result.
 */
export function layOutDice(values: number[], hasRolled: boolean): Throw {
  const rows = values.length > 3 ? 2 : 1, columns = Math.ceil(values.length / rows);
  return {
    hits: [],
    seconds: SETTLE_SECONDS,
    dice: values.map((value, i) => {
      const row = Math.floor(i / columns), inRow = row ? values.length - columns : columns;
      const angle = ((i * 0.37) % 1) - 0.5;
      const turn = times([0, Math.sin(angle / 2), 0, Math.cos(angle / 2)], hasRolled ? [0, 0, 0, 1] : between([1, 1, 1].map((n) => n / Math.sqrt(3)), [0, 1, 0]));
      return {
        path: [[((i % columns) - (inRow - 1) / 2) * 1.6, hasRolled ? 0.5 : 0.78, (row - (rows - 1) / 2) * 1.6, ...turn]],
        print: hasRolled ? between(DIE_FACES[value - 1], [0, 1, 0]) : [0, 0, 0, 1]
      };
    })
  };
}

/** Where a die is at a time in the throw, as a model matrix for a unit cube. */
export function diePose({ dice, seconds }: Throw, die: number, time: number): Mat4 {
  const { path, print } = dice[die];
  const last = path.length - 1;
  // The last stretch eases the die from nearly flat to exactly flat.
  const easing = (time - seconds + SETTLE_SECONDS) / SETTLE_SECONDS;
  const at = Math.min(Math.max(easing > 0 ? last - 1 + easing : time / (RECORD * STEP), 0), last);
  const from = path[Math.floor(at)], to = path[Math.ceil(at)], mix = at % 1;
  const same = dot(from.slice(3), to.slice(3)) + from[6] * to[6] < 0 ? -1 : 1;
  const [px, py, pz, ...rotation] = from.map((n, i) => n * (1 - mix) + to[i] * mix * (i > 2 ? same : 1));
  const [x, y, z, w] = times(unit(rotation), print);
  return new Float32Array([
    1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
    2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
    2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0,
    px, py, pz, 1
  ]);
}
