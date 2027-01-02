// The animals' shapes, markings and tricks. Units: an animal is about two
// tall, stands on y = 0 and faces +z. `pair` repeats a part on the other side.
import type { Vec3 } from './gl';

export type AnimalName = 'cat' | 'dog' | 'bunny' | 'panda' | 'penguin' | 'elephant' | 'frog' | 'chick';

interface SolidOptions {
  /** Only the figures that run have legs. */
  joint?: 'head' | 'ear' | 'arm' | 'tail' | 'eyes' | 'leg';
  pair?: boolean;
  turn?: Vec3;
  /** 0 is an ellipsoid; towards 1 its top narrows to a point. */
  taper?: number;
  separate?: boolean;
  gloss?: boolean;
}
export type SolidSpec = [at: Vec3, size: Vec3, colour: string, options?: SolidOptions];
export type MarkSpec = [at: Vec3, size: Vec3, colour: string, options?: { pair?: boolean; soft?: number }];

/** One moment of a trick. Angles are radians; ears and arms mirror each other. */
export interface Pose {
  x?: number;
  y?: number;
  /** Positive is flattened, negative is stretched. */
  squash?: number;
  spin?: number;
  roll?: number;
  lean?: number;
  head?: Vec3;
  ears?: Vec3;
  arms?: Vec3;
  tail?: Vec3;
  /** 0 is open, 1 is shut. */
  blink?: number;
}

export interface Animal {
  label: string;
  solids: SolidSpec[];
  marks: MarkSpec[];
  /** x, y and radius of a circle whose lower part is the mouth, and its line width. */
  smiles: number[][];
  /** How far it stands turned to the viewer's left, in radians, if not a little. */
  facing?: number;
  pivots: { head: Vec3; ear: Vec3; arm: Vec3; tail: Vec3; eyes: Vec3; tailOnHead?: boolean };
  /** What it does when clicked, in turn. Every move starts and ends at rest. */
  moves: [seconds: number, at: (t: number) => Pose][];
}

const INK = '#241a1c';
const BLUSH = '#ff7f8e';

const eyes = (x: number, y: number, z: number, size = 0.1): SolidSpec[] => [
  [[x, y, z], [size * 0.86, size * 1.12, size * 0.5], INK, { pair: true, joint: 'eyes', separate: true, gloss: true }],
  // Catchlights sit on the same side of both eyes, as light from one window does.
  ...[x, -x].map((side): SolidSpec => [[side - size * 0.26, y + size * 0.42, z + size * 0.42], [size * 0.3, size * 0.34, size * 0.14], '#ffffff', { joint: 'eyes', separate: true, gloss: true }])
];
const blush = (x: number, y: number, z: number): MarkSpec => [[x, y, z], [0.17, 0.115, 0.2], BLUSH, { pair: true, soft: 0.85 }];

// ---------------------------------------------------------------- movement

const clamp = (n: number) => Math.min(Math.max(n, 0), 1);
/** 0 to 1 over a stretch of time, easing at both ends. */
const ease = (t: number, from: number, to: number) => {
  const n = clamp((t - from) / (to - from));
  return n * n * (3 - 2 * n);
};
/** A swing that dies away after `from`. */
const wobble = (t: number, from: number, rate: number, decay: number) =>
  t < from ? 0 : Math.sin((t - from) * rate) * Math.exp(-(t - from) * decay);
/** Rises to 1 and returns to 0 between two times. */
const swell = (t: number, from: number, to: number) => Math.sin(Math.PI * clamp((t - from) / (to - from)));

/** A jump: crouch, stretch, fly, land with a squash. */
function leap(t: number, from: number, air: number, height: number): Pose {
  const crouch = 0.17, off = from + crouch, land = off + air;
  const flight = clamp((t - off) / air);
  return {
    y: height * 4 * flight * (1 - flight),
    squash: 0.24 * swell(t, from, off) - 0.16 * swell(t, off, off + air * 0.55) + 0.3 * swell(t, land, land + 0.2) - 0.09 * swell(t, land + 0.2, land + 0.4)
  };
}

const add = (...poses: Pose[]): Pose => {
  const sum: Record<string, number> = {};
  for (const pose of poses) for (const [key, value] of Object.entries(pose)) if (typeof value === 'number') sum[key] = (sum[key] ?? 0) + value;
  return { ...Object.assign({}, ...poses), ...sum };
};

// ---------------------------------------------------------------- the animals

