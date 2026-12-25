import { useEffect, useRef, useState } from 'react';

const SCROLL_THRESHOLD_ENTER = 100; // pixels before header becomes compact
const SCROLL_THRESHOLD_EXIT = 50; // pixels before header exits compact mode (hysteresis)
const COMPACT_HEADER_HEIGHT_MOBILE = 56; // height in pixels for mobile compact mode

/**
 * The sticky join header turns compact once the page scrolls, and publishes
 * its height as the --header-height CSS variable for the content spacer.
 */
export function useCompactHeader() {
  const [isScrolled, setIsScrolled] = useState(false);
  const headerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let rafId: number | null = null;

    const handleScroll = () => {
      if (rafId) return; // Throttle updates

      rafId = requestAnimationFrame(() => {
        const scrollPosition = window.scrollY;

        setIsScrolled(prevIsScrolled => {
          // Hysteresis: different thresholds for entering and exiting compact mode
          if (!prevIsScrolled && scrollPosition > SCROLL_THRESHOLD_ENTER) {
            return true;
          } else if (prevIsScrolled && scrollPosition < SCROLL_THRESHOLD_EXIT) {
            return false;
          }
          return prevIsScrolled;
        });

        rafId = null;
      });
    };

    handleScroll();

    window.addEventListener('scroll', handleScroll, { passive: true });

    return () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
      }
      window.removeEventListener('scroll', handleScroll);
    };
  }, []);

  useEffect(() => {
    if (!headerRef.current) return;

    const updateHeaderHeight = () => {
      if (!headerRef.current) return;

      const height = headerRef.current.offsetHeight;
      const isMobile = window.innerWidth <= 640;

      const finalHeight = (isMobile && isScrolled)
        ? COMPACT_HEADER_HEIGHT_MOBILE
        : height;

      document.documentElement.style.setProperty('--header-height', `${finalHeight}px`);
    };

    const resizeObserver = new ResizeObserver(updateHeaderHeight);
    resizeObserver.observe(headerRef.current);

    // Also update on window resize for responsive changes
    window.addEventListener('resize', updateHeaderHeight);
    updateHeaderHeight();

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener('resize', updateHeaderHeight);
    };
  }, [isScrolled]); // Re-measure when scroll state changes

  return { headerRef, isScrolled };
}
