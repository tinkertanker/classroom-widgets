// Short synthesised sounds for the 3D elements, so they need no audio files.
// All of them follow the app's master volume.
import { useAudioVolumeStore } from '../../store/audioVolumeStore';

let context: AudioContext | null = null;
let rest: ReturnType<typeof setTimeout> | undefined;
let lastSound = 0;

interface Burst {
  /** Seconds the sound takes to die away. */
  length: number;
  filter: 'bandpass' | 'lowpass';
  from: number;
  to: number;
}

/** Filtered noise that sweeps in pitch and dies away. */
function render({ sampleRate }: AudioContext, { length, filter, from, to }: Burst): AudioBuffer {
  const buffer = new AudioBuffer({ length: Math.ceil(length * sampleRate), sampleRate });
  const samples = buffer.getChannelData(0);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0, cos = 0, alpha = 0;
  for (let i = 0; i < samples.length; i++) {
    const at = i / samples.length;
    if (i % 32 === 0) {
      const angle = (2 * Math.PI * from * (to / from) ** at) / sampleRate;
      cos = Math.cos(angle);
      alpha = Math.sin(angle) / 2;
    }
    const x = Math.random() * 2 - 1;
    const passed = filter === 'bandpass' ? alpha * (x - x2) : ((1 - cos) / 2) * (x + 2 * x1 + x2);
    const y = (passed + 2 * cos * y1 - (1 - alpha) * y2) / (1 + alpha);
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    samples[i] = y * 0.0002 ** at;
  }
  return buffer;
}

/** Gets ready to play for some seconds, or returns null when the volume is off. */
function wake(seconds: number): AudioContext | null {
  if (!useAudioVolumeStore.getState().volume || typeof AudioContext === 'undefined') return null;
  context ??= new AudioContext();
  // It rests, or is about to, whenever no timer is waiting.
  if (!rest) void context.resume();
  lastSound = Math.max(lastSound, performance.now() + seconds * 1000);
  // A context left running keeps the sound hardware awake.
  rest ??= setTimeout(function check() {
    const left = lastSound + 3000 - performance.now();
    rest = left > 0 ? setTimeout(check, left) : undefined;
    if (!rest) void context?.suspend();
  }, 3000);
  return context;
}

/** A sound made once and then replayed. */
function sound(burst: Burst) {
  let buffer: AudioBuffer | null = null;
  return (volume: number) => {
    const awake = wake(burst.length);
    if (!awake) return;
    buffer ??= render(awake, burst);
    // A little higher or lower each time, so that repeats do not sound mechanical.
    const source = new AudioBufferSourceNode(awake, { buffer, playbackRate: 0.92 + 0.16 * Math.random() });
    source.connect(new GainNode(awake, { gain: volume * useAudioVolumeStore.getState().volume })).connect(awake.destination);
    source.start();
  };
}

const playKnock = sound({ length: 0.07, filter: 'bandpass', from: 900, to: 320 });
const playWhoosh = sound({ length: 0.8, filter: 'bandpass', from: 700, to: 2600 });
const playBoom = sound({ length: 1.1, filter: 'lowpass', from: 420, to: 60 });

/** Wakes the sound hardware, which takes a moment, ahead of a sound that must be on time. */
export const readySound = () => { wake(1); };
/** A die hitting the tray, 0 to 1 hard. */
export const knock = (force: number) => playKnock(0.9 * force);
export const whoosh = () => playWhoosh(0.05);
export const boom = (size: number) => playBoom(1.6 * size);

const TICK_VOLUME = 0.5;
let tick: Float32Array | null = null;

/**
 * Pegs passing the wheel's pointer, at the given seconds from now. A spin has
 * about seventy, so they are mixed into one sound, which also keeps time when
 * the picture cannot. Returns a function that stops them.
 */
export function playTicks(times: number[]): () => void {
  const length = (times.at(-1) ?? 0) + 0.1, askedAt = performance.now(), awake = wake(length);
  if (!awake || !times.length) return () => {};
  const { sampleRate } = awake;
  tick ??= render(awake, { length: 0.035, filter: 'bandpass', from: 2600, to: 1400 }).getChannelData(0);
  const buffer = new AudioBuffer({ length: Math.ceil(length * sampleRate), sampleRate }), track = buffer.getChannelData(0);
  for (const time of times) {
    const from = Math.floor(time * sampleRate), loudness = 0.85 + 0.3 * Math.random();
    for (let i = 0; i < tick.length; i++) track[from + i] += tick[i] * loudness;
  }
  const source = new AudioBufferSourceNode(awake, { buffer });
  const gain = new GainNode(awake, { gain: TICK_VOLUME * useAudioVolumeStore.getState().volume });
  source.connect(gain).connect(awake.destination);
  const unwatch = useAudioVolumeStore.subscribe(({ volume }) => { gain.gain.value = TICK_VOLUME * volume; });
  source.onended = unwatch;
  let isStopped = false;
  // The first sound of a session waits for the hardware, and then joins the wheel where it is.
  void awake.resume().then(() => { if (!isStopped) source.start(0, (performance.now() - askedAt) / 1000); });
  return () => {
    isStopped = true;
    unwatch();
    source.disconnect();
  };
}
