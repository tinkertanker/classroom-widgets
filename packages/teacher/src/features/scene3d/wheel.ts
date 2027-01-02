// The Randomiser's prize wheel: a lacquered face with a name on every wedge, a
// brass rim with lamps, a peg between neighbours and a pointer that the pegs
// push aside. The pointer is at three o'clock, where names read left to right.
import { createProgram } from './webgl';
import { createMesh, drawMesh, LIGHTING, multiply, perspective, rotate, scale, translate, type Mat4 } from './gl';
import type { Stage } from './stage';

const TAU = Math.PI * 2;
const LAMPS = 24;
const FACE_RADIUS = 0.93;

// Neighbours differ in lightness as well as hue, so the wedges stay apart for a
// colour-blind child or on a pale projector. Every pair keeps 4.5:1 or better.
const DARK = ['#b3263f', '#1c5fb8', '#14694a', '#6a35b0', '#0b6470', '#a32474'];
const LIGHT = ['#ffd166', '#a4e6c6', '#ffb48f', '#b3dcff', '#ffc9e0', '#dcf08f'];
/** Above this many wedges, names are read from the caption, not the wheel. */
const DENSE = 60;

/** The background and text colour of a wedge. */
export function wedgeInk(index: number, count: number): [string, string] {
  if (count > DENSE) {
    // Hairlines of alternating colour would shimmer, so ten neighbours share a hue.
    const hue = DARK[Math.floor(index / 10) % DARK.length];
    return [index % 2 ? hue : `color-mix(in srgb, ${hue} 78%, white)`, '#fff'];
  }
  // With an odd count the last wedge meets the first, so it takes neither's colour.
  if (count % 2 && index === count - 1) return ['#fff6e6', '#292524'];
  const pair = Math.floor(index / 2) % DARK.length;
  return index % 2 ? [LIGHT[pair], '#292524'] : [DARK[pair], '#fff'];
}

const VERTEX = /* glsl */`
layout(location = 0) in vec3 aPosition; layout(location = 1) in vec3 aNormal;
uniform mat4 uCamera, uModel; uniform vec3 uRing;
#define uCount uRing.x
#define uOrbit uRing.y
#define uTurn uRing.z
out vec3 vWorld, vNormal; out vec2 vFace; flat out int vId;
void main() {
  // Pegs and lamps repeat around the wheel at the radius uOrbit.
  float a = (float(gl_InstanceID) / uCount) * 6.28318 + uTurn;
  mat2 around = mat2(cos(a), sin(a), -sin(a), cos(a));
  vec3 p = (uModel * vec4(aPosition, 1.0)).xyz, n = mat3(uModel) * aNormal;
  p.x += uOrbit;
  p.xy = around * p.xy; n.xy = around * n.xy;
  vWorld = p; vNormal = n; vFace = aPosition.xy; vId = gl_InstanceID;
  gl_Position = uCamera * vec4(p, 1.0);
}`;

const FRAGMENT = /* glsl */`
in vec3 vWorld, vNormal; in vec2 vFace; flat in int vId;
uniform vec3 uEye, uColour; uniform vec3 uSurface; uniform float uReveal, uWinner, uWedge, uShadow; uniform sampler2D uPaint;
#define uMetal uSurface.x
#define uTextured uSurface.y
#define uLamp uSurface.z
out vec4 colour;
${LIGHTING}
void main() {
  if (uShadow > 0.0) {
    float soft = smoothstep(0.93, 0.7, length(vFace));
    colour = vec4(0.0, 0.0, 0.0, soft * uShadow);
    return;
  }
  vec3 n = normalize(vNormal), v = normalize(uEye - vWorld);
  vec3 albedo = uColour; float occlusion = 1.0;
  if (uTextured > 0.5) {
    albedo = texture(uPaint, vFace * 0.5 + 0.5, -0.7).rgb;
    float r = length(vFace);
    // Wedges are gently pillowed, and dark where the face meets rim and hub.
    n = normalize(n + vec3(normalize(vWorld.xy) * 0.16 * smoothstep(0.55, 1.0, r), 0.0));
    occlusion = smoothstep(1.02, 0.9, r) * 0.45 + 0.55;
    if (uReveal > 0.0) {
      float away = abs(mod(atan(vFace.y, vFace.x) - uWinner + 9.42478, 6.28318) - 3.14159);
      albedo = mix(albedo, mix(vec3(dot(albedo, vec3(0.333))), albedo, 0.5) * 0.5, uReveal * smoothstep(uWedge * 0.5, uWedge * 0.5 + 0.02, away));
    }
  }
  vec3 light = shade(albedo * albedo, n, v, uMetal, 0.55, occlusion);
  if (uLamp >= 0.0) {
    float on = 0.35 + 0.65 * smoothstep(0.35, 0.0, abs(fract(float(vId) / 3.0 - uLamp) - 0.5));
    light = mix(vec3(0.75, 0.5, 0.2), vec3(1.0, 0.93, 0.7) * 1.25, on) + 0.35 * pow(max(dot(n, v), 0.0), 3.0) * on;
  }
  colour = vec4(sqrt(light), 1.0);
}`;

