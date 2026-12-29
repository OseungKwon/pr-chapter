import type { ButtonHTMLAttributes } from 'react';
import { cn } from './cn';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'done';
export type ButtonSize = 'sm' | 'md';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  iconOnly?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-accent border-accent text-accent-ink hover:bg-accent-hover hover:border-accent-hover disabled:bg-surface disabled:border-border disabled:text-ink-faint',
  secondary:
    'bg-surface border-border text-ink-primary hover:bg-hover hover:border-border-strong disabled:border-border-subtle disabled:text-ink-faint',
  ghost:
    'bg-transparent border-transparent text-ink-body hover:bg-surface hover:text-ink-primary disabled:text-ink-faint',
  done:
    'bg-success-soft border-transparent text-success hover:bg-success-soft hover:border-success disabled:text-ink-faint',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-[26px] px-2 text-sm gap-1.5',
  md: 'h-[30px] px-3 text-sm gap-1.5',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  iconOnly = false,
  className,
  type = 'button',
  ...props
}: ButtonProps) {
  const layout = iconOnly
    ? size === 'sm'
      ? 'h-[26px] w-[26px] p-0'
      : 'h-[30px] w-[30px] p-0'
    : SIZE_CLASSES[size];

  return (
    <button
      type={type}
      className={cn(
        'inline-flex shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-sm border font-semibold transition-colors duration-150 ease-[var(--ease-out-expo)] disabled:cursor-not-allowed',
        VARIANT_CLASSES[variant],
        layout,
        className,
      )}
      {...props}
    />
  );
}
