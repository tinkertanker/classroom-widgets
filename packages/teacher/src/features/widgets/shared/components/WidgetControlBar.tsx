import React from 'react';
import { cn, widgetControls } from '@shared/utils/styles';

interface WidgetControlBarProps {
  children: React.ReactNode;
  className?: string;
  justify?: string;
}

/**
 * Base control bar component that provides consistent layout and styling
 * for all widget control bars. Uses the standard widgetControls styling.
 */
export const WidgetControlBar: React.FC<WidgetControlBarProps> = ({
  children,
  className,
  justify = "justify-between"
}) => {
  return (
    <div data-widget-controls className={cn(widgetControls, "gap-2", justify, className)}>
      {children}
    </div>
  );
};
