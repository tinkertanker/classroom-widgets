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
    vi.restoreAllMocks();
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

  // Only the next tune is buffered ahead. If its download failed or stalled
  // (for example the app went offline after the last timer ended), playing it
  // would end the timer in silence, or ring late once the network returns.
  describe('when the next tune is not playable', () => {
    type Mock = ReturnType<typeof vi.fn>;
    type State = { readyState: number; networkState: number; error: { code: number } | null; ended?: boolean; seeking?: boolean; ranges?: [number, number][] };
    const set = (audio: HTMLAudioElement, { ranges = [], ended = false, seeking = false, ...state }: State) => {
      const buffered = { length: ranges.length, start: (i: number) => ranges[i][0], end: (i: number) => ranges[i][1] };
      for (const [key, value] of Object.entries({ ...state, ended, seeking, buffered, duration: 15 })) {
        Object.defineProperty(audio, key, { configurable: true, value });
      }
    };
    const buffered = (audio: HTMLAudioElement) => set(audio, { readyState: 4, networkState: 1, error: null, ranges: [[0, 15]] });
    // Played to its end. Firefox then reports HAVE_CURRENT_DATA, as the spec
    // says for ended playback, although the whole file is still buffered.
    const finished = (audio: HTMLAudioElement) =>
      set(audio, { readyState: 2, networkState: 1, error: null, ended: true, ranges: [[0, 15]] });
    const stalled = (audio: HTMLAudioElement) => set(audio, { readyState: 0, networkState: 2, error: null });
    const failed = (audio: HTMLAudioElement) => set(audio, { readyState: 0, networkState: 3, error: { code: 4 } });
    // Never preloaded (iOS Safari and Android Chrome may ignore preload).
    const idle = (audio: HTMLAudioElement) => set(audio, { readyState: 0, networkState: 1, error: null });
    const plays = (audio: HTMLAudioElement) => (audio.play as Mock).mock.calls.length;
    const next = () => audioElements.find((audio) => audio.preload === 'auto' && plays(audio) === 0)!;
    const end = async (result: { current: { playSound: () => void } }) => {
      await act(async () => result.current.playSound());
    };

    it('replays the last tune and retries the failed one', async () => {
      const { result } = renderHook(() => useTimerAudio({ soundUrls: ['a.mp3', 'b.mp3', 'c.mp3'] }));
      await end(result);
      const first = audioElements.find((audio) => plays(audio) === 1)!;
      buffered(first);
      const broken = next();
      failed(broken);

      await end(result);

      expect(broken.play).not.toHaveBeenCalled();
      expect(broken.load).toHaveBeenCalledTimes(1);
      expect(first.play).toHaveBeenCalledTimes(2);

      // Once the retry succeeds, the retried tune plays next.
      buffered(broken);
      await end(result);
      expect(broken.play).toHaveBeenCalledTimes(1);
    });

    it('replays the last tune while the next one is still downloading, without restarting it', async () => {
      const { result } = renderHook(() => useTimerAudio({ soundUrls: ['a.mp3', 'b.mp3', 'c.mp3'] }));
      await end(result);
      const first = audioElements.find((audio) => plays(audio) === 1)!;
      buffered(first);
      const slow = next();
      stalled(slow);

      await end(result);
      await end(result);

      expect(slow.play).not.toHaveBeenCalled();
      expect(slow.load).not.toHaveBeenCalled();
      expect(first.play).toHaveBeenCalledTimes(3);

      buffered(slow);
      await end(result);
      expect(slow.play).toHaveBeenCalledTimes(1);
    });

    it('replays a tune that played to its end while the next one is still downloading', async () => {
      const { result } = renderHook(() => useTimerAudio({ soundUrls: ['a.mp3', 'b.mp3', 'c.mp3'] }));
      await end(result);
      const first = audioElements.find((audio) => plays(audio) === 1)!;
      finished(first);
      const slow = next();
      stalled(slow);

      await end(result);

      expect(first.play).toHaveBeenCalledTimes(2);
      expect(slow.play).not.toHaveBeenCalled();
      expect(slow.load).not.toHaveBeenCalled();
    });

    it('does not fall back to a tune stuck seeking back to its start', async () => {
      // Pick b, then a, then c.
      vi.spyOn(Math, 'random').mockReturnValueOnce(0.4).mockReturnValueOnce(0).mockReturnValue(0.7);
      const { result } = renderHook(() => useTimerAudio({ soundUrls: ['a.mp3', 'b.mp3', 'c.mp3'] }));
      const [heard, stuck, slow] = audioElements;
      await end(result);
      await end(result);
      buffered(heard);
      // b's download hung partway. Its rewind to 0 never completes (Firefox),
      // although its first seconds are still buffered.
      set(stuck, { readyState: 1, networkState: 2, error: null, seeking: true, ranges: [[0, 6]] });
      stalled(slow);

      await end(result);

      expect(heard.play).toHaveBeenCalledTimes(2);
      expect(stuck.play).toHaveBeenCalledTimes(1);
      expect(slow.play).not.toHaveBeenCalled();
    });

    it('plays a tune that was never preloaded rather than replaying one forever', async () => {
      const { result } = renderHook(() => useTimerAudio({ soundUrls: ['a.mp3', 'b.mp3', 'c.mp3'] }));
      await end(result);
      buffered(audioElements.find((audio) => plays(audio) === 1)!);
      const unloaded = next();
      idle(unloaded);

      await end(result);

      expect(unloaded.play).toHaveBeenCalledTimes(1);
    });

    it('falls back to a tune that played, not one whose play was rejected', async () => {
      // Pick a, then b, then c.
      vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.4).mockReturnValue(0.7);
      const { result } = renderHook(() => useTimerAudio({ soundUrls: ['a.mp3', 'b.mp3', 'c.mp3'] }));
      const [good, rejected, broken] = audioElements;
      await end(result);
      buffered(good);
      // b is attempted, but its download breaks mid-play...
      idle(rejected);
      (rejected.play as Mock).mockImplementation(() => Promise.reject(new Error('NotSupportedError')));
      await end(result);
      failed(rejected);
      // ...and c, the tune after it, fails to preload.
      expect(broken.preload).toBe('auto');
      failed(broken);

      await end(result);
      await end(result);

      expect(good.play).toHaveBeenCalledTimes(3);
      expect(rejected.play).toHaveBeenCalledTimes(1);
      expect(broken.play).not.toHaveBeenCalled();
    });

    it('counts a tune as played only once its play() resolves', async () => {
      // Pick a, then b, then c.
      vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.4).mockReturnValue(0.7);
      const { result } = renderHook(() => useTimerAudio({ soundUrls: ['a.mp3', 'b.mp3', 'c.mp3'] }));
      const [heard, refused, broken] = audioElements;
      await end(result);
      buffered(heard);
      // b is fully buffered, but the browser refuses to play it (autoplay).
      buffered(refused);
      (refused.play as Mock).mockImplementationOnce(() => Promise.reject(new DOMException('', 'NotAllowedError')));
      await end(result);
      failed(broken);

      await end(result);

      // Both a and b are buffered and error-free. a was the last tune heard,
      // so b plays rather than a repeat.
      expect(refused.play).toHaveBeenCalledTimes(2);
      expect(heard.play).toHaveBeenCalledTimes(1);
    });

    it('starts retrying a tune that already failed as soon as it is picked next', async () => {
      // Pick a, then b.
      vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.4).mockReturnValue(0.7);
      const { result } = renderHook(() => useTimerAudio({ soundUrls: ['a.mp3', 'b.mp3', 'c.mp3'] }));
      const [, broken] = audioElements;
      failed(broken);

      await end(result);

      expect(broken.preload).toBe('auto');
      expect(broken.load).toHaveBeenCalledTimes(1);
    });

    it('retries and plays the failed tune when nothing else is buffered', async () => {
      const { result } = renderHook(() => useTimerAudio({ soundUrls: ['a.mp3', 'b.mp3'] }));
      const broken = audioElements.find((audio) => audio.preload === 'auto')!;
      failed(broken);

      await end(result);

      expect(broken.load).toHaveBeenCalledTimes(1);
      expect(broken.play).toHaveBeenCalledTimes(1);
      expect((broken.load as Mock).mock.invocationCallOrder[0])
        .toBeLessThan((broken.play as Mock).mock.invocationCallOrder[0]);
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
