// A fireworks show over a darkened board. As with confetti, the vertex shader
// works out where every star is, so the page only sends uniforms.
import { RANDOM, run } from './overlay';
import { boom, whoosh } from './sound';

const enum Shell { Peony, Ring, Willow, Heart, Rocket, Glow }

const RISE_SECONDS = 0.95;
const TRAIL_POINTS = 9;
/** Most shells drawn at once, and so the length of the shader's arrays. */
const MOST = 12;

// Lengths are view heights from the centre: y up, z towards the class. A draw
// call covers every shell of a layer: instance / uStars is the shell.
const VERTEX = /* glsl */`
uniform vec2 uView; uniform float uFade; uniform int uStars;
uniform vec4 uAt[${MOST}], uLife[${MOST}]; uniform vec3 uInk[${MOST * 2}];
out vec2 vAcross; out vec4 vLight; flat out float vGlow;
int uKind, star; vec4 at; float uTime, uSeconds, uSize, count;
${RANDOM}
vec3 heading(vec3 r) {
  float i = float(star) + 0.5;
  if (uKind == ${Shell.Ring}) {
    // A ringed planet: a globe inside a tilted hoop.
    if (star % 3 > 0) {
      float a = i / count * 6.28318;
      vec3 hoop = vec3(cos(a), sin(a) * 0.3, sin(a) * 0.95) * 1.25;
      return vec3(mat2(0.9, 0.436, -0.436, 0.9) * hoop.xy, hoop.z);
    }
  }
  if (uKind == ${Shell.Heart}) {
    float a = i / count * 6.28318, s = sin(a);
    return vec3(16.0 * s * s * s, 13.0 * cos(a) - 5.0 * cos(2.0 * a) - 2.0 * cos(3.0 * a) - cos(4.0 * a) + 3.0, r.y * 2.0 - 1.0)
      / 16.0 * (0.98 + 0.04 * r.x);
  }
  float y = 1.0 - 2.0 * i / count, ring = sqrt(1.0 - y * y), turn = i * 2.39996;
  float inner = uKind == ${Shell.Ring} ? 0.55 : uKind == ${Shell.Peony} && star % 3 == 0 ? 0.5 : 1.0;
  return vec3(cos(turn) * ring, y, sin(turn) * ring) * inner * mix(0.88, 1.08, r.x);
}
vec3 place(vec3 dir, float t) {
  if (uKind == ${Shell.Rocket}) {
    float left = 1.0 - clamp(t / ${RISE_SECONDS}, 0.0, 1.0);
    return mix(at.xyz, vec3(at.x * 0.72, -0.62, at.z), left * left) + vec3(sin(left * 24.0) * 0.003, 0.0, 0.0);
  }
  float drag = uKind == ${Shell.Willow} ? 2.1 : 3.6;
  float gone = (1.0 - exp(-drag * t)) / drag;
  return at.xyz + dir * uSize * drag * gone - vec3(0.0, (uKind == ${Shell.Willow} ? 0.42 : 0.3) * (t - gone) / drag, 0.0);
}
vec4 project(vec3 p) { return vec4(p.x * 2.0 * uView.y / uView.x, p.y * 2.0, 0.0, 1.0 - p.z / 2.2); }
void main() {
  int shell = gl_InstanceID / uStars;
  star = gl_InstanceID % uStars;
  at = uAt[shell]; uSize = at.w;
  vec4 stage = uLife[shell];
  uTime = stage.x; uSeconds = stage.y; uKind = int(stage.w);
  vec3 uFrom = uInk[shell * 2], uTo = uInk[shell * 2 + 1];
  count = uKind == ${Shell.Ring} ? 140.0 : uKind == ${Shell.Heart} ? 110.0 : uKind == ${Shell.Willow} ? 210.0 : float(uStars);
  if (float(star) >= count) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); return; }
  vec3 r = random(star, 1, stage.z);
  float along = float(gl_VertexID / 2) / ${TRAIL_POINTS - 1}.0, across = float(gl_VertexID % 2) * 2.0 - 1.0;
  float life = uTime / uSeconds;
  vGlow = 0.0;
  if (uKind == ${Shell.Glow}) {
    // Smoke lit by the burst. It swells and fades slowly, so the sky never flashes.
    vec4 centre = project(at.xyz);
    vAcross = vec2(across, along * 2.0 - 1.0);
    gl_Position = centre + vec4(vAcross * uSize * 3.4 * vec2(uView.y / uView.x, 1.0), 0.0, 0.0);
    vLight = vec4(uFrom, 0.3 * smoothstep(0.0, 0.16, life) * pow(1.0 - life, 1.6) * uFade);
    vGlow = 1.0;
    return;
  }
  bool rocket = uKind == ${Shell.Rocket}, willow = uKind == ${Shell.Willow};
  vec3 dir = heading(r);
  float tail = rocket ? 0.16 : (willow ? 0.8 : uKind == ${Shell.Ring} && star % 3 > 0 ? 0.09 : 0.42) * smoothstep(0.0, 0.35, uTime);
  float back = max(uTime - (rocket ? r.y * 0.16 : 0.0) - along * tail, 0.0);
  vec3 here = place(dir, back), ahead = place(dir, back + 0.02);
  if (rocket) {
    vec3 stray = vec3(r.xz - 0.5, 0.0) * 0.05 * along;
    here += stray; ahead += stray;
  }
  vec4 a = project(here), b = project(ahead);
  vec2 way = (b.xy / b.w - a.xy / a.w) * uView;
  vec2 side = length(way) > 1e-4 ? normalize(vec2(-way.y, way.x)) : vec2(1.0, 0.0);
  float width = (willow || rocket ? 4.0 : 5.0) * (along == 0.0 ? 0.4 : mix(1.0, 0.3, along)) * clamp(uView.y / 760.0, 0.7, 2.4) / a.w;
  gl_Position = vec4(a.xy / a.w + side * across * width * 2.0 / uView, 0.0, 1.0);
  // Stars burn steadily, then crackle as they die, each in its own time.
  float dying = smoothstep(0.5, 0.75, life + r.x * 0.12);
  float glow = rocket ? smoothstep(1.0, 0.85, life) * 0.7
    : smoothstep(1.0, 0.62, life + r.z * 0.2) * mix(1.0, 0.45 + 0.75 * r.y, dying);
  bool pistil = star % 3 == 0;
  vec3 tint = pistil && !willow ? uTo : mix(uFrom, uTo, smoothstep(0.3, 0.75, life + r.y * 0.12));
  // White-hot at the moment of the burst, then the salt's own colour.
  tint = mix(vec3(1.0, 0.94, 0.82), tint, smoothstep(0.0, 0.2, uTime));
  vLight = vec4(tint, glow * pow(1.0 - along, willow ? 1.0 : 1.5) * uFade);
  vAcross = vec2(across, along);
}`;

