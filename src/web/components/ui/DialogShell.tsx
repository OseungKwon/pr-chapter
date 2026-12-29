import { forwardRef, type DialogHTMLAttributes, type HTMLAttributes } from 'react';
import { cn } from './cn';

export type DialogSize = 'sm' | 'md' | 'lg' | 'drawer';

export interface DialogShellProps extends DialogHTMLAttributes<HTMLDialogElement> {
  size?: DialogSize;
}

const SIZE_CLASSES: Record<DialogSize, string> = {
  sm: 'm-auto w-[min(468px,calc(100vw-32px))] rounded-xl',
  md: 'm-auto w-[min(540px,calc(100vw-32px))] rounded-xl',
  lg: 'm-auto w-[min(560px,calc(100vw-32px))] rounded-xl',
  drawer:
    'ml-auto my-0 mr-0 h-dvh max-h-dvh w-[min(460px,100vw)] rounded-none border-y-0 border-r-0',
};

export const DialogShell = forwardRef<HTMLDialogElement, DialogShellProps>(
  function DialogShell({ size = 'sm', className, ...props }, ref) {
    return (
      <dialog
        ref={ref}
        className={cn(
          'overflow-visible border border-border bg-elevated p-0 text-ink-primary shadow-[0_24px_64px_rgba(0,0,0,0.42)]',
          'backdrop:bg-black/52 backdrop:backdrop-blur-[3px]',
          SIZE_CLASSES[size],
          size === 'drawer' ? 'open:animate-[review-drawer-enter_200ms_cubic-bezier(0.16,1,0.3,1)]' : 'open:animate-[dialog-enter_180ms_cubic-bezier(0.16,1,0.3,1)]',
          className,
        )}
        {...props}
      />
    );
  },
);

export function DialogHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'flex items-center justify-between gap-3 border-b border-border-subtle px-5 py-[15px]',
        className,
      )}
      {...props}
    />
  );
}

export function DialogTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h2
      className={cn(
        'm-0 text-[15px] font-bold tracking-[-0.015em] text-ink-primary',
        className,
      )}
      {...props}
    />
  );
}

export function DialogBody({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('flex flex-col gap-4 px-5 pt-[18px] pb-5', className)}
      {...props}
    />
  );
}

export function DialogFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'flex items-center justify-end gap-2 border-t border-border-subtle px-5 py-3',
        className,
      )}
      {...props}
    />
  );
}
