import React from 'react';
import { FaPlay, FaPause } from 'react-icons/fa6';
import { cn, buttons } from '@shared/utils/styles';

interface PlayPauseButtonProps {
  isActive: boolean;
  onToggle: () => void;
  disabled?: boolean;
  activeLabel?: string;
  inactiveLabel?: string;
  showText?: boolean;
}

/**
 * Reusable play/pause toggle button for widgets that need start/stop functionality.
 * Handles the common pattern of toggling between active and inactive states.
 */
export const PlayPauseButton: React.FC<PlayPauseButtonProps> = ({
  isActive,
  onToggle,
  disabled = false,
  activeLabel = "Pause",
  inactiveLabel = "Start",
  showText = true
}) => {
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={disabled}
      className={cn(isActive ? buttons.danger : buttons.primary, "px-3 py-1.5 text-sm", "disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5")}
      title={isActive ? activeLabel : inactiveLabel}
    >
      {isActive ? <FaPause className="text-xs" /> : <FaPlay className="text-xs" />}
      {showText && (
        <span>{isActive ? activeLabel : inactiveLabel}</span>
      )}
    </button>
  );
};