import React from 'react';
import { PlayPauseButton } from './PlayPauseButton';
import { SettingsButton } from './SettingsButton';
import { ClearButton } from './ClearButton';
import { WidgetControlBar } from './WidgetControlBar';

interface NetworkedWidgetControlBarProps {
  isActive: boolean;
  isReady: boolean;
  onToggleActive: () => void;
  onSettings?: () => void;
  onClear?: () => void;
  clearCount?: number;
  clearLabel?: string;
  showClear?: boolean;
  activeLabel?: string;
  inactiveLabel?: string;
  disabled?: boolean;
  clearVariant?: 'reset' | 'clear';
  requireClearConfirmation?: boolean;
  clearConfirmationMessage?: string;
  /** Custom content rendered before the Settings button */
  rightContent?: React.ReactNode;
}

/**
 * Pre-configured control bar for networked widgets (Poll, Questions, RT Feedback).
 * Combines the most common control patterns: play/pause, settings, and clear.
 */
export const NetworkedWidgetControlBar: React.FC<NetworkedWidgetControlBarProps> = ({
  isActive,
  isReady,
  onToggleActive,
  onSettings,
  onClear,
  clearCount = 0,
  clearLabel,
  showClear = true,
  activeLabel,
  inactiveLabel,
  disabled = false,
  clearVariant = 'clear',
  requireClearConfirmation = false,
  clearConfirmationMessage,
  rightContent
}) => {
  return (
    <WidgetControlBar>
      <div className="flex items-center gap-2">
        <PlayPauseButton
          isActive={isActive}
          onToggle={onToggleActive}
          disabled={disabled || !isReady}
          activeLabel={activeLabel}
          inactiveLabel={inactiveLabel}
          showText={false}
        />

        {showClear && onClear && (
          <ClearButton
            onClear={onClear}
            count={clearCount}
            label={clearLabel}
            disabled={disabled || !isReady}
            variant={clearVariant}
            requireConfirmation={requireClearConfirmation}
            confirmationMessage={clearConfirmationMessage}
            showText={false}
          />
        )}
      </div>

      <div className="flex items-center gap-2">
        {rightContent}
        {onSettings && (
          <SettingsButton
            onClick={onSettings}
            disabled={disabled || !isReady}
          />
        )}
      </div>
    </WidgetControlBar>
  );
};
