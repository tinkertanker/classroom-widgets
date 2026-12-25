// Reusable Card component for consistent widget styling

import React, { HTMLAttributes, forwardRef } from 'react';
import { clsx } from 'clsx';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'bordered';
}

const Card = forwardRef<HTMLDivElement, CardProps>(
  (
    {
      variant = 'default',
      className,
      children,
      ...props
    },
    ref
  ) => {
    const baseClasses = 'flex flex-col bg-soft-white dark:bg-warm-gray-800 rounded-lg transition-all duration-200 p-4 h-full';
    
    const variantClasses = {
      default: 'shadow-sm',
      bordered: 'border border-warm-gray-200 dark:border-warm-gray-700'
    };
    
    const classes = clsx(baseClasses, variantClasses[variant], className);
    
    return (
      <div ref={ref} className={classes} {...props}>
        {children}
      </div>
    );
  }
);

Card.displayName = 'Card';

export default Card;
