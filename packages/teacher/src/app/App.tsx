import React, { useEffect, useState, useCallback, useRef } from 'react';
import './App.css';
import { ModalProvider } from '../contexts/ModalContext';
import { SocketProvider } from '../contexts/SocketProvider';
import { SessionProvider } from '../contexts/SessionContext';
import { useWidgetScale } from '@shared/hooks/useWorkspace';
import { MIN_SCREEN_WIDTH, NARROW_SCREEN_WIDTH } from '@shared/constants/screenConstants';
import { STICKER_MODE_CHANGE_EVENT } from '@shared/constants/events';
import { useWorkspaceStore } from '../store/workspaceStore';
import { useWorkspaceUiStore } from '../store/workspaceUiStore';
import Board from '../features/board/components';
import ColumnBoard from '../features/board/components/ColumnBoard';
import BottomBar from '../features/hud/components';
import TopControls from '../features/hud/components/TopControls';
import NarrowModeExitButton from '../features/hud/components/NarrowModeExitButton';
import WebAppCornerControls from '../features/hud/components/WebAppCornerControls';
import { isNativeDesktop } from '@shared/utils/nativeBridge';
import { CanvasWidgetList, ColumnWidgetList } from '../features/board/components/WidgetList';
import GlobalErrorBoundary from '@shared/components/GlobalErrorBoundary';
import SmallScreenWarning from '@shared/components/SmallScreenWarning';
import { HudProximityProvider } from '@shared/hooks/useHudProximity';
import { WidgetType } from '@shared/types';
import { widgetRegistry } from '../services/WidgetRegistry';
import { getReleaseLabel } from '../version';
import { useDesktopDashboardMode } from '../features/desktop/useDesktopDashboardMode';
import DesktopWindowControls from '../features/desktop/DesktopWindowControls';
import CompactPanelHost from '../features/desktop/CompactPanelHost';
import { bindWindowWidgetLauncher } from '../features/desktop/widgetLauncher';
import { getMasterVolume } from '../store/audioVolumeStore';
import { useDrawingStore } from '../features/drawing/drawingStore';
import { isTypingTarget } from '../features/widgets/shared/utils/keyboard';

import { ConfettiProvider } from '../contexts/ConfettiContext';

const VoiceInterface = React.lazy(() => import('../features/voiceControl/components/VoiceInterface'));
const DrawingOverlay = React.lazy(() => import('../features/drawing/DrawingOverlay'));




