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

/** A sound made once and then replayed, since a spin plays about seventy ticks. */
function sound(burst: Burst) {
  let buffer: AudioBuffer | null = null;
  return (volume: number) => {
    const master = useAudioVolumeStore.getState().volume;
    if (!master || typeof AudioContext === 'undefined') return;
    context ??= new AudioContext();
    // It rests, or is about to, whenever no timer is waiting.
    if (!rest) void context.resume();
    buffer ??= render(context, burst);
    // A little higher or lower each time, so that repeats do not sound mechanical.
    const source = new AudioBufferSourceNode(context, { buffer, playbackRate: 0.92 + 0.16 * Math.random() });
    source.connect(new GainNode(context, { gain: volume * master })).connect(context.destination);
    source.start();
    // A context left running keeps the sound hardware awake.
    lastSound = performance.now();
    rest ??= setTimeout(function check() {
      const left = lastSound + 3000 - performance.now();
      rest = left > 0 ? setTimeout(check, left) : undefined;
      if (!rest) void context?.suspend();
    }, 3000);
  };
}

const playTick = sound({ length: 0.035, filter: 'bandpass', from: 2600, to: 1400 });
const playKnock = sound({ length: 0.07, filter: 'bandpass', from: 900, to: 320 });
const playWhoosh = sound({ length: 0.8, filter: 'bandpass', from: 700, to: 2600 });
const playBoom = sound({ length: 1.1, filter: 'lowpass', from: 420, to: 60 });

/** A peg passing the wheel's pointer. */
export const tick = () => playTick(0.5);
/** A die hitting the tray, 0 to 1 hard. */
export const knock = (force: number) => playKnock(0.9 * force);
export const whoosh = () => playWhoosh(0.05);
export const boom = (size: number) => playBoom(1.6 * size);
