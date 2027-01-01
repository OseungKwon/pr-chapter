import { useEffect, useRef, useState } from 'react';
import { CheckIcon, ChevronDownIcon } from '@primer/octicons-react';
import { cn } from './ui';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  description?: string;
  disabled?: boolean;
}

interface CustomSelectProps<T extends string> {
  id: string;
  value: T;
  options: Array<SelectOption<T>>;
  onChange: (value: T) => void;
  menuPlacement?: 'bottom' | 'top';
}

export function CustomSelect<T extends string>({
  id,
  value,
  options,
  onChange,
  menuPlacement = 'bottom',
}: CustomSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const selected = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  return (
    <div className="relative w-full" ref={rootRef}>
      <button
        id={id}
        type="button"
        className="flex h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-border bg-canvas px-3 text-left text-md text-ink-primary transition-[border-color,background-color,box-shadow] duration-120 hover:border-border-strong focus-visible:border-border-strong focus-visible:shadow-[0_0_0_3px_var(--accent-soft)] focus-visible:outline-none aria-expanded:border-border-strong aria-expanded:shadow-[0_0_0_3px_var(--accent-soft)]"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="overflow-hidden text-ellipsis whitespace-nowrap">{selected?.label}</span>
        <ChevronDownIcon
          size={14}
          className={cn(
            'shrink-0 text-ink-muted transition-transform duration-120',
            open && 'rotate-180',
          )}
        />
      </button>

      {open && (
        <ul
          className={cn(
            'absolute inset-x-0 z-[80] m-0 flex max-h-[260px] list-none flex-col gap-0.5 overflow-y-auto rounded-lg border border-border-strong bg-elevated p-[5px] shadow-[0_12px_28px_rgba(0,0,0,0.38)]',
            menuPlacement === 'top' ? 'bottom-[calc(100%+5px)]' : 'top-[calc(100%+5px)]',
          )}
          role="listbox"
          aria-labelledby={id}
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <li key={opt.value} role="none">
                <button
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  disabled={opt.disabled}
                  className={cn(
                    'flex min-h-[34px] w-full cursor-pointer items-center gap-2 rounded-sm border border-transparent bg-transparent px-2.5 py-1.5 text-left text-md text-ink-primary transition-colors duration-120 hover:bg-hover disabled:cursor-not-allowed disabled:text-ink-faint disabled:hover:bg-transparent',
                    isSelected && 'bg-accent-soft font-semibold',
                  )}
                  onClick={() => {
                    if (opt.disabled) return;
                    onChange(opt.value);
                    setOpen(false);
                  }}
                >
                  <span
                    className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center text-accent"
                    aria-hidden="true"
                  >
                    {isSelected && <CheckIcon size={13} />}
                  </span>
                  <span className="flex min-w-0 flex-col gap-px">
                    <span className="leading-[1.35]">{opt.label}</span>
                    {opt.description && (
                      <span className="text-xs text-ink-muted">{opt.description}</span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
