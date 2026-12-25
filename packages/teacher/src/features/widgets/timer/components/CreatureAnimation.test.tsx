import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CreatureAnimation, isCreatureOnColoredArc, msUntilArcCrossing } from './CreatureAnimation';

// The runner turns at 120°/s × speedFactor, toward smaller angles.
const angleAfter = (angle: number, ms: number, speedFactor = 1) => angle - (ms / 1000) * 120 * speedFactor;

describe('CreatureAnimation', () => {
  it('maps the runner position to the coloured timer arc', () => {
    expect(isCreatureOnColoredArc(0, 0)).toBe(false);
    expect(isCreatureOnColoredArc(0, 0.5)).toBe(true);
    expect(isCreatureOnColoredArc(-1, 0.5)).toBe(false);
    expect(isCreatureOnColoredArc(-1, 1)).toBe(true);
  });

  // The art only changes when a timeout fires, so each wake-up must land just
  // past the next arc end: too early leaves the wrong art showing, and a zero
  // delay at a boundary would spin.
  it.each([
    ['on the arc, leaving past the top', -30, 0.5, 1],
    ['off the arc, reaching its far end', -100, 0.5, 1],
    ['exactly at the top', 0, 0.5, 1],
    ['exactly at the far end', -180, 0.5, 1],
    ['many laps in', -360 * 40 - 200, 0.25, 1],
    ['a slow creature', -10, 0.75, 0.85],
    ['a fast creature', -300, 0.1, 1.15]
  ])('wakes just after the art should change: %s', (_case, angle, progress, speedFactor) => {
    const ms = msUntilArcCrossing(angle, progress, speedFactor);
    expect(ms).not.toBeNull();
    const before = isCreatureOnColoredArc(angle, progress);
    expect(ms!).toBeGreaterThan(0);
    expect(isCreatureOnColoredArc(angleAfter(angle, ms!, speedFactor), progress)).not.toBe(before);
    expect(isCreatureOnColoredArc(angleAfter(angle, ms! - 20, speedFactor), progress)).toBe(before);
  });

  it('does not schedule wake-ups when the art can never change', () => {
    expect(msUntilArcCrossing(-45, 1, 1)).toBeNull();
    expect(msUntilArcCrossing(-45, 0.99995, 1)).toBeNull();
    expect(msUntilArcCrossing(-45, 0, 1)).toBeNull();
  });

  describe('art wake-ups', () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
      delete (SVGElement.prototype as Partial<SVGElement>).animate;
    });

    const countTimeoutsOver = (ms: number) => {
      const spy = vi.spyOn(globalThis, 'setTimeout');
      act(() => { vi.advanceTimersByTime(ms); });
      return spy.mock.calls.length;
    };

    // Without Element.animate (jsdom, very old browsers) the runner never
    // moves, so a timeout planned from angle 0 would refire every few ms.
    it('does not keep waking when the runner cannot animate', () => {
      vi.useFakeTimers();
      expect(typeof SVGElement.prototype.animate).not.toBe('function');
      render(<CreatureAnimation progress={0.5} creature="hamster" />);
      expect(countTimeoutsOver(1000)).toBe(0);
    });

    // Right after mount the animation is pending with its time held at 0;
    // it must wait for it to start rather than poll every few ms.
    it('waits for a pending animation to start instead of polling', async () => {
      vi.useFakeTimers();
      let start!: () => void;
      const ready = new Promise<void>((resolve) => { start = resolve; });
      const animation = { currentTime: 0, pending: true, ready, cancel: vi.fn(), updatePlaybackRate: vi.fn() };
      (SVGElement.prototype as unknown as { animate: () => unknown }).animate = () => animation;

      render(<CreatureAnimation progress={0.5} creature="hamster" />);
      expect(countTimeoutsOver(1000)).toBe(0);

      animation.pending = false;
      animation.currentTime = 100; // 12° past the top: off the arc, 1.5 s from its far end
      await act(async () => { start(); await ready; });
      expect(vi.getTimerCount()).toBe(1);
      const spy = vi.spyOn(globalThis, 'setTimeout');
      act(() => { vi.advanceTimersByTime(1000); });
      expect(spy.mock.calls.length).toBe(0);
    });

    it('still runs where Animation.updatePlaybackRate is missing', () => {
      const animation = { currentTime: 0, pending: false, ready: Promise.resolve(), cancel: vi.fn(), playbackRate: 1 };
      (SVGElement.prototype as unknown as { animate: () => unknown }).animate = () => animation;
      render(<CreatureAnimation progress={0.5} creature="fox" />);
      expect(animation.playbackRate).toBe(1.15);
    });
  });
});