const FRAGMENT = /* glsl */`
in vec2 vAcross; in vec4 vLight; flat in float vGlow; out vec4 colour;
void main() {
  float x = vAcross.x * vAcross.x;
  vec3 light = vLight.rgb * exp(-x * 4.0) * 1.35 + exp(-x * 18.0) * (1.0 - vAcross.y) * 0.6;
  if (vGlow > 0.5) {
    float edge = max(0.0, 1.0 - dot(vAcross, vAcross));
    light = vLight.rgb * edge * edge;
  }
  light *= vLight.a;
  colour = vec4(light, max(light.r, max(light.g, light.b)) * 0.5);
}`;

type Colour = readonly [number, number, number];
const GOLD: Colour = [1, 0.7, 0.28];
const RED: Colour = [1, 0.22, 0.3];
const PINK: Colour = [1, 0.4, 0.75];
const PAIRS: [Colour, Colour][] = [
  [[0.3, 0.62, 1], [1, 0.95, 0.85]], [[0.75, 0.38, 1], [0.35, 1, 0.85]], [[0.3, 0.95, 0.48], GOLD],
  [RED, GOLD], [PINK, [0.45, 0.6, 1]], [[1, 0.5, 0.15], [1, 0.9, 0.4]]
];

// Bursts are at least GAP apart. That is two a second at most, under the three
// flashes that WCAG 2.3.1 allows, and it holds however often a teacher presses.
const GAP = 0.5;
type Entry = [x: number, y: number, size: number, kind: Shell, wait: number];
const SHOW: Entry[] = [
  [-0.4, 0.14, 0.31, Shell.Peony, 0],
  [0.42, 0.17, 0.33, Shell.Peony, 0.7],
  [0.0, 0.22, 0.34, Shell.Willow, 0.7],
  [-0.52, 0.16, 0.28, Shell.Ring, 0.6],
  [0.5, 0.08, 0.33, Shell.Peony, 0.6],
  [0.02, 0.08, 0.3, Shell.Heart, 0.7],
  [-0.44, 0.22, 0.36, Shell.Willow, 0.7],
  [0.44, 0.24, 0.36, Shell.Willow, GAP],
  [-0.24, 0.05, 0.34, Shell.Peony, GAP],
  [0.26, 0.1, 0.34, Shell.Peony, GAP],
  [0.0, 0.17, 0.5, Shell.Willow, GAP]
];
/** The longest a show may run, extra shells included. */
const LONGEST = 12;
const AFTERGLOW = 3;
// With reduced motion the show is one picture that fades in and out.
const STILL_SECONDS = 3;
const FADE = 0.25;
// The night sky darkens the whole board, so it may come back only this long
// after it left. Otherwise starting and stopping would make the board flash.
const REST_MS = 1000;
let endedAt = -Infinity;

interface Rocket { x: number; y: number; size: number; kind: Shell; start: number; seed: number; ink: [Colour, Colour]; heard: number }

let show: { add(): void; stop(): void } | null = null;
/** Everyone who asked for the show in progress. */
let watchers: (() => void)[] = [];

/**
 * Starts the show, or sends up one more shell if it is already running. Escape
 * ends it early. `onEnd` is called when the show is over. Returns false without WebGL.
 */
