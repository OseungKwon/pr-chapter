import { useEffect, useMemo, useRef, useState } from 'react';
import { FileCode2, Layers, Search, X } from 'lucide-react';
import type { ReviewSession } from '../../shared/types';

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
    <dialog
      ref={dialogRef}
      className="source-dialog palette-dialog"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div className="palette-inner">
        <div className="palette-search-row">
          <Search size={15} strokeWidth={1.75} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          <input
            ref={inputRef}
            type="text"
            className="palette-input"
            placeholder="기능 그룹, 파일 경로, 코드 심볼 검색..."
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
          <button type="button" className="icon-btn" aria-label="닫기" onClick={onClose}>
            <X size={15} strokeWidth={1.75} />
          </button>
        </div>

        <div className="palette-results" role="listbox" aria-label="검색 결과">
          {filtered.length === 0 ? (
            <div className="palette-empty">일치하는 기능이나 파일이 없습니다.</div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={idx === selectedIndex}
                className={`palette-item${idx === selectedIndex ? ' active' : ''}`}
                onMouseEnter={() => setSelectedIndex(idx)}
                onClick={() => choose(item)}
              >
                {item.kind === 'group' ? (
                  <Layers size={14} strokeWidth={1.75} className="palette-icon-group" />
                ) : (
                  <FileCode2 size={14} strokeWidth={1.75} className="palette-icon-file" />
                )}
                <div className="palette-item-text">
                  <span className="palette-item-title">{item.title}</span>
                  <span className="palette-item-sub">{item.subtitle}</span>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </dialog>
  );
}
