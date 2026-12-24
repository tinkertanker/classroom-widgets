import { useState, useCallback, useRef, useEffect } from 'react';
import { UseVoiceRecordingReturn, VoiceRecordingState } from '../types/voiceControl';
import { debug } from '@shared/utils/debug';

// The DOM lib types the result lists but not the recogniser itself, which
// browsers still ship under a vendor prefix.
interface SpeechRecognitionResultEvent extends Event {
  readonly results: SpeechRecognitionResultList;
}

interface SpeechRecognitionErrorEvent extends Event {
  readonly error: string;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionResultEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  }
}

export const useVoiceRecording = (): UseVoiceRecordingReturn => {
  const [state, setState] = useState<VoiceRecordingState>({
    isListening: false,
    isProcessing: false,
    isGathering: false,
    transcript: '',
    confidence: 0,
    error: null
  });

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const currentTranscriptRef = useRef<string>('');
  const currentConfidenceRef = useRef<number>(0);

  // Check browser compatibility on mount
  useEffect(() => {
    // Check if Web Speech API is supported
    if (!('SpeechRecognition' in window) && !('webkitSpeechRecognition' in window)) {
      setState(prev => ({
        ...prev,
        error: 'Voice control is not supported in this browser. Please try Chrome, Firefox, or Edge.'
      }));
      return;
    }
  }, []);

  const initializeWebSpeechAPI = useCallback(() => {
    if (!('SpeechRecognition' in window) && !('webkitSpeechRecognition' in window)) {
      throw new Error('Speech recognition not supported in this browser');
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      throw new Error('Speech recognition not supported in this browser');
    }
    const recognition = new SpeechRecognition();

    recognition.continuous = true; // Keep listening until user stops it
    recognition.interimResults = true; // Get interim results
    recognition.lang = 'en-US';
    recognition.maxAlternatives = 1;
    // stop() still delivers trailing results before end. Keep this recogniser
    // active until then, but invalidate it on reset, abort or replacement.
    const isActive = () => recognitionRef.current === recognition;

    recognition.onstart = () => {
      if (!isActive()) return;
      debug('🎤 START: Speech Recognition engine started listening');
      setState(prev => ({
        ...prev,
        isListening: true,
        isProcessing: false,
        isGathering: true,
        error: null,
        transcript: '',
        confidence: 0
      }));
      currentTranscriptRef.current = '';
      currentConfidenceRef.current = 0;
    };

    recognition.onresult = (event) => {
      if (!isActive()) return;
      // Continuous recognition splits speech at pauses into separate results;
      // the command is all of them, not just the latest phrase
      const results = Array.from(event.results);
      const transcript = results.map((phrase) => phrase[0].transcript).join(' ').replace(/\s+/g, ' ').trim();
      const confidence = event.results[event.results.length - 1][0].confidence;

      // Store the latest result
      currentTranscriptRef.current = transcript;
      currentConfidenceRef.current = confidence;
    };

    recognition.onerror = (event) => {
      if (!isActive()) return;
      debug.error('Speech recognition failed:', event.error);
      let errorMessage = 'Voice recognition failed';

      switch (event.error) {
        case 'network':
          errorMessage = 'Network error. Please check your internet connection and try again.';
          break;
        case 'not-allowed':
          errorMessage = 'Microphone permission denied. Please allow microphone access in your browser settings and refresh the page.';
          break;
        case 'service-not-allowed':
          errorMessage = 'Microphone access blocked by browser. Please check your browser settings and allow microphone access.';
          break;
        case 'no-speech':
          errorMessage = 'No speech detected. Please try speaking more clearly or check your microphone.';
          break;
        case 'audio-capture':
          errorMessage = 'Microphone not available. Please check if your microphone is connected and working.';
          break;
        case 'aborted':
          errorMessage = 'Voice recognition was stopped. Please try again.';
          break;
        default:
          errorMessage = `Speech recognition error: ${event.error}`;
      }

      setState(prev => ({
        ...prev,
        isListening: false,
        isProcessing: false,
        isGathering: false,
        error: errorMessage
      }));
    };

    recognition.onend = () => {
      if (!isActive()) return;
      recognitionRef.current = null;
      debug('⏹️ END: Speech Recognition engine stopped');

      // If we have a transcript, set it in the state and mark as processing
      if (currentTranscriptRef.current.trim()) {
        setState(prev => ({
          ...prev,
          isListening: false,
          isGathering: false,
          isProcessing: true, // Now we're processing the captured speech
          transcript: currentTranscriptRef.current, // Show the captured transcript
          confidence: currentConfidenceRef.current,
          error: null // Clear any errors
        }));
      } else {
        // Nothing was said; clear the processing flag stopRecording set.
        setState(prev => ({
          ...prev,
          isListening: false,
          isGathering: false,
          isProcessing: false,
          error: prev.error ?? 'No speech detected. Please try speaking more clearly or check your microphone.'
        }));
      }
    };

    return recognition;
  }, []);

  const startRecording = useCallback(async () => {
    setState(prev => ({
      ...prev,
      isProcessing: false, // Don't set processing yet - we're starting to gather
      error: null
    }));

    try {
      const recognition = initializeWebSpeechAPI();
      if (!recognition) {
        throw new Error('Failed to initialize speech recognition');
      }

      recognitionRef.current = recognition;

      // Start recognition
      recognition.start();

    } catch (error) {
      debug.error('Failed to start voice recognition:', error);
      setState(prev => ({
        ...prev,
        isProcessing: false,
        error: error instanceof Error ? error.message : 'Failed to start voice recognition. Please check your microphone permissions.'
      }));
    }
  }, [initializeWebSpeechAPI]);

  const stopRecording = useCallback(async () => {
    if (recognitionRef.current) {
      try {
        // Stop recognition - this releases the microphone
        recognitionRef.current.stop();
      } catch (error) {
        debug.error('Error stopping recognition:', error);
      }

      // Enter stops capture, not transcription. Publish the command only from
      // onend, after trailing results, or an interim and its final correction
      // could execute as two different commands in VoiceInterface.
      setState(prev => ({
        ...prev,
        isListening: false,
        isProcessing: true, // Now we're processing the captured speech
        isGathering: false, // Done gathering input
        error: null // Clear any errors
      }));
    }
  }, []);

  const resetState = useCallback(() => {
    // Abort any active recognition immediately
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort(); // Use abort() instead of stop() for immediate cleanup
      } catch (error) {
        debug.error('Error aborting recognition:', error);
      }
      recognitionRef.current = null;
    }

    setState({
      isListening: false,
      isProcessing: false,
      isGathering: false,
      transcript: '',
      confidence: 0,
      error: null
    });
    currentTranscriptRef.current = '';
    currentConfidenceRef.current = 0;
  }, []);

  // Cleanup on unmount - ensure microphone is released
  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort(); // Immediately stop and release microphone
        } catch (error) {
          debug.error('Error during unmount cleanup:', error);
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  return {
    ...state,
    startRecording,
    stopRecording,
    resetState
  };
};
