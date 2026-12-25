import { useState, useEffect, useCallback, useRef, createContext, useContext, ReactNode } from 'react';

type HudRegion = 'topLeft' | 'topRight' | 'bottom';
type ProximityState = Record<HudRegion, boolean>;

const ALL_NEAR: ProximityState = { topLeft: true, topRight: true, bottom: true };

// Distance threshold in pixels - mouse closer than this gets full opacity
const PROXIMITY_THRESHOLD = 150;

function distanceToRect(
  mouseX: number,
  mouseY: number,
  rect: DOMRect
): number {
  const closestX = Math.max(rect.left, Math.min(mouseX, rect.right));
  const closestY = Math.max(rect.top, Math.min(mouseY, rect.bottom));

  const dx = mouseX - closestX;
  const dy = mouseY - closestY;

  return Math.sqrt(dx * dx + dy * dy);
}

export function useHudProximity(active = true) {
  const [isNear, setIsNear] = useState<ProximityState>(ALL_NEAR);

  const elementsRef = useRef<Record<HudRegion, HTMLElement | null>>({ topLeft: null, topRight: null, bottom: null });

  // Throttle mouse move updates for performance
  const lastUpdateRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);

  const updateProximity = useCallback((mouseX: number, mouseY: number) => {
    const newState: ProximityState = { ...ALL_NEAR };
    for (const region of Object.keys(newState) as HudRegion[]) {
      const element = elementsRef.current[region];
      if (element) {
        newState[region] = distanceToRect(mouseX, mouseY, element.getBoundingClientRect()) < PROXIMITY_THRESHOLD;
      }
    }

    setIsNear(prev => {
      if (
        prev.topLeft !== newState.topLeft ||
        prev.topRight !== newState.topRight ||
        prev.bottom !== newState.bottom
      ) {
        return newState;
      }
      return prev;
    });
  }, []);

  useEffect(() => {
    if (!active) {
      return;
    }

    const handleMouseMove = (e: MouseEvent) => {
      // Throttle updates to ~60fps
      const now = performance.now();
      if (now - lastUpdateRef.current < 16) {
        return;
      }
      lastUpdateRef.current = now;

      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
      }

      rafRef.current = requestAnimationFrame(() => {
        updateProximity(e.clientX, e.clientY);
      });
    };

    // Also handle when mouse leaves the window - show all HUDs
    const handleMouseLeave = () => {
      setIsNear(ALL_NEAR);
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    document.addEventListener('mouseleave', handleMouseLeave);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseleave', handleMouseLeave);
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, [active, updateProximity]);

  const registerHudElement = useCallback((region: HudRegion, element: HTMLElement | null) => {
    elementsRef.current[region] = element;
  }, []);

  return {
    isNear,
    registerHudElement,
  };
}

// Context to share the proximity state across components
interface HudProximityContextType {
  isNear: ProximityState;
  registerHudElement: (region: HudRegion, element: HTMLElement | null) => void;
}

const HudProximityContext = createContext<HudProximityContextType | null>(null);

export function HudProximityProvider({
  children,
  active = true
}: {
  children: ReactNode;
  active?: boolean;
}) {
  const { isNear, registerHudElement } = useHudProximity(active);

  return (
    <HudProximityContext.Provider value={{ isNear, registerHudElement }}>
      {children}
    </HudProximityContext.Provider>
  );
}

export function useHudProximityContext() {
  const context = useContext(HudProximityContext);
  if (!context) {
    throw new Error('useHudProximityContext must be used within a HudProximityProvider');
  }
  return context;
}
