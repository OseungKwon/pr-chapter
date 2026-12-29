import type { MouseEvent } from 'react';
import type { ViewMode } from '../../../shared/types';

export interface ActiveSymbolHint {
  name: string;
  note: string;
  lineKey?: string;
  floating: boolean;
  x: number;
  y: number;
}

export function resolveSymbolHintFromMouseOver(
  e: MouseEvent<HTMLDivElement>,
  viewMode: ViewMode,
): ActiveSymbolHint | null {
  const el = (e.target as HTMLElement | null)?.closest('.syn-symbol-hint') as HTMLElement | null;
  if (!el) return null;
  const name = el.dataset.symbolName;
  const note = el.dataset.symbolNote;
  if (!name || !note) return null;

  const rowEl = el.closest('tr');
  const codeCell = el.closest('td.diff-code');
  const scrollEl = e.currentTarget;
  const lineKey = rowEl?.getAttribute('data-line-key') ?? undefined;

  let freeSpace = 0;
  if (codeCell && viewMode === 'unified') {
    const range = document.createRange();
    range.selectNodeContents(codeCell);
    const contentRect = range.getBoundingClientRect();
    const scrollRect = scrollEl.getBoundingClientRect();
    freeSpace = scrollRect.right - contentRect.right;
  }

  const availableWidth = Math.max(0, Math.floor(freeSpace - 40));
  const estimatedWidth =
    Array.from(note).reduce((sum, ch) => sum + (ch.charCodeAt(0) > 127 ? 12 : 6.8), 0) + 24;
  const fitsInline =
    Boolean(lineKey) && availableWidth >= 220 && availableWidth >= estimatedWidth;

  const rect = el.getBoundingClientRect();
  const tooltipMaxW = 340;
  const margin = 12;
  const clampedX = Math.min(
    Math.max(margin, rect.left),
    window.innerWidth - tooltipMaxW - margin,
  );
  const placeAbove = rect.bottom + 72 > window.innerHeight;
  const y = placeAbove ? rect.top - 8 : rect.bottom + 8;

  return {
    name,
    note,
    lineKey,
    floating: !fitsInline,
    x: clampedX,
    y,
  };
}

export function HunkSymbolTooltip({ hint }: { hint: ActiveSymbolHint | null }) {
  if (!hint?.floating) return null;
  return (
    <div
      className="pointer-events-none fixed z-[60] max-w-[340px] animate-[panel-enter_120ms_cubic-bezier(0.16,1,0.3,1)] rounded-md border border-border-strong bg-elevated px-[11px] py-2"
      style={{ left: `${hint.x}px`, top: `${hint.y}px` }}
      role="tooltip"
    >
      <span className="mb-[3px] block font-mono text-xs font-semibold text-ink-primary">
        {hint.name}
      </span>
      <p className="m-0 break-keep whitespace-normal font-sans text-xs leading-[1.5] text-ink-body">
        {hint.note}
      </p>
    </div>
  );
}
