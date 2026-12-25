import React, { useState, useCallback } from 'react';
import { FaWifi, FaExpand, FaCompress, FaPlus, FaMinus, FaPen, FaEye, FaEyeSlash } from 'react-icons/fa6';
import { clsx } from 'clsx';
import { useWorkspace, useServerConnection, useBottomBar } from '@shared/hooks/useWorkspace';
import { useWorkspaceStore } from '../../../store/workspaceStore';
import { useSession } from '../../../contexts/SessionContext';
import SessionBanner from '../../session/components/SessionBanner';
import { WorkspaceSwitcher } from '../../workspace';
import { useHudProximityContext } from '@shared/hooks/useHudProximity';
import { hudContainer, hudProximity, zIndex } from '@shared/utils/styles';
import { HudButton, HudButtonGroup, HudGroupButton } from '../../../components/ui';
import { endZoomGesture } from '../../board/hooks/useZoomWithScroll';
import Clock from './Clock';
import VolumeControl from './VolumeControl';
import { useDrawingStore } from '../../drawing/drawingStore';
import { isNativeDesktop } from '@shared/utils/nativeBridge';

interface TopControlsProps {
  onSwitchToCompact?: () => void;
}

const layerButton = (active: boolean) => clsx(
  'flex items-center gap-1.5 px-2 text-xs font-medium text-warm-gray-700 dark:text-warm-gray-300',
  active && 'bg-sage-500 text-white hover:bg-sage-600 dark:bg-sage-600 dark:text-white [&_svg]:text-white'
);

