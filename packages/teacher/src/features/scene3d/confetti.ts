// Paper confetti: each piece bends, tumbles and catches the light. A piece's
// path is a function of time that the vertex shader evaluates, so a frame costs
// the page a few uniforms and one draw call.
import { prepare, RANDOM, run } from './overlay';

const SECONDS = 3.8;
const STILL_SECONDS = 1;
const PIECES = 300;
const MOST_BURSTS = 6;
const SEGMENTS = 10;
/** Most winners' names, over the whole board, that paper passes behind. */
const MOST_CARDS = 8;

// Lengths are CSS pixels with y down; the eye sits EYE in front of the page.
const VERTEX = /* glsl */`
uniform vec4 uPage, uBurst; uniform float uDark;
#define uView uPage.xy
#define uOrigin uPage.zw
#define uTime uBurst.x
#define uSeed uBurst.y
#define uAim uBurst.z
#define uStill uBurst.w
out vec2 vEdge; out vec3 vColour; out vec3 vNormal; flat out float vRound; out float vAlpha; flat out float vFoil;
const float EYE = 1000.0;
${RANDOM}
const vec3 PAPER[8] = vec3[8](
  vec3(0.80, 0.08, 0.20), vec3(1.0, 0.72, 0.08), vec3(0.02, 0.47, 0.28), vec3(0.06, 0.33, 0.82),
  vec3(0.47, 0.14, 0.76), vec3(1.0, 0.42, 0.13), vec3(0.98, 0.33, 0.66), vec3(0.06, 0.72, 0.80));
mat3 turn(vec3 axis, float angle) {
  float c = cos(angle), s = sin(angle); vec3 t = (1.0 - c) * axis;
  return mat3(t.x * axis + vec3(c, s * axis.z, -s * axis.y),
    t.y * axis + vec3(-s * axis.z, c, s * axis.x), t.z * axis + vec3(s * axis.y, -s * axis.x, c));
}
void main() {
  vec3 a = random(gl_InstanceID, 1, uSeed), b = random(gl_InstanceID, 2, uSeed), c = random(gl_InstanceID, 3, uSeed), d = random(gl_InstanceID, 4, uSeed);
  float reach = clamp(min(uView.x, uView.y * 1.5) / 1100.0, 0.45, 1.6);
  float drag = mix(2.6, 3.8, a.x);
  float gone = (1.0 - exp(-drag * uTime)) / drag;
  // A cone that opens upwards and leans towards the class.
  float lean = (a.y + b.x - 1.0) * (uAim == 0.0 ? 1.5 : 0.7) + uAim;
  // Near the top of the page it opens sideways, so it stays in sight.
  float lift = clamp(uOrigin.y / (640.0 * reach), 0.15, 1.0);
  vec3 v = vec3(sin(lean) * (1.75 - 0.5 * lift), -cos(lean) * 1.1 * lift, (a.z - 0.4) * 1.1) * mix(600.0, 2050.0, sqrt(b.y)) * reach;
  vec3 p = vec3(uOrigin, 0.0) + v * gone;
  p.y += mix(130.0, 330.0, b.z) * reach * (uTime - gone);
  p.x += sin(uTime * mix(1.6, 3.4, c.x) + c.y * 6.3) * mix(10.0, 46.0, c.z) * smoothstep(0.2, 1.3, uTime);
  if (uStill > 0.5) p = vec3(a.x * uView.x, a.y * uView.y, (b.x - 0.5) * 300.0);

  float along = float(gl_VertexID / 2) / ${SEGMENTS}.0 * 2.0 - 1.0;
  float across = float(gl_VertexID % 2) * 2.0 - 1.0;
  float streamer = step(0.88, d.x);
  vRound = step(0.70, d.x) * (1.0 - streamer);
  vec2 size = mix(vec2(mix(8.0, 14.0, d.y), mix(5.0, 8.5, d.z)), vec2(8.0), vRound) * (0.55 + 0.5 * reach);
  float curl = mix(0.5, 1.2, d.y);
  // Paper bends along its length; a streamer winds into a spring instead.
  vec3 local = vec3(sin(along * curl) / curl * size.x, across * size.y, (cos(along * curl) - 1.0) / curl * size.x);
  vec3 n = vec3(sin(along * curl), 0.0, cos(along * curl));
  if (streamer > 0.5) {
    float wind = along * 8.0 + uTime * 2.0;
    local = vec3(cos(wind) * 8.0, along * 40.0 + across * 4.0, sin(wind) * 8.0);
    n = vec3(cos(wind), 0.0, sin(wind));
  }
  vec3 axis = normalize(vec3(c.xy - 0.5, (d.y - 0.5) * 0.6) + 1e-3);
  float spin = c.z * 6.3 + (uStill > 0.5 ? 0.0 : mix(5.0, 11.0, b.x) * uTime + 9.0 * gone);
  mat3 tumble = turn(streamer > 0.5 ? vec3(0.0, 0.0, 1.0) : axis, streamer > 0.5 ? spin * 0.25 : spin) * turn(vec3(0.0, 0.0, 1.0), d.z * 6.3);
  p += tumble * local;
  vNormal = tumble * n;
  vEdge = vec2(along, across);
  vColour = PAPER[gl_InstanceID % 8];
  // The deep colours that show on a light board would sink into a dark one.
  vColour = mix(vColour, vec3(1.0), uDark * 0.62 * (1.0 - dot(vColour, vec3(0.3, 0.6, 0.1))));
  vFoil = step(0.7, c.x);
  float end = ${SECONDS};
  vAlpha = uStill > 0.5 ? smoothstep(0.0, 0.25, uTime) * smoothstep(1.0, 0.6, uTime)
    : smoothstep(end, end - 0.9, uTime + a.z * 0.5);
  float w = max(1.0 - p.z / EYE, 0.12);
  vec2 centre = uView * 0.5;
  gl_Position = vec4(((p.xy - centre) / centre) * vec2(1.0, -1.0), 0.0, w);
}`;

