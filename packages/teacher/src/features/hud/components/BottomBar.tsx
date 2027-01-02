// BottomBar - The bottom HUD with widget launcher buttons

import React, { lazy, Suspense, useState, useEffect } from 'react';
import { clsx } from 'clsx';
import { FaBars, FaBug, FaMicrophone } from 'react-icons/fa6';
import { StackedStickersIcon } from './StackedStickersIcon';
import { useBottomBar } from '@shared/hooks/useWorkspace';
import { useCreateWidget } from '@shared/hooks/useWidget';
import { widgetRegistry } from '../../../services/WidgetRegistry';
import { WidgetCategory, WidgetType } from '@shared/types';
import WidgetButton from './WidgetButton';
import BottomBarMenu from './BottomBarMenu';
import WidgetLaunchpad from './WidgetLaunchpad';
import { useModal } from '../../../contexts/ModalContext';
import TrashZone from '../../board/components/TrashZone';
import LaunchpadIcon from './LaunchpadIcon';
import { useWorkspaceStore } from '../../../store/workspaceStore';
import { useHudProximityContext } from '@shared/hooks/useHudProximity';
import { hudProximity } from '@shared/utils/styles';
import { STICKER_MODE_CHANGE_EVENT } from '@shared/constants/events';
import { registerWidgetLauncherOpener } from '../../desktop/widgetLauncher';

const StickerPalette = lazy(() => import('./StickerPalette'));

// Default recent widgets if none are set
const defaultRecentWidgets = [
  WidgetType.RANDOMISER,
  WidgetType.TIMER,
  WidgetType.LIST,
  WidgetType.TASK_CUE,
  WidgetType.TRAFFIC_LIGHT
];

const getVisibleWidgetConfigs = (types: WidgetType[]) => types.flatMap((type) => {
  const config = widgetRegistry.get(type);

  if (!config || config.features?.hidden) {
    return [];
  }

  return [config];
});

const getStickerState = () => {
  const state = window.getStickerState?.();

  return {
    mode: state?.mode ?? false,
    type: state?.type ?? ''
  };
};

interface BottomBarProps {
  onToggleLayout: () => void;
}

