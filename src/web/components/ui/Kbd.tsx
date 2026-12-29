import type { HTMLAttributes } from 'react';
import { cn } from './cn';

export type KbdSize = 'sm' | 'md';

export interface KbdProps extends HTMLAttributes<HTMLElement> {
  size?: KbdSize;
}

const SIZE_CLASSES: Record<KbdSize, string> = {
  sm: 'h-[18px] min-w-[18px] rounded-[4px] bg-elevated px-1 text-[10px] text-ink-body',
  md: 'h-[21px] min-w-[22px] rounded-[5px] bg-canvas px-1.5 text-xs text-ink-primary',
};

export function Kbd({ size = 'md', className, ...props }: KbdProps) {
  return (
    <kbd
      className={cn(
        'inline-flex shrink-0 items-center justify-center border border-border font-mono',
        SIZE_CLASSES[size],
        className,
      )}
      {...props}
    />
  );
}