function App() {
  const theme = useWorkspaceStore((state) => state.theme);
  const scale = useWidgetScale();
  const addWidget = useWorkspaceStore((state) => state.addWidget);
  const updateWidgetState = useWorkspaceStore((state) => state.updateWidgetState);
  const resizeWidget = useWorkspaceStore((state) => state.resizeWidget);
  const setFocusedWidget = useWorkspaceUiStore((state) => state.setFocusedWidget);
  const layoutFormat = useWorkspaceStore((state) => state.layoutFormat);
  const setLayoutFormat = useWorkspaceStore((state) => state.setLayoutFormat);
  const voiceControlEnabled = useWorkspaceStore((state) => state.bottomBar.voiceControlEnabled ?? false);
  const drawingOpen = useDrawingStore((state) => state.isOpen);
  // Ink stays on screen after the palette closes until the teacher hides it.
  const inkShown = useDrawingStore((state) => state.showInk && state.shapes.length > 0);
  const [isNarrowScreen, setIsNarrowScreen] = useState(
    typeof window !== 'undefined' ? window.innerWidth < NARROW_SCREEN_WIDTH : false
  );
  const previousUsesColumnLayoutRef = useRef(false);
  // Use a ref to stash the layout before narrow mode.
  const layoutBeforeNarrowRef = useRef<'canvas' | 'column' | null>(null);
  const stickerStateRef = useRef<{ mode: boolean; type: string | null }>({ mode: false, type: null });
  const [stickerMode, setStickerMode] = useState(false);
  const [selectedStickerType, setSelectedStickerType] = useState<string | null>(null);
  const [screenTooSmall, setScreenTooSmall] = useState(
    typeof window !== 'undefined' ? window.innerWidth < MIN_SCREEN_WIDTH : false
  );
  const {
    isDashboardMode,
    isDashboardVisible,
    dashboardTheme,
    windowMode,
    compactLayout,
    setCompactLayout,
    setDashboardVisible,
    requestWindowMode
  } = useDesktopDashboardMode();

  // Voice control state
  const [isVoiceControlActive, setIsVoiceControlActive] = useState(false);
  const commandPressRef = useRef<{ pressedAt: number; timeoutId: ReturnType<typeof setTimeout> } | null>(null);
  const prepareWidgetLauncherRef = useRef(() => {});
  prepareWidgetLauncherRef.current = () => {
    if (!isDashboardMode) {
      return;
    }
    if (windowMode !== 'canvas') {
      requestWindowMode('canvas');
    }
    if (!isDashboardVisible) {
      setDashboardVisible(true);
    }
  };
  
  // Apply theme class to document
  useEffect(() => {
    const effectiveTheme = isDashboardMode ? dashboardTheme : theme;
    document.documentElement.classList.toggle('dark', effectiveTheme === 'dark');
  }, [dashboardTheme, isDashboardMode, theme]);

  const updateStickerMode = useCallback((mode: boolean, type?: string | null) => {
    const nextType = mode ? (type ?? stickerStateRef.current.type) : null;

    stickerStateRef.current = { mode, type: nextType };
    setStickerMode(mode);
    setSelectedStickerType(nextType);

    window.dispatchEvent(new CustomEvent(STICKER_MODE_CHANGE_EVENT, {
      detail: { mode, type: nextType }
    }));
  }, []);
  
  // Check screen size
  useEffect(() => {
    const checkScreenSize = () => {
      setScreenTooSmall(window.innerWidth < MIN_SCREEN_WIDTH);
      setIsNarrowScreen(window.innerWidth < NARROW_SCREEN_WIDTH);
    };

    window.addEventListener('resize', checkScreenSize);
    checkScreenSize();
    return () => window.removeEventListener('resize', checkScreenSize);
  }, []);

  useEffect(() => {
    const usesColumnLayout = isNarrowScreen && !(isDashboardMode && windowMode === 'compact');
    const previouslyUsedColumnLayout = previousUsesColumnLayoutRef.current;

    if (usesColumnLayout && !previouslyUsedColumnLayout) {
      // Narrow browser windows use the readable multi-widget column.
      layoutBeforeNarrowRef.current = useWorkspaceStore.getState().layoutFormat;
      setLayoutFormat('column');
    } else if (!usesColumnLayout && previouslyUsedColumnLayout && layoutBeforeNarrowRef.current) {
      // A wider browser restores the teacher's previous workspace arrangement.
      setLayoutFormat(layoutBeforeNarrowRef.current);
      layoutBeforeNarrowRef.current = null;
    }

    previousUsesColumnLayoutRef.current = usesColumnLayout;
  }, [isDashboardMode, isNarrowScreen, setLayoutFormat, windowMode]);

  // Handler to toggle layout in narrow mode
  // Also update the stashed layout so the user's choice survives narrow mode.
  const handleToggleLayoutNarrow = useCallback(() => {
    const currentLayout = useWorkspaceStore.getState().layoutFormat;
    const newFormat = currentLayout === 'canvas' ? 'column' : 'canvas';
    setLayoutFormat(newFormat);
    layoutBeforeNarrowRef.current = newFormat;
  }, [setLayoutFormat]);



  // Drawing replaces sticker placement, however it was opened.
  useEffect(() => {
    if (drawingOpen && stickerStateRef.current.mode) {
      updateStickerMode(false);
    }
  }, [drawingOpen, updateStickerMode]);

  // Disable sticker mode when switching to column layout
  useEffect(() => {
    if (layoutFormat === 'column' && stickerMode) {
      updateStickerMode(false);
    }
  }, [layoutFormat, stickerMode, updateStickerMode]);

  // Trash sound effect
  useEffect(() => {
    let trashAudioPromise: Promise<HTMLAudioElement> | null = null;
    window.playTrashSound = () => {
      if (!trashAudioPromise) {
        trashAudioPromise = import('../sounds/trash-crumple.mp3').then((module) => new Audio(module.default));
      }
      trashAudioPromise.then((audio) => {
        audio.volume = getMasterVolume();
        audio.play().catch(err => console.error('Error playing trash sound:', err));
      });
    };
    
    return () => {
      delete window.playTrashSound;
    };
  }, []);
  
  useEffect(() => bindWindowWidgetLauncher(() => {
    prepareWidgetLauncherRef.current();
  }), []);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Only handle if not typing in an input field
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }

      // A Cmd/Ctrl chord is not a lone modifier press. Drop any pending
      // double-Cmd window so Cmd+K then another Cmd cannot also start voice.
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key !== 'Meta' &&
        e.key !== 'Control' &&
        e.key !== 'OS'
      ) {
        if (commandPressRef.current) {
          clearTimeout(commandPressRef.current.timeoutId);
          commandPressRef.current = null;
        }
      }

      // Open widget launcher with Cmd/Ctrl + K (handle this first to avoid triggering voice control)
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        window.openClassroomWidgetLauncher?.();
        return;
      }

      // D opens the web drawing layer; it handles its own keys once open.
      // Dialogs and voice control sit above it, so they keep the D key.
      if (
        !isNativeDesktop() &&
        e.key.toLowerCase() === 'd' &&
        !e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat &&
        !isTypingTarget(e.target) &&
        !isVoiceControlActive &&
        !document.querySelector('[role="dialog"]')
      ) {
        e.preventDefault();
        useDrawingStore.getState().setOpen(true);
        return;
      }

      // Exit sticker mode with S or Escape key
      if (stickerMode && (e.key.toLowerCase() === 's' || e.key === 'Escape')) {
        e.preventDefault();
        updateStickerMode(false);
        return;
      }

      if (
        isDashboardMode &&
        isDashboardVisible &&
        e.key === 'Escape' &&
        !e.defaultPrevented &&
        !isVoiceControlActive &&
        !(e.target instanceof HTMLElement && e.target.isContentEditable) &&
        !document.querySelector('[role="dialog"], [role="menu"]')
      ) {
        e.preventDefault();
        setDashboardVisible(false);
        return;
      }

      // Handle Command/Ctrl key press for voice activation (only when Cmd is pressed alone)
      // This should NOT trigger for Cmd+letter combinations
      // Only enable when voice control alpha feature is enabled
      if (voiceControlEnabled &&
          (e.metaKey || e.ctrlKey) &&
          (e.key === 'Meta' || e.key === 'Control' || e.key === 'OS') &&
          !e.altKey && !e.shiftKey &&
          !e.repeat) {
        const now = Date.now();

        if (commandPressRef.current && (now - commandPressRef.current.pressedAt) < 500) {
          // Double press detected - activate voice control
          e.preventDefault();
          setIsVoiceControlActive(true);

          // Clear any existing timeout
          clearTimeout(commandPressRef.current.timeoutId);
          commandPressRef.current = null;
        } else {
          // Clear previous timeout if exists
          if (commandPressRef.current) {
            clearTimeout(commandPressRef.current.timeoutId);
          }

          // Set new timeout
          const timeoutId = setTimeout(() => {
            commandPressRef.current = null;
          }, 500);

          // First press - set up timeout to detect double press
          commandPressRef.current = { pressedAt: now, timeoutId };
        }
        return;
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (commandPressRef.current) {
        clearTimeout(commandPressRef.current.timeoutId);
        commandPressRef.current = null;
      }
    };
  }, [
    isDashboardMode,
    isDashboardVisible,
    isVoiceControlActive,
    setDashboardVisible,
    stickerMode,
    updateStickerMode,
    voiceControlEnabled
  ]);

  // Global paste handler for creating widgets from clipboard content
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      // Don't handle if typing in input field or if any widget is focused
      const currentFocusedWidgetId = useWorkspaceUiStore.getState().focusedWidgetId;
      if (e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement ||
          currentFocusedWidgetId !== null) {
        return;
      }

      const items = e.clipboardData?.items;
      if (!items) return;

      const getCenterPosition = (widgetWidth: number, widgetHeight: number) => {
        const scrollContainer = document.querySelector('.board-scroll-container') as HTMLElement;
        if (scrollContainer) {
          const scrollRect = scrollContainer.getBoundingClientRect();
          // Live scale: the widget scale is held during a zoom gesture
          const liveScale = useWorkspaceStore.getState().scale;
          const centerX = (scrollContainer.scrollLeft + scrollRect.width / 2) / liveScale;
          const centerY = (scrollContainer.scrollTop + scrollRect.height / 2) / liveScale;
          return {
            x: centerX - widgetWidth / 2,
            y: centerY - widgetHeight / 2
          };
        }
        return { x: 100, y: 100 };
      };

      // Check for image first (higher priority)
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();

            const reader = new FileReader();
            reader.onload = (loadEvent) => {
              const imageUrl = loadEvent.target?.result as string;

              // Load image to get dimensions for aspect ratio
              const img = new Image();
              img.onload = () => {
                const imageWidgetConfig = widgetRegistry.get(WidgetType.IMAGE_DISPLAY);
                const maxWidth = imageWidgetConfig?.defaultSize.width || 350;
                const maxHeight = imageWidgetConfig?.defaultSize.height || 350;

                // Calculate size maintaining aspect ratio, fitting within max bounds
                const aspectRatio = img.width / img.height;
                let widgetWidth: number;
                let widgetHeight: number;

                if (aspectRatio > 1) {
                  // Landscape: constrain by width
                  widgetWidth = Math.min(img.width, maxWidth);
                  widgetHeight = widgetWidth / aspectRatio;
                  // If height still exceeds max, constrain by height instead
                  if (widgetHeight > maxHeight) {
                    widgetHeight = maxHeight;
                    widgetWidth = widgetHeight * aspectRatio;
                  }
                } else {
                  // Portrait or square: constrain by height
                  widgetHeight = Math.min(img.height, maxHeight);
                  widgetWidth = widgetHeight * aspectRatio;
                  // If width still exceeds max, constrain by width instead
                  if (widgetWidth > maxWidth) {
                    widgetWidth = maxWidth;
                    widgetHeight = widgetWidth / aspectRatio;
                  }
                }

                // Apply minimum pressure proportionally so the image ratio is not distorted.
                const minSize = imageWidgetConfig?.minSize || { width: 200, height: 200 };
                const minScale = Math.max(
                  minSize.width / widgetWidth,
                  minSize.height / widgetHeight,
                  1
                );
                widgetWidth *= minScale;
                widgetHeight *= minScale;

                const maxScale = Math.min(
                  maxWidth / widgetWidth,
                  maxHeight / widgetHeight,
                  1
                );
                widgetWidth *= maxScale;
                widgetHeight *= maxScale;

                const position = getCenterPosition(widgetWidth, widgetHeight);

                const widgetId = addWidget(WidgetType.IMAGE_DISPLAY, position);

                resizeWidget(widgetId, { width: widgetWidth, height: widgetHeight });

                updateWidgetState(widgetId, { imageUrl });

                setFocusedWidget(widgetId);
              };
              img.src = imageUrl;
            };
            reader.readAsDataURL(file);
            return; // Exit after handling image
          }
        }
      }

      const text = e.clipboardData?.getData('text/plain');
      if (text && text.trim()) {
        e.preventDefault();

        const textBannerConfig = widgetRegistry.get(WidgetType.TEXT_BANNER);
        const widgetWidth = textBannerConfig?.defaultSize.width || 400;
        const widgetHeight = textBannerConfig?.defaultSize.height || 300;

        const position = getCenterPosition(widgetWidth, widgetHeight);

        const widgetId = addWidget(WidgetType.TEXT_BANNER, position);

        updateWidgetState(widgetId, { text: text.trim(), colorIndex: 0 });

        setFocusedWidget(widgetId);
      }
    };

    document.addEventListener('paste', handlePaste);
    return () => document.removeEventListener('paste', handlePaste);
  }, [addWidget, updateWidgetState, resizeWidget, setFocusedWidget]);

  // Voice command processing handler
  const handleVoiceCommand = useCallback(async (transcript: string) => {
    try {
      // Import services dynamically to avoid server-side rendering issues
      const { voiceCommandService } = await import('../features/voiceControl/services/VoiceCommandService');
      const { voiceCommandExecutor } = await import('../features/voiceControl/services/VoiceCommandExecutor');

      // Read state on demand so this callback needs no dependencies
      const currentWidgets = useWorkspaceStore.getState().widgets;
      const currentFocusedId = useWorkspaceUiStore.getState().focusedWidgetId;
      const setFocusedWidget = useWorkspaceUiStore.getState().setFocusedWidget;

      // Get current widget context
      const context = {
        activeWidgets: currentWidgets.map(widget => ({
          id: widget.id,
          type: widget.type,
          isFocused: widget.id === currentFocusedId
        })),
        availableWidgets: ['timer', 'list', 'poll', 'randomiser', 'questions', 'image'],
        screenPosition: { x: 0, y: 0 }
      };

      // Process command through LLM service
      const commandResponse = await voiceCommandService.processCommand(transcript, context);

      // Execute the command
      if (commandResponse.command.action !== 'UNKNOWN' && commandResponse.command.action !== 'ERROR') {
        const executionResult = await voiceCommandExecutor.executeCommand(commandResponse);

        if (executionResult.success) {
          // Focus the newly created widget if applicable
          if (executionResult.widgetId) {
            setFocusedWidget(executionResult.widgetId);
          }

          return {
            ...commandResponse,
            success: true,
            feedback: {
              ...commandResponse.feedback,
              message: commandResponse.feedback.message || 'Command executed successfully'
            }
          };
        } else {
          console.error('Voice command execution failed:', executionResult.error);

          return {
            ...commandResponse,
            success: false,
            feedback: {
              message: executionResult.error || 'Failed to execute command',
              type: 'error' as const,
              shouldSpeak: true
            }
          };
        }
      } else {
        // Return the LLM response for unknown/error commands
        return commandResponse;
      }
    } catch (error) {
      console.error('Voice command processing failed:', error);

      return {
        success: false,
        command: {
          action: 'ERROR',
          target: 'unknown',
          parameters: {},
          confidence: 0
        },
        feedback: {
          message: error instanceof Error ? error.message : 'Failed to process voice command',
          type: 'error' as const,
          shouldSpeak: false
        }
      };
    }
  }, []);

  // Prevent swipe navigation
  useEffect(() => {
    window.history.pushState(null, '', window.location.href);
    const handlePopState = (e: PopStateEvent) => {
      window.history.pushState(null, '', window.location.href);
    };
    
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Handle board clicks for sticker mode
  const handleBoardClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (stickerMode && selectedStickerType) {
      const scrollContainer = document.querySelector('.board-scroll-container') as HTMLElement;
      
      if (!scrollContainer) {
        console.error('Could not find scroll container');
        return;
      }
      
      const scrollRect = scrollContainer.getBoundingClientRect();
      
      const clickX = e.clientX - scrollRect.left;
      const clickY = e.clientY - scrollRect.top;
      
      const liveScale = useWorkspaceStore.getState().scale;
      const boardX = (clickX + scrollContainer.scrollLeft) / liveScale;
      const boardY = (clickY + scrollContainer.scrollTop) / liveScale;
      
      // Center the sticker (actual rendered size: 150x150)
      const stickerWidth = 150;
      const stickerHeight = 150;
      const x = boardX - stickerWidth / 2;
      const y = boardY - stickerHeight / 2;
      
      // Add stamp widget at click position (stickers are stamps in this app)
      const widgetId = addWidget(WidgetType.STAMP, { x, y });
      
      updateWidgetState(widgetId, { stickerType: selectedStickerType });
      
      updateStickerMode(false);
    }
  };

  // Make sticker mode functions available globally for toolbar
  useEffect(() => {
    window.setStickerMode = (mode: boolean, type?: string | null) => {
      updateStickerMode(mode, type);
    };

    window.getStickerState = () => stickerStateRef.current;

    return () => {
      delete window.setStickerMode;
      delete window.getStickerState;
    };
  }, [updateStickerMode]);

  // Make voice control functions available globally for toolbar
  useEffect(() => {
    window.activateVoiceControl = () => {
      setIsVoiceControlActive(true);
    };

    window.getVoiceControlActive = () => isVoiceControlActive;

    return () => {
      delete window.activateVoiceControl;
      delete window.getVoiceControlActive;
    };
  }, [isVoiceControlActive]);
  
  return (
    <GlobalErrorBoundary>
      {screenTooSmall && !isDashboardMode ? (
        <SmallScreenWarning
          minWidth={MIN_SCREEN_WIDTH}
          scale={scale}
        />
      ) : (
        <SocketProvider>
          <SessionProvider>
            <ConfettiProvider>
              <ModalProvider>
              <HudProximityProvider active={!isDashboardMode || (windowMode === 'canvas' && isDashboardVisible)}>
                <div
                  className={`h-screen bg-[#f7f5f2] dark:bg-warm-gray-900 overflow-hidden relative ${
                    isDashboardMode ? `desktop-dashboard-root desktop-dashboard-root-${windowMode}` : ''
                  }`}
                >

          {isDashboardMode && (
            <>
              <CompactPanelHost dashboardTheme={dashboardTheme} windowMode={windowMode} />
              {windowMode === 'compact' && (
                <DesktopWindowControls
                  onOpenCanvas={() => requestWindowMode('canvas')}
                  compactLayout={compactLayout}
                  onCompactLayoutChange={setCompactLayout}
                />
              )}
            </>
          )}
          
          {/* Top Controls */}
          {(!isDashboardMode || (windowMode === 'canvas' && isDashboardVisible)) && (
          <div data-dashboard-chrome="true">
            <TopControls
              onSwitchToCompact={isDashboardMode && windowMode === 'canvas'
                ? () => requestWindowMode('compact')
                : undefined}
            />
          </div>
          )}
          
          {/* Sticker Mode Banner */}
          {stickerMode && (
            <div className="fixed top-4 left-1/2 transform -translate-x-1/2 z-[999] animate-in slide-in-from-top-2 duration-300">
              <div className="bg-gradient-to-r from-pink-500 via-purple-500 to-blue-500 text-white px-4 py-2 rounded-lg shadow-lg flex items-center gap-3 relative overflow-hidden">
                <div className="absolute inset-0 bg-white opacity-20 animate-pulse" />
                <div className="relative flex items-center gap-2">
                  <span className="text-xl animate-bounce">✨</span>
                  <div className="text-sm font-bold">
                    Sticker Mode Active - Click anywhere to place {selectedStickerType || 'a sticker'}!
                  </div>
                </div>
                <div className="relative text-xs opacity-90">
                  Press <kbd className="bg-white/20 px-1 rounded">S</kbd> or <kbd className="bg-white/20 px-1 rounded">Esc</kbd> to exit
                </div>
                <button
                  type="button"
                  onClick={() => {
                    updateStickerMode(false);
                  }}
                  className="ml-2 text-amber-200 hover:text-white transition-colors"
                  title="Exit sticker mode"
                >
                  ✕
                </button>
              </div>
            </div>
          )}
          
          {/* Main Board */}
          <div className="h-full relative overflow-hidden" data-board-area>
            {isDashboardMode && windowMode === 'compact' ? null : layoutFormat === 'column' ? (
              <ColumnBoard>
                <ColumnWidgetList />
              </ColumnBoard>
            ) : (
              <Board onBoardClick={handleBoardClick} stickerMode={stickerMode}>
                <CanvasWidgetList />
              </Board>
            )}
          </div>
          
          {/* Toolbar at bottom */}
          {(!isDashboardMode || (windowMode === 'canvas' && isDashboardVisible)) && (
          <>
          {/* While drawing, the drawing palette takes the widget bar's place. */}
          {!drawingOpen && (
          <div className="toolbar-container">
            <BottomBar onToggleLayout={handleToggleLayoutNarrow} />
          </div>
          )}

          {/* Web corner shortcuts are desktop-only; native chrome stays unchanged. */}
          {drawingOpen ? null : isNativeDesktop() ? (
            <>
            <a href="/about" data-dashboard-chrome="true" className="fixed bottom-2 left-2 text-xs text-warm-gray-400 dark:text-warm-gray-600 opacity-50 hover:opacity-100 select-none z-10 transition-opacity">
              {getReleaseLabel()}
            </a>
            <NarrowModeExitButton
              isNarrowScreen={isNarrowScreen}
              layoutFormat={layoutFormat}
              onToggleLayout={handleToggleLayoutNarrow}
            />
            </>
          ) : !isNarrowScreen && <WebAppCornerControls />}
          </>
          )}

          {(drawingOpen || inkShown) && (
            <React.Suspense fallback={null}>
              <DrawingOverlay />
            </React.Suspense>
          )}

          {/* Voice Control Interface */}
          {(voiceControlEnabled || isVoiceControlActive) && (
            <React.Suspense fallback={null}>
              <VoiceInterface
                isOpen={isVoiceControlActive}
                onClose={() => setIsVoiceControlActive(false)}
                onTranscriptComplete={handleVoiceCommand}
              />
            </React.Suspense>
          )}
              </div>
              </HudProximityProvider>
            </ModalProvider>
          </ConfettiProvider>
          </SessionProvider>
        </SocketProvider>
      )}
    </GlobalErrorBoundary>
  );
}

export default App;