const TopControls: React.FC<TopControlsProps> = ({ onSwitchToCompact }) => {
  const { scale, setScale } = useWorkspace();
  const { connected } = useServerConnection();
  const { sessionCode, connectionPhase } = useSession();
  const { showClock } = useBottomBar();
  const layoutFormat = useWorkspaceStore((state) => state.layoutFormat);
  const drawingOpen = useDrawingStore((state) => state.isOpen);
  const showWidgets = useDrawingStore((state) => state.showWidgets);
  const showInk = useDrawingStore((state) => state.showInk);
  const hasInk = useDrawingStore((state) => state.shapes.length > 0);
  const recoveryPending = connectionPhase === 'recovering' || connectionPhase === 'recovery-deferred';

  const [isFullscreen, setIsFullscreen] = useState(false);
  const { isNear, registerHudElement } = useHudProximityContext();

  const topLeftRef = useCallback((node: HTMLDivElement | null) => {
    registerHudElement('topLeft', node);
  }, [registerHudElement]);

  const topRightRef = useCallback((node: HTMLDivElement | null) => {
    registerHudElement('topRight', node);
  }, [registerHudElement]);

  // The fullscreenchange listener below sets isFullscreen once the browser
  // agrees; a refused request leaves the button as it was.
  const handleFullscreen = () => {
    const change = document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen();
    change.catch(() => {});
  };

  const handleZoom = (newScale: number) => {
    // Buttons and keyboard activation end any pinch or wheel zoom first, so
    // its pending frame can't overwrite the requested scale
    endZoomGesture();
    const container = document.querySelector('.board-scroll-container') as HTMLElement;
    if (!container) {
      setScale(newScale);
      return;
    }

    const viewportCenterX = container.clientWidth / 2;
    const viewportCenterY = container.clientHeight / 2;

    // Calculate board coordinates at viewport center before zoom
    const scrollXBefore = container.scrollLeft;
    const scrollYBefore = container.scrollTop;
    const boardX = (scrollXBefore + viewportCenterX) / scale;
    const boardY = (scrollYBefore + viewportCenterY) / scale;

    setScale(newScale);

    // Calculate new scroll position to keep the same board point at viewport center
    requestAnimationFrame(() => {
      const newScrollX = (boardX * newScale) - viewportCenterX;
      const newScrollY = (boardY * newScale) - viewportCenterY;
      container.scrollLeft = newScrollX;
      container.scrollTop = newScrollY;
    });
  };

  const handleZoomIn = () => {
    handleZoom(Math.min(scale + 0.1, 2));
  };

  const handleZoomOut = () => {
    handleZoom(Math.max(scale - 0.1, 0.5));
  };

  const handleZoomReset = () => {
    handleZoom(1);
  };

  React.useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  return (
    <div className={clsx(
      'fixed top-4 left-4 right-4 flex items-start justify-between gap-2 pointer-events-none max-[540px]:top-2 max-[540px]:left-2 max-[540px]:right-2',
      zIndex.hud
    )}>
      {/* Left side - Workspace Switcher + Clock */}
      <div
        ref={topLeftRef}
        className={clsx(
          'flex flex-wrap items-center gap-2 max-w-full',
          hudProximity.wrapper(isNear.topLeft)
        )}
      >
        <WorkspaceSwitcher />

        {/* Clock - styled as minimal HUD element */}
        {showClock && (
          <div className={clsx(
            hudContainer.base,
            'h-10 px-3 flex items-center'
          )}>
            <Clock />
          </div>
        )}
      </div>

      {/* Right side - Session, Zoom, Fullscreen */}
      <div
        ref={topRightRef}
        className={clsx(
          'flex flex-wrap items-start justify-end gap-2 max-w-full self-end',
          // Students need to read the join code, and recovery needs attention,
          // even when the pointer is away from the HUD.
          hudProximity.wrapper(isNear.topRight || recoveryPending || Boolean(sessionCode))
        )}
      >
        <div className="flex shrink-0 items-start gap-2">
          <VolumeControl avoidSessionBanner={Boolean(sessionCode)} />

          {/* Dynamic Island-style Session Status */}
          {sessionCode ? (
            <SessionBanner />
          ) : (
            /* Regular WiFi button when no session */
            <button
              type="button"
              className={clsx(hudContainer.button, 'px-3')}
              title={connected ? 'Connected to server' : 'Disconnected from server'}
            >
              <div className={clsx(
                'transition-colors duration-200',
                connected ? 'text-sage-600' : 'text-warm-gray-400'
              )}>
                <FaWifi className="text-lg" />
              </div>
            </button>
          )}
        </div>

        {/* Zoom Controls (hidden in column layout) */}
        {layoutFormat !== 'column' && (
          <HudButtonGroup>
            <HudGroupButton
              onClick={handleZoomOut}
              icon={FaMinus}
              title="Zoom out"
            />

            <button
              type="button"
              onClick={handleZoomReset}
              className="px-2 py-1 text-xs font-mono text-warm-gray-700 dark:text-warm-gray-300 hover:bg-warm-gray-200 dark:hover:bg-warm-gray-700 rounded transition-colors max-[540px]:hidden"
              title="Reset zoom"
            >
              {Math.round(scale * 100)}%
            </button>

            <HudGroupButton
              onClick={handleZoomIn}
              icon={FaPlus}
              title="Zoom in"
            />
          </HudButtonGroup>
        )}

        {onSwitchToCompact && (
          <HudButton
            onClick={onSwitchToCompact}
            icon={FaCompress}
            title="Switch to compact overlay"
            aria-label="Switch to compact overlay"
          />
        )}

        {/* The drawing layer is a web proof of concept for now. Its layer
            switches live together here: drawing on or off, then the widgets
            while drawing, or the ink once the palette is closed. */}
        {!isNativeDesktop() && (
          <HudButtonGroup>
            <HudGroupButton
              onClick={() => useDrawingStore.getState().setOpen(!drawingOpen)}
              icon={FaPen}
              title={drawingOpen ? 'Stop drawing (Esc)' : 'Draw on screen (D)'}
              aria-label="Draw on screen"
              aria-pressed={drawingOpen}
              className={layerButton(drawingOpen)}
            >
              <span className="max-[540px]:hidden">Draw</span>
            </HudGroupButton>
            {drawingOpen ? (
              <HudGroupButton
                onClick={() => useDrawingStore.getState().toggleWidgets()}
                icon={showWidgets ? FaEye : FaEyeSlash}
                title={showWidgets ? 'Hide widgets while drawing (W)' : 'Show widgets (W)'}
                aria-label="Widgets"
                aria-pressed={showWidgets}
                className={layerButton(false)}
              >
                <span className="max-[540px]:hidden">Widgets</span>
              </HudGroupButton>
            ) : hasInk && (
              <HudGroupButton
                onClick={() => useDrawingStore.getState().toggleInk()}
                icon={showInk ? FaEye : FaEyeSlash}
                title={showInk ? 'Hide drawing' : 'Show drawing'}
                aria-label="Ink"
                aria-pressed={showInk}
                className={layerButton(false)}
              >
                <span className="max-[540px]:hidden">Ink</span>
              </HudGroupButton>
            )}
          </HudButtonGroup>
        )}

        {/* Fullscreen Button (hidden on narrow single-column screens) */}
        <div className="max-[540px]:hidden">
          <HudButton
            onClick={handleFullscreen}
            icon={isFullscreen ? FaCompress : FaExpand}
            title={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
          />
        </div>
      </div>
    </div>
  );
};

export default TopControls;
