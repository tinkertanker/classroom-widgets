// Failure modes, written before the simulation: the face on top is not the
// number the widget announces; a die is left balanced on an edge or on another
// die; dice overlap at rest; a die leaves the tray; a throw drags on; the
// path jumps between frames; the die is printed as a mirror image; a run of bad
// throws never ends; dice that are only laid out show the wrong number, overlap,
// or, before the first roll, look like a result.
import { describe, expect, it } from 'vitest';
import { DIE_FACES, TRAY, diePose, layOutDice, throwDice } from './diceThrow';

const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const upFace = (pose: Float32Array) => DIE_FACES.map((axis, index) => ({
  value: index + 1,
  up: pose[1] * axis[0] + pose[5] * axis[1] + pose[9] * axis[2]
})).sort((a, b) => b.up - a.up)[0];

const throws = Array.from({ length: 240 }, (_, seed) => {
  const count = 1 + (seed % 6);
  const values = Array.from({ length: count }, (_, die) => 1 + ((seed * 7 + die * 5) % 6));
  return { values, thrown: throwDice(values, seeded(seed)) };
});

describe('throwDice', () => {
  it('lands every die flat, on the tray, showing the number it was given', () => {
    for (const { values, thrown } of throws) {
      values.forEach((value, die) => {
        const pose = diePose(thrown, die, thrown.seconds);
        const top = upFace(pose);
        expect(top.value).toBe(value);
        expect(top.up).toBeGreaterThan(0.9999);
        expect(pose[13]).toBeCloseTo(0.5, 2);
        expect(Math.abs(pose[12])).toBeLessThanOrEqual(TRAY.x - 0.49);
        expect(Math.abs(pose[14])).toBeLessThanOrEqual(TRAY.z - 0.49);
      });
    }
  });

  it('leaves no two dice overlapping', () => {
    for (const { values, thrown } of throws) {
      const ends = values.map((_, die) => diePose(thrown, die, thrown.seconds));
      ends.forEach((a, i) => ends.slice(i + 1).forEach((b) => {
        // Flat unit squares: apart along at least one of their four edge directions.
        const gap = Math.max(...[a, b].flatMap((pose) => [0, 4, 8].map((at) => [pose[at], pose[at + 2]]))
          .filter(([x, z]) => Math.hypot(x, z) > 0.9)
          .map(([x, z]) => {
            const half = (pose: Float32Array) => 0.5 * [0, 4, 8].reduce((sum, at) => sum + Math.abs(pose[at] * x + pose[at + 2] * z), 0);
            return Math.abs((a[12] - b[12]) * x + (a[14] - b[14]) * z) - half(a) - half(b);
          }));
        expect(gap).toBeGreaterThan(-0.02);
      }));
    }
  });

  it('takes one to three seconds, or two and a half for one die, without a jump between frames', () => {
    for (const { values, thrown } of throws) {
      expect(thrown.seconds).toBeGreaterThan(1);
      expect(thrown.seconds).toBeLessThanOrEqual(values.length === 1 ? 2.5 : 3);
      values.forEach((_, die) => {
        let before = diePose(thrown, die, 0);
        for (let time = 1 / 60; time < thrown.seconds; time += 1 / 60) {
          const now = diePose(thrown, die, time);
          expect(Math.hypot(now[12] - before[12], now[13] - before[13], now[14] - before[14])).toBeLessThan(0.45);
          before = now;
        }
      });
    }
  });

  it('gives up on a throw that never settles, and still shows the numbers drawn', () => {
    const values = [6, 1, 4];
    // The same number every time leaves the dice without a direction to turn in.
    const thrown = throwDice(values, () => 0.5);
    values.forEach((value, die) => {
      const top = upFace(diePose(thrown, die, thrown.seconds));
      expect(top.value).toBe(value);
      expect(top.up).toBeGreaterThan(0.9999);
    });
  });

  it('lays out one to six dice apart and on the tray, flat once rolled and on a corner before', () => {
    for (let count = 1; count <= 6; count++) {
      const values = Array.from({ length: count }, (_, die) => 6 - die);
      for (const hasRolled of [true, false]) {
        const laid = layOutDice(values, hasRolled);
        const poses = values.map((_, die) => diePose(laid, die, laid.seconds));
        poses.forEach((pose, die) => {
          const top = upFace(pose);
          if (hasRolled) expect(top.value).toBe(values[die]);
          // No face of a die on its corner is nearer the top than two others.
          expect(top.up).toBeCloseTo(hasRolled ? 1 : Math.sqrt(1 / 3), 4);
          expect(Math.abs(pose[12])).toBeLessThan(TRAY.x - 0.7);
          expect(Math.abs(pose[14])).toBeLessThan(TRAY.z - 0.7);
          poses.slice(die + 1).forEach((other) => expect(Math.hypot(pose[12] - other[12], pose[14] - other[14])).toBeGreaterThan(1.45));
        });
      }
    }
  });

  it('prints a real die: opposite faces add to seven, and 1, 2, 3 run anticlockwise', () => {
    [0, 1, 2].forEach((i) => expect(DIE_FACES[i].map((n) => -n || 0)).toEqual(DIE_FACES[5 - i].map((n) => n || 0)));
    const [[ax, ay, az], [bx, by, bz], c] = DIE_FACES;
    expect((ay * bz - az * by) * c[0] + (az * bx - ax * bz) * c[1] + (ax * by - ay * bx) * c[2]).toBe(1);
  });
});
