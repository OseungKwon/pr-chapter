import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from './cn';

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
  title?: string;
}

export interface SegmentedControlProps<T extends string> {
  value: T;
  options: Array<SegmentedOption<T>>;
  onChange: (value: T) => void;
  ariaLabel?: string;
  role?: 'tablist' | 'group';
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  className?: string;
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  role = 'group',
  size = 'sm',
  fullWidth = false,
  className,
}: SegmentedControlProps<T>) {
  const isTablist = role === 'tablist';
  return (
    <div
      role={role}
      aria-label={ariaLabel}
      className={cn(
        'inline-flex gap-0.5 rounded-md border border-border bg-subtle p-0.5',
        fullWidth && 'grid w-full bg-canvas p-1 gap-1',
        className,
      )}
      style={fullWidth ? { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` } : undefined}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role={isTablist ? 'tab' : undefined}
            aria-selected={isTablist ? active : undefined}
            aria-pressed={!isTablist ? active : undefined}
            disabled={opt.disabled}
            title={opt.title}
            onClick={() => onChange(opt.value)}
            className={cn(
              'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[4px] border-0 transition-colors disabled:cursor-not-allowed disabled:opacity-50',
              size === 'sm' ? 'px-[9px] py-[3px] text-xs' : 'h-7 px-2.5 text-xs',
              active
                ? 'bg-surface font-semibold text-ink-primary'
                : 'bg-transparent font-medium text-ink-muted hover:text-ink-primary',
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export interface EmptyStateProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  icon?: ReactNode;
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
  children,
  ...props
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-2 rounded-lg bg-rail px-6 py-8 text-center text-sm text-ink-muted',
        className,
      )}
      {...props}
    >
      {icon && <div className="text-ink-faint">{icon}</div>}
      {title && <div className="font-semibold text-ink-primary">{title}</div>}
      {description && <p className="m-0 max-w-[420px] text-xs leading-[1.5] text-ink-muted">{description}</p>}
      {children}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}
