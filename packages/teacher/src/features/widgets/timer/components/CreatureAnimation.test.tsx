import { describe, expect, it } from 'vitest';
import { isCreatureOnColoredArc, msUntilArcCrossing } from './CreatureAnimation';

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
});
