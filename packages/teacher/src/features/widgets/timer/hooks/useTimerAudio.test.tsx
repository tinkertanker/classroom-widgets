import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAudioVolumeStore } from '../../../../store/audioVolumeStore';
import { useTimerAudio } from './useTimerAudio';

describe('useTimerAudio', () => {
  const audioElements: HTMLAudioElement[] = [];

  beforeEach(() => {
    audioElements.length = 0;
    vi.stubGlobal('Audio', vi.fn((src?: string) => {
      const audio = document.createElement('audio');
      if (src) audio.src = src;
      Object.defineProperty(audio, 'pause', { value: vi.fn() });
      Object.defineProperty(audio, 'play', { value: vi.fn(() => Promise.resolve()) });
      Object.defineProperty(audio, 'load', { value: vi.fn() });
      audioElements.push(audio);
      return audio;
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([0, 0.35])('applies master volume %s when a timer sound is enabled', (masterVolume) => {
    act(() => {
      useAudioVolumeStore.setState({ volume: masterVolume, lastAudibleVolume: 1 });
    });
    const { rerender } = renderHook(
      ({ enabled }) => useTimerAudio({ soundUrls: ['timer.mp3'], enabled }),
      { initialProps: { enabled: false } }
    );

    rerender({ enabled: true });

    expect(audioElements).toHaveLength(1);
    expect(audioElements[0].volume).toBe(masterVolume);
  });

  it('plays one of several sounds at random, never the same one twice running', () => {
    const urls = ['a.mp3', 'b.mp3', 'c.mp3'];
    const { result } = renderHook(() => useTimerAudio({ soundUrls: urls }));
    expect(audioElements).toHaveLength(3);

    const played: number[] = [];
    for (let i = 0; i < 60; i++) {
      audioElements.forEach((audio) => (audio.play as ReturnType<typeof vi.fn>).mockClear());
      act(() => result.current.playSound());
      const playing = audioElements.filter((audio) => (audio.play as ReturnType<typeof vi.fn>).mock.calls.length > 0);
      expect(playing).toHaveLength(1);
      played.push(audioElements.indexOf(playing[0]));
    }

    for (let i = 1; i < played.length; i++) {
      expect(played[i]).not.toBe(played[i - 1]);
    }
    expect(new Set(played).size).toBe(3);
  });

  // Preloading every tune cost ~1.5 MB on each board load. Only the tune that
  // plays next may download ahead, and it must be the one that then plays.
  it('preloads only the tune it will play next', () => {
    const { result } = renderHook(() => useTimerAudio({ soundUrls: ['a.mp3', 'b.mp3', 'c.mp3'] }));
    const preloaded = () => audioElements.filter((audio) => audio.preload === 'auto');

    let next = preloaded();
    expect(next).toHaveLength(1);
    for (let i = 0; i < 20; i++) {
      audioElements.forEach((audio) => (audio.play as ReturnType<typeof vi.fn>).mockClear());
      act(() => result.current.playSound());
      expect(next[0].play).toHaveBeenCalledTimes(1);
      next = preloaded().filter((audio) => audio !== next[0]);
      expect(next).toHaveLength(1);
      audioElements.forEach((audio) => { if (audio !== next[0]) audio.preload = 'none'; });
    }
  });

  // Only the next tune is buffered ahead. If its download failed (for example
  // the app went offline after the last timer ended), play() on it rejects and
  // the timer would end in silence until a reload.
  describe('when the next tune failed to load', () => {
    const fail = (audio: HTMLAudioElement) =>
      Object.defineProperty(audio, 'error', { configurable: true, value: { code: 4 } });
    const playCalls = () => audioElements.map((audio) => (audio.play as ReturnType<typeof vi.fn>).mock.calls.length);
    const next = () => audioElements.find((audio) => audio.preload === 'auto' && (audio.play as ReturnType<typeof vi.fn>).mock.calls.length === 0)!;

    it('replays the last tune and retries the failed one', () => {
      const { result } = renderHook(() => useTimerAudio({ soundUrls: ['a.mp3', 'b.mp3', 'c.mp3'] }));
      act(() => result.current.playSound());
      const first = audioElements[playCalls().indexOf(1)];
      const failed = next();
      fail(failed);

      act(() => result.current.playSound());

      expect(failed.play).not.toHaveBeenCalled();
      expect(first.play).toHaveBeenCalledTimes(2);
      expect(failed.load).toHaveBeenCalledTimes(1);

      // Once the retry succeeds, the retried tune plays next.
      Object.defineProperty(failed, 'error', { configurable: true, value: null });
      act(() => result.current.playSound());
      expect(failed.play).toHaveBeenCalledTimes(1);
    });

    it('retries and plays it when no tune has played yet', () => {
      const { result } = renderHook(() => useTimerAudio({ soundUrls: ['a.mp3', 'b.mp3'] }));
      const failed = audioElements.find((audio) => audio.preload === 'auto')!;
      fail(failed);

      act(() => result.current.playSound());

      expect(failed.load).toHaveBeenCalledTimes(1);
      expect(failed.play).toHaveBeenCalledTimes(1);
      expect((failed.load as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0])
        .toBeLessThan((failed.play as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0]);
    });
  });

  it('keeps the same Audio elements when the caller passes an equal list again', () => {
    const { rerender } = renderHook(
      ({ urls }) => useTimerAudio({ soundUrls: urls }),
      { initialProps: { urls: ['a.mp3', 'b.mp3'] } }
    );
    rerender({ urls: ['a.mp3', 'b.mp3'] });
    expect(audioElements).toHaveLength(2);
  });
});
