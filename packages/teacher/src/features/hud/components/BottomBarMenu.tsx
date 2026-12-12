// BottomBarMenu - Dropdown menu for bottom bar settings

import React, { useRef, useEffect, useState } from 'react';
import {
  FaRotateLeft,
  FaMoon,
  FaSun,
  FaCircle,
  FaShapes,
  FaBrush,
  FaGripLines,
  FaMountain,
  FaWater,
  FaCircleInfo,
  FaLaptop,
  FaMicrophone,
  FaTableColumns,
  FaPalette,
  FaChevronRight,
  FaChevronDown,
  FaLink
} from 'react-icons/fa6';
import { clsx } from 'clsx';
import { useWorkspace, useTheme } from '@shared/hooks/useWorkspace';
import { useWorkspaceStore } from '../../../store/workspaceStore';
import { useWidgets } from '@shared/hooks/useWidget';
import { isDesktopDashboardMode } from '@shared/utils/dashboardMode';
import { isNativeDesktop } from '@shared/utils/nativeBridge';
import { BackgroundType } from '@shared/types';
import { dropdownContainer, zIndex } from '@shared/utils/styles';
import { MenuItem, MenuDivider, MenuSectionHeader } from '../../../components/ui';
import { useModal } from '../../../contexts/ModalContext';
import LinkShortenerSettings from '../../../components/settings/LinkShortenerSettings';
import { getReleaseLabel } from '../../../version';
import { scenes } from '../../board/scenes';

const patterns = [
  { type: BackgroundType.GEOMETRIC, name: 'Geometric', icon: FaShapes },
  { type: BackgroundType.GRADIENT, name: 'Gradient', icon: FaBrush },
  { type: BackgroundType.LINES, name: 'Lines', icon: FaGripLines },
  { type: BackgroundType.DOTS, name: 'Dots', icon: FaCircle },
  { type: BackgroundType.LOWPOLY, name: 'Low Poly', icon: FaMountain },
  { type: BackgroundType.SEAWAVE, name: 'Sea Wave', icon: FaWater },
];

interface BottomBarMenuProps {
  onClose: () => void;
  onToggleLayout: () => void;
}

