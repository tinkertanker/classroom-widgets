import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import TopControls from './TopControls';

vi.mock('@shared/hooks/useWorkspace', () => ({
  useWorkspace: () => ({ scale: 1, setScale: vi.fn() }),
  useServerConnection: () => ({ connected: false }),
  useBottomBar: () => ({ showClock: false })
}));
vi.mock('../../../store/workspaceStore', () => ({
  useWorkspaceStore: (selector: (state: { layoutFormat: string }) => unknown) => selector({ layoutFormat: 'canvas' })
}));
vi.mock('../../../contexts/SessionContext', () => ({
  useSession: () => ({ sessionCode: null, connectionPhase: 'disconnected' })
}));
vi.mock('@shared/hooks/useHudProximity', () => ({
  useHudProximityContext: () => ({ isNear: {}, registerHudElement: vi.fn() })
}));
vi.mock('../../workspace', () => ({ WorkspaceSwitcher: () => null }));
vi.mock('./VolumeControl', () => ({ default: () => null }));

afterEach(() => {
  delete (document.documentElement as { requestFullscreen?: unknown }).requestFullscreen;
});

it('keeps offering fullscreen when the browser refuses it', async () => {
  const requestFullscreen = vi.fn().mockRejectedValue(new TypeError('Permissions check failed'));
  Object.defineProperty(document.documentElement, 'requestFullscreen', {
    configurable: true,
    value: requestFullscreen
  });
  render(<TopControls />);

  await act(async () => {
    fireEvent.click(screen.getByTitle('Enter fullscreen'));
  });

  expect(requestFullscreen).toHaveBeenCalled();
  expect(screen.getByTitle('Enter fullscreen')).toBeInTheDocument();
});
