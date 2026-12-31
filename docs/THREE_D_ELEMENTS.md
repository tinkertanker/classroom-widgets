# 3D elements

The wheel view of the Randomiser, confetti, fireworks, dice, animal stickers and
the timer's running animals are drawn with hand-written WebGL2 in
[`packages/teacher/src/features/scene3d/`](../packages/teacher/src/features/scene3d/).
There is no 3D library: each element downloads 4 to 13 KB gzip on first use,
and boards without one download none of it.

- `overlay.ts` owns one full-page canvas for confetti and fireworks. It exists
  only while something is in the air.
- `stage.ts` owns one hidden WebGL context shared by every wheel, die and
  animal. Each picture is copied to its widget's own 2D canvas, so a widget at
  rest is a plain bitmap. `useScene` runs frames only while its `draw` function
  returns `true`.
- Without a graphics card, `openWebGL` refuses and every element shows its flat
  version: when the processor draws WebGL, the 3D costs several times what the
  2D versions do. Cloud and CI machines have no card, so tests pass the
  processor off as one with `e2e/graphicsCard.mjs`, and `perf:bench` there
  measures the flat versions. Its report names what drew. Measure the 3D itself
  on a machine with a card.
- Below 30 frames a second, moving pictures are drawn at a lower resolution.
  Pictures at rest are always at full resolution.
- Both contexts are released ten seconds after their last frame and reopened
  when needed.

Rules to keep:

- Nothing may run a frame, a draw call or a fast timer on an idle board.
- Results come first. The winner and the dice values are drawn before the
  animation, which only shows how they are reached, and a timer ends it.
- Every element has a `prefers-reduced-motion` version without movement and a
  fallback for machines without WebGL2 or whose driver rejects its shaders.
  Shaders are checked before anything is put on the page.
- Fireworks bursts stay at least 0.5 s apart, under the three flashes a second
  that WCAG 2.3.1 allows.

An animal on the board is a still picture until someone hovers over it, focuses
it or pokes it, so a board of animals loads and drags like a board of flat
stickers. Three seconds after it appears, its shape and shaders are prepared
in short slices, so that the first poke is answered at once. After changing `animalModels.ts` or the camera, redraw the stills:
`node packages/teacher/scripts/animalPictures.mjs`.

The timer's running animals (`RunningAnimal.tsx`) may be on screen all lesson,
so they do not use the live loop. One stride is drawn once, twelve frames calm
and twelve startled, and packed into two looping PNGs (`animatedPng.ts`) that
the browser plays by itself. A canvas on screen, or a second endless CSS
animation for the legs, made a timer in a desktop panel cost more than the flat
hamster. If the code or WebGL is missing, a flat creature runs.
They run on bodies of their own, in `runners.ts`, because the sitting animals
have no legs; only the head is shared. The widest digits begin 21 hundredths of
the face in from its edge, so no runner may reach past 20. The paw button on the
timer's toolbar lists every runner and "No runner".
