import React, { useRef } from 'react';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const workspaceMock = vi.hoisted(() => ({
  setScale: vi.fn(),
  value: 1
}));

vi.mock('@shared/hooks/useWorkspace', () => ({
  useWorkspace: () => ({
    scale: workspaceMock.value,
    setScale: workspaceMock.setScale
  })
}));

import { endZoomGesture, useZoomWithScroll } from './useZoomWithScroll';
import { useWorkspaceStore } from '../../../store/workspaceStore';
import { useWorkspaceUiStore } from '../../../store/workspaceUiStore';

interface ZoomInstallerProps {
  containerRef: React.RefObject<HTMLDivElement>;
}

const ZoomInstaller: React.FC<ZoomInstallerProps> = ({ containerRef }) => {
  useZoomWithScroll(containerRef);
  return null;
};

const ZoomHarness: React.FC<{ isEnabled: boolean }> = ({ isEnabled }) => {
  const containerRef = useRef<HTMLDivElement>(null);

  return (
    <div data-testid="board" ref={containerRef}>
      {isEnabled && <ZoomInstaller containerRef={containerRef} />}
    </div>
  );
};

describe('useZoomWithScroll', () => {
  beforeEach(() => {
    workspaceMock.value = 1;
    workspaceMock.setScale.mockReset();
    // The hook reads the committed scale back from the store at gesture start
    workspaceMock.setScale.mockImplementation((scale: number) => useWorkspaceStore.setState({ scale }));
    useWorkspaceStore.setState({ scale: 1, currentWorkspaceId: 'workspace-a' });
    useWorkspaceUiStore.setState({ frozenWidgetScale: null });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('supports Safari gestures and ctrl-wheel pinch while preserving ordinary wheel events', () => {
    vi.useFakeTimers();
    const { rerender } = render(<ZoomHarness isEnabled={false} />);
    const board = screen.getByTestId('board');
    const addEventListener = vi.spyOn(board, 'addEventListener');
    const removeEventListener = vi.spyOn(board, 'removeEventListener');
    const animationFrames = new Map<number, FrameRequestCallback>();
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      animationFrames.set(1, callback);
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    let scrollLeft = 20;
    let scrollTop = 30;
    Object.defineProperties(board, {
      scrollLeft: { configurable: true, get: () => scrollLeft, set: (value: number) => { scrollLeft = value; } },
      scrollTop: { configurable: true, get: () => scrollTop, set: (value: number) => { scrollTop = value; } }
    });

    rerender(<ZoomHarness isEnabled />);

    expect(addEventListener).toHaveBeenCalledWith('wheel', expect.anything(), { passive: false });
    expect(addEventListener).toHaveBeenCalledWith('touchstart', expect.anything(), { passive: false });
    expect(addEventListener).toHaveBeenCalledWith('gesturestart', expect.anything(), { passive: false });
    expect(addEventListener).toHaveBeenCalledWith('gesturechange', expect.anything(), { passive: false });
    expect(addEventListener).toHaveBeenCalledWith('gestureend', expect.anything(), { passive: false });

    const wheelEvent = new WheelEvent('wheel', { cancelable: true, deltaY: 24 });
    board.dispatchEvent(wheelEvent);
    expect(wheelEvent.defaultPrevented).toBe(false);

    const pinchEvent = new WheelEvent('wheel', {
      cancelable: true,
      ctrlKey: true,
      deltaY: -10,
      clientX: 40,
      clientY: 60
    });
    board.dispatchEvent(pinchEvent);
    expect(pinchEvent.defaultPrevented).toBe(true);
    const secondPinchEvent = new WheelEvent('wheel', {
      cancelable: true,
      ctrlKey: true,
      deltaY: -10,
      clientX: 40,
      clientY: 60
    });
    board.dispatchEvent(secondPinchEvent);
    // Scale commits are coalesced into the animation frame: two wheel events
    // produce a single setScale call with the final value
    expect(workspaceMock.setScale).not.toHaveBeenCalled();
    const wheelAnimationFrame = animationFrames.get(1);
    if (!wheelAnimationFrame) {
      throw new Error('Expected ctrl-wheel magnification to schedule a scroll update');
    }
    wheelAnimationFrame(0);
    expect(workspaceMock.setScale).toHaveBeenCalledTimes(1);
    expect(workspaceMock.setScale).toHaveBeenLastCalledWith(expect.closeTo(Math.exp(0.2)));
    expect(board.scrollLeft).toBeCloseTo(60 * Math.exp(0.2) - 40);
    expect(board.scrollTop).toBeCloseTo(90 * Math.exp(0.2) - 60);
    vi.advanceTimersByTime(100);

    const getGestureHandler = (eventName: string): EventListener => {
      const listener = addEventListener.mock.calls.find(([type]) => type === eventName)?.[1];
      expect(listener).toBeDefined();
      return listener as EventListener;
    };
    const createGestureEvent = (type: string, scale: number) => {
      const event = new Event(type, { cancelable: true });
      Object.defineProperties(event, {
        scale: { value: scale },
        clientX: { value: 40 },
        clientY: { value: 60 }
      });
      return event;
    };

    const gestureStart = createGestureEvent('gesturestart', 1);
    getGestureHandler('gesturestart')(gestureStart);
    expect(gestureStart.defaultPrevented).toBe(true);

    const gestureChange = createGestureEvent('gesturechange', 1.5);
    getGestureHandler('gesturechange')(gestureChange);
    expect(gestureChange.defaultPrevented).toBe(true);

    const scheduledAnimationFrame = animationFrames.get(1);
    if (!scheduledAnimationFrame) {
      throw new Error('Expected magnification to schedule a scroll update');
    }
    scheduledAnimationFrame(0);
    expect(workspaceMock.setScale).toHaveBeenLastCalledWith(expect.closeTo(Math.exp(0.2) * 1.5));
    expect(board.scrollLeft).toBeCloseTo(60 * Math.exp(0.2) * 1.5 - 40);
    expect(board.scrollTop).toBeCloseTo(90 * Math.exp(0.2) * 1.5 - 60);

    const gestureEnd = new Event('gestureend', { cancelable: true });
    getGestureHandler('gestureend')(gestureEnd);
    expect(gestureEnd.defaultPrevented).toBe(true);

    rerender(<ZoomHarness isEnabled={false} />);
    expect(removeEventListener).toHaveBeenCalledWith('gesturestart', expect.anything());
    expect(removeEventListener).toHaveBeenCalledWith('gesturechange', expect.anything());
    expect(removeEventListener).toHaveBeenCalledWith('gestureend', expect.anything());
    expect(removeEventListener).toHaveBeenCalledWith('wheel', expect.anything());
  });

  // A ctrl-wheel event that arrives during a touch gesture must continue that
  // gesture (same zoom origin), not start a second one.
  it('treats an overlapping wheel gesture as a continuation of an in-flight touch gesture', () => {
    vi.useFakeTimers();
    const { rerender } = render(<ZoomHarness isEnabled={false} />);
    const board = screen.getByTestId('board');
    const animationFrames = new Map<number, FrameRequestCallback>();
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      animationFrames.set(1, callback);
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    let scrollLeft = 0;
    let scrollTop = 0;
    Object.defineProperties(board, {
      scrollLeft: { configurable: true, get: () => scrollLeft, set: (value: number) => { scrollLeft = value; } },
      scrollTop: { configurable: true, get: () => scrollTop, set: (value: number) => { scrollTop = value; } }
    });

    rerender(<ZoomHarness isEnabled />);

    const createTouchEvent = (type: string, touches: Array<{ clientX: number; clientY: number }>) => {
      const event = new Event(type, { cancelable: true });
      Object.defineProperty(event, 'touches', { value: touches });
      return event;
    };

    board.dispatchEvent(createTouchEvent('touchstart', [
      { clientX: 0, clientY: 0 },
      { clientX: 20, clientY: 0 }
    ]));

    const overlapWheel = new WheelEvent('wheel', {
      cancelable: true,
      ctrlKey: true,
      deltaY: -10,
      clientX: 200,
      clientY: 200
    });
    board.dispatchEvent(overlapWheel);

    const wheelAnimationFrame = animationFrames.get(1);
    if (!wheelAnimationFrame) {
      throw new Error('Expected the overlapping wheel zoom to reuse the touch gesture origin');
    }
    wheelAnimationFrame(0);
    // The scroll math must derive from the touch gesture's origin (midpoint of
    // the two touches), not the wheel event's own clientX/clientY -- proving
    // the wheel handler reused zoomOriginBoard instead of starting fresh.
    const expectedScale = Math.exp(0.1);
    expect(board.scrollLeft).toBeCloseTo(10 * expectedScale - 10);
    expect(board.scrollTop).toBeCloseTo(0 * expectedScale - 0);

    // Ending the touch gesture must release the active signal synchronously
    // so a brand new gesture can start immediately afterwards.
    board.dispatchEvent(createTouchEvent('touchend', []));
    board.dispatchEvent(createTouchEvent('touchstart', [
      { clientX: 5, clientY: 5 },
      { clientX: 15, clientY: 5 }
    ]));
    animationFrames.clear();
    // Spread the fingers from 10px to 20px apart: the new gesture zooms around
    // its own midpoint (10, 5), so the board point under it stays put.
    board.dispatchEvent(createTouchEvent('touchmove', [
      { clientX: 0, clientY: 5 },
      { clientX: 20, clientY: 5 }
    ]));
    const secondTouchFrame = animationFrames.get(1);
    if (!secondTouchFrame) {
      throw new Error('Expected the second touch gesture to start and schedule a scroll update');
    }
    secondTouchFrame(0);
    const nextScale = expectedScale + 0.1;
    expect(board.scrollLeft).toBeCloseTo(10 * nextScale - 10);
    expect(board.scrollTop).toBeCloseTo((5 / expectedScale) * nextScale - 5);

    board.dispatchEvent(createTouchEvent('touchend', []));
  });

  it('releases and reacquires the gesture-active signal synchronously across a rapid gesturestart/end/start sequence', () => {
    vi.useFakeTimers();
    const { rerender } = render(<ZoomHarness isEnabled={false} />);
    const board = screen.getByTestId('board');
    const addEventListener = vi.spyOn(board, 'addEventListener');
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    let scrollLeft = 0;
    let scrollTop = 0;
    Object.defineProperties(board, {
      scrollLeft: { configurable: true, get: () => scrollLeft, set: (value: number) => { scrollLeft = value; } },
      scrollTop: { configurable: true, get: () => scrollTop, set: (value: number) => { scrollTop = value; } }
    });

    rerender(<ZoomHarness isEnabled />);

    const getGestureHandler = (eventName: string): EventListener => {
      const listener = addEventListener.mock.calls.find(([type]) => type === eventName)?.[1];
      expect(listener).toBeDefined();
      return listener as EventListener;
    };
    const createGestureEvent = (type: string, scale: number, clientX: number, clientY: number) => {
      const event = new Event(type, { cancelable: true });
      Object.defineProperties(event, {
        scale: { value: scale },
        clientX: { value: clientX },
        clientY: { value: clientY }
      });
      return event;
    };

    const gestureStart = getGestureHandler('gesturestart');
    const gestureChange = getGestureHandler('gesturechange');
    const gestureEnd = getGestureHandler('gestureend');

    gestureStart(createGestureEvent('gesturestart', 1, 10, 10));

    // A second gesturestart while the first is still active must be ignored --
    // the origin (and the derived active signal) must not move mid-gesture.
    gestureStart(createGestureEvent('gesturestart', 1, 999, 999));
    gestureChange(createGestureEvent('gesturechange', 2, 10, 10));
    expect(workspaceMock.setScale).toHaveBeenLastCalledWith(2);
    expect(board.scrollLeft).toBeCloseTo(10 * 2 - 10);
    expect(board.scrollTop).toBeCloseTo(10 * 2 - 10);

    gestureEnd(new Event('gestureend', { cancelable: true }));

    // gestureend resets the signal synchronously (no timer needed), so a
    // brand new gesture can start right away with a fresh origin: board point
    // ((10 + 50) / 2, (10 + 50) / 2) under the viewport point (50, 50).
    gestureStart(createGestureEvent('gesturestart', 1, 50, 50));

    // A change event on the fresh gesture must apply against the new origin,
    // not any stale state left over from the first gesture.
    gestureChange(createGestureEvent('gesturechange', 0.5, 50, 50));
    expect(workspaceMock.setScale).toHaveBeenLastCalledWith(1);
    expect(board.scrollLeft).toBeCloseTo(30 * 1 - 50);
    expect(board.scrollTop).toBeCloseTo(30 * 1 - 50);
  });

  const installWithManualFrames = () => {
    vi.useFakeTimers();
    const { rerender } = render(<ZoomHarness isEnabled={false} />);
    const board = screen.getByTestId('board');
    const animationFrames = new Map<number, FrameRequestCallback>();
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      animationFrames.set(1, callback);
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', () => animationFrames.clear());
    rerender(<ZoomHarness isEnabled />);
    const wheel = (deltaY: number) => board.dispatchEvent(new WheelEvent('wheel', { cancelable: true, ctrlKey: true, deltaY }));
    const runFrame = () => { const frame = animationFrames.get(1); animationFrames.clear(); frame?.(0); };
    return { board, wheel, runFrame, animationFrames };
  };
  const pointer = (type: string, pointerType: string, pointerId = 1) => {
    const event = new Event(type, { bubbles: true });
    Object.defineProperties(event, { pointerType: { value: pointerType }, pointerId: { value: pointerId } });
    window.dispatchEvent(event);
  };

  // Widgets keep one scale for the whole gesture (no per-frame re-render), but
  // a press must hand them the live scale before react-rnd starts a drag.
  it('freezes the widget scale for a gesture and releases it on a press or at gesture end', () => {
    const { wheel, runFrame } = installWithManualFrames();
    wheel(-10);
    expect(useWorkspaceUiStore.getState().frozenWidgetScale).toBe(1);
    runFrame();
    // The workspace scale follows every rendered frame, so saving sees it
    expect(useWorkspaceStore.getState().scale).toBeCloseTo(Math.exp(0.1));
    pointer('pointerdown', 'mouse');
    expect(useWorkspaceUiStore.getState().frozenWidgetScale).toBeNull();
    // With the mouse still held, continuing or restarting the zoom keeps widgets live
    vi.advanceTimersByTime(100);
    wheel(-10);
    expect(useWorkspaceUiStore.getState().frozenWidgetScale).toBeNull();
    pointer('pointerup', 'mouse');
    vi.advanceTimersByTime(100);
    wheel(-10);
    expect(useWorkspaceUiStore.getState().frozenWidgetScale).not.toBeNull();
    vi.advanceTimersByTime(100);
    expect(useWorkspaceUiStore.getState().frozenWidgetScale).toBeNull();
  });

  // A zoom button (clicked or activated by keyboard) must win over a frame the
  // gesture had queued, or the queued frame restores the old scale.
  it('drops the pending frame and timeout when a zoom action ends the gesture', () => {
    const { wheel, animationFrames } = installWithManualFrames();
    wheel(-40);
    endZoomGesture();
    expect(animationFrames.size).toBe(0);
    expect(useWorkspaceUiStore.getState().frozenWidgetScale).toBeNull();
    vi.advanceTimersByTime(200);
    expect(workspaceMock.setScale).not.toHaveBeenCalled();
  });

  // Switching, creating or deleting a workspace must not let the outgoing
  // gesture's queued frame write its scale into the new workspace.
  it('ends the gesture when the current workspace changes', () => {
    const { wheel, runFrame, animationFrames } = installWithManualFrames();
    wheel(-40);
    runFrame();
    wheel(-10);
    useWorkspaceStore.setState({ currentWorkspaceId: 'workspace-b', scale: 1 });
    expect(animationFrames.size).toBe(0);
    vi.advanceTimersByTime(200);
    expect(workspaceMock.setScale).toHaveBeenCalledTimes(1);
    expect(useWorkspaceStore.getState().scale).toBe(1);
    expect(useWorkspaceUiStore.getState().frozenWidgetScale).toBeNull();
  });

  // A widget added without a press (paste, voice, keyboard) mounts and
  // measures with the scale it reads, so it must read the live one.
  it('releases the frozen widget scale when the widget list changes mid-gesture', () => {
    const { wheel } = installWithManualFrames();
    wheel(-10);
    expect(useWorkspaceUiStore.getState().frozenWidgetScale).toBe(1);
    useWorkspaceStore.setState({ widgets: [...useWorkspaceStore.getState().widgets] });
    expect(useWorkspaceUiStore.getState().frozenWidgetScale).toBeNull();
  });

  // A widget drag already under way (one finger on a widget, or react-rnd's
  // drag state) must keep the live scale when a pinch starts.
  it('does not freeze while a finger is held on a widget or a drag is in progress', () => {
    const { board, wheel } = installWithManualFrames();
    const widget = document.createElement('div');
    widget.className = 'widget-wrapper';
    board.appendChild(widget);
    const press = new Event('pointerdown', { bubbles: true });
    Object.defineProperties(press, { pointerType: { value: 'touch' }, pointerId: { value: 7 } });
    widget.dispatchEvent(press);
    wheel(-10);
    expect(useWorkspaceUiStore.getState().frozenWidgetScale).toBeNull();
    pointer('pointerup', 'touch', 7);
    vi.advanceTimersByTime(100);
    useWorkspaceUiStore.setState({ dragState: { isDragging: true, draggedWidgetId: 'w', dropTarget: null } });
    wheel(-10);
    expect(useWorkspaceUiStore.getState().frozenWidgetScale).toBeNull();
    useWorkspaceUiStore.setState({ dragState: { isDragging: false, draggedWidgetId: null, dropTarget: null } });
  });
});
