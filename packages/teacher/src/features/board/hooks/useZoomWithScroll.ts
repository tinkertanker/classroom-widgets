import { useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { useWorkspace } from '@shared/hooks/useWorkspace';
import { useWorkspaceStore } from '../../../store/workspaceStore';
import { useWorkspaceUiStore } from '../../../store/workspaceUiStore';

interface ZoomOptions {
  scaleSensitivity?: number;
}

const MIN_SCALE = 0.5;
const MAX_SCALE = 2;

interface WebKitGestureEvent extends Event {
  readonly scale: number;
  readonly clientX: number;
  readonly clientY: number;
}

const isWebKitGestureEvent = (event: Event): event is WebKitGestureEvent => {
  const candidate = event as Partial<WebKitGestureEvent>;
  return (
    typeof candidate.scale === 'number'
    && typeof candidate.clientX === 'number'
    && typeof candidate.clientY === 'number'
  );
};

// Ends the board's zoom gesture now, dropping any frame not yet rendered.
// Explicit zoom actions call it before applying their own scale.
let endActiveZoomGesture: (() => void) | null = null;
export const endZoomGesture = () => endActiveZoomGesture?.();

export const useZoomWithScroll = (
  containerRef: React.RefObject<HTMLDivElement>,
  options: ZoomOptions = {}
) => {
  const { scale, setScale } = useWorkspace();
  const currentScaleRef = useRef(scale);
  const initialDistance = useRef<number | null>(null);
  const initialScale = useRef(1);
  const zoomCenter = useRef({ x: 0, y: 0 });
  const zoomOriginBoard = useRef<{ x: number; y: number } | null>(null);
  const wheelEndTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollRaf = useRef<number | null>(null);

  const { scaleSensitivity = 0.01 } = options;
  const wheelSensitivity = 0.01;

  useEffect(() => {
    currentScaleRef.current = scale;
  }, [scale]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const getDistance = (touches: TouchList): number => {
      const firstTouch = touches[0];
      const secondTouch = touches[1];
      const dx = secondTouch.clientX - firstTouch.clientX;
      const dy = secondTouch.clientY - firstTouch.clientY;
      return Math.hypot(dx, dy);
    };

    const getTouchCenter = (touches: TouchList): { x: number; y: number } => ({
      x: (touches[0].clientX + touches[1].clientX) / 2,
      y: (touches[0].clientY + touches[1].clientY) / 2
    });

    // Every frame commits the visible scale to the workspace store (so saving
    // and workspace switches always see what is on screen), but widgets read
    // a scale frozen for the gesture, unless a drag or resize may be in
    // progress (a mouse or pen held, or a finger held on a widget), since
    // react-rnd needs the live scale for it.
    const heldPointers = new Set<number>();
    const freezeWidgetScale = () => {
      if (heldPointers.size > 0 || useWorkspaceUiStore.getState().dragState.isDragging) return;
      useWorkspaceUiStore.getState().setFrozenWidgetScale(currentScaleRef.current);
    };
    const thawWidgetScale = () => {
      if (useWorkspaceUiStore.getState().frozenWidgetScale !== null) {
        useWorkspaceUiStore.getState().setFrozenWidgetScale(null);
      }
    };

    const scheduleScroll = (scrollX: number, scrollY: number) => {
      if (scrollRaf.current !== null) {
        cancelAnimationFrame(scrollRaf.current);
      }

      scrollRaf.current = requestAnimationFrame(() => {
        // Scroll clamps against the wrapper size, so the new scale must be laid out first
        flushSync(() => setScale(currentScaleRef.current));
        container.scrollLeft = scrollX;
        container.scrollTop = scrollY;
        scrollRaf.current = null;
      });
    };

    const applyZoom = (newScale: number) => {
      const origin = zoomOriginBoard.current;
      if (!origin) return;

      currentScaleRef.current = newScale;
      scheduleScroll(
        origin.x * newScale - zoomCenter.current.x,
        origin.y * newScale - zoomCenter.current.y
      );
    };

    const startZoomGesture = (clientX: number, clientY: number) => {
      // The store is current unless a frame is still waiting to render
      if (scrollRaf.current === null) currentScaleRef.current = useWorkspaceStore.getState().scale;
      initialScale.current = currentScaleRef.current;
      freezeWidgetScale();

      const containerRect = container.getBoundingClientRect();
      zoomCenter.current = {
        x: clientX - containerRect.left,
        y: clientY - containerRect.top
      };
      zoomOriginBoard.current = {
        x: (container.scrollLeft + zoomCenter.current.x) / currentScaleRef.current,
        y: (container.scrollTop + zoomCenter.current.y) / currentScaleRef.current
      };
    };

    const handleTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 2 || zoomOriginBoard.current !== null) return;

      initialDistance.current = getDistance(event.touches);
      const center = getTouchCenter(event.touches);
      startZoomGesture(center.x, center.y);
      event.preventDefault();
    };

    const handleTouchMove = (event: TouchEvent) => {
      if (event.touches.length !== 2 || initialDistance.current === null) return;

      const distance = getDistance(event.touches);
      const scaleDelta = (distance - initialDistance.current) * scaleSensitivity;
      const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, initialScale.current + scaleDelta));
      applyZoom(nextScale);
      event.preventDefault();
    };

    const resetZoomGesture = () => {
      initialDistance.current = null;
      zoomOriginBoard.current = null;
      thawWidgetScale();
    };

    const endGestureNow = () => {
      if (wheelEndTimeout.current) {
        clearTimeout(wheelEndTimeout.current);
        wheelEndTimeout.current = null;
      }
      if (scrollRaf.current !== null) {
        cancelAnimationFrame(scrollRaf.current);
        scrollRaf.current = null;
      }
      resetZoomGesture();
    };
    endActiveZoomGesture = endGestureNow;

    // A press must not start a drag or resize with the frozen scale
    const handlePointerDown = (event: PointerEvent) => {
      // Mouse and pen anywhere, and any finger on a widget, may start a drag or
      // resize; pinch fingers on the empty board don't block the freeze
      const onWidget = event.target instanceof Element && event.target.closest('.widget-wrapper') !== null;
      if (event.pointerType !== 'touch' || onWidget) heldPointers.add(event.pointerId);
      thawWidgetScale();
    };
    const handlePointerUp = (event: PointerEvent) => {
      heldPointers.delete(event.pointerId);
    };

    // A workspace switch, create or delete replaces the board: end the
    // gesture so no pending frame lands in the new workspace. A widget added
    // or changed without a press (paste, voice, keyboard) must mount and
    // measure with the live scale, so that thaws the widgets too.
    const unsubscribeWorkspace = useWorkspaceStore.subscribe((state, prev) => {
      if (state.currentWorkspaceId !== prev.currentWorkspaceId) endGestureNow();
      else if (state.widgets !== prev.widgets) thawWidgetScale();
    });

    const handleTouchEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) {
        resetZoomGesture();
      }
    };

    // Safari exposes trackpad pinch as dedicated gesture events. Keeping this
    // separate from wheel means ordinary trackpad scrolling stays native.
    const handleGestureStart = (event: Event) => {
      if (!isWebKitGestureEvent(event) || zoomOriginBoard.current !== null) return;

      startZoomGesture(event.clientX, event.clientY);
      event.preventDefault();
    };

    const handleGestureChange = (event: Event) => {
      if (!isWebKitGestureEvent(event) || zoomOriginBoard.current === null) return;

      const nextScale = Math.max(
        MIN_SCALE,
        Math.min(MAX_SCALE, initialScale.current * event.scale)
      );
      applyZoom(nextScale);
      event.preventDefault();
    };

    const handleGestureEnd = (event: Event) => {
      if (zoomOriginBoard.current === null) return;

      resetZoomGesture();
      event.preventDefault();
    };

    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      if (zoomOriginBoard.current === null) startZoomGesture(event.clientX, event.clientY);
      const nextScale = Math.max(
        MIN_SCALE,
        Math.min(MAX_SCALE, currentScaleRef.current * Math.exp(-event.deltaY * wheelSensitivity))
      );
      applyZoom(nextScale);
      if (wheelEndTimeout.current) {
        clearTimeout(wheelEndTimeout.current);
      }
      wheelEndTimeout.current = setTimeout(() => {
        resetZoomGesture();
        wheelEndTimeout.current = null;
      }, 100);
      event.preventDefault();
    };

    container.addEventListener('touchstart', handleTouchStart, { passive: false });
    container.addEventListener('touchmove', handleTouchMove, { passive: false });
    container.addEventListener('touchend', handleTouchEnd);
    container.addEventListener('touchcancel', handleTouchEnd);
    container.addEventListener('gesturestart', handleGestureStart, { passive: false });
    container.addEventListener('gesturechange', handleGestureChange, { passive: false });
    container.addEventListener('gestureend', handleGestureEnd, { passive: false });
    container.addEventListener('wheel', handleWheel, { passive: false });
    window.addEventListener('pointerdown', handlePointerDown, { capture: true });
    window.addEventListener('pointerup', handlePointerUp, { capture: true });
    window.addEventListener('pointercancel', handlePointerUp, { capture: true });

    return () => {
      container.removeEventListener('touchstart', handleTouchStart);
      container.removeEventListener('touchmove', handleTouchMove);
      container.removeEventListener('touchend', handleTouchEnd);
      container.removeEventListener('touchcancel', handleTouchEnd);
      container.removeEventListener('gesturestart', handleGestureStart);
      container.removeEventListener('gesturechange', handleGestureChange);
      container.removeEventListener('gestureend', handleGestureEnd);
      container.removeEventListener('wheel', handleWheel);
      window.removeEventListener('pointerdown', handlePointerDown, { capture: true });
      window.removeEventListener('pointerup', handlePointerUp, { capture: true });
      window.removeEventListener('pointercancel', handlePointerUp, { capture: true });
      unsubscribeWorkspace();
      if (endActiveZoomGesture === endGestureNow) endActiveZoomGesture = null;
      thawWidgetScale();

      if (wheelEndTimeout.current) {
        clearTimeout(wheelEndTimeout.current);
      }
      if (scrollRaf.current !== null) {
        cancelAnimationFrame(scrollRaf.current);
        // The cancelled frame owned the pending scale commit — don't lose it
        setScale(currentScaleRef.current);
      }
    };
  }, [containerRef, scaleSensitivity, setScale]);
};
