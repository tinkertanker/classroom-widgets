import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useAnimationFrame } from './useAnimationFrame';

// Drives the hook through frames whose timestamps are `intervals` apart, and
// returns how many of those frames ran the callback.
function countCallbacks(intervals: number[]) {
  let pending: FrameRequestCallback | null = null;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { pending = cb; return 1; });
  vi.stubGlobal('cancelAnimationFrame', () => { pending = null; });
  const callback = vi.fn();
  renderHook(() => useAnimationFrame(callback));

  let now = 1000;
  pending!(now);
  for (const interval of intervals) {
    now += interval;
    pending!(now);
  }
  return callback.mock.calls.length;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it('runs on every frame of a 60 Hz display whose frames arrive just under 16.67 ms apart', () => {
  const frames = Array.from({ length: 60 }, (_, i) => (i % 2 ? 16.7 : 16.6));
  expect(countCallbacks(frames)).toBe(60);
});

it('still caps a 120 Hz display at 60 callbacks a second', () => {
  const frames = Array.from({ length: 120 }, () => 1000 / 120);
  expect(countCallbacks(frames)).toBe(60);
});
