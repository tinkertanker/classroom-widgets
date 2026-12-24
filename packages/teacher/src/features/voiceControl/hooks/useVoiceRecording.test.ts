import React from 'react';
import { renderHook, render, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useVoiceRecording } from './useVoiceRecording';
import VoiceInterface from '../components/VoiceInterface';
import type { VoiceCommandResponse } from '../types/voiceControl';

// Ways the recogniser lifecycle could go wrong:
//  1. Enter is pressed before the first result: the final result that arrives
//     after stop() must still reach the transcript.
//  2. An interim result exists at Enter: the later final correction replaces it.
//  3. Reset after Enter: late events from the aborted recogniser are ignored.
//  4. Enter with an interim result: do not execute that command and then a
//     second corrected command when the recogniser delivers its final result.

class FakeRecognition {
  static instances: FakeRecognition[] = [];
  onstart: (() => void) | null = null;
  onresult: ((event: { results: unknown[] }) => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  continuous = false; interimResults = false; lang = ''; maxAlternatives = 1;
  constructor() { FakeRecognition.instances.push(this); }
  start() { this.onstart?.(); }
  stop() {}
  abort() {}
  emitResult(transcript: string, isFinal: boolean) {
    const phrase = Object.assign([{ transcript, confidence: 0.9 }], { isFinal });
    this.onresult?.({ results: [phrase] });
  }
}

describe('useVoiceRecording', () => {
  beforeEach(() => {
    FakeRecognition.instances = [];
    vi.stubGlobal('SpeechRecognition', FakeRecognition);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('keeps the final result that arrives after Enter, before any earlier result', async () => {
    const { result } = renderHook(() => useVoiceRecording());
    await act(async () => { await result.current.startRecording(); });
    const recognition = FakeRecognition.instances[0];

    await act(async () => { await result.current.stopRecording(); });
    act(() => {
      recognition.emitResult('start a timer for five minutes', true);
      recognition.onend?.();
    });

    expect(result.current.transcript).toBe('start a timer for five minutes');
    expect(result.current.isProcessing).toBe(true);
  });

  it('replaces an interim transcript with the late final one', async () => {
    const { result } = renderHook(() => useVoiceRecording());
    await act(async () => { await result.current.startRecording(); });
    const recognition = FakeRecognition.instances[0];

    act(() => recognition.emitResult('start a timer', false));
    await act(async () => { await result.current.stopRecording(); });
    act(() => {
      recognition.emitResult('start a timer for five minutes', true);
      recognition.onend?.();
    });

    expect(result.current.transcript).toBe('start a timer for five minutes');
  });

  it('ignores late events after a reset', async () => {
    const { result } = renderHook(() => useVoiceRecording());
    await act(async () => { await result.current.startRecording(); });
    const recognition = FakeRecognition.instances[0];

    await act(async () => { await result.current.stopRecording(); });
    act(() => result.current.resetState());
    act(() => {
      recognition.emitResult('old command', true);
      recognition.onend?.();
    });

    expect(result.current.transcript).toBe('');
  });

  it('executes only the final command when Enter precedes a corrected result', async () => {
    vi.useFakeTimers();
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    const executed: string[] = [];
    render(React.createElement(VoiceInterface, {
      isOpen: true,
      onClose: () => {},
      onTranscriptComplete: async (transcript: string): Promise<VoiceCommandResponse> => {
        executed.push(transcript);
        return {
          success: true,
          command: { action: 'create', target: 'timer', parameters: {}, confidence: 0.9 },
          feedback: { message: 'Timer created', type: 'success', shouldSpeak: false }
        };
      }
    }));
    await act(async () => { vi.advanceTimersByTime(300); });
    const recognition = FakeRecognition.instances.at(-1)!;
    act(() => recognition.emitResult('start a timer for five minutes', false));
    await act(async () => { fireEvent.keyDown(document, { key: 'Enter' }); });
    expect(executed).toEqual([]);
    await act(async () => {
      recognition.emitResult('start a timer for nine minutes', true);
      recognition.onend?.();
    });
    expect(executed).toEqual(['start a timer for nine minutes']);
  });

  // 5. Enter before any speech: the recogniser ends with no transcript, with or
  //    without a no-speech error. The modal must not wait out the 20s watchdog.
  it.each([
    ['ends silently', (r: FakeRecognition) => r.onend?.()],
    ['reports no-speech', (r: FakeRecognition) => { r.onerror?.({ error: 'no-speech' }); r.onend?.(); }]
  ])('leaves "Processing command..." at once when the recogniser %s after Enter', async (_label, finish) => {
    vi.useFakeTimers();
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    const submitted = vi.fn();
    const view = render(React.createElement(VoiceInterface, {
      isOpen: true,
      onClose: () => {},
      onTranscriptComplete: async (transcript: string): Promise<VoiceCommandResponse> => {
        submitted(transcript);
        throw new Error('nothing was said');
      }
    }));
    await act(async () => { vi.advanceTimersByTime(300); });
    const recognition = FakeRecognition.instances.at(-1)!;
    await act(async () => { fireEvent.keyDown(document, { key: 'Enter' }); });
    expect(view.getByText('Processing command...')).toBeTruthy();
    await act(async () => { finish(recognition); });
    await act(async () => { vi.advanceTimersByTime(1000); });

    expect(view.queryByText('Processing command...')).toBeNull();
    expect(view.getByText(/No speech detected/)).toBeTruthy();
    expect(submitted).not.toHaveBeenCalled();
  });
});
