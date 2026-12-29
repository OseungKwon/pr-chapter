import { useLanguage } from '../lib/i18n';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckIcon, PlusIcon, SearchIcon } from '@primer/octicons-react';
import { Button, Callout, cn, ICON_SIZE } from './ui';

export interface MetaOptionItem {
  value: string;
  label: string;
  color?: string;
  description?: string;
}

interface PrMetaPopoverProps {
  title: string;
  options: MetaOptionItem[];
  selectedValues: string[];
  loading: boolean;
  busyValue: string | null;
  error: string | null;
  onOpen: () => void;
  onToggle: (value: string, currentlySelected: boolean) => void;
}

export function PrMetaPopover({
  title,
  options,
  selectedValues,
  loading,
  busyValue,
  error,
  onOpen,
  onToggle,
}: PrMetaPopoverProps) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const selectedSet = useMemo(() => new Set(selectedValues), [selectedValues]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? options.filter(
          (opt) =>
            opt.label.toLowerCase().includes(q) ||
            opt.value.toLowerCase().includes(q) ||
            (opt.description?.toLowerCase().includes(q) ?? false),
        )
      : options;
    return [...list].sort((a, b) => {
      const aSel = selectedSet.has(a.value) ? 0 : 1;
      const bSel = selectedSet.has(b.value) ? 0 : 1;
      if (aSel !== bSel) return aSel - bSel;
      return a.label.localeCompare(b.label);
    });
  }, [options, query, selectedSet]);

  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => inputRef.current?.focus());
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  return (
    <div className="relative" ref={rootRef}>
      <Button
        variant="ghost"
        size="sm"
        iconOnly
        aria-label={t('{0} 편집', title)}
        title={t('{0} 편집', title)}
        aria-expanded={open}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) {
            setQuery('');
            onOpen();
          }
        }}
      >
        <PlusIcon size={ICON_SIZE.xs} />
      </Button>

      {open && (
        <div
          className="absolute right-0 top-[calc(100%+4px)] z-50 w-[248px] overflow-hidden rounded-md border border-border-strong bg-elevated shadow-[0_12px_28px_rgba(0,0,0,0.38)]"
          role="dialog"
          aria-label={t('{0} 편집', title)}
        >
          <div className="flex items-center gap-[7px] border-b border-border-subtle px-2.5 py-2">
            <SearchIcon size={12} className="shrink-0 text-ink-muted" />
            <input
              ref={inputRef}
              type="text"
              className="min-w-0 flex-1 border-0 bg-transparent text-xs text-ink-primary outline-none"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('{0} 검색...', title)}
              aria-label={t('{0} 검색...', title)}
            />
          </div>

          {error && (
            <Callout variant="danger" size="sm" className="rounded-none px-2.5 leading-[1.4]">
              {t(error)}
            </Callout>
          )}

          {loading && options.length === 0 ? (
            <div className="px-3 py-4 text-center text-xs text-ink-muted">
              {t('목록 불러오는 중...')}
            </div>
          ) : filtered.length === 0 ? (
            <div className="px-3 py-4 text-center text-xs text-ink-muted">
              {t('선택 가능한 항목이 없어요.')}
            </div>
          ) : (
            <ul
              className="m-0 flex max-h-[220px] list-none flex-col gap-0.5 overflow-y-auto p-1"
              role="listbox"
              aria-multiselectable="true"
            >
              {filtered.map((opt) => {
                const selected = selectedSet.has(opt.value);
                const busy = busyValue === opt.value;
                const hex = opt.color && /^[0-9a-f]{6}$/i.test(opt.color) ? `#${opt.color}` : '';
                return (
                  <li key={opt.value} role="none">
                    <button
                      type="button"
                      role="option"
                      aria-selected={selected}
                      disabled={busy}
                      className={cn(
                        'flex w-full cursor-pointer items-center gap-[7px] rounded-sm border-0 bg-transparent px-2 py-[7px] text-left text-xs text-ink-body transition-colors duration-120 hover:bg-hover hover:text-ink-primary disabled:cursor-wait disabled:opacity-50',
                        selected && 'font-semibold text-ink-primary',
                      )}
                      onClick={() => onToggle(opt.value, selected)}
                    >
                      <span
                        className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center text-accent"
                        aria-hidden="true"
                      >
                        {selected && <CheckIcon size={12} />}
                      </span>
                      {hex && (
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: hex }}
                          aria-hidden="true"
                        />
                      )}
                      <span className="flex min-w-0 flex-col gap-px">
                        <span className="truncate">{opt.label}</span>
                        {opt.description && (
                          <span className="overflow-hidden text-ellipsis whitespace-nowrap text-xs font-normal text-ink-muted">
                            {opt.description}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
