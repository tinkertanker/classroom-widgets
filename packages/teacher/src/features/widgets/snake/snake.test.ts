import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement, StrictMode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import Snake, { generateRandomFood, isSnakeSelfCollision } from './Snake';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('isSnakeSelfCollision', () => {
  it('allows moving into the current tail when the tail will be vacated', () => {
    const snake = [
      { x: 2, y: 2 },
      { x: 2, y: 3 },
      { x: 1, y: 3 },
      { x: 1, y: 2 }
    ];

    expect(isSnakeSelfCollision(snake, { x: 1, y: 2 }, false)).toBe(false);
  });

  it('treats moving into the current tail as a collision when food is eaten', () => {
    const snake = [
      { x: 2, y: 2 },
      { x: 2, y: 3 },
      { x: 1, y: 3 },
      { x: 1, y: 2 }
    ];

    expect(isSnakeSelfCollision(snake, { x: 1, y: 2 }, true)).toBe(true);
  });
});

describe('generateRandomFood', () => {
  it('does not place food on occupied cells', () => {
    vi.spyOn(Math, 'random').mockReturnValue(315 / 400);

    expect(generateRandomFood([{ x: 15, y: 15 }])).toEqual({ x: 16, y: 15 });
  });

  it('wraps the scan past the end of the grid to find a free cell', () => {
    // Random start lands on the last cell (19,19), which is occupied;
    // the scan must wrap around to cell (0,0).
    vi.spyOn(Math, 'random').mockReturnValue(399 / 400);

    expect(generateRandomFood([{ x: 19, y: 19 }])).toEqual({ x: 0, y: 0 });
  });

  it('returns null when the snake occupies the full grid', () => {
    const occupiedSegments = Array.from({ length: 20 * 20 }, (_, index) => ({
      x: index % 20,
      y: Math.floor(index / 20)
    }));

    expect(generateRandomFood(occupiedSegments)).toBeNull();
  });

  it('is not fooled by duplicate segments inflating the occupied count', () => {
    // 400 segments, but they all sit on the same cell - the grid is
    // nearly empty and food must still be generated.
    const duplicates = Array.from({ length: 20 * 20 }, () => ({ x: 5, y: 5 }));
    vi.spyOn(Math, 'random').mockReturnValue(0);

    expect(generateRandomFood(duplicates)).toEqual({ x: 0, y: 0 });
  });
});

describe('Snake game', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('scores 10 per food under StrictMode', () => {
    vi.useFakeTimers();
    render(createElement(StrictMode, null, createElement(Snake)));

    // The snake starts at (10,10) heading right and the first food is at (15,15).
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    act(() => { vi.advanceTimersByTime(150 * 5); });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    act(() => { vi.advanceTimersByTime(150 * 5); });

    expect(screen.getByText(/^Score:/).textContent).toBe('Score: 10');
  });
});