export const ANIMALS: Record<AnimalName, Animal> = {
  cat: {
    label: 'Cat',
    solids: [
      [[0, 0.5, 0], [0.43, 0.5, 0.38], '#f2a24a'],
      [[0, 1.28, 0.05], [0.68, 0.56, 0.54], '#f2a24a', { joint: 'head' }],
      [[0.43, 1.76, 0.02], [0.2, 0.31, 0.12], '#f2a24a', { joint: 'ear', pair: true, turn: [0, 0, -0.34], taper: 0.78 }],
      [[0.43, 1.73, 0.1], [0.12, 0.22, 0.07], '#ffb3a7', { joint: 'ear', pair: true, turn: [0, 0, -0.34], taper: 0.75 }],
      [[0, 1.13, 0.5], [0.19, 0.13, 0.13], '#fff1dc', { joint: 'head' }],
      [[0, 1.2, 0.65], [0.055, 0.04, 0.035], '#e8647a', { joint: 'head', separate: true }],
      [[0.36, 0.55, 0.2], [0.13, 0.25, 0.14], '#f2a24a', { joint: 'arm', pair: true, turn: [-0.35, 0, 0.35] }],
      [[0.25, 0.13, 0.3], [0.17, 0.13, 0.24], '#fff1dc', { pair: true }],
      [[0.34, 0.2, -0.36], [0.12, 0.12, 0.2], '#f2a24a', { joint: 'tail' }],
      [[0.52, 0.38, -0.46], [0.11, 0.2, 0.11], '#f2a24a', { joint: 'tail', turn: [0, 0, -0.3] }],
      [[0.6, 0.68, -0.44], [0.105, 0.2, 0.105], '#f2a24a', { joint: 'tail' }],
      [[0.56, 0.92, -0.4], [0.11, 0.14, 0.11], '#fff1dc', { joint: 'tail', turn: [0, 0, 0.3] }],
      ...eyes(0.29, 1.29, 0.535, 0.115)
    ],
    marks: [
      [[0, 0.46, 0.38], [0.27, 0.34, 0.22], '#fff1dc'],
      [[0, 1.8, 0.2], [0.055, 0.2, 0.4], '#d9772b'],
      [[0.17, 1.79, 0.2], [0.045, 0.15, 0.36], '#d9772b', { pair: true }],
      [[0.7, 1.32, 0.1], [0.16, 0.035, 0.3], '#d9772b', { pair: true }],
      [[0.7, 1.18, 0.1], [0.14, 0.032, 0.3], '#d9772b', { pair: true }],
      blush(0.43, 1.1, 0.44)
    ],
    smiles: [[0.055, 1.135, 0.055, 0.013], [-0.055, 1.135, 0.055, 0.013]],
    pivots: { head: [0, 0.85, 0], ear: [0.4, 1.6, 0], arm: [0.32, 0.72, 0.08], tail: [0.25, 0.15, -0.3], eyes: [0, 1.29, 0.5] },
    moves: [
      [1.35, (t) => add(leap(t, 0, 0.5, 0.85), {
        arms: [-1.5 * swell(t, 0.1, 0.8), 0, 0.7 * swell(t, 0.1, 0.8)],
        ears: [0.5 * wobble(t, 0.67, 22, 6), 0, 0],
        spin: 0.7 * swell(t, 0.1, 0.8),
        tail: [0, 0, 0.35 * swell(t, 0, 0.7) + 0.4 * wobble(t, 0.67, 13, 5)],
        head: [0.14 * wobble(t, 0.67, 16, 6), 0, 0],
        blink: swell(t, 0.7, 0.95)
      })],
      // A slow, pleased blink with a tilt of the head.
      [1.3, (t) => ({
        head: [-0.1 * swell(t, 0, 1.2), 0.25 * swell(t, 0, 1.2), 0.36 * swell(t, 0, 1.2)],
        ears: [0, 0, 0.35 * wobble(t, 0.2, 26, 4)],
        tail: [0, 0, 0.55 * Math.sin(t * 9.5) * swell(t, 0, 1.3)],
        squash: 0.1 * swell(t, 0, 0.35) - 0.05 * swell(t, 0.3, 0.8),
        arms: [-0.9 * swell(t, 0.2, 1.1), 0, 0],
        lean: -0.1 * swell(t, 0, 1.2),
        blink: ease(t, 0.15, 0.3) * (1 - ease(t, 0.95, 1.15))
      })]
    ]
  },
  dog: {
    label: 'Dog',
    solids: [
      [[0, 0.5, 0], [0.42, 0.5, 0.38], '#c98a52'],
      [[0, 1.3, 0.04], [0.62, 0.55, 0.52], '#c98a52', { joint: 'head' }],
      [[0.6, 1.27, 0.0], [0.13, 0.4, 0.2], '#7a4a2b', { joint: 'ear', pair: true, turn: [0.1, 0, 0.22], taper: -0.35 }],
      [[0, 1.13, 0.5], [0.27, 0.2, 0.24], '#fff4e4', { joint: 'head' }],
      [[0, 1.24, 0.72], [0.1, 0.07, 0.06], INK, { joint: 'head', separate: true, gloss: true }],
      [[0, 0.98, 0.62], [0.075, 0.1, 0.045], '#f0687c', { joint: 'head', separate: true, turn: [0.25, 0, 0] }],
      [[0.35, 0.55, 0.2], [0.135, 0.26, 0.14], '#c98a52', { joint: 'arm', pair: true, turn: [-0.35, 0, 0.3] }],
      [[0.25, 0.13, 0.3], [0.17, 0.13, 0.25], '#fff4e4', { pair: true }],
      [[0, 0.5, -0.42], [0.1, 0.24, 0.11], '#c98a52', { joint: 'tail', turn: [-0.7, 0, 0] }],
      [[0, 0.7, -0.56], [0.085, 0.13, 0.085], '#fff4e4', { joint: 'tail', turn: [-0.3, 0, 0] }],
      [[0, 0.87, 0.16], [0.36, 0.075, 0.3], '#d8434e', { separate: true }],
      [[0, 0.78, 0.47], [0.085, 0.095, 0.04], '#ffcf4a', { separate: true, gloss: true }],
      ...eyes(0.25, 1.37, 0.51, 0.11)
    ],
    marks: [
      [[0, 0.42, 0.4], [0.26, 0.3, 0.22], '#fff4e4'],
      [[0, 1.62, 0.45], [0.1, 0.42, 0.32], '#fff4e4'],
      [[0.3, 1.42, 0.45], [0.23, 0.25, 0.3], '#7a4a2b'],
      blush(0.44, 1.12, 0.4)
    ],
    smiles: [[0.085, 1.11, 0.085, 0.014], [-0.085, 1.11, 0.085, 0.014]],
    pivots: { head: [0, 0.85, 0], ear: [0.5, 1.6, 0], arm: [0.32, 0.74, 0.08], tail: [0, 0.32, -0.3], eyes: [0, 1.37, 0.5] },
    moves: [
      // One bound, then a tilted head and a wagging tail. Quick repeated hops
      // would make the same spot on the board flicker.
      [1.45, (t) => add(leap(t, 0, 0.42, 0.7), {
        tail: [0, 0, Math.sin(t * 27) * 0.75 * swell(t, 0, 1.45)],
        head: [0.12 * wobble(t, 0.6, 15, 6), 0, 0.2 * swell(t, 0.05, 0.6) - 0.34 * ease(t, 0.72, 0.9) * (1 - ease(t, 1.2, 1.42))],
        ears: [0, 0, -1.05 * swell(t, 0.17, 0.66) + 0.25 * wobble(t, 0.62, 17, 5)],
        arms: [-1.2 * swell(t, 0.13, 0.68), 0, 0],
        blink: swell(t, 1.0, 1.18)
      })],
      // A play bow and two silent barks.
      [1.4, (t) => ({
        roll: 0.32 * ease(t, 0, 0.25) * (1 - ease(t, 0.95, 1.2)),
        head: [-0.55 * ease(t, 0, 0.25) * (1 - ease(t, 0.95, 1.2)) - 0.22 * swell(t, 0.35, 0.55) - 0.22 * swell(t, 0.65, 0.85), 0, 0],
        squash: 0.12 * swell(t, 0.3, 0.45) + 0.12 * swell(t, 0.6, 0.75) + 0.1 * swell(t, 1.15, 1.35),
        y: 0.16 * swell(t, 0.4, 0.58) + 0.16 * swell(t, 0.7, 0.88),
        ears: [0, 0, -0.5 * swell(t, 0.38, 0.62) - 0.5 * swell(t, 0.68, 0.92)],
        tail: [0, 0, Math.sin(t * 30) * 0.8 * swell(t, 0.1, 1.4)],
        arms: [-0.5 * ease(t, 0, 0.25) * (1 - ease(t, 0.95, 1.2)), 0, 0]
      })]
    ]
  },
  bunny: {
    label: 'Bunny',
    solids: [
      [[0, 0.48, 0], [0.42, 0.48, 0.38], '#f6efe9'],
      [[0, 1.16, 0.05], [0.6, 0.52, 0.5], '#f6efe9', { joint: 'head' }],
      [[0.24, 1.8, -0.02], [0.135, 0.42, 0.09], '#f6efe9', { joint: 'ear', pair: true, turn: [0, 0, -0.16] }],
      [[0.24, 1.8, 0.045], [0.08, 0.32, 0.05], '#ffb0b8', { joint: 'ear', pair: true, turn: [0, 0, -0.16] }],
      [[0.085, 1.03, 0.49], [0.12, 0.095, 0.11], '#ffffff', { joint: 'head', pair: true }],
      [[0, 1.1, 0.585], [0.055, 0.04, 0.04], '#f0788a', { joint: 'head', separate: true }],
      [[0, 0.93, 0.545], [0.055, 0.06, 0.025], '#ffffff', { joint: 'head', separate: true }],
      [[0.33, 0.55, 0.22], [0.12, 0.22, 0.13], '#f6efe9', { joint: 'arm', pair: true, turn: [-0.5, 0, 0.3] }],
      [[0.25, 0.11, 0.34], [0.16, 0.11, 0.32], '#ffffff', { pair: true }],
      [[0, 0.3, -0.44], [0.17, 0.17, 0.16], '#ffffff', { joint: 'tail' }],
      ...eyes(0.27, 1.21, 0.49, 0.11)
    ],
    marks: [
      [[0, 0.44, 0.38], [0.26, 0.32, 0.22], '#ffffff'],
      blush(0.4, 1.02, 0.4)
    ],
    smiles: [],
    pivots: { head: [0, 0.8, 0], ear: [0.2, 1.5, 0], arm: [0.3, 0.72, 0.1], tail: [0, 0.3, -0.35], eyes: [0, 1.21, 0.5] },
    moves: [
      [1.48, (t) => add(leap(t, 0, 0.26, 0.42), leap(t, 0.46, 0.38, 0.85), {
        ears: [-0.6 * (swell(t, 0.15, 0.46) + swell(t, 0.61, 1.04)) + 0.3 * wobble(t, 1.0, 19, 6), 0, 0.12 * swell(t, 0.6, 1.1)],
        arms: [-0.8 * swell(t, 0.58, 1.05), 0, 0.5 * swell(t, 0.58, 1.05)],
        head: [0.12 * wobble(t, 1.0, 16, 7), 0, 0],
        lean: 0.12 * swell(t, 0.1, 0.5),
        blink: swell(t, 1.02, 1.25)
      })],
      // Ears fold down over its eyes, then spring up again.
      [1.4, (t) => ({
        ears: [1.35 * ease(t, 0.05, 0.4) * (1 - ease(t, 0.75, 0.9)) + 0.5 * wobble(t, 0.88, 21, 6), 0, 0],
        head: [0.22 * swell(t, 0.05, 0.9) + 0.03 * Math.sin(t * 46) * swell(t, 0.35, 0.8), 0, 0],
        arms: [-1.5 * swell(t, 0.05, 0.95), 0, 0],
        squash: 0.12 * swell(t, 0, 0.85) - 0.12 * swell(t, 0.8, 1.1),
        blink: ease(t, 0.15, 0.35) * (1 - ease(t, 0.75, 0.9))
      })]
    ]
  },
  panda: {
    label: 'Panda',
    solids: [
      [[0, 0.54, 0], [0.5, 0.52, 0.44], '#fbf8f3'],
      [[0, 1.32, 0.05], [0.67, 0.57, 0.54], '#fbf8f3', { joint: 'head' }],
      [[0.5, 1.78, -0.02], [0.2, 0.2, 0.12], '#2b2629', { joint: 'ear', pair: true }],
      [[0, 1.15, 0.52], [0.18, 0.13, 0.12], '#fbf8f3', { joint: 'head' }],
      [[0, 1.215, 0.645], [0.075, 0.05, 0.04], INK, { joint: 'head', separate: true, gloss: true }],
      [[0.44, 0.62, 0.18], [0.155, 0.3, 0.16], '#2b2629', { joint: 'arm', pair: true, turn: [-0.45, 0, 0.45] }],
      [[0.3, 0.16, 0.36], [0.2, 0.17, 0.26], '#2b2629', { pair: true }],
      [[0, 0.3, -0.46], [0.11, 0.11, 0.1], '#2b2629', { joint: 'tail' }],
      ...eyes(0.27, 1.33, 0.55, 0.1)
    ],
    marks: [
      [[0, 0.9, 0], [0.62, 0.13, 0.6], '#2b2629'],
      [[0.29, 1.3, 0.52], [0.165, 0.2, 0.22], '#2b2629', { pair: true }],
      [[0.31, 0.16, 0.62], [0.11, 0.1, 0.1], '#8d8086', { pair: true }],
      blush(0.45, 1.1, 0.42)
    ],
    smiles: [[0.05, 1.145, 0.05, 0.013], [-0.05, 1.145, 0.05, 0.013]],
    pivots: { head: [0, 0.9, 0], ear: [0.45, 1.65, 0], arm: [0.4, 0.84, 0.05], tail: [0, 0.3, -0.4], eyes: [0, 1.33, 0.5] },
    moves: [
      // Topples backwards, waves its feet and rocks upright.
      [1.5, (t) => {
        const down = ease(t, 0.1, 0.5) * (1 - ease(t, 0.85, 1.2));
        return {
          roll: -0.95 * down + 0.2 * wobble(t, 1.15, 15, 7),
          y: 0.16 * down,
          squash: 0.12 * swell(t, 0, 0.22) + 0.12 * swell(t, 0.42, 0.62) + 0.14 * swell(t, 1.12, 1.35),
          lean: 0.1 * Math.sin(t * 15) * down,
          arms: [-0.7 * down, 0, 0.9 * down + 0.35 * Math.sin(t * 20) * down],
          head: [0.35 * down, 0, 0],
          blink: swell(t, 0.35, 0.6)
        };
      }],
      // Arms up in the air, swaying.
      [1.45, (t) => ({
        arms: [-0.4 * swell(t, 0.05, 1.4), 0, 2.0 * ease(t, 0.05, 0.3) * (1 - ease(t, 1.1, 1.38))],
        lean: 0.17 * Math.sin(t * 9) * swell(t, 0.1, 1.35),
        head: [-0.12 * swell(t, 0, 1.3), 0, 0.16 * Math.sin(t * 9 + 0.6) * swell(t, 0.1, 1.35)],
        squash: 0.14 * swell(t, 0, 0.2) - 0.07 * swell(t, 0.2, 0.6) + 0.1 * swell(t, 1.2, 1.42),
        y: 0.12 * Math.abs(Math.sin(t * 9)) * swell(t, 0.2, 1.2),
        blink: ease(t, 0.3, 0.42) * (1 - ease(t, 0.95, 1.1))
      })]
    ]
  },
  penguin: {
    label: 'Penguin',
    solids: [
      [[0, 0.72, 0], [0.56, 0.72, 0.5], '#33476b', { taper: 0.12 }],
      [[0, 1.42, 0.03], [0.55, 0.5, 0.48], '#33476b', { joint: 'head' }],
      [[0, 1.3, 0.56], [0.13, 0.075, 0.17], '#ffa92e', { joint: 'head', separate: true }],
      [[0.6, 0.86, 0.02], [0.095, 0.4, 0.2], '#33476b', { joint: 'arm', pair: true, turn: [0, 0, 0.32], taper: -0.2 }],
      [[0.25, 0.06, 0.32], [0.2, 0.075, 0.27], '#ffa92e', { pair: true, separate: true }],
      [[0, 0.2, -0.5], [0.16, 0.1, 0.2], '#33476b', { joint: 'tail', turn: [0.5, 0, 0] }],
      [[0.03, 1.93, 0.02], [0.05, 0.12, 0.05], '#33476b', { joint: 'head', turn: [0, 0, -0.4], taper: 0.5 }],
      ...eyes(0.235, 1.47, 0.455, 0.1)
    ],
    marks: [
      [[0, 0.62, 0.42], [0.44, 0.6, 0.34], '#fdf9f1'],
      [[0.2, 1.41, 0.42], [0.25, 0.3, 0.3], '#fdf9f1', { pair: true }],
      blush(0.35, 1.27, 0.4)
    ],
    smiles: [],
    pivots: { head: [0, 1.1, 0], ear: [0, 1.5, 0], arm: [0.5, 1.12, 0], tail: [0, 0.25, -0.4], eyes: [0, 1.47, 0.45] },
    moves: [
      [1.5, (t) => ({
        lean: Math.sin(t * 15) * 0.22 * swell(t, 0, 1.4),
        x: Math.sin(t * 4.5) * 0.24 * swell(t, 0, 1.5),
        y: 0.05 * Math.abs(Math.sin(t * 15)) * swell(t, 0, 1.4),
        spin: Math.sin(t * 7.5) * 0.35 * swell(t, 0, 1.4),
        arms: [0, 0, 0.9 * swell(t, 0, 1.45) + 0.2 * Math.sin(t * 15) * swell(t, 0, 1.4)],
        blink: swell(t, 1.1, 1.35)
      })],
      // Tries very hard to fly.
      [1.45, (t) => add(leap(t, 0.5, 0.3, 0.5), {
        arms: [0, 0, (0.95 + 0.6 * Math.sin(t * 26)) * swell(t, 0, 1.25)],
        head: [-0.3 * swell(t, 0.1, 1.1), 0, 0],
        squash: 0.08 * swell(t, 0, 0.45) + 0.03 * Math.sin(t * 26) * swell(t, 0, 0.5),
        blink: swell(t, 0.98, 1.25)
      })]
    ]
  },
  elephant: {
    label: 'Elephant',
    solids: [
      [[0, 0.56, -0.05], [0.54, 0.5, 0.5], '#8fa9c9'],
      [[0, 1.25, 0.1], [0.58, 0.53, 0.5], '#8fa9c9', { joint: 'head' }],
      [[0.72, 1.33, -0.02], [0.4, 0.46, 0.09], '#8fa9c9', { joint: 'ear', pair: true, turn: [0, -0.35, 0.12] }],
      [[0.73, 1.32, 0.06], [0.28, 0.33, 0.06], '#f3b4c2', { joint: 'ear', pair: true, turn: [0, -0.35, 0.12] }],
      [[0, 1.05, 0.62], [0.17, 0.17, 0.16], '#8fa9c9', { joint: 'tail' }],
      [[-0.05, 0.85, 0.74], [0.145, 0.17, 0.14], '#8fa9c9', { joint: 'tail' }],
      [[-0.2, 0.67, 0.83], [0.15, 0.13, 0.125], '#8fa9c9', { joint: 'tail', turn: [0, 0, 0.7] }],
      [[-0.42, 0.59, 0.88], [0.16, 0.115, 0.115], '#8fa9c9', { joint: 'tail', turn: [0, 0, 0.1] }],
      [[-0.63, 0.66, 0.88], [0.12, 0.14, 0.11], '#8fa9c9', { joint: 'tail', turn: [0, 0, 0.6] }],
      [[-0.71, 0.82, 0.87], [0.1, 0.12, 0.1], '#8fa9c9', { joint: 'tail', turn: [0, 0, 0.15] }],
      [[-0.725, 0.93, 0.87], [0.095, 0.05, 0.095], '#f3b4c2', { joint: 'tail', turn: [0, 0, 0.1] }],
      [[0.21, 0.98, 0.56], [0.05, 0.13, 0.05], '#fffaf0', { joint: 'head', pair: true, separate: true, turn: [-0.5, 0, 0.2] }],
      [[0.3, 0.2, 0.28], [0.19, 0.24, 0.2], '#8fa9c9', { joint: 'arm', pair: true }],
      [[0.32, 0.2, -0.28], [0.19, 0.24, 0.2], '#8fa9c9', { pair: true }],
      ...eyes(0.29, 1.34, 0.53, 0.1)
    ],
    marks: [
      [[0.3, 0.05, 0.47], [0.13, 0.07, 0.08], '#f7f1e6', { pair: true }],
      [[-0.34, 0.6, 0.98], [0.014, 0.16, 0.09], '#7690b3'], [[-0.42, 0.6, 0.98], [0.014, 0.16, 0.09], '#7690b3'], [[-0.5, 0.6, 0.98], [0.014, 0.16, 0.09], '#7690b3'],
      blush(0.41, 1.14, 0.46)
    ],
    smiles: [],
    pivots: { head: [0, 0.85, 0], ear: [0.45, 1.35, 0.05], arm: [0.3, 0.4, 0.2], tail: [0, 1.08, 0.5], eyes: [0, 1.34, 0.5], tailOnHead: true },
    moves: [
      [1.5, (t) => add(leap(t, 0.85, 0.2, 0.3), {
        tail: [-1.8 * ease(t, 0.05, 0.3) * (1 - ease(t, 0.95, 1.3)) + 0.12 * Math.sin(t * 24) * swell(t, 0.25, 1.0), 0, 0],
        ears: [0, 0.75 * Math.sin(t * 18) * swell(t, 0.05, 1.4), 0],
        head: [-0.28 * swell(t, 0, 1.2), 0, 0.08 * Math.sin(t * 9) * swell(t, 0.2, 1.1)],
        arms: [-0.5 * swell(t, 0.1, 0.6), 0, 0],
        blink: ease(t, 0.2, 0.32) * (1 - ease(t, 0.9, 1.05))
      })],
      // Swings its trunk from side to side while its ears follow.
      [1.45, (t) => ({
        tail: [-0.35 * swell(t, 0, 1.4), 0, 0.75 * Math.sin(t * 8.7) * swell(t, 0, 1.4)],
        head: [0, 0.3 * Math.sin(t * 8.7 - 0.5) * swell(t, 0, 1.4), 0.12 * Math.sin(t * 8.7) * swell(t, 0, 1.4)],
        ears: [0, 0.4 * Math.sin(t * 8.7 - 1.2) * swell(t, 0, 1.4), 0],
        lean: -0.1 * Math.sin(t * 8.7) * swell(t, 0, 1.4),
        y: 0.17 * Math.abs(Math.sin(t * 8.7)) * swell(t, 0, 1.3),
        squash: 0.1 * swell(t, 0, 0.2) + 0.1 * swell(t, 1.2, 1.4)
      })]
    ]
  },
  frog: {
    label: 'Frog',
    solids: [
      [[0, 0.46, 0], [0.54, 0.44, 0.44], '#5fbf5a'],
      [[0, 1.0, 0.06], [0.7, 0.46, 0.52], '#5fbf5a', { joint: 'head' }],
      [[0.36, 1.42, 0.16], [0.23, 0.23, 0.21], '#5fbf5a', { joint: 'head', pair: true }],
      [[0.38, 1.45, 0.3], [0.165, 0.17, 0.11], '#fffdf5', { joint: 'eyes', pair: true, separate: true, gloss: true }],
      [[0.37, 1.45, 0.375], [0.085, 0.105, 0.05], INK, { joint: 'eyes', pair: true, separate: true, gloss: true }],
      [[0.34, 1.5, 0.415], [0.03, 0.035, 0.014], '#ffffff', { joint: 'eyes', separate: true, gloss: true }],
      [[-0.4, 1.5, 0.415], [0.03, 0.035, 0.014], '#ffffff', { joint: 'eyes', separate: true, gloss: true }],
      [[0.34, 0.34, 0.34], [0.11, 0.27, 0.12], '#5fbf5a', { joint: 'arm', pair: true, turn: [-0.25, 0, 0.1] }],
      [[0.36, 0.07, 0.46], [0.17, 0.065, 0.17], '#ffb13d', { joint: 'arm', pair: true, separate: true }],
      [[0.6, 0.27, 0.0], [0.2, 0.25, 0.34], '#5fbf5a', { pair: true, turn: [0, 0.3, 0] }],
      [[0.68, 0.07, 0.24], [0.2, 0.065, 0.26], '#ffb13d', { pair: true, separate: true, turn: [0, 0.4, 0] }]
    ],
    marks: [
      [[0, 0.42, 0.4], [0.36, 0.36, 0.26], '#e4f5b8'],
      [[0, 0.8, 0.5], [0.52, 0.17, 0.3], '#e4f5b8'],
      [[0.06, 1.1, 0.58], [0.018, 0.013, 0.1], '#2f7a36', { pair: true }],
      [[0.5, 1.1, -0.3], [0.13, 0.1, 0.16], '#46a046', { pair: true }],
      [[0, 1.42, -0.1], [0.15, 0.1, 0.14], '#46a046'],
      blush(0.5, 0.93, 0.44)
    ],
    smiles: [[0, 1.2, 0.3, 0.017]],
    pivots: { head: [0, 0.7, 0], ear: [0, 1, 0], arm: [0.34, 0.5, 0.25], tail: [0, 0, 0], eyes: [0, 1.45, 0.3] },
    moves: [
      [1.5, (t) => add(leap(t, 0.08, 0.7, 1.4), {
        squash: 0.16 * swell(t, 0, 0.27) - 0.12 * swell(t, 0.25, 0.55) + 0.12 * swell(t, 0.95, 1.18),
        arms: [-1.6 * swell(t, 0.24, 0.95), 0, 0.9 * swell(t, 0.24, 0.95)],
        head: [-0.18 * swell(t, 0.2, 0.65) + 0.1 * wobble(t, 0.95, 16, 6), 0, 0],
        blink: swell(t, 0.96, 1.2)
      })],
      // Two deep croaks.
      [1.3, (t) => ({
        squash: -0.17 * swell(t, 0.1, 0.5) - 0.2 * swell(t, 0.6, 1.05) + 0.14 * swell(t, 0, 0.14) + 0.14 * swell(t, 0.48, 0.64) + 0.12 * swell(t, 1.03, 1.25),
        head: [-0.24 * swell(t, 0.1, 0.5) - 0.28 * swell(t, 0.6, 1.05), 0, 0],
        arms: [0, 0, 0.12 * swell(t, 0.1, 1.05)],
        blink: swell(t, 0.42, 0.66) + swell(t, 0.98, 1.22)
      })]
    ]
  },
  chick: {
    label: 'Chick',
    solids: [
      [[0, 0.62, 0], [0.58, 0.55, 0.52], '#ffd23f'],
      [[0, 1.22, 0.04], [0.56, 0.52, 0.5], '#ffd23f', { joint: 'head' }],
      [[0, 1.14, 0.6], [0.125, 0.085, 0.22], '#ff8a24', { joint: 'head', separate: true }],
      [[0.03, 1.8, 0.02], [0.06, 0.17, 0.06], '#ffd23f', { joint: 'head', turn: [0, 0, -0.25], taper: 0.4 }],
      [[-0.09, 1.76, 0.0], [0.055, 0.14, 0.055], '#ffd23f', { joint: 'head', turn: [0, 0, 0.5], taper: 0.4 }],
      [[0.58, 0.72, 0.0], [0.11, 0.26, 0.24], '#f7b91f', { joint: 'arm', pair: true, turn: [0.3, 0, 0.35], taper: -0.25 }],
      [[0.2, 0.06, 0.2], [0.15, 0.06, 0.22], '#ff8a24', { pair: true, separate: true }],
      [[0, 0.82, -0.6], [0.16, 0.28, 0.14], '#f7b91f', { joint: 'tail', turn: [-0.75, 0, 0], taper: 0.4 }],
      ...eyes(0.25, 1.27, 0.485, 0.105)
    ],
    marks: [
      [[0, 0.52, 0.45], [0.36, 0.36, 0.26], '#fff0b0'],
      blush(0.38, 1.08, 0.4)
    ],
    smiles: [],
    facing: 0.95,
    pivots: { head: [0, 0.9, 0], ear: [0, 1, 0], arm: [0.5, 0.92, 0], tail: [0, 0.6, -0.45], eyes: [0, 1.27, 0.5] },
    moves: [
      [1.5, (t) => {
        const up = ease(t, 0.12, 0.45) * (1 - ease(t, 0.85, 1.15));
        return {
          y: up * (0.8 + 0.09 * Math.sin(t * 22)),
          x: 0.12 * Math.sin(t * 8) * up,
          squash: 0.22 * swell(t, 0, 0.17) - 0.1 * swell(t, 0.15, 0.4) + 0.26 * swell(t, 1.13, 1.34),
          arms: [0, 0, (1.15 + Math.sin(t * 42) * 0.7) * swell(t, 0.03, 1.2)],
          lean: 0.1 * Math.sin(t * 15) * up,
          head: [-0.2 * up + 0.12 * wobble(t, 1.15, 16, 7), 0, 0],
          blink: swell(t, 1.15, 1.38)
        };
      }],
      // Pecks twice at the ground and looks up.
      [1.45, (t) => ({
        roll: 0.42 * swell(t, 0.08, 0.42) + 0.42 * swell(t, 0.42, 0.78),
        head: [0.55 * swell(t, 0.1, 0.42) + 0.55 * swell(t, 0.44, 0.78) - 0.25 * swell(t, 0.82, 1.4), 0, 0.3 * swell(t, 0.85, 1.4)],
        tail: [0, 0, 0.5 * Math.sin(t * 30) * swell(t, 0.1, 0.9)],
        arms: [0, 0, 0.35 * swell(t, 0.05, 0.8)],
        y: 0.17 * swell(t, 0.02, 0.4) + 0.17 * swell(t, 0.4, 0.78),
        squash: 0.1 * swell(t, 0.76, 0.95),
        blink: swell(t, 1.0, 1.25)
      })]
    ]
  }
};

/** The pose that answers a click under reduced motion: pleased, and still. */
export const PLEASED: Pose = { head: [-0.06, 0.12, 0.2], arms: [-0.5, 0, 0.5], blink: 1 };

/** A pose part of the way from one to another. */
export function blend(from: Pose, to: Pose, amount: number): Pose {
  const mixed: Record<string, number | Vec3> = {};
  for (const key of new Set([...Object.keys(from), ...Object.keys(to)]) as Set<keyof Pose>) {
    const a = from[key] ?? 0, b = to[key] ?? 0;
    const at = (side: number | Vec3, i: number) => (typeof side === 'number' ? side : side[i]);
    const mix = (i: number) => at(a, i) + (at(b, i) - at(a, i)) * amount;
    mixed[key] = typeof a === 'number' && typeof b === 'number' ? mix(0) : [mix(0), mix(1), mix(2)];
  }
  return mixed;
}
