import React from 'react';
import { FaArrowRotateLeft } from 'react-icons/fa6';
import { cn, buttons } from '@shared/utils/styles';

interface ClearButtonProps {
  onClear: () => void;
  count?: number;
  label?: string;
  disabled?: boolean;
  variant?: 'reset' | 'clear';
  showText?: boolean;
  requireConfirmation?: boolean;
  confirmationMessage?: string;
}

/**
 * Reusable clear/reset button for widgets that need to clear data.
 * Supports different variants and optional confirmation dialogs.
 */
export const ClearButton: React.FC<ClearButtonProps> = ({
  onClear,
  count = 0,
  label,
  disabled = false,
  variant = 'clear',
  showText = true,
  requireConfirmation = false,
  confirmationMessage
}) => {
  const getIcon = () => variant === 'reset' || !showText ? <FaArrowRotateLeft className="text-xs" /> : null;

  const getDefaultLabel = () => label || (variant === 'reset' ? "Reset" : "Clear all");

  const handleClick = () => {
    if (requireConfirmation) {
      const message = confirmationMessage ||
        (variant === 'reset' ? 'Are you sure you want to reset this data?' :
         'Are you sure you want to clear all data?');

      if (window.confirm(message)) {
        onClear();
      }
    } else {
      onClear();
    }
  };

  if (count === 0 && !label) return null;

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={disabled}
      className={cn(buttons.primary, "px-3 py-1.5 text-sm", "disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5")}
      title={getDefaultLabel()}
    >
      {getIcon()}
      {showText && (
        <span>{getDefaultLabel()}</span>
      )}
    </button>
  );
};