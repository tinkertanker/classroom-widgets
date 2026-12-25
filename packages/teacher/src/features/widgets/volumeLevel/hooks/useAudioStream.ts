import { useEffect, useRef } from 'react';

interface UseAudioStreamOptions {
  isEnabled: boolean;
  /** May return a cleanup, which runs when the stream is released. */
  onStreamReady?: (stream: MediaStream, audioContext: AudioContext, analyser: AnalyserNode) => void | (() => void);
}

/**
 * Hook to manage audio stream from microphone
 * Handles permissions, audio context setup, and cleanup
 */
export function useAudioStream({ isEnabled, onStreamReady }: UseAudioStreamOptions) {
  // Read through a ref so a new callback identity does not re-request the
  // microphone; only enabling or disabling the monitor should do that.
  const onStreamReadyRef = useRef(onStreamReady);
  onStreamReadyRef.current = onStreamReady;

  useEffect(() => {
    // The previous run's cleanup has already released its stream and context
    if (!isEnabled) return;

    let cancelled = false;
    let stopMonitoring: (() => void) | undefined;
    let mediaStream: MediaStream | null = null;
    let audioContext: AudioContext | null = null;

    const setupAudio = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (cancelled) {
          // Disabled or unmounted while the permission prompt was open.
          stream.getTracks().forEach(track => track.stop());
          return;
        }

        const context = new AudioContext();
        const source = context.createMediaStreamSource(stream);
        const analyser = context.createAnalyser();
        analyser.fftSize = 256;

        source.connect(analyser);

        audioContext = context;
        mediaStream = stream;

        stopMonitoring = onStreamReadyRef.current?.(stream, context, analyser) || undefined;
      } catch (err) {
        console.error('❌ [Volume Monitor] Error accessing the microphone', err);
      }
    };

    setupAudio();

    // Cleanup on unmount or when isEnabled changes
    return () => {
      cancelled = true;
      stopMonitoring?.();
      stopMonitoring = undefined;
      if (mediaStream) {
        mediaStream.getTracks().forEach(track => track.stop());
        mediaStream = null;
      }
      if (audioContext && audioContext.state !== 'closed') {
        audioContext.close();
        audioContext = null;
      }
    };
  }, [isEnabled]);
}