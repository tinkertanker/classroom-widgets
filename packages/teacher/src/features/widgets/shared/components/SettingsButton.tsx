import React from 'react';
import { FaGear } from 'react-icons/fa6';
import { cn } from '@shared/utils/styles';

interface SettingsButtonProps {
  onClick: () => void;
  disabled?: boolean;
  title?: string;
}

/**
 * Reusable settings button that opens configuration modals or panels.
 * Consistent styling and behavior across all widgets.
 */
export const SettingsButton: React.FC<SettingsButtonProps> = ({
  onClick,
  disabled = false,
  title = "Settings"
}) => {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn("p-2", "text-warm-gray-500 hover:text-warm-gray-700 dark:text-warm-gray-400 dark:hover:text-warm-gray-200", "hover:bg-warm-gray-100 dark:hover:bg-warm-gray-700 rounded transition-colors", "disabled:opacity-50 disabled:cursor-not-allowed")}
      title={title}
    >
      <FaGear className="text-base" />
    </button>
  );
};