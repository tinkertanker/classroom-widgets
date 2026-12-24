import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import Clock from './Clock';
import { useWorkspaceStore } from '../../../store/workspaceStore';

afterEach(() => {
  useWorkspaceStore.setState({ classEndTime: null });
});

it('clears the class end time from a button beside the clock, not inside it', () => {
  useWorkspaceStore.setState({ classEndTime: Date.now() + 30 * 60_000 });
  const { container } = render(<Clock />);

  expect(container.querySelector('button button')).toBeNull();

  fireEvent.click(screen.getByTitle('Clear end time'));

  expect(useWorkspaceStore.getState().classEndTime).toBeNull();
  expect(screen.queryByTitle('Clear end time')).not.toBeInTheDocument();
  expect(screen.getByTitle('Click to set class end time')).toBeInTheDocument();
});
