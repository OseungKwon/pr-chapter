import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from './cn';

export interface FieldProps extends HTMLAttributes<HTMLDivElement> {
  label?: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
}

export function Field({ label, htmlFor, hint, className, children, ...props }: FieldProps) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)} {...props}>
      {label !== undefined && (
        <label htmlFor={htmlFor} className="text-sm font-medium text-ink-muted">
          {label}
        </label>
      )}
      {children}
      {hint !== undefined && (
        <span className="text-xs leading-[1.45] text-ink-faint">{hint}</span>
      )}
    </div>
  );
}

export function FieldLabel({
  className,
  ...props
}: HTMLAttributes<HTMLLabelElement> & { htmlFor?: string }) {
  return (
    <label
      className={cn('text-sm font-medium text-ink-muted', className)}
      {...props}
    />
  );
}
