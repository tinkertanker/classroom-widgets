import { useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { useWorkspace } from '@shared/hooks/useWorkspace';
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

export const useZoomWithScroll = (
  containerRef: React.RefObject<HTMLDivElement>,
  options: ZoomOptions = {}
) => {
  // `scale` is the settled, persisted scale. Mid-gesture frames only update
  // the transient gestureScale (read by the board and the zoom readout), so
  // widgets don't re-render and the workspace isn't persisted every frame.
  const { scale, setScale } = useWorkspace();
  const setGestureScale = useWorkspaceUiStore((state) => state.setGestureScale);
  const currentScaleRef = useRef(scale);
  const initialDistance = useRef<number | null>(null);
  const initialScale = useRef(1);
  const zoomCenter = useRef({ x: 0, y: 0 });
  const zoomOriginBoard = useRef<{ x: number; y: number } | null>(null);
  const wheelEndTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollRaf = useRef<number | null>(null);
  const pendingScroll = useRef<{ x: number; y: number } | null>(null);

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

    // Render the latest zoom frame now. With `settle`, also commit the scale
    // to the workspace store and leave gesture mode, so widgets (react-rnd's
    // drag/resize maths) pick up the final scale.
    const renderZoomFrame = (settle: boolean) => {
      if (scrollRaf.current !== null) {
        cancelAnimationFrame(scrollRaf.current);
        scrollRaf.current = null;
      }
      const scroll = pendingScroll.current;
      pendingScroll.current = null;

      // Scroll clamps against the wrapper size, so the new scale must be laid out first
      flushSync(() => {
        if (settle) {
          setScale(currentScaleRef.current);
          setGestureScale(null);
        } else {
          setGestureScale(currentScaleRef.current);
        }
      });
      if (scroll) {
        container.scrollLeft = scroll.x;
        container.scrollTop = scroll.y;
      }
    };

    const settleZoom = () => {
      if (scrollRaf.current === null && useWorkspaceUiStore.getState().gestureScale === null) return;
      renderZoomFrame(true);
    };

    const scheduleScroll = (scrollX: number, scrollY: number) => {
      pendingScroll.current = { x: scrollX, y: scrollY };
      if (scrollRaf.current === null) {
        scrollRaf.current = requestAnimationFrame(() => {
          scrollRaf.current = null;
          renderZoomFrame(false);
        });
      }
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
      initialScale.current = currentScaleRef.current;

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
    };

    const handleTouchEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) {
        resetZoomGesture();
        settleZoom();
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
      settleZoom();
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
        settleZoom();
        wheelEndTimeout.current = null;
      }, 100);
      event.preventDefault();
    };

    // A press can start a widget drag or resize (or hit a zoom button) before
    // the gesture's end event. Pointerdown precedes the mouse/touch events
    // react-rnd starts on, so commit the scale first and the widget computes
    // with the scale on screen. Listened on window so a press anywhere settles.
    const handlePointerDown = () => {
      settleZoom();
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

      if (wheelEndTimeout.current) {
        clearTimeout(wheelEndTimeout.current);
      }
      if (scrollRaf.current !== null) {
        cancelAnimationFrame(scrollRaf.current);
        scrollRaf.current = null;
      }
      // Don't lose a gesture that hasn't committed its scale yet
      if (useWorkspaceUiStore.getState().gestureScale !== null || pendingScroll.current !== null) {
        pendingScroll.current = null;
        setScale(currentScaleRef.current);
        setGestureScale(null);
      }
    };
  }, [containerRef, scaleSensitivity, setScale, setGestureScale]);
};