const BottomBarMenu: React.FC<BottomBarMenuProps> = ({ onClose, onToggleLayout }) => {
  const { background, setBackground } = useWorkspace();
  const { theme, toggleTheme } = useTheme();
  const { removeAll } = useWidgets();
  const menuRef = useRef<HTMLDivElement>(null);
  const { showModal, hideModal } = useModal();
  const bottomBar = useWorkspaceStore((state) => state.bottomBar);
  const updateBottomBar = useWorkspaceStore((state) => state.updateBottomBar);

  const layoutFormat = useWorkspaceStore((state) => state.layoutFormat);
  const voiceControlEnabled = bottomBar.voiceControlEnabled ?? false;
  // In the macOS overlay the theme follows the system appearance, so a manual
  // toggle here would just get reverted on the next appearance change.
  const isDashboardMode = isDesktopDashboardMode();

  const handleToggleVoiceControl = () => {
    updateBottomBar({ voiceControlEnabled: !voiceControlEnabled });
  };

  const handleToggleLayout = () => {
    onToggleLayout();
  };

  const handleOpenLinkShortener = () => {
    onClose();
    showModal({
      title: 'Link Shortener',
      content: <LinkShortenerSettings onClose={hideModal} />
    });
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        onClose();
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [onClose]);

  const handleReset = () => {
    if (window.confirm('Are you sure you want to clear all widgets?')) {
      removeAll();
      onClose();
    }
  };

  const [showBackgrounds, setShowBackgrounds] = useState(false);

  const handleBackgroundChange = (type: BackgroundType) => {
    setBackground(type);
    onClose();
  };

  // Toggle switch component for voice control
  const VoiceToggle = (
    <div
      className={clsx(
        'ml-auto w-9 h-5 rounded-full transition-colors duration-200 relative',
        voiceControlEnabled
          ? 'bg-sage-500 dark:bg-sage-600'
          : 'bg-warm-gray-300 dark:bg-warm-gray-600'
      )}
    >
      <div
        className={clsx(
          'absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform duration-200',
          voiceControlEnabled ? 'translate-x-4' : 'translate-x-0.5'
        )}
      />
    </div>
  );

  return (
    <div
      ref={menuRef}
      role="menu"
      className={clsx(
        'absolute right-4 bottom-16 min-w-[200px] py-2 pointer-events-auto',
        'max-[540px]:right-1/2 max-[540px]:translate-x-1/2 max-[540px]:bottom-[72px]',
        'max-h-[calc(100dvh-5rem)] !overflow-y-auto overscroll-contain',
        showBackgrounds && 'w-[min(300px,calc(100vw-2rem))]',
        dropdownContainer,
        zIndex.hudDropdown
      )}
    >
      {/* Theme Toggle - hidden in the macOS overlay where the system drives it */}
      {!isDashboardMode && (
        <MenuItem
          onClick={toggleTheme}
          icon={theme === 'light' ? FaMoon : FaSun}
        >
          {theme === 'light' ? 'Dark Mode' : 'Light Mode'}
        </MenuItem>
      )}

      {/* Layout Format Toggle */}
      <MenuItem
        onClick={handleToggleLayout}
        icon={FaTableColumns}
        rightContent={
          <div
            className={clsx(
              'ml-auto w-9 h-5 rounded-full transition-colors duration-200 relative',
              layoutFormat === 'column'
                ? 'bg-sage-500 dark:bg-sage-600'
                : 'bg-warm-gray-300 dark:bg-warm-gray-600'
            )}
          >
            <div
              className={clsx(
                'absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform duration-200',
                layoutFormat === 'column' ? 'translate-x-4' : 'translate-x-0.5'
              )}
            />
          </div>
        }
      >
        Column Layout
      </MenuItem>

      <MenuDivider />

      {/* Background Options (collapsible) */}
      <MenuItem
        onClick={() => setShowBackgrounds(!showBackgrounds)}
        aria-expanded={showBackgrounds}
        icon={FaPalette}
        rightContent={showBackgrounds ? <FaChevronDown className="w-3 h-3 text-warm-gray-400" /> : <FaChevronRight className="w-3 h-3 text-warm-gray-400" />}
      >
        Background
      </MenuItem>

      {showBackgrounds && (
        <div className="text-warm-gray-700 dark:text-warm-gray-200">
          <div className="grid grid-cols-3 gap-3 px-4 pt-2">
            {scenes.map(({ type, name, light, dark }) => (
              <button
                key={type}
                type="button"
                aria-pressed={background === type}
                onClick={() => handleBackgroundChange(type)}
                className="group text-xs font-medium aria-pressed:font-bold"
              >
                <span className={clsx(
                  'block overflow-hidden rounded-md mb-1 group-hover:ring-2 ring-sage-500',
                  background === type && 'ring-2 ring-offset-2 dark:ring-offset-warm-gray-800'
                )}>
                  <img src={light.thumbnail} alt="" className="w-full aspect-video dark:hidden" />
                  <img src={dark.thumbnail} alt="" className="w-full aspect-video hidden dark:block" />
                </span>
                {name}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 px-4 py-2 text-sm cursor-pointer motion-reduce:hidden">
            <input type="checkbox" className="accent-sage-600 w-4 h-4" checked={bottomBar.sceneMotion ?? false}
              onChange={event => updateBottomBar({ sceneMotion: event.target.checked })} />
            Animate scenes
          </label>
          <MenuDivider />
          <div className="grid grid-cols-2">
            {patterns.map(({ type, name, icon }) => (
              <MenuItem key={type} icon={icon} aria-pressed={background === type}
                className="aria-pressed:font-bold aria-pressed:bg-sage-100 dark:aria-pressed:bg-warm-gray-700"
                onClick={() => handleBackgroundChange(type)}>
                {name}
              </MenuItem>
            ))}
          </div>
        </div>
      )}

      <MenuDivider />

      {/* Actions */}
      <MenuItem
        onClick={handleReset}
        icon={FaRotateLeft}
        variant="danger"
      >
        Reset Workspace
      </MenuItem>

      <MenuDivider />

      {/* Integrations */}
      {isDashboardMode && (
        <>
          <MenuItem onClick={handleOpenLinkShortener} icon={FaLink}>
            Link Shortener…
          </MenuItem>
          <MenuDivider />
        </>
      )}

      {/* Alpha Features */}
      <MenuSectionHeader>Alpha Features</MenuSectionHeader>

      <MenuItem
        onClick={handleToggleVoiceControl}
        icon={FaMicrophone}
        rightContent={VoiceToggle}
      >
        Voice Control
      </MenuItem>

      <MenuDivider />

      {!isDashboardMode && (
        <a
          href="/about#desktop"
          target="_blank"
          rel="noopener noreferrer"
          onClick={onClose}
          className="w-full flex items-center px-4 py-2 text-sm text-warm-gray-700 dark:text-warm-gray-300 hover:bg-warm-gray-100 dark:hover:bg-warm-gray-700 transition-colors"
        >
          <FaLaptop className="mr-3 w-4 h-4 flex-shrink-0" />
          <span className="flex-1 text-left">Get desktop apps</span>
        </a>
      )}

      {/* About Link */}
      <a
        href="/about"
        onClick={onClose}
        className="w-full flex items-center px-4 py-2 text-sm text-warm-gray-700 dark:text-warm-gray-300 hover:bg-warm-gray-100 dark:hover:bg-warm-gray-700 transition-colors"
      >
        <FaCircleInfo className="mr-3 w-4 h-4 flex-shrink-0" />
        <span className="flex-1 text-left">About</span>
      </a>
      {!isNativeDesktop() && (
        <>
          <MenuDivider />
          <p className="px-4 py-1 text-xs text-warm-gray-500 dark:text-warm-gray-400 select-text">
            {getReleaseLabel()}
          </p>
        </>
      )}
    </div>
  );
};

export default BottomBarMenu;
