import { forwardRef, type InputHTMLAttributes } from 'react';
import { cn } from './cn';

export type InputSize = 'sm' | 'md';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  inputSize?: InputSize;
}

const SIZE_CLASSES: Record<InputSize, string> = {
  sm: 'h-8 px-2.5 text-sm',
  md: 'h-9 px-3 text-md',
};

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { inputSize = 'md', className, type = 'text', ...props },
  ref,
) {
  return (
    <input
      ref={ref}
      type={type}
      className={cn(
        'w-full rounded-md border border-border bg-canvas text-ink-primary transition-[border-color,background-color,box-shadow] duration-120 placeholder:text-ink-faint hover:border-border-strong focus:border-border-strong focus:shadow-[0_0_0_3px_var(--accent-soft)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60',
        SIZE_CLASSES[inputSize],
        className,
      )}
      {...props}
    />
  );
});
