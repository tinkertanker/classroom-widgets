# 3D elements

The wheel view of the Randomiser, confetti, fireworks, dice and animal stickers
are drawn with hand-written WebGL2 in
[`packages/teacher/src/features/scene3d/`](../packages/teacher/src/features/scene3d/).
There is no 3D library: each element downloads 4 to 13 KB gzip on first use,
and boards without one download none of it.

- `overlay.ts` owns one full-page canvas for confetti and fireworks. It exists
  only while something is in the air.
- `stage.ts` owns one hidden WebGL context shared by every wheel, die and
  animal. Each picture is copied to its widget's own 2D canvas, so a widget at
  rest is a plain bitmap. `useScene` runs frames only while its `draw` function
  returns `true`.
- Both contexts are released ten seconds after their last frame and reopened
  when needed.

Rules to keep:

- Nothing may run a frame, a draw call or a fast timer on an idle board.
- Results come first. The winner and the dice values are drawn before the
  animation, which only shows how they are reached, and a timer ends it.
- Every element has a `prefers-reduced-motion` version without movement and a
  fallback for browsers without WebGL2.
- Fireworks bursts stay at least 0.5 s apart, under the three flashes a second
  that WCAG 2.3.1 allows.

An animal on the board is a still picture until someone hovers over it, focuses
it or pokes it, so a board of animals loads and drags like a board of flat
stickers. After changing `animalModels.ts` or the camera, redraw the stills:
`node packages/teacher/scripts/animalPictures.mjs`.
