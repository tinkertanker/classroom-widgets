import { useEffect, useRef } from 'react';
import { useAudioVolumeStore } from '../../../../store/audioVolumeStore';

interface UseTimerAudioProps {
  /** One or more end sounds; each play picks one of them at random. */
  soundUrls: string[];
  enabled?: boolean;
}

// Picks the sound to play next, never the one just played, and starts
// downloading it.
function preloadNext(audios: HTMLAudioElement[], last: number): number {
  let index = Math.floor(Math.random() * audios.length);
  if (audios.length > 1 && index === last) {
    index = (index + 1 + Math.floor(Math.random() * (audios.length - 1))) % audios.length;
  }
  const audio = audios[index];
  audio.preload = 'auto';
  // A tune whose earlier download failed does not retry on its own.
  if (audio.error) audio.load();
  return index;
}

// Whether a tune can start right away from the beginning, where every play
// starts. readyState does not tell: it describes the current position, which
// for a tune that played to its end is the end (Firefox then reports
// HAVE_CURRENT_DATA), and it dips right after a seek.
function bufferedFromStart(audio: HTMLAudioElement): boolean {
  if (audio.error) return false;
  const needed = Math.min(1, audio.duration || 1);
  for (let i = 0; i < audio.buffered.length; i++) {
    if (audio.buffered.start(i) <= 0 && audio.buffered.end(i) >= needed) return true;
  }
  return false;
}

/**
 * Plays one of the timer's end sounds when time is up. With several sounds, it
 * picks at random but never repeats the previous one. It picks the next sound
 * in advance and preloads only that one, so a board load does not download
 * every tune. If that tune is not playable yet, it plays a buffered one.
 */
export function useTimerAudio({ soundUrls, enabled = true }: UseTimerAudioProps) {
  const audiosRef = useRef<HTMLAudioElement[]>([]);
  const nextIndexRef = useRef(0);
  // The last tune whose play() succeeded.
  const playedIndexRef = useRef(-1);
  const masterVolume = useAudioVolumeStore((state) => state.volume);
  // Rebuild the Audio elements only when the list of URLs actually changes,
  // not whenever the caller passes a new array.
  const urlsKey = soundUrls.join('\n');

  useEffect(() => {
    if (enabled) {
      audiosRef.current = urlsKey.split('\n').filter(Boolean).map((url) => {
        const audio = new Audio();
        audio.preload = 'none';
        audio.src = url;
        audio.volume = useAudioVolumeStore.getState().volume;
        return audio;
      });
      playedIndexRef.current = -1;
      if (audiosRef.current.length > 0) {
        nextIndexRef.current = preloadNext(audiosRef.current, -1);
      }
    }

    return () => {
      for (const audio of audiosRef.current) {
        audio.pause();
        audio.src = '';
      }
      audiosRef.current = [];
    };
  }, [enabled, urlsKey]);

  useEffect(() => {
    for (const audio of audiosRef.current) {
      audio.volume = masterVolume;
    }
  }, [masterVolume]);

  const stopSound = () => {
    for (const audio of audiosRef.current) {
      audio.pause();
      audio.currentTime = 0;
    }
  };

  const playSound = () => {
    const audios = audiosRef.current;
    if (!enabled || audios.length === 0) return;

    const next = audios[nextIndexRef.current];
    // The next tune is unusable if its download failed, or is under way but
    // has not buffered enough to start. A tune that was never loaded (iOS
    // Safari and Android may ignore preload) is idle, not loading, so it still
    // plays: play() loads it, and no tune gets replayed forever.
    const unusable = Boolean(next.error)
      || (next.networkState === HTMLMediaElement.NETWORK_LOADING
        && next.readyState < HTMLMediaElement.HAVE_FUTURE_DATA);
    let index = nextIndexRef.current;
    if (unusable) {
      // Retry a failed download; leave a slow one running. Either stays next.
      if (next.error) next.load();
      // Meanwhile play a tune that is buffered: a repeat beats silence. Prefer
      // one that is not the last tune played, then the last one.
      const ready = audios.flatMap((audio, i) => (i !== index && bufferedFromStart(audio) ? [i] : []));
      const fallback = ready.find((i) => i !== playedIndexRef.current) ?? ready[0];
      if (fallback !== undefined) index = fallback;
    }

    stopSound();
    const audio = audios[index];
    audio.play().then(() => {
      if (audiosRef.current === audios) playedIndexRef.current = index;
    }, () => {
      // Silently handle play errors (e.g., user hasn't interacted with page yet)
    });
    if (index === nextIndexRef.current) {
      nextIndexRef.current = preloadNext(audios, index);
    }
  };

  return { playSound, stopSound };
}
