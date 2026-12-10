import React from 'react';
import { cn } from '../../lib/utils';

export interface ChipProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'default' | 'success' | 'danger' | 'warning' | 'special' | 'muted';
  size?: 'sm' | 'md';
  dot?: boolean;
  pulse?: 'active' | 'waiting' | 'attention' | false;
}

export const Chip: React.FC<ChipProps> = ({
  children,
  className,
  variant = 'default',
  size = 'md',
  dot = false,
  pulse = false,
  ...props
}) => {
  const variantStyles = {
    default: 'bg-slate-50 text-slate-700 border-slate-200',
    success: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    danger: 'bg-red-50 text-red-700 border-red-200',
    warning: 'bg-amber-50 text-amber-800 border-amber-200',
    special: 'bg-[#E8F8EC] text-[#008F25] border-[#A7F3D0]',
    muted: 'bg-slate-100 text-slate-600 border-slate-200'
  };

  const dotStyles = {
    default: 'bg-slate-400',
    success: 'bg-emerald-500',
    danger: 'bg-red-500',
    warning: 'bg-amber-500',
    special: 'bg-[#00B52D]',
    muted: 'bg-slate-400'
  };

  const sizeStyles = {
    sm: 'px-2 py-0.5 text-[10px] tracking-[0.06em]',
    md: 'px-2.5 py-1 text-[11px] tracking-[0.07em]'
  };

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 font-medium rounded-md border font-mono select-none transition-colors duration-200',
        variantStyles[variant],
        sizeStyles[size],
        pulse === 'active' && 'etp-status-badge-active',
        className
      )}
      {...props}
    >
      {dot && (
        <span className="relative inline-flex w-2 h-2 items-center justify-center shrink-0" aria-hidden="true">
          {(pulse === 'active' || pulse === 'attention') && (
            <span
              className={cn(
                'absolute inset-0 rounded-full etp-status-ping',
                dotStyles[variant]
              )}
            />
          )}
          <span
            className={cn(
              'relative w-1.5 h-1.5 rounded-full',
              dotStyles[variant],
              pulse === 'waiting' && 'etp-status-breathe'
            )}
          />
        </span>
      )}
      <span>{children}</span>
    </span>
  );
};
