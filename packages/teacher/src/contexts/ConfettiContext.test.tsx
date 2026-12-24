import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ConfettiProvider, useConfetti } from './ConfettiContext';

vi.mock('react-confetti-explosion', () => ({ default: () => <span data-testid="explosion" /> }));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('keeps two explosions started in the same millisecond apart', async () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  let trigger: () => void = () => {};
  const Trigger = () => {
    const { triggerConfetti } = useConfetti();
    trigger = () => triggerConfetti();
    return null;
  };
  render(<ConfettiProvider><Trigger /></ConfettiProvider>);

  vi.useFakeTimers({ now: 1_000 });
  act(() => { trigger(); trigger(); });
  vi.useRealTimers();

  expect(await screen.findAllByTestId('explosion')).toHaveLength(2);
  expect(consoleError.mock.calls.flat().join(' ')).not.toMatch(/same key/);
});
