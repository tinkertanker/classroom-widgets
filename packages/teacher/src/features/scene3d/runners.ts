// The animals as they run around the timer. A sitting animal has no legs to
// run with, so each gets a second body here, under the same head.
import { multiply, rotate, scale, translate, type Mat4, type Vec3 } from './gl';
import { drawFigure, hinge, OUTLINE, prepareFigure, type Figure, type Joints } from './animals';
import { ANIMALS, type AnimalName, type MarkSpec, type SolidSpec } from './animalModels';
import type { Stage } from './stage';

interface Runner {
  /** Everything but the head, which is the sitting animal's, moved by `head`. */
  body: SolidSpec[];
  marks: MarkSpec[];
  /** How far the head moves up and forward. */
  head: [up: number, forward: number];
  /** Where its front legs or wings, its hind legs and its tail turn. */
  arm: Vec3;
  leg: Vec3;
  tail: Vec3;
  /** Runs on its hind legs, with its arms or wings free. */
  isUpright?: boolean;
  /** Its size, so that a tall animal keeps clear of the digits. */
  size: number;
  /** Moves it back in its picture, to fit a trunk in front. */
  back?: number;
}

/** A long body on four legs. */
const fourLegs = (fur: string, legs: string, paws: string, [wide, high, thick]: Vec3): SolidSpec[] => [
  [[0, 0.66, -0.3], [wide, high, 0.62], fur],
  [[0.23, 0.36, 0.1], [thick, 0.33, thick * 1.1], legs, { joint: 'arm', pair: true }],
  [[0.23, 0.1, 0.17], [thick * 1.1, 0.1, thick * 1.5], paws, { joint: 'arm', pair: true }],
  [[0.25, 0.4, -0.7], [thick * 1.15, 0.35, thick * 1.4], legs, { joint: 'leg', pair: true }],
  [[0.25, 0.1, -0.64], [thick * 1.1, 0.1, thick * 1.5], paws, { joint: 'leg', pair: true }]
];
const onFours = { head: [-0.14, 0.42], arm: [0.23, 0.62, 0.08], leg: [0.25, 0.62, -0.68], tail: [0, 0.78, -0.82], size: 1 } satisfies Partial<Runner>;

