import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

interface TooltipProps {
  label: ReactNode;
  children: ReactNode;
  align?: 'center' | 'right' | 'left';
  side?: 'top' | 'bottom';
  className?: string;
  contentClassName?: string;
}

export function Tooltip({
  label,
  children,
  align = 'center',
  side = 'top',
  className,
  contentClassName,
}: TooltipProps) {
  return (
    <span className={cn('group/tip relative inline-flex shrink-0 items-center', className)}>
      {children}
      <span
        role="tooltip"
        className={cn(
          'pointer-events-none invisible absolute z-40 w-max max-w-[260px] rounded-md border border-border bg-elevated px-2 py-1 text-[11px] leading-snug font-normal whitespace-pre-line text-ink-primary opacity-0 shadow-md transition-opacity duration-120 group-hover/tip:visible group-hover/tip:opacity-100',
          side === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5',
          align === 'center' && 'left-1/2 -translate-x-1/2',
          align === 'right' && 'right-0',
          align === 'left' && 'left-0',
          contentClassName,
        )}
      >
        {label}
      </span>
    </span>
  );
}