const ORIGIN = translate(0, 0, 0);

/** Spins a profile of [radius, height] points around the z axis. */
function lathe(gl: WebGL2RenderingContext, profile: [number, number][], segments: number) {
  const data: number[] = [], index: number[] = [];
  profile.forEach(([radius, z], row) => {
    const [r0, z0] = profile[Math.max(row - 1, 0)], [r1, z1] = profile[Math.min(row + 1, profile.length - 1)];
    const length = Math.hypot(r1 - r0, z1 - z0) || 1;
    for (let s = 0; s <= segments; s++) {
      const c = Math.cos((s / segments) * TAU), i = Math.sin((s / segments) * TAU);
      data.push(radius * c, radius * i, z, ((z0 - z1) / length) * -c, ((z0 - z1) / length) * -i, (r0 - r1) / length);
      if (row && s) {
        const at = row * (segments + 1) + s;
        index.push(at, at - 1, at - segments - 1, at - 1, at - segments - 2, at - segments - 1);
      }
    }
  });
  return createMesh(gl, data, index, [3, 3]);
}

/** The outline of a pointer, extruded and bevelled towards the class. */
function pointer(gl: WebGL2RenderingContext) {
  const outline: [number, number][] = [[-0.25, 0]];
  for (let i = 0; i <= 14; i++) {
    const a = -2.0 + (i / 14) * 4.0;
    outline.push([Math.cos(a) * 0.085, Math.sin(a) * 0.085]);
  }
  const data: number[] = [], index: number[] = [];
  const count = outline.length;
  for (const [size, z] of [[1, -0.05], [1, 0.02], [0.72, 0.055]]) {
    outline.forEach(([x, y], i) => {
      const [ax, ay] = outline[(i + count - 1) % count], [bx, by] = outline[(i + 1) % count];
      const length = Math.hypot(bx - ax, by - ay);
      const nz = z > 0.05 ? 1.2 : z > 0 ? 0.6 : 0;
      const n = Math.hypot(1, nz);
      data.push(x * size, y * size, z, (by - ay) / length / n, (ax - bx) / length / n, nz / n);
    });
  }
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < count; i++) {
      const a = row * count + i, b = row * count + ((i + 1) % count);
      index.push(a, b, a + count, b, b + count, a + count);
    }
  }
  data.push(0, 0, 0.06, 0, 0, 1);
  for (let i = 0; i < count; i++) index.push(count * 3, count * 2 + i, count * 2 + ((i + 1) % count));
  return createMesh(gl, data, index, [3, 3]);
}

/** Paints the face: wedge i is centred on the angle i * 360 / count, clockwise. */
export function paintFace(names: string[], size: number, font: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d')!;
  const half = size / 2, wedge = TAU / names.length;
  context.translate(half, half);
  const outer = 0.83, inner = names.length > DENSE ? 0.55 : 0.21;
  const maxHeight = Math.min(2 * 0.62 * Math.tan(Math.min(wedge, 1) / 2) * 0.86, 0.19) * half;
  names.forEach((name, i) => {
    context.save();
    context.rotate(i * wedge);
    context.beginPath();
    context.moveTo(0, 0);
    context.arc(0, 0, half * 1.02, -wedge / 2 - 0.002, wedge / 2 + 0.002);
    const [back, ink] = wedgeInk(i, names.length);
    context.fillStyle = back;
    context.fill();
    // Below this a name is only texture; the caption below the wheel carries it.
    if (names.length <= DENSE) {
      context.fillStyle = ink;
      context.textAlign = 'right';
      context.textBaseline = 'middle';
      context.font = `700 ${maxHeight}px ${font}`;
      const room = (outer - inner) * half;
      const width = context.measureText(name).width;
      // A long name also shrinks until its inner end fits where the wedge narrows.
      const chord = 2 * Math.tan(Math.min(wedge, 1) / 2);
      const narrow = (chord * outer * half) / (0.8 + (chord * width) / maxHeight);
      const fitted = Math.max(Math.min(maxHeight, maxHeight * (room / width) * 0.98, narrow), maxHeight * 0.45);
      context.font = `700 ${fitted}px ${font}`;
      let text = name;
      while (text.length > 1 && context.measureText(text).width > room) text = `${text.slice(0, -2).trimEnd()}…`;
      context.fillText(text, outer * half, 0);
    }
    context.restore();
  });
  return canvas;
}

export interface WheelView {
  /** Changes when the names do, so the face is repainted. */
  face: HTMLCanvasElement;
  names: number;
  /** Clockwise turn in radians: at i * 360 / names, name i is at the pointer. */
  turn: number;
  /** How far the pegs have pushed the pointer, in radians. */
  bend: number;
  /** Lamp chase position, or a constant at rest. */
  lamps: number;
  /** 0 to 1 as every wedge but the winner's dims. */
  reveal: number;
  winner: number;
}

export const pegCount = (names: number) => {
  let pegs = names;
  while (pegs < 12) pegs += names;
  while (pegs > 60) pegs = Math.ceil(pegs / 2);
  return pegs;
};

export const wheelProgram = ({ gl, once }: Stage) => once('wheel', () => createProgram(gl, VERTEX, FRAGMENT));