export function launchFireworks(onEnd: () => void): boolean {
  if (show) {
    show.add();
    watchers.push(onEnd);
    return true;
  }
  let time = -Math.max(0, endedAt + REST_MS - performance.now()) / 1000, end = 0;
  const wide = Math.min(1.15, innerWidth / innerHeight / 1.55);
  const turn = Math.floor(Math.random() * PAIRS.length);
  const rockets: Rocket[] = [];
  const add = ([x, y, size, kind, wait]: Entry) => {
    const last = rockets[rockets.length - 1];
    const start = last ? Math.max(last.start + wait, time) : 0;
    if (start + RISE_SECONDS + AFTERGLOW > LONGEST) return;
    end = start + RISE_SECONDS + AFTERGLOW;
    const ink: Rocket['ink'] = kind === Shell.Willow ? [GOLD, GOLD] : kind === Shell.Heart ? [RED, PINK] : PAIRS[(rockets.length + turn) % PAIRS.length];
    rockets.push({ x: x * wide, y, size, kind, start, ink, seed: Math.random() * 60000, heard: 0 });
  };
  SHOW.forEach(add);

  const night = document.createElement('div');
  night.setAttribute('aria-hidden', 'true');
  night.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:9998;opacity:0;background:linear-gradient(#050719,#10163c 65%,#2b2352)';
  // A smartboard has no Escape key.
  const stop = document.createElement('button');
  stop.type = 'button';
  stop.textContent = 'Stop fireworks (Esc)';
  stop.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:10000;min-height:52px;padding:0 24px;border-radius:12px;background:#fff;color:#292524;font-weight:600;font-size:18px;box-shadow:0 2px 10px #0008';
  stop.onclick = () => show?.stop();
  const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') show?.stop(); };
  const finish = () => {
    show = null;
    endedAt = performance.now();
    night.remove();
    stop.remove();
    removeEventListener('keydown', onKey);
    watchers.forEach((watcher) => watcher());
    watchers = [];
  };

  const running = run(VERTEX, FRAGMENT, ({ gl, step, width, height, still }, stars) => {
    time += step;
    const last = still ? Math.min(end, STILL_SECONDS) : end;
    if (time >= last || gl.isContextLost()) {
      finish();
      return false;
    }
    const fade = Math.min(1, (last - time) / FADE);
    night.style.opacity = String(0.86 * Math.max(0, Math.min(fade, time / 0.5)));
    stars.use();
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.uniform2f(stars.uniform('uView'), width, height);
    gl.uniform1f(stars.uniform('uFade'), Math.max(0, Math.min(fade, still ? time : 1)));
    /** Draws one layer of every shell that is `delay` seconds into its flight. */
    const layer = (count: number, delay: number, seconds: (rocket: Rocket) => number, kind?: Shell) => {
      const at: number[] = [], life: number[] = [], ink: number[] = [];
      rockets.forEach((rocket, index) => {
        const lasts = seconds(rocket);
        // The still picture holds three shells in full bloom.
        const age = still ? (index < 3 && delay ? lasts * 0.32 : -1) : time - rocket.start - delay;
        if (age < 0 || age > lasts || life.length >= MOST * 4) return;
        at.push(rocket.x, rocket.y, ((index * 0.37) % 1 - 0.5) * 0.35, rocket.size);
        life.push(age, lasts, rocket.seed, kind ?? rocket.kind);
        ink.push(...rocket.ink[0], ...rocket.ink[1]);
      });
      if (!at.length) return;
      gl.uniform4fv(stars.uniform('uAt'), at);
      gl.uniform4fv(stars.uniform('uLife'), life);
      gl.uniform3fv(stars.uniform('uInk'), ink);
      gl.uniform1i(stars.uniform('uStars'), count);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, TRAIL_POINTS * 2, (at.length / 4) * count);
    };
    layer(1, RISE_SECONDS, () => 1.8, Shell.Glow);
    layer(34, 0, () => RISE_SECONDS, Shell.Rocket);
    layer(280, RISE_SECONDS, ({ kind }) => (kind === Shell.Willow ? 2.9 : 2.3));
    if (!still) {
      for (const rocket of rockets) {
        if (rocket.heard === 0 && time >= rocket.start) { rocket.heard = 1; whoosh(); }
        if (rocket.heard === 1 && time >= rocket.start + RISE_SECONDS) { rocket.heard = 2; boom(rocket.size); }
      }
    }
    return true;
  });
  if (!running) return false;
  watchers.push(onEnd);

  show = {
    add: () => {
      // A sky that has begun to fade stays gone, or it would flash the board.
      if (end - time > FADE) add([(Math.random() - 0.5) * 0.9, 0.05 + Math.random() * 0.18, 0.33, Math.random() < 0.3 ? Shell.Ring : Shell.Peony, GAP]);
    },
    stop: () => { end = Math.min(end, time + FADE); }
  };
  addEventListener('keydown', onKey);
  document.body.append(night, stop);
  return true;
}
