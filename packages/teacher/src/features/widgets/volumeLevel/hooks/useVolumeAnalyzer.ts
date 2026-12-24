import { useState, useRef, useCallback, useEffect } from 'react';

const SMOOTHING_SAMPLES = 10;
const UPDATE_INTERVAL_MS = 100;

interface UseVolumeAnalyzerOptions {
  isEnabled: boolean;
  isInCooldown?: boolean;
  threshold: number;
  onThresholdExceeded?: () => void;
}

/**
 * Hook to analyze audio volume from an AnalyserNode
 * Provides RMS volume calculation with smoothing
 */
export function useVolumeAnalyzer({
  isEnabled,
  isInCooldown = false,
  threshold,
  onThresholdExceeded
}: UseVolumeAnalyzerOptions) {
  const [volume, setVolume] = useState(0);
  const volumeHistoryRef = useRef<number[]>([]);
  const dataArrayRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const isCooldownRef = useRef(isInCooldown);
  const onThresholdExceededRef = useRef(onThresholdExceeded);
  // The monitoring interval outlives renders, so it reads the latest settings
  // through refs instead of a callback that would go stale.
  const isEnabledRef = useRef(isEnabled);
  isEnabledRef.current = isEnabled;
  const thresholdRef = useRef(threshold);
  thresholdRef.current = threshold;

  // Keep refs current without forcing callback recreation downstream.
  useEffect(() => {
    isCooldownRef.current = isInCooldown;
  }, [isInCooldown]);

  useEffect(() => {
    onThresholdExceededRef.current = onThresholdExceeded;
  }, [onThresholdExceeded]);

  useEffect(() => {
    if (!isEnabled) {
      setVolume(0);
      volumeHistoryRef.current = [];
    }
  }, [isEnabled]);

  const analyzeVolume = useCallback((analyser: AnalyserNode) => {
    if (!dataArrayRef.current) {
      const bufferLength = analyser.frequencyBinCount;
      dataArrayRef.current = new Uint8Array(bufferLength);
    }

    analyser.getByteTimeDomainData(dataArrayRef.current);

    let sum = 0;
    for (let i = 0; i < dataArrayRef.current.length; i++) {
      const value = dataArrayRef.current[i] - 128; // Centering the data around 0
      sum += value * value;
    }
    const rms = Math.sqrt(sum / dataArrayRef.current.length);
    const normalizedVolume = (rms / 128) * 100;

    volumeHistoryRef.current.push(normalizedVolume);
    
    if (volumeHistoryRef.current.length > SMOOTHING_SAMPLES) {
      volumeHistoryRef.current.shift();
    }
    
    const averageVolume = volumeHistoryRef.current.reduce((a, b) => a + b, 0) / volumeHistoryRef.current.length;
    
    setVolume(Math.min(averageVolume, 100));

    if (isEnabledRef.current && averageVolume > thresholdRef.current && !isCooldownRef.current) {
      onThresholdExceededRef.current?.();
    }

    return averageVolume;
  }, []);
  const startMonitoring = useCallback((analyser: AnalyserNode) => {
    const intervalId = setInterval(() => {
      analyzeVolume(analyser);
    }, UPDATE_INTERVAL_MS);

    return () => {
      clearInterval(intervalId);
      dataArrayRef.current = null;
    };
  }, [analyzeVolume]);

  return {
    volume,
    normalizedVolume: threshold > 0 ? Math.min(volume / threshold, 1) : 0,
    startMonitoring
  };
}
