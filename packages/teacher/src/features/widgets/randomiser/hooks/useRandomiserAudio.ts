import { useRef, useCallback, useEffect } from 'react';
import { useAudioVolumeStore } from '../../../../store/audioVolumeStore';

interface UseRandomiserAudioOptions {
  soundFile: string;
}

export function useRandomiserAudio({ soundFile }: UseRandomiserAudioOptions) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const masterVolume = useAudioVolumeStore((state) => state.volume);

  useEffect(() => {
    const audio = new Audio(soundFile);
    audioRef.current = audio;

    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, [soundFile]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = masterVolume;
    }
  }, [masterVolume]);

  const playCelebration = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current.play().catch(err => {
        console.error('Error playing celebration sound:', err);
      });
    }
  }, []);

  const stopSound = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  }, []);

  return {
    playCelebration,
    stopSound
  };
}