const RUNNERS: Record<AnimalName, Runner> = {
  cat: {
    ...onFours,
    body: [
      ...fourLegs('#f2a24a', '#f2a24a', '#fff1dc', [0.37, 0.34, 0.13]),
      [[0, 0.86, -0.93], [0.1, 0.12, 0.17], '#f2a24a', { joint: 'tail', turn: [0.6, 0, 0] }],
      [[0, 1.1, -1.06], [0.095, 0.2, 0.1], '#f2a24a', { joint: 'tail', turn: [-0.2, 0, 0] }],
      [[0, 1.36, -1.03], [0.1, 0.15, 0.1], '#fff1dc', { joint: 'tail', turn: [0.35, 0, 0] }]
    ],
    marks: [-0.12, -0.36, -0.6].map((z): MarkSpec => [[0, 1.0, z], [0.42, 0.3, 0.05], '#d9772b']),
    size: 0.94
  },
  dog: {
    ...onFours,
    body: [
      ...fourLegs('#c98a52', '#c98a52', '#fff4e4', [0.37, 0.35, 0.135]),
      // A longer muzzle than when it faces the class, because this one is seen from the side.
      [[0, 0.98, 1.02], [0.2, 0.16, 0.24], '#fff4e4', { joint: 'head' }],
      [[0, 0.9, -0.94], [0.1, 0.22, 0.1], '#c98a52', { joint: 'tail', turn: [-0.75, 0, 0] }],
      [[0, 1.12, -1.13], [0.09, 0.15, 0.09], '#fff4e4', { joint: 'tail', turn: [-0.5, 0, 0] }],
      [[0, 0.78, 0.2], [0.35, 0.34, 0.08], '#d8434e', { separate: true, turn: [-0.5, 0, 0] }]
    ],
    marks: [[[0, 1.0, -0.4], [0.36, 0.24, 0.3], '#7a4a2b']]
  },
  bunny: {
    ...onFours,
    body: [
      ...fourLegs('#f6efe9', '#f6efe9', '#ffffff', [0.38, 0.37, 0.135]),
      [[0, 0.88, -0.96], [0.19, 0.19, 0.18], '#ffffff', { joint: 'tail' }]
    ],
    marks: [],
    size: 0.89
  },
  panda: {
    ...onFours,
    body: [
      ...fourLegs('#fbf8f3', '#2b2629', '#2b2629', [0.43, 0.4, 0.16]),
      [[0, 0.78, -0.97], [0.12, 0.12, 0.11], '#2b2629', { joint: 'tail' }]
    ],
    marks: [[[0, 0.66, 0.06], [0.7, 0.7, 0.22], '#2b2629']],
    size: 0.98
  },
  elephant: {
    ...onFours,
    body: [
      ...fourLegs('#8fa9c9', '#8fa9c9', '#8fa9c9', [0.45, 0.42, 0.175]),
      [[0, 0.76, -0.98], [0.05, 0.2, 0.05], '#7690b3', { turn: [0.5, 0, 0] }],
      [[0, 0.92, 0.98], [0.17, 0.18, 0.17], '#8fa9c9', { joint: 'tail' }],
      [[0, 0.75, 1.13], [0.15, 0.16, 0.15], '#8fa9c9', { joint: 'tail' }],
      [[0, 0.66, 1.3], [0.125, 0.125, 0.15], '#8fa9c9', { joint: 'tail' }],
      [[0, 0.74, 1.46], [0.11, 0.14, 0.11], '#8fa9c9', { joint: 'tail' }],
      [[0, 0.88, 1.5], [0.105, 0.08, 0.105], '#f3b4c2', { joint: 'tail' }]
    ],
    marks: [],
    tail: [0, 0.95, 0.85],
    size: 0.88,
    back: 0.24
  },
  penguin: {
    head: [0.2, 0], arm: [0.5, 1.3, 0], leg: [0.22, 0.46, 0], tail: [0, 0.45, -0.4], isUpright: true, size: 0.825,
    body: [
      [[0, 0.9, 0], [0.54, 0.68, 0.5], '#33476b', { taper: 0.12 }],
      [[0.6, 1.02, 0.02], [0.095, 0.4, 0.2], '#33476b', { joint: 'arm', pair: true, turn: [0, 0, 0.32], taper: -0.2 }],
      [[0.22, 0.27, 0], [0.1, 0.24, 0.1], '#ffa92e', { joint: 'leg', pair: true, separate: true }],
      [[0.22, 0.07, 0.13], [0.19, 0.075, 0.29], '#ffa92e', { joint: 'leg', pair: true, separate: true }],
      [[0, 0.42, -0.48], [0.16, 0.1, 0.2], '#33476b', { joint: 'tail', turn: [0.5, 0, 0] }]
    ],
    marks: [[[0, 0.82, 0.42], [0.44, 0.58, 0.36], '#fdf9f1']]
  },
  frog: {
    head: [0.34, 0.06], arm: [0.46, 1.0, 0.06], leg: [0.27, 0.58, 0], tail: [0, 0, 0], isUpright: true, size: 0.89,
    body: [
      [[0, 0.8, 0], [0.46, 0.4, 0.4], '#5fbf5a'],
      [[0.52, 0.82, 0.08], [0.1, 0.25, 0.11], '#5fbf5a', { joint: 'arm', pair: true, turn: [0, 0, 0.25] }],
      [[0.58, 0.58, 0.12], [0.13, 0.11, 0.13], '#ffb13d', { joint: 'arm', pair: true, separate: true }],
      [[0.27, 0.38, 0], [0.15, 0.32, 0.18], '#5fbf5a', { joint: 'leg', pair: true }],
      [[0.27, 0.07, 0.15], [0.18, 0.07, 0.3], '#ffb13d', { joint: 'leg', pair: true, separate: true }]
    ],
    marks: [[[0, 0.76, 0.36], [0.34, 0.34, 0.26], '#e4f5b8']]
  },
  chick: {
    head: [0.24, 0.05], arm: [0.5, 1.12, 0], leg: [0.2, 0.46, 0], tail: [0, 0.84, -0.45], isUpright: true, size: 0.845,
    body: [
      [[0, 0.86, 0], [0.56, 0.52, 0.52], '#ffd23f'],
      [[0.56, 0.92, 0.0], [0.11, 0.26, 0.24], '#f7b91f', { joint: 'arm', pair: true, turn: [0.3, 0, 0.35], taper: -0.25 }],
      [[0.2, 0.25, 0], [0.065, 0.24, 0.065], '#ff8a24', { joint: 'leg', pair: true, separate: true }],
      [[0.2, 0.06, 0.12], [0.15, 0.06, 0.25], '#ff8a24', { joint: 'leg', pair: true, separate: true }],
      [[0, 1.06, -0.58], [0.16, 0.28, 0.14], '#f7b91f', { joint: 'tail', turn: [-0.75, 0, 0], taper: 0.4 }]
    ],
    marks: [[[0, 0.76, 0.45], [0.36, 0.36, 0.26], '#fff0b0']]
  }
};

const isHead = (joint?: string) => joint === 'head' || joint === 'ear' || joint === 'eyes';

function figureOf(name: AnimalName): Figure {
  const { solids, marks, smiles } = ANIMALS[name], runner = RUNNERS[name], [up, forward] = runner.head;
  // The face's markings are those above every animal's neck.
  const neck = name === 'frog' ? 0.75 : 0.98;
  const moved = ([x, y, z]: Vec3): Vec3 => [x, y + up, z + forward];
  return {
    key: `${name} runs`,
    solids: [...solids.filter(([, , , options]) => isHead(options?.joint)).map(([at, ...rest]): SolidSpec => [moved(at), ...rest]), ...runner.body],
    marks: [...marks.filter(([at]) => at[1] > neck).map(([at, ...rest]): MarkSpec => [moved(at), ...rest]), ...runner.marks],
    smiles: smiles.map(([x, y, ...rest]) => [x, y + up, ...rest])
  };
}

