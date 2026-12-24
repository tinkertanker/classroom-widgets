import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import SoundEffects from './SoundEffects';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('animates the pressed button in its own widget when two are on the board', () => {
  vi.stubGlobal('Audio', class {
    play = () => Promise.resolve();
    pause() {}
  });
  render(
    <>
      <SoundEffects />
      <SoundEffects />
    </>
  );
  const [first, second] = screen.getAllByTitle('Victory (Press 1)');

  fireEvent.click(second);

  expect(second).toHaveClass('scale-95');
  expect(first).not.toHaveClass('scale-95');
});
