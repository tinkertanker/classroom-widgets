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
  audios[index].preload = 'auto';
  return index;
}

/**
 * Plays one of the timer's end sounds when time is up. With several sounds, it
 * picks at random but never repeats the previous one. It picks the next sound
 * in advance and preloads only that one, so a board load does not download
 * every tune.
 */
export function useTimerAudio({ soundUrls, enabled = true }: UseTimerAudioProps) {
  const audiosRef = useRef<HTMLAudioElement[]>([]);
  const nextIndexRef = useRef(0);
  const masterVolume = useAudioVolumeStore((state) => state.volume);
  // Rebuild the Audio elements only when the list of URLs actually changes,
  // not whenever the caller passes a new array.
  const urlsKey = soundUrls.join('\n');

  useEffect(() => {
    if (enabled) {
      audiosRef.current = urlsKey.split('\n').filter(Boolean).map((url) => {
        const audio = new Audio(url);
        audio.preload = 'none';
        audio.volume = useAudioVolumeStore.getState().volume;
        return audio;
      });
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

    const index = nextIndexRef.current;
    stopSound();
    audios[index].play().catch(() => {
      // Silently handle play errors (e.g., user hasn't interacted with page yet)
    });
    nextIndexRef.current = preloadNext(audios, index);
  };

  return { playSound, stopSound };
}
