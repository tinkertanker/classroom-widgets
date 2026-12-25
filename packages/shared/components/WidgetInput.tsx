import React, { forwardRef } from 'react';
import { cn, text, backgrounds, transitions, borderStyles } from '../utils/styles';

export const WidgetInput = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => {
    return (
      <input
        ref={ref}
        className={cn(
          borderStyles.input,
          borderStyles.focus,
          "px-3 py-2 outline-none",
          text.primary,
          text.placeholder,
          backgrounds.surface,
          transitions.colors,
          "w-full",
          className
        )}
        {...props}
      />
    );
  }
);

WidgetInput.displayName = 'WidgetInput';

export const WidgetTextarea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => {
    return (
      <textarea
        ref={ref}
        className={cn(
          borderStyles.input,
          borderStyles.focus,
          "px-3 py-2 outline-none",
          text.primary,
          text.placeholder,
          backgrounds.surface,
          transitions.colors,
          "w-full",
          className
        )}
        {...props}
      />
    );
  }
);

WidgetTextarea.displayName = 'WidgetTextarea';