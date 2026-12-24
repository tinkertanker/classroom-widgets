// HudButton - Glass-morphism button for HUD elements

import React, { forwardRef, ButtonHTMLAttributes } from 'react';
import { clsx } from 'clsx';
import { hudContainer, hudButtonIcon, hudButtonIconSmall } from '@shared/utils/styles';

export interface HudButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Icon component to display */
  icon: React.ComponentType<{ className?: string }>;
}

const HudButton = forwardRef<HTMLButtonElement, HudButtonProps>(
  (
    {
      icon: Icon,
      className,
      type = 'button',
      ...props
    },
    ref
  ) => {
    return (
      <button
        ref={ref}
        // oxlint-disable-next-line react/button-has-type -- defaults to 'button' (verified by Button.test.tsx)
        type={type}
        className={clsx(
          hudContainer.button,
          'px-3',
          className
        )}
        {...props}
      >
        <Icon className={hudButtonIcon} />
      </button>
    );
  }
);

HudButton.displayName = 'HudButton';

export default HudButton;

// Also export a HudButtonGroup for grouped controls (like zoom)
export interface HudButtonGroupProps {
  children: React.ReactNode;
  className?: string;
}

export const HudButtonGroup: React.FC<HudButtonGroupProps> = ({ children, className }) => (
  <div className={clsx(hudContainer.group, className)}>
    {children}
  </div>
);

// Inner button for HudButtonGroup (no background, just icon)
export interface HudGroupButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: React.ComponentType<{ className?: string }>;
  children?: React.ReactNode;
}

export const HudGroupButton = forwardRef<HTMLButtonElement, HudGroupButtonProps>(
  ({ icon: Icon, children, className, type = 'button', ...props }, ref) => (
    <button
      ref={ref}
      // oxlint-disable-next-line react/button-has-type -- defaults to 'button' (verified by Button.test.tsx)
      type={type}
      className={clsx(
        "p-1.5 rounded",
        "hover:bg-warm-gray-200 dark:hover:bg-warm-gray-700",
        "transition-colors",
        className
      )}
      {...props}
    >
      {Icon && <Icon className={hudButtonIconSmall} />}
      {children}
    </button>
  )
);

HudGroupButton.displayName = 'HudGroupButton';
