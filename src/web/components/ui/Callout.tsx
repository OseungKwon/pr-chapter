import type { HTMLAttributes } from 'react';
import { cn } from './cn';

export type CalloutVariant = 'neutral' | 'accent' | 'success' | 'warn' | 'danger';
export type CalloutSize = 'sm' | 'md';

export interface CalloutProps extends HTMLAttributes<HTMLDivElement> {
  variant?: CalloutVariant;
  size?: CalloutSize;
}

const VARIANT_CLASSES: Record<CalloutVariant, string> = {
  neutral: 'bg-subtle text-ink-body',
  accent: 'bg-accent-soft text-ink-primary',
  success: 'bg-success-soft text-success',
  warn: 'bg-warn-soft text-warn',
  danger: 'bg-danger-soft text-danger',
};

const SIZE_CLASSES: Record<CalloutSize, string> = {
  sm: 'px-3 py-2 text-xs leading-[1.45]',
  md: 'p-3 text-sm leading-[1.5]',
};

export function Callout({
  variant = 'neutral',
  size = 'md',
  className,
  ...props
}: CalloutProps) {
  return (
    <div
      className={cn(
        'rounded-md',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className,
      )}
      {...props}
    />
  );
}