const BottomBar: React.FC<BottomBarProps> = ({ onToggleLayout }) => {
  const { recentWidgets, voiceControlEnabled } = useBottomBar();
  const createWidget = useCreateWidget();
  const { showModal, hideModal } = useModal();
  const [showMenu, setShowMenu] = useState(false);
  const [{ mode: stickerMode, type: selectedStickerType }, setStickerState] = useState(getStickerState);
  const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
  const { isNear, registerHudElement } = useHudProximityContext();

  const setSelectedStickerType = (type: string) => {
    setStickerState((current) => ({
      ...current,
      type
    }));
  };

  // Ref callback for registering bottom HUD region
  const bottomRef = React.useCallback((node: HTMLDivElement | null) => {
    registerHudElement('bottom', node);
  }, [registerHudElement]);

  // Sync with sticker mode updates from App
  useEffect(() => {
    const syncStickerState = () => {
      setStickerState(getStickerState());
    };

    syncStickerState();
    window.addEventListener(STICKER_MODE_CHANGE_EVENT, syncStickerState);

    return () => window.removeEventListener(STICKER_MODE_CHANGE_EVENT, syncStickerState);
  }, []);

  // Add keyboard shortcut for debug launch all (only in development)
  useEffect(() => {
    if (process.env.NODE_ENV !== 'development') {
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      // Check for Cmd/Ctrl + Shift + D
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key === 'D') {
        e.preventDefault();
        handleDebugLaunchAll();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleAddWidget = React.useCallback((type: WidgetType) => {
    createWidget(type);
  }, [createWidget]);

  const handleShowMoreWidgets = React.useCallback(() => {
    if (stickerMode) {
      return;
    }

    showModal({
      title: 'Add Widget',
      content: (
        <WidgetLaunchpad
          onClose={hideModal}
          onSelectWidget={(type) => {
            handleAddWidget(type);
          }}
        />
      ),
      className: 'w-[calc(100%-2rem)] max-w-6xl bg-soft-white dark:bg-warm-gray-800 rounded-lg shadow-xl',
      noPadding: true
    });
  }, [handleAddWidget, hideModal, showModal, stickerMode]);

  useEffect(
    () => registerWidgetLauncherOpener(handleShowMoreWidgets, hideModal),
    [handleShowMoreWidgets, hideModal]
  );

  const handleShowStickers = () => {
    showModal({
      title: 'Place Stickers',
      content: (
        // As tall as the palette, so the dialog does not jump when it arrives.
        <Suspense fallback={<div className="h-[36rem]" />}>
          <StickerPalette
            selectedStickerType={selectedStickerType}
            setSelectedStickerType={setSelectedStickerType}
            setStickerMode={(mode, type) => {
              window.setStickerMode?.(mode, type ?? selectedStickerType);
            }}
            stickerMode={stickerMode}
            onClose={hideModal}
          />
        </Suspense>
      ),
      className: 'max-w-2xl bg-soft-white dark:bg-warm-gray-800 rounded-lg shadow-xl'
    });
  };

  const handleActivateVoiceControl = () => {
    window.activateVoiceControl?.();
  };

  // Debug function to launch all widgets
  const handleDebugLaunchAll = () => {
    const addWidget = useWorkspaceStore.getState().addWidget;
    const allWidgetTypes = widgetRegistry.getAll();

    // Grid configuration
    const MARGIN = 50; // Margin from edges
    const SPACING = 30; // Spacing between widgets
    const COLUMNS = 5; // Number of columns

    // Sort widgets by category for better organization
    // Typed as WidgetCategory so the order cannot drift from the enum values.
    const categoryOrder: (WidgetCategory | undefined)[] = [
      WidgetCategory.TEACHING_TOOLS,
      WidgetCategory.INTERACTIVE,
      WidgetCategory.FUN,
      WidgetCategory.NETWORKED,
      undefined
    ];
    const sortedWidgets = [...allWidgetTypes].sort((a, b) =>
      categoryOrder.indexOf(a.category) - categoryOrder.indexOf(b.category)
    );

    // Track row heights for proper vertical spacing
    let currentY = MARGIN;
    let rowMaxHeight = 0;
    let currentRow = -1;

    // Calculate positions for all widgets
    sortedWidgets.forEach((config, index) => {
      const row = Math.floor(index / COLUMNS);
      const col = index % COLUMNS;

      // Get the widget's default size
      const size = config.defaultSize || { width: 350, height: 350 };

      // Start new row if needed
      if (row !== currentRow) {
        currentY += rowMaxHeight + SPACING;
        rowMaxHeight = 0;
        currentRow = row;
      }

      // Track max height in current row
      rowMaxHeight = Math.max(rowMaxHeight, size.height);

      // Calculate position
      const x = MARGIN + col * (Math.max(size.width, 350) + SPACING);
      const y = currentY;

      // Add the widget at the calculated position. Widget IDs include a
      // random suffix, so synchronous adds are safe — staggered timers would
      // also pile up across repeated invocations and outlive unmount
      addWidget(config.type, { x, y });
    });

    // Calculate total area needed
    const totalWidth = MARGIN * 2 + COLUMNS * (350 + SPACING);
    const totalHeight = currentY + rowMaxHeight + MARGIN;

    // Show a notification
    showModal({
      title: 'Debug: All Widgets Launched',
      content: (
        <div className="p-4">
          <p className="text-warm-gray-700 dark:text-warm-gray-300">
            Launched {sortedWidgets.length} widgets in a grid layout.
          </p>
          <p className="text-sm text-warm-gray-600 dark:text-warm-gray-400 mt-2">
            Widgets are arranged in {COLUMNS} columns with {SPACING}px spacing.
          </p>
          <p className="text-sm text-warm-gray-600 dark:text-warm-gray-400 mt-1">
            Total area: {totalWidth} × {totalHeight} pixels
          </p>
          <div className="mt-3 text-xs text-warm-gray-500 dark:text-warm-gray-400">
            <p className="font-semibold">Widgets by category:</p>
            <ul className="mt-1 space-y-1">
              <li>• Teaching Tools: {sortedWidgets.filter(w => w.category === 'teaching_tools').length}</li>
              <li>• Interactive: {sortedWidgets.filter(w => w.category === 'interactive').length}</li>
              <li>• Fun: {sortedWidgets.filter(w => w.category === 'fun').length}</li>
              <li>• Networked: {sortedWidgets.filter(w => w.category === 'networked').length}</li>
            </ul>
          </div>
        </div>
      ),
      className: 'max-w-md bg-soft-white dark:bg-warm-gray-800 rounded-lg shadow-xl'
    });
  };

  // Use recent widgets for the toolbar, fallback to visible defaults
  const widgetsToShow = recentWidgets && recentWidgets.length > 0
    ? recentWidgets
    : defaultRecentWidgets;

  const recentConfigs = getVisibleWidgetConfigs(widgetsToShow);
  const toolbarWidgetConfigs = recentConfigs.length > 0
    ? recentConfigs
    : getVisibleWidgetConfigs(defaultRecentWidgets);

  return (
    <>
      <div
        ref={bottomRef}
        className={clsx(
          "toolbar-content relative inline-flex flex-col space-y-4 px-2 min-[540px]:px-4 pt-3 min-[540px]:pt-4 pb-2 max-w-full",
          hudProximity.peekWrapper(isNear.bottom || showMenu)
        )}
      >
        {/* Main widget buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Left section */}
          <div className="flex items-center gap-2 flex-shrink-0">
            {/* Trash icon (hidden on narrow screens) */}
            <div className="max-[540px]:hidden">
              <TrashZone />
            </div>

            {/* More widgets button */}
            <button
            type="button"
            onClick={handleShowMoreWidgets}
            className={clsx(
              'w-16 h-16 p-2 rounded-lg',
              'bg-gradient-to-br from-sage-50 to-sage-100',
              'dark:from-sage-900/20 dark:to-sage-800/30',
              'hover:from-sage-100 hover:to-sage-200',
              'dark:hover:from-sage-800/30 dark:hover:to-sage-700/40',
              'transition-all duration-300 transform hover:scale-110',
              'shadow-lg hover:shadow-xl',
              'flex flex-col items-center justify-center gap-1',
              'relative group',
              'border-2 border-sage-200 dark:border-sage-700',
              stickerMode ? 'opacity-50 cursor-not-allowed' : ''
            )}
            disabled={stickerMode}
            title="More widgets (⌘K)"
          >
            <div className="text-sage-700 dark:text-sage-300 group-hover:text-sage-800 dark:group-hover:text-sage-200 transition-colors duration-300 scale-100 max-[540px]:scale-90">
              <LaunchpadIcon size={30} />
            </div>
            <span className="text-xs max-[540px]:text-[10px] font-bold text-sage-700 dark:text-sage-300 group-hover:text-sage-800 dark:group-hover:text-sage-200 transition-colors duration-300">MORE</span>
            {/* Keyboard shortcut indicator */}
            <div className="absolute -bottom-1 -right-1 bg-sage-600 dark:bg-sage-500 text-white text-[9px] font-bold px-1 rounded opacity-0 group-hover:opacity-100 transition-opacity duration-200">
              {isMac ? '⌘K' : 'Ctrl+K'}
            </div>
          </button>

            {/* Separator */}
            <div className="w-px h-8 bg-warm-gray-300 dark:bg-warm-gray-600 max-[540px]:hidden" />
          </div>

          {/* Middle section - recent widget buttons */}
          <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide flex-1 min-w-0 max-[540px]:hidden">
            {toolbarWidgetConfigs.map((config) => (
              <WidgetButton
                key={config.type}
                config={config}
                onSelect={handleAddWidget}
                className={clsx(
                  stickerMode ? 'opacity-50 cursor-not-allowed' : '',
                  'flex-shrink-0'
                )}
              />
            ))}
          </div>

          {/* Right section */}
          <div className="flex flex-wrap items-center justify-end gap-2 flex-shrink-0">
            <div className="w-px h-8 bg-warm-gray-300 dark:bg-warm-gray-600 max-[540px]:hidden" />

            {/* Stickers button (hidden on narrow screens) */}
          <button
            type="button"
            onClick={handleShowStickers}
            className={clsx(
              'w-16 h-16 rounded-lg transition-all duration-200 group',
              'flex flex-col items-center justify-center gap-1',
              'max-[540px]:hidden',
              stickerMode
                ? 'bg-terracotta-500 text-white hover:bg-terracotta-600'
                : 'text-warm-gray-700 bg-white/50 dark:bg-warm-gray-700/50 dark:text-warm-gray-300 hover:bg-white/70 dark:hover:bg-warm-gray-600/70'
            )}
            title={stickerMode ? "Exit sticker mode" : "Enter sticker mode"}
          >

            <StackedStickersIcon
              className={clsx(
                "w-6 h-6 max-[540px]:w-5 max-[540px]:h-5 transform transition-transform duration-300 -translate-x-[5px]",
                stickerMode ? "scale-110" : "hover:scale-105"
              )}
              isActive={stickerMode}
            />
            <span className="text-xs max-[540px]:text-[10px] text-center leading-tight">Stickers</span>
          </button>

            {/* Voice Control button (Alpha feature) */}
            {voiceControlEnabled && (
              <button
                type="button"
                onClick={handleActivateVoiceControl}
                className={clsx(
                  'w-16 h-16 rounded-lg transition-all duration-200 group',
                  'flex flex-col items-center justify-center gap-1',
                  'text-warm-gray-700 bg-white/50 dark:bg-warm-gray-700/50 dark:text-warm-gray-300',
                  'hover:bg-sage-100 dark:hover:bg-sage-900/30',
                  'hover:text-sage-700 dark:hover:text-sage-300',
                  'max-[540px]:hidden',
                  'relative',
                  stickerMode ? 'opacity-50 cursor-not-allowed' : ''
                )}
                disabled={stickerMode}
                title={`Voice Control${isMac ? ' (⌘⌘)' : ' (Ctrl Ctrl)'}`}
              >
                <FaMicrophone className="text-lg max-[540px]:text-base" />
                <span className="text-xs max-[540px]:text-[10px] text-center leading-tight">Voice</span>
                {/* Keyboard shortcut indicator */}
                <div className="absolute -bottom-1 -right-1 bg-sage-600 dark:bg-sage-500 text-white text-[9px] font-bold px-1 rounded opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                  {isMac ? '⌘⌘' : 'Ctrl Ctrl'}
                </div>
              </button>
            )}

            {/* Debug button - only in development */}
            {process.env.NODE_ENV === 'development' && (
              <button
              type="button"
              onClick={handleDebugLaunchAll}
              className={clsx(
                'w-16 h-16 rounded-lg transition-all duration-200',
                'flex flex-col items-center justify-center gap-1',
                'text-warm-gray-700 dark:text-warm-gray-300',
                'bg-yellow-100 dark:bg-yellow-900/30',
                'hover:bg-yellow-200 dark:hover:bg-yellow-800/40',
                'max-[540px]:hidden',
                'border border-yellow-300 dark:border-yellow-700',
                'relative group'
              )}
              title="Debug: Launch all widgets in a grid (⌘⇧D)"
            >
              <FaBug className="text-lg max-[540px]:text-base text-yellow-600 dark:text-yellow-400" />
              <span className="text-xs max-[540px]:text-[10px] text-center leading-tight">Debug All</span>
              {/* Keyboard shortcut indicator */}
              <div className="absolute -bottom-1 -right-1 bg-yellow-600 dark:bg-yellow-500 text-white text-[9px] font-bold px-1 rounded opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                {isMac ? '⌘⇧D' : 'Ctrl+Shift+D'}
              </div>
            </button>
            )}

            {/* Menu button */}
            <div className="min-[540px]:relative">
              <button
              type="button"
              onClick={() => setShowMenu(!showMenu)}
              className="w-16 h-16 rounded-lg text-warm-gray-700 bg-white/50 dark:bg-warm-gray-700/50 dark:text-warm-gray-300 hover:bg-white/70 dark:hover:bg-warm-gray-600/70 transition-all duration-200 flex flex-col items-center justify-center gap-1"
              title="Menu"
            >
              <FaBars className="text-lg max-[540px]:text-base" />
              <span className="text-xs max-[540px]:text-[10px] text-center leading-tight">Menu</span>
            </button>

              {/* Menu dropdown */}
              {showMenu && (
                <BottomBarMenu onClose={() => setShowMenu(false)} onToggleLayout={onToggleLayout} />
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
};

export default BottomBar;
