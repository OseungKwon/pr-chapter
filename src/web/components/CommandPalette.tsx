import { useLanguage } from '../lib/i18n';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileCodeIcon,
  SearchIcon,
  StackIcon,
  XIcon,
} from '@primer/octicons-react';
import type { ReviewSession } from '../../shared/types';
import { Button, cn, DialogShell, ICON_SIZE } from './ui';

interface PaletteItem {
  id: string;
  kind: 'group' | 'file';
  title: string;
  subtitle: string;
  groupId: string;
  hunkId?: string;
}

interface CommandPaletteProps {
  open: boolean;
  session: ReviewSession;
  onClose: () => void;
  onSelect: (groupId: string, hunkId?: string) => void;
}

export function CommandPalette({ open, session, onClose, onSelect }: CommandPaletteProps) {
  const { t } = useLanguage();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  const items = useMemo<PaletteItem[]>(() => {
    const out: PaletteItem[] = [];
    for (const g of session.groups) {
      out.push({
        id: `g:${g.id}`,
        kind: 'group',
        title: g.title,
        subtitle: g.summary,
        groupId: g.id,
      });
      const hunkIds = [...g.logicHunkIds, ...g.testHunkIds, ...g.noiseHunkIds];
      for (const hid of hunkIds) {
        const h = session.hunks[hid];
        if (!h) continue;
        out.push({
          id: `h:${hid}`,
          kind: 'file',
          title: h.filePath,
          subtitle: `${g.title} · ${h.header}`,
          groupId: g.id,
          hunkId: hid,
        });
      }
    }
    return out;
  }, [session]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 14);
    return items
      .filter((item) => {
        if (item.title.toLowerCase().includes(q)) return true;
        if (item.subtitle.toLowerCase().includes(q)) return true;
        if (item.hunkId) {
          const h = session.hunks[item.hunkId];
          if (h?.lines.some((l) => l.content.toLowerCase().includes(q))) {
            return true;
          }
        }
        return false;
      })
      .slice(0, 18);
  }, [items, query, session.hunks]);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) {
      setQuery('');
      setSelectedIndex(0);
      el.showModal();
      requestAnimationFrame(() => inputRef.current?.focus());
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  const choose = (item: PaletteItem | undefined) => {
    if (!item) return;
    onSelect(item.groupId, item.hunkId);
    onClose();
  };

  return (
    <DialogShell
      ref={dialogRef}
      size="lg"
      className="mx-auto mt-[min(14vh,120px)] mb-auto"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div className="flex flex-col">
        <div className="flex items-center gap-2.5 border-b border-border-subtle px-4 py-[13px] text-ink-muted">
          <SearchIcon size={15} className="shrink-0" />
          <input
            ref={inputRef}
            type="text"
            className="flex-1 border-0 bg-transparent text-base text-ink-primary outline-none placeholder:text-ink-muted"
            aria-label={t('기능 그룹, 파일 경로, 코드 심볼 검색')}
            placeholder={t('기능 그룹, 파일 경로, 코드 심볼 검색...')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIndex((prev) => Math.min(prev + 1, Math.max(0, filtered.length - 1)));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIndex((prev) => Math.max(prev - 1, 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                choose(filtered[selectedIndex]);
              }
            }}
          />
          <Button variant="ghost" size="sm" iconOnly aria-label={t('닫기')} onClick={onClose}>
            <XIcon size={ICON_SIZE.md} />
          </Button>
        </div>

        <div className="flex max-h-[360px] flex-col gap-0.5 overflow-y-auto p-1.5" role="listbox" aria-label={t('검색 결과')}>
          {filtered.length === 0 ? (
            <div className="px-3 py-8 text-center text-md text-ink-muted">
              {t('일치하는 기능이나 파일이 없어요.')}
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={idx === selectedIndex}
                className={cn(
                  'flex w-full cursor-pointer items-start gap-2.5 rounded-md border-0 bg-transparent px-[11px] py-[9px] text-left text-inherit transition-colors duration-120 hover:bg-hover',
                  idx === selectedIndex && 'bg-hover',
                )}
                onMouseEnter={() => setSelectedIndex(idx)}
                onClick={() => choose(item)}
              >
                {item.kind === 'group' ? (
                  <StackIcon size={14} className="mt-0.5 shrink-0 text-accent" />
                ) : (
                  <FileCodeIcon size={14} className="mt-0.5 shrink-0 text-ink-muted" />
                )}
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="overflow-hidden text-ellipsis whitespace-nowrap text-md font-semibold text-ink-primary">
                    {item.title}
                  </span>
                  <span className="overflow-hidden text-ellipsis whitespace-nowrap text-xs text-ink-muted">
                    {item.subtitle}
                  </span>
                </div>
              </button>
            ))
          )}
        </div>
        <div
          className="flex items-center justify-end gap-3 rounded-b-[11px] border-t border-border-subtle bg-rail px-3.5 py-[9px] text-xs text-ink-muted"
          aria-hidden="true"
        >
          <span className="inline-flex items-center gap-1">
            <kbd className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[4px] border border-border bg-elevated px-1 font-mono text-[10px] text-ink-body">↑</kbd>
            <kbd className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[4px] border border-border bg-elevated px-1 font-mono text-[10px] text-ink-body">↓</kbd>
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[4px] border border-border bg-elevated px-1 font-mono text-[10px] text-ink-body">↵</kbd>
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[4px] border border-border bg-elevated px-1 font-mono text-[10px] text-ink-body">esc</kbd>
          </span>
        </div>
      </div>
    </DialogShell>
  );
}
