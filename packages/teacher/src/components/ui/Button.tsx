// Reusable Button component with consistent styling

import React, { ButtonHTMLAttributes, forwardRef } from 'react';
import { clsx } from 'clsx';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary';
  icon?: React.ReactNode;
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'primary',
      icon,
      className,
      children,
      disabled,
      type = 'button',
      ...props
    },
    ref
  ) => {
    const baseClasses = 'inline-flex items-center justify-center font-medium transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-offset-2 px-3 py-1.5 text-sm rounded';
    
    const variantClasses = {
      primary: 'bg-sage-500 hover:bg-sage-600 text-white focus:ring-sage-500',
      secondary: 'bg-terracotta-500 hover:bg-terracotta-600 text-white focus:ring-terracotta-500'
    };
    
    const disabledClasses = 'opacity-50 cursor-not-allowed';
    
    const classes = clsx(baseClasses, variantClasses[variant], { [disabledClasses]: disabled }, className);
    
    return (
      <button
        ref={ref}
        // oxlint-disable-next-line react/button-has-type -- defaults to 'button' (verified by Button.test.tsx)
        type={type}
        className={classes}
        disabled={disabled}
        {...props}
      >
        {icon && <span className="mr-2">{icon}</span>}
        {children}
      </button>
    );
  }
);

Button.displayName = 'Button';

export default Button;