/** Units from the top to the bottom of a runner's square picture. */
const TALL = 2.72;

/** Draws one moment of a stride, from 0 to 1. Off the coloured arc it flees, wide-eyed. */
export function drawRunner(stage: Stage, width: number, height: number, name: AnimalName, at: number, isScared: boolean, theme: keyof typeof OUTLINE) {
  const { pivots } = ANIMALS[name], runner = RUNNERS[name], [up, forward] = runner.head;
  const { isUpright = false, size, back = 0 } = runner;
  const wave = (offset: number, times = 1) => Math.sin((at * times + offset) * Math.PI * 2);
  // Three quarters on, so that both the legs and the face are seen.
  const root = multiply(
    rotate(0, 1.12, 0), scale(size), translate(0, 0.03 + 0.03 * wave(0, 2), -back),
    hinge([0, 0.6, -0.2], rotate(isUpright ? 0.2 : 0.035 * wave(0.1, 2), 0, 0))
  );
  const mirror = ([x, y, z]: Vec3): Vec3 => [-x, y, z];
  /** A leg swings back along the ground, then lifts as it comes forward. */
  const step = (pivot: Vec3, offset: number, reach: number) => {
    const lift = Math.max(wave(offset + 0.25), 0);
    return multiply(root, hinge(pivot, multiply(rotate(-reach * wave(offset) + 0.1, 0, 0), scale(1, 1 - 0.24 * lift, 1))));
  };
  const wing = (side: number) => multiply(root, hinge(side > 0 ? runner.arm : mirror(runner.arm), rotate(0.5, 0, side * ((isScared ? 1.5 : 0.65) + 0.25 * wave(0, 2)))));
  const reach = isUpright ? 0.9 : 0.88;
  const front = (side: number): Mat4 => {
    if (!isUpright) return step(side > 0 ? runner.arm : mirror(runner.arm), side > 0 ? 0 : 0.5, reach);
    if (name !== 'frog') return wing(side);
    return multiply(root, hinge(side > 0 ? runner.arm : mirror(runner.arm), rotate((isScared ? -2.4 : -0.5) - side * 0.7 * wave(0), 0, side * 0.2)));
  };
  const head = multiply(root, translate(0, up, forward), hinge(pivots.head, rotate((isScared ? -0.2 : -0.06) - (isUpright ? 0.14 : 0) + 0.03 * wave(0.2, 2), -0.38, 0)));
  const ear = (side: number) => multiply(head, hinge(side > 0 ? pivots.ear : mirror(pivots.ear), name === 'elephant'
    ? rotate(0, side * (0.35 + 0.3 * wave(0.1, 2)), 0)
    : rotate((name === 'bunny' ? (isScared ? -0.2 : -0.75) : isScared ? 0 : -0.25) + 0.1 * wave(0.35, 2), 0, name === 'dog' ? side * (0.45 + 0.2 * wave(0.3, 2)) : 0)));
  // The solids already sit where the head was moved to, so its joints move them only from there.
  const settled = translate(0, -up, -forward);
  const place = (joint: Mat4) => multiply(joint, settled);
  const joints: Joints = {
    body: root, head: place(head), earL: place(ear(1)), earR: place(ear(-1)),
    eyes: place(multiply(head, hinge(pivots.eyes, scale(1, isScared ? 1.4 : 1, 1)))),
    armL: front(1), armR: front(-1),
    // Diagonal pairs, a little apart, as in a trot.
    legL: step(runner.leg, 0.55, reach), legR: step(mirror(runner.leg), 0.05, reach),
    tail: name === 'elephant'
      ? multiply(place(head), hinge(runner.tail, rotate((isScared ? -0.9 : 0) + 0.12 * wave(0.2), 0, 0)))
      : multiply(root, hinge(runner.tail, rotate(isScared ? 0.35 : 0, 0, 0.3 * wave(0.1))))
  };
  drawFigure(stage, width, height, figures[name], joints, {
    tall: TALL, foot: 0.27, pitch: 0.12, theme, shadow: 0.34, ground: multiply(rotate(0, 1.12, 0), scale(0.55, 1, isUpright ? 0.6 : 1.05))
  });
}

const figures = Object.fromEntries((Object.keys(RUNNERS) as AnimalName[]).map((name) => [name, figureOf(name)])) as Record<AnimalName, Figure>;

/** Gets a runner ready without holding up the page. Returns whether this machine can draw it. */
export const prepareRunner = (name: AnimalName) =>
  prepareFigure(figures[name], (stage, width, height) => drawRunner(stage, width, height, name, 0, false, 'light'));
