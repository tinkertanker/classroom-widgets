import { useRef, useCallback } from 'react';
import { useAudioVolumeStore } from '../../../../store/audioVolumeStore';

interface UseAlertSoundOptions {
  soundFile: string;
  volume?: number;
}

export function useAlertSound({ soundFile, volume = 0.3 }: UseAlertSoundOptions) {
  const soundRef = useRef<HTMLAudioElement | null>(null);
  const masterVolume = useAudioVolumeStore((state) => state.volume);

  const playSound = useCallback(() => {
    if (!soundRef.current) {
      soundRef.current = new Audio(soundFile);
    }
    soundRef.current.volume = volume * masterVolume;
    soundRef.current.play().catch(() => {
      // Autoplay can be blocked until the user interacts with the page.
    });
  }, [masterVolume, soundFile, volume]);

  return {
    playSound
  };
}
