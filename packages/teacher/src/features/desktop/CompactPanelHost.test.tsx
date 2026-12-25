import React from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WidgetType } from '@shared/types';
import { useWorkspaceStore } from '../../store/workspaceStore';
import CompactPanelHost from './CompactPanelHost';

describe('CompactPanelHost', () => {
  const postMessage = vi.fn();

  beforeEach(() => {
    postMessage.mockReset();
    window.webkit = { messageHandlers: { classroomDashboard: { postMessage } } };
    useWorkspaceStore.setState({
      currentWorkspaceId: 'workspace-1',
      widgets: [
        {
          id: 'timer-1',
          type: WidgetType.TIMER,
          position: { x: 0, y: 0 },
          size: { width: 350, height: 415 },
          zIndex: 0
        }
      ],
      widgetStates: new Map([['timer-1', { timer: { time: 10 } }]]),
      theme: 'light'
    });
  });

  afterEach(() => {
    delete window.classroomPanelHost;
    delete window.webkit;
    vi.restoreAllMocks();
  });

  it('publishes eligible widgets as native panel snapshots', async () => {
    render(<CompactPanelHost />);

    await waitFor(() => {
      expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({
        type: 'widget-panels-changed',
        schemaVersion: 1,
        hostInstanceId: expect.any(String),
        inventoryRevision: 1,
        widgets: [expect.objectContaining({
          widgetId: 'timer-1',
          title: 'Timer',
          workspaceId: 'workspace-1',
          preferredSize: { width: 350, height: 415 },
          minimumSize: { width: 250, height: 306 },
          maximumSize: null,
          isResizable: true,
          maintainsAspectRatio: true
        })],
      }));
    });
  });

  it('opens a panel at its declared width, even past the 420 cap on board sizes', async () => {
    useWorkspaceStore.setState({
      widgets: [{ id: 'board-1', type: WidgetType.WHITEBOARD, position: { x: 0, y: 0 }, size: { width: 640, height: 440 }, zIndex: 0 }],
      widgetStates: new Map()
    });
    render(<CompactPanelHost />);

    await waitFor(() => expect(postMessage).toHaveBeenCalledTimes(1));
    expect(postMessage.mock.calls[0][0].widgets[0].preferredSize).toEqual({ width: 800, height: 480 });
  });

  it('publishes the effective dashboard theme and updates on appearance changes', async () => {
    const { rerender } = render(<CompactPanelHost dashboardTheme="dark" />);
    await waitFor(() => expect(postMessage).toHaveBeenCalledTimes(1));
    expect(postMessage.mock.calls[0][0].widgets[0].theme).toBe('dark');
    const stateRevision = postMessage.mock.calls[0][0].widgets[0].stateRevision;

    rerender(<CompactPanelHost dashboardTheme="light" />);
    await waitFor(() => expect(postMessage).toHaveBeenCalledTimes(2));
    expect(postMessage.mock.calls[1][0].widgets[0].theme).toBe('light');
    expect(postMessage.mock.calls[1][0].widgets[0].stateRevision).toBe(stateRevision);
  });

  it('publishes an empty inventory with a newer revision from the same host', async () => {
    render(<CompactPanelHost />);

    await waitFor(() => expect(postMessage).toHaveBeenCalledTimes(1));
    const firstInventory = postMessage.mock.calls[0][0];

    act(() => {
      useWorkspaceStore.setState({ widgets: [] });
    });

    await waitFor(() => {
      const latestInventory = postMessage.mock.calls[postMessage.mock.calls.length - 1][0];
      expect(latestInventory).toEqual(expect.objectContaining({
        hostInstanceId: firstInventory.hostInstanceId,
        inventoryRevision: firstInventory.inventoryRevision + 1,
        widgets: []
      }));
    });
  });

  it('does not republish inventory when only a non-compact widget changes', async () => {
    render(<CompactPanelHost />);
    await waitFor(() => expect(postMessage).toHaveBeenCalledTimes(1));

    act(() => {
      useWorkspaceStore.setState({
        widgets: [
          ...useWorkspaceStore.getState().widgets,
          { id: 'poll-1', type: WidgetType.POLL, position: { x: 0, y: 0 }, size: { width: 400, height: 400 }, zIndex: 1 }
        ],
        widgetStates: new Map([
          ['timer-1', { timer: { time: 10 } }],
          ['poll-1', { votes: [1] }]
        ])
      });
    });

    await act(async () => {
      await Promise.resolve();
    });
    expect(postMessage).toHaveBeenCalledTimes(1);
  });

  it('rejects a panel state change based on a stale snapshot revision', async () => {
    render(<CompactPanelHost />);
    await waitFor(() => expect(postMessage).toHaveBeenCalledTimes(1));

    act(() => {
      expect(window.classroomPanelHost?.applyStateChange({
        schemaVersion: 1,
        widgetId: 'timer-1',
        baseRevision: 0,
        state: { timer: { time: 25 } }
      })).toBe(false);
    });

    expect(useWorkspaceStore.getState().widgetStates.get('timer-1')).toEqual({ timer: { time: 10 } });
  });

  it('accepts a final queued state flush while the panel is closing', async () => {
    render(<CompactPanelHost />);
    await waitFor(() => expect(postMessage).toHaveBeenCalledTimes(1));

    act(() => {
      expect(window.classroomPanelHost?.applyStateChange({
        schemaVersion: 1,
        widgetId: 'timer-1',
        baseRevision: 0,
        state: { timer: { time: 25 } },
        flush: true
      })).toBe(true);
    });

    expect(useWorkspaceStore.getState().widgetStates.get('timer-1')).toEqual({ timer: { time: 25 } });
  });

  it('only accepts a state change for a concurrently removed widget when it is a final flush', () => {
    render(<CompactPanelHost />);
    const change = {
      schemaVersion: 1 as const,
      widgetId: 'removed-widget',
      baseRevision: 1,
      state: { timer: { time: 0 } }
    };

    expect(window.classroomPanelHost?.applyStateChange(change)).toBe(false);
    expect(window.classroomPanelHost?.applyStateChange({ ...change, flush: true })).toBe(true);
    expect(useWorkspaceStore.getState().widgetStates.has('removed-widget')).toBe(false);
  });

  it('reserves state revisions synchronously when applying panel changes', async () => {
    render(<CompactPanelHost />);
    await waitFor(() => expect(postMessage).toHaveBeenCalledTimes(1));
    const firstChange = {
      schemaVersion: 1 as const,
      widgetId: 'timer-1',
      baseRevision: 1,
      state: { timer: { time: 20 } }
    };

    // One act() batch defers React re-renders until every call has returned,
    // so each revision check must be reserved synchronously to pass.
    act(() => {
      expect(window.classroomPanelHost?.applyStateChange(firstChange)).toBe(true);
      expect(window.classroomPanelHost?.applyStateChange({
        ...firstChange,
        state: { timer: { time: 21 } }
      })).toBe(false);
      expect(window.classroomPanelHost?.applyStateChange({
        ...firstChange,
        baseRevision: 0,
        state: { timer: { time: 25 } },
        flush: true
      })).toBe(true);
      expect(window.classroomPanelHost?.applyStateChange(firstChange)).toBe(false);
    });
    expect(useWorkspaceStore.getState().widgetStates.get('timer-1')).toEqual({ timer: { time: 25 } });
  });

  it('adds a new widget when toggling a type with no existing widget', () => {
    useWorkspaceStore.setState({ widgets: [], widgetStates: new Map() });
    render(<CompactPanelHost />);

    act(() => {
      expect(window.classroomPanelHost?.toggleWidget(WidgetType.TIMER)).toBe(true);
    });
    const added = useWorkspaceStore.getState().widgets.find((widget) => widget.type === WidgetType.TIMER);
    expect(added).toBeDefined();
    expect(added?.hidden).not.toBe(true);
  });

  it('dismisses the visible widget before a hidden one of the same type', () => {
    useWorkspaceStore.setState({
      widgets: [
        {
          id: 'timer-1',
          type: WidgetType.TIMER,
          position: { x: 0, y: 0 },
          size: { width: 350, height: 415 },
          zIndex: 0
        },
        {
          id: 'timer-2',
          type: WidgetType.TIMER,
          position: { x: 20, y: 20 },
          size: { width: 350, height: 415 },
          zIndex: 1,
          hidden: true
        }
      ]
    });
    render(<CompactPanelHost />);

    act(() => {
      expect(window.classroomPanelHost?.dismissWidget(WidgetType.TIMER)).toBe(true);
    });
    expect(useWorkspaceStore.getState().widgets.map((widget) => widget.id)).toEqual(['timer-2']);
  });

  it('dismisses the newest-created widget after an older widget is brought to front', () => {
    useWorkspaceStore.setState({
      widgets: [
        ...useWorkspaceStore.getState().widgets,
        {
          id: 'timer-2',
          type: WidgetType.TIMER,
          position: { x: 20, y: 20 },
          size: { width: 350, height: 415 },
          zIndex: 1
        }
      ]
    });
    render(<CompactPanelHost />);

    act(() => useWorkspaceStore.getState().bringToFront('timer-1'));
    act(() => expect(window.classroomPanelHost?.dismissWidget(WidgetType.TIMER)).toBe(true));

    expect(useWorkspaceStore.getState().widgets.map((widget) => widget.id)).toContain('timer-1');
    expect(useWorkspaceStore.getState().widgets.map((widget) => widget.id)).not.toContain('timer-2');
  });

  it('hides the newest-created widget after an older widget is brought to front', () => {
    useWorkspaceStore.setState({
      widgets: [
        ...useWorkspaceStore.getState().widgets,
        {
          id: 'timer-2',
          type: WidgetType.TIMER,
          position: { x: 20, y: 20 },
          size: { width: 350, height: 415 },
          zIndex: 1
        }
      ]
    });
    render(<CompactPanelHost />);

    act(() => useWorkspaceStore.getState().bringToFront('timer-1'));
    act(() => expect(window.classroomPanelHost?.toggleWidget(WidgetType.TIMER)).toBe(true));

    const widgets = useWorkspaceStore.getState().widgets;
    expect(widgets).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'timer-1' }),
      expect.objectContaining({ id: 'timer-2', hidden: true })
    ]));
    expect(widgets.find((widget) => widget.id === 'timer-1')?.hidden).not.toBe(true);
  });

  it('dismisses the newest-created widget in a restored workspace where an older widget is frontmost', () => {
    const widget = (id: string, zIndex: number) => ({
      id,
      type: WidgetType.TIMER,
      position: { x: 20, y: 20 },
      size: { width: 350, height: 415 },
      zIndex
    });
    useWorkspaceStore.setState({
      widgets: [widget('1700000002000-newer', 0), widget('1700000001000-older', 1)]
    });
    render(<CompactPanelHost />);

    act(() => expect(window.classroomPanelHost?.dismissWidget(WidgetType.TIMER)).toBe(true));

    expect(useWorkspaceStore.getState().widgets.map((w) => w.id)).toEqual(['1700000001000-older']);
  });

  it('rejects dismiss and toggle for widget types without compact panel support', () => {
    useWorkspaceStore.setState({
      widgets: [{
        id: 'poll-1',
        type: WidgetType.POLL,
        position: { x: 20, y: 20 },
        size: { width: 350, height: 415 },
        zIndex: 0
      }]
    });
    render(<CompactPanelHost />);

    act(() => {
      expect(window.classroomPanelHost?.dismissWidget(WidgetType.POLL)).toBe(false);
      expect(window.classroomPanelHost?.toggleWidget(WidgetType.POLL)).toBe(false);
    });

    expect(useWorkspaceStore.getState().widgets.map((w) => w.id)).toEqual(['poll-1']);
  });
});
