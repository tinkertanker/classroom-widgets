import React from 'react';
import { FaDice, FaRotate, FaGear, FaDharmachakra, FaBars } from 'react-icons/fa6';
import { WidgetControlBar } from './WidgetControlBar';
import { cn, buttons } from '@shared/utils/styles';

const iconButton = "p-2 hover:bg-warm-gray-100 dark:hover:bg-warm-gray-700 rounded transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sage-500";
const iconStyle = "text-warm-gray-600 dark:text-warm-gray-400 hover:text-warm-gray-700 dark:hover:text-warm-gray-300 text-sm";

interface RandomiserControlBarProps {
  buttonSettings: 'normal' | 'result';
  isLoading: boolean;
  result: string;
  removedChoices: string[];
  onRandomise: () => void;
  onRemoveResult: () => void;
  onSettings: () => void;
  isWheel: boolean;
  onToggleWheel: () => void;
}

/**
 * Specialized control bar for the Randomiser widget with its dual-mode functionality.
 * Handles both the normal randomise state and the result display state.
 */
export const RandomiserControlBar: React.FC<RandomiserControlBarProps> = ({
  buttonSettings,
  isLoading,
  result,
  removedChoices,
  onRandomise,
  onRemoveResult,
  onSettings,
  isWheel,
  onToggleWheel
}) => {
  return (
    <WidgetControlBar>
      {buttonSettings === 'normal' ? (
        <button
          type="button"
          className={cn(buttons.primary, "px-3 py-1.5 text-sm disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5")}
          onClick={onRandomise}
          disabled={isLoading}
        >
          <FaDice className="text-xs" />
          Randomise!!
        </button>
      ) : (
        <div className="flex items-center gap-2">
          <button
            type="button"
            className={cn(buttons.danger, "px-3 py-1.5 text-sm disabled:opacity-50 disabled:cursor-not-allowed")}
            onClick={onRemoveResult}
            disabled={isLoading || removedChoices.includes(result)}
          >
            {removedChoices.includes(result) ? "Already removed" : "Remove option"}
          </button>

          <button
            type="button"
            disabled={isLoading}
            className={cn(buttons.primary, "px-3 py-1.5 text-sm disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5")}
            onClick={onRandomise}
          >
            <FaRotate className="text-xs" />
            Again!
          </button>
        </div>
      )}

      <div className="flex items-center">
        <button
          type="button"
          className={cn(iconButton, "disabled:opacity-50 disabled:cursor-not-allowed")}
          onClick={onToggleWheel}
          disabled={isLoading}
          title={isWheel ? 'Show as a reel' : 'Show as a 3D wheel'}
        >
          {isWheel ? <FaBars className={iconStyle} /> : <FaDharmachakra className={iconStyle} />}
        </button>
        <button type="button" className={iconButton} onClick={onSettings} title="Settings">
          <FaGear className={iconStyle} />
        </button>
      </div>
    </WidgetControlBar>
  );
};
