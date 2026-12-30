// Short synthesised sounds for the 3D elements, so they need no audio files.
// All of them follow the app's master volume.
import { useAudioVolumeStore } from '../../store/audioVolumeStore';

let context: AudioContext | null = null;
let noise: AudioBuffer | null = null;

interface Burst {
  /** Seconds the sound takes to die away. */
  length: number;
  volume: number;
  filter: BiquadFilterType;
  from: number;
  to: number;
}

function play({ length, volume, filter: type, from, to }: Burst) {
  const master = useAudioVolumeStore.getState().volume;
  if (!master || typeof AudioContext === 'undefined') return;
  context ??= new AudioContext();
  if (context.state === 'suspended') void context.resume();
  if (!noise) {
    noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  }
  const now = context.currentTime;
  const source = context.createBufferSource();
  source.buffer = noise;
  source.loop = true;
  const filter = context.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(from, now);
  filter.frequency.exponentialRampToValueAtTime(to, now + length);
  const gain = context.createGain();
  gain.gain.setValueAtTime(volume * master, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + length);
  source.connect(filter).connect(gain).connect(context.destination);
  source.start(now, Math.random() * 0.5);
  source.stop(now + length);
}

/** A peg passing the wheel's pointer. */
export const tick = () => play({ length: 0.035, volume: 0.5, filter: 'bandpass', from: 2600, to: 1400 });
/** A die hitting the tray, 0 to 1 hard. */
export const knock = (force: number) => play({ length: 0.07, volume: 0.9 * force, filter: 'bandpass', from: 900, to: 320 });
export const whoosh = () => play({ length: 0.8, volume: 0.05, filter: 'bandpass', from: 700, to: 2600 });
export const boom = (size: number) => play({ length: 1.1, volume: 1.6 * size, filter: 'lowpass', from: 420, to: 60 });