// What never moves is worked out once, not on every frame.
const SHADOW = multiply(translate(0.02, -0.05, -0.2), scale(1.27));
const LAMP = multiply(translate(0, 0, 0.09), scale(0.024));
const PEG = scale(0.017, 0.017, 0.075);
const PIN = multiply(translate(1.14, 0, 0.175), scale(0.035));
const brass = [1.0, 0.83, 0.5], steel = [0.95, 0.96, 1.0];

function lookFrom(aspect: number) {
  const fov = 0.6, spin = -0.42, tilt = 0.12;
  const distance = 1.2 / Math.tan(fov / 2) / Math.min(1, aspect * 0.98);
  return {
    aspect,
    camera: multiply(
      perspective(fov, aspect, 0.1, 20),
      translate(-0.06, 0, -distance),
      rotate(tilt, 0, 0), rotate(0, spin, 0)
    ),
    eye: [Math.sin(-spin) * distance, Math.sin(tilt) * distance, Math.cos(spin) * distance]
  };
}
let sight = lookFrom(1);

export function drawWheel(stage: Stage, width: number, height: number, view: WheelView) {
  const { gl, once } = stage, shader = wheelProgram(stage);
  const meshes = once('wheel-meshes', () => ({
    face: lathe(gl, [[FACE_RADIUS, 0], [0.5, 0], [0.001, 0]], 96),
    rim: lathe(gl, [[1.1, -0.16], [1.1, 0], [1.095, 0.05], [1.07, 0.085], [1.03, 0.095], [0.985, 0.085], [0.95, 0.05], [0.925, 0.0]], 96),
    band: lathe(gl, [[0.17, 0], [0.165, 0.05], [0.14, 0.07]], 40),
    hub: lathe(gl, [[0.15, 0.03], [0.142, 0.09], [0.12, 0.125], [0.085, 0.15], [0.045, 0.163], [0.001, 0.167]], 40),
    knob: lathe(gl, [[1, 0], [0.92, 0.42], [0.7, 0.74], [0.38, 0.94], [0.001, 1]], 14),
    pointer: pointer(gl)
  }));
  const textures = once('wheel-faces', () => new Map<HTMLCanvasElement, WebGLTexture>());
  if (!textures.has(view.face)) {
    // A few wheels may turn at once; older faces belong to lists since replaced.
    if (textures.size > 7) {
      const [oldest, texture] = textures.entries().next().value!;
      gl.deleteTexture(texture);
      textures.delete(oldest);
    }
    const texture = gl.createTexture()!;
    textures.set(view.face, texture);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, view.face);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const sharper = gl.getExtension('EXT_texture_filter_anisotropic');
    if (sharper) gl.texParameteri(gl.TEXTURE_2D, sharper.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  }
  gl.bindTexture(gl.TEXTURE_2D, textures.get(view.face)!);

  shader.use();
  const aspect = width / height;
  if (sight.aspect !== aspect) sight = lookFrom(aspect);
  gl.uniformMatrix4fv(shader.uniform('uCamera'), false, sight.camera);
  gl.uniform3fv(shader.uniform('uEye'), sight.eye);
  shader.number('uWedge', TAU / view.names);
  const [at, paint, ring, surface] = ['uModel', 'uColour', 'uRing', 'uSurface'].map(shader.uniform);
  const part = (mesh: keyof typeof meshes, model: Mat4, colour: number[], options: { metal?: number; count?: number; orbit?: number; turn?: number; textured?: boolean; lamps?: number } = {}) => {
    gl.uniformMatrix4fv(at, false, model);
    gl.uniform3fv(paint, colour);
    gl.uniform3f(ring, options.count ?? 1, options.orbit ?? 0, options.turn ?? 0);
    gl.uniform3f(surface, options.metal ?? 0, options.textured ? 1 : 0, options.lamps ?? -1);
    drawMesh(gl, meshes[mesh], options.count);
  };
  // The wheel stands a little in front of the widget and shades it.
  shader.number('uShadow', 0.3);
  gl.depthMask(false);
  part('face', SHADOW, brass);
  gl.depthMask(true);
  shader.number('uShadow', 0);
  shader.number('uReveal', view.reveal);
  shader.number('uWinner', -view.winner * TAU / view.names);
  part('face', ORIGIN, brass, { textured: true, turn: view.turn });
  part('rim', ORIGIN, brass, { metal: 1 });
  part('band', ORIGIN, brass, { metal: 1 });
  part('hub', ORIGIN, [0.93, 0.25, 0.3]);
  part('knob', LAMP, [1, 0.8, 0.4], { count: LAMPS, orbit: 1.03, turn: TAU / LAMPS / 2, lamps: view.lamps });
  const pegs = pegCount(view.names);
  part('knob', PEG, steel, { metal: 1, count: pegs, orbit: 0.885, turn: view.turn + Math.PI / view.names });
  part('pointer', multiply(translate(1.14, 0, 0.12), rotate(0, 0, view.bend), scale(1.05)), [0.98, 0.3, 0.24]);
  part('knob', PIN, brass, { metal: 1 });
}