const FRAGMENT = /* glsl */`
in vec2 vEdge; in vec3 vColour; in vec3 vNormal; flat in float vRound; in float vAlpha; flat in float vFoil;
uniform vec4 uCards[${MOST_CARDS}]; uniform int uCardCount;
out vec4 colour;
void main() {
  vec2 gap = (1.0 - abs(vEdge)) / fwidth(vEdge);
  float inside = mix(min(gap.x, gap.y), (1.0 - length(vEdge)) / fwidth(length(vEdge)), vRound);
  vec3 n = normalize(vNormal);
  float facing = dot(n, normalize(vec3(-0.35, -0.65, 0.7)));
  // Printed on one side: the back is paler, and light glows through it.
  vec3 paper = facing > 0.0 ? vColour : mix(vColour, vec3(1.0), 0.28);
  float lit = 0.66 + 0.46 * abs(facing);
  float glint = pow(abs(facing), mix(26.0, 7.0, vFoil)) * mix(0.3, 0.75, vFoil);
  float alpha = clamp(inside, 0.0, 1.0) * vAlpha;
  // Paper falls behind a winner's name, never over it.
  for (int i = 0; i < uCardCount; i++) {
    vec2 beyond = abs(gl_FragCoord.xy - uCards[i].xy) - uCards[i].zw;
    alpha *= clamp(max(beyond.x, beyond.y), 0.0, 1.0);
  }
  colour = vec4((paper * lit + glint) * alpha, alpha);
}`;

let bursts = 0;

export const prepareConfetti = () => prepare(VERTEX, FRAGMENT);

/**
 * Pops confetti from a point on the page, straight up unless `aim` leans it
 * (radians, positive to the right). It passes behind whatever is marked
 * `data-winner`. Returns false without WebGL.
 */
export function popConfetti(x: number, y: number, aim = 0): boolean {
  if (bursts >= MOST_BURSTS) return true;
  let time = 0, frames = 0, cards: number[] = [];
  const seed = Math.random() * 60000;
  const popped = run(VERTEX, FRAGMENT, ({ gl, step, width, height, still }, paper) => {
    time += step;
    paper.use();
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform4f(paper.uniform('uPage'), width, height, x, y);
    gl.uniform4f(paper.uniform('uBurst'), time, seed, aim, +still);
    paper.number('uDark', +document.documentElement.classList.contains('dark'));
    // Read every frame while the name grows, then now and then, in case the board is moved.
    const half = gl.drawingBufferWidth / width / 2;
    if (time < 0.4 || ++frames % 8 === 0) cards = [...document.querySelectorAll('[data-winner]')].slice(0, MOST_CARDS).flatMap((name) => {
      const { left, right, top, bottom } = name.getBoundingClientRect();
      return [(left + right) * half, (2 * height - top - bottom) * half, (right - left) * half, (bottom - top) * half];
    });
    gl.uniform1i(paper.uniform('uCardCount'), cards.length / 4);
    if (cards.length) gl.uniform4fv(paper.uniform('uCards'), cards);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (SEGMENTS + 1) * 2, still ? 90 : PIECES);
    if (time < (still ? STILL_SECONDS : SECONDS) && !gl.isContextLost()) return true;
    bursts--;
    return false;
  });
  if (popped) bursts++;
  return popped;
}
