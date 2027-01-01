import { useEffect, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { LinkExternalIcon } from '@primer/octicons-react';
import type { ExternalCallerRef, ViewMode } from '../../../shared/types';
import { detectHighlightLanguage, highlightLine } from '../../lib/highlight';
import { buildEditorHref, getEditorLabel, useEditorLinkConfig } from '../../lib/editorLink';
import { useLanguage } from '../../lib/i18n';

const callersCache = new Map<string, ExternalCallerRef[]>();

export interface ActiveSymbolHint {
  name: string;
  note: string;
  lineKey?: string;
  floating: boolean;
  placeAbove?: boolean;
  x: number;
  y: number;
}

export function resolveSymbolHintFromMouseOver(
  e: MouseEvent<HTMLDivElement>,
  _viewMode: ViewMode,
): ActiveSymbolHint | null {
  const el = (e.target as HTMLElement | null)?.closest('.syn-symbol-hint') as HTMLElement | null;
  if (!el) return null;
  const name = el.dataset.symbolName;
  const note = el.dataset.symbolNote;
  if (!name || !note) return null;

  const rowEl = el.closest('tr');
  const lineKey = rowEl?.getAttribute('data-line-key') ?? undefined;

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
    floating: true,
    placeAbove,
    x: clampedX,
    y,
  };
}

export function HunkSymbolTooltip({
  hint,
  excludeFile,
  repoRoot,
  pinned = false,
  onClose,
}: {
  hint: ActiveSymbolHint | null;
  excludeFile?: string;
  repoRoot?: string;
  pinned?: boolean;
  onClose?: () => void;
}) {
  const { t } = useLanguage();
  const { mode: editorMode, customTemplate } = useEditorLinkConfig();
  const [callers, setCallers] = useState<ExternalCallerRef[] | null>(null);

  useEffect(() => {
    if (!hint?.floating || !hint.name) {
      setCallers(null);
      return;
    }
    const cacheKey = `${repoRoot ?? ''}|${hint.name}|${excludeFile ?? ''}`;
    const cached = callersCache.get(cacheKey);
    if (cached) {
      setCallers(cached);
      return;
    }
    setCallers(null);
    let active = true;
    const params = new URLSearchParams({ symbol: hint.name });
    if (excludeFile) params.set('excludeFile', excludeFile);
    fetch(`/api/blast-radius?${params}`)
      .then(async (r) =>
        r.ok ? (((await r.json()) as { callers?: ExternalCallerRef[] }).callers ?? []) : [],
      )
      .then((list) => {
        if (callersCache.size >= 200) {
          const oldestKey = callersCache.keys().next().value;
          if (oldestKey !== undefined) callersCache.delete(oldestKey);
        }
        callersCache.set(cacheKey, list);
        if (active) setCallers(list);
      })
      .catch(() => {
        if (active) setCallers([]);
      });
    return () => {
      active = false;
    };
  }, [hint?.floating, hint?.name, excludeFile, repoRoot]);

  useEffect(() => {
    if (!pinned || !onClose) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pinned, onClose]);

  if (!hint?.floating) return null;

  if (pinned) {
    return createPortal(
      <div
        className="fixed inset-0 z-[70] flex items-center justify-center bg-black/45 p-4"
        role="dialog"
        aria-modal="true"
        aria-label={`${hint.name} 사용처`}
        onClick={onClose}
      >
        <div
          className="flex max-h-[78vh] w-full max-w-[640px] flex-col overflow-hidden rounded-lg border border-border-strong bg-elevated shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-3 border-b border-border-subtle px-4 py-3">
            <div className="min-w-0">
              <div className="font-mono text-sm font-semibold text-ink-primary">{hint.name}</div>
              <p className="m-0 mt-1 break-keep text-xs leading-relaxed text-ink-muted">
                {hint.note}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('닫기')}
              className="shrink-0 cursor-pointer rounded-sm border-0 bg-transparent px-1.5 py-0.5 text-sm text-ink-muted hover:bg-hover hover:text-ink-primary"
            >
              ×
            </button>
          </div>
          <div className="overflow-y-auto px-4 py-3">
            {callers === null ? (
              <div className="py-4 text-center text-xs text-ink-muted">{t('사용처를 찾는 중...')}</div>
            ) : callers.length === 0 ? (
              <div className="py-4 text-center text-xs text-ink-muted">
                {t('다른 파일에서 사용 중인 곳이 없어요.')}
              </div>
            ) : (
              <>
                <div className="mb-2 font-mono text-[11px] font-medium text-ink-muted">
                  {t(
                    '다른 파일 {0}곳 · 참조 {1}건',
                    new Set(callers.map((r) => r.filePath)).size,
                    callers.length,
                  )}
                </div>
                <div className="flex flex-col divide-y divide-border-subtle overflow-hidden rounded-md border border-border-subtle bg-subtle">
                  {Array.from(
                    callers.reduce((map, ref) => {
                      const list = map.get(ref.filePath) ?? [];
                      list.push(ref);
                      map.set(ref.filePath, list);
                      return map;
                    }, new Map<string, ExternalCallerRef[]>()),
                  ).map(([filePath, refs]) => (
                    <div key={filePath} className="flex flex-col">
                      <div className="flex items-center gap-2 bg-surface/50 px-3 py-1.5 font-mono text-[11px] text-ink-muted">
                        <span className="truncate font-medium text-ink-body">{filePath}</span>
                        <span className="shrink-0 text-ink-faint tabular-nums">{refs.length}</span>
                        {refs[0]?.kind === 'test' && (
                          <span className="shrink-0 rounded-sm bg-success-soft px-1.5 py-px text-[10px] font-medium text-success">
                            {t('테스트')}
                          </span>
                        )}
                        {repoRoot && (() => {
                          const firstLine = refs[0]?.line ?? 1;
                          const href = buildEditorHref(
                            repoRoot,
                            filePath,
                            firstLine,
                            editorMode,
                            customTemplate,
                          );
                          const label = getEditorLabel(editorMode, customTemplate);
                          return href ? (
                            <a
                              href={href}
                              title={t('{0}에서 열기', label)}
                              aria-label={t('{0}에서 열기', label)}
                              className="ms-auto inline-flex shrink-0 items-center gap-1 rounded-sm px-1.5 py-0.5 text-[11px] text-ink-muted no-underline hover:bg-hover hover:text-ink-primary"
                            >
                              <LinkExternalIcon size={11} />
                            </a>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void navigator.clipboard?.writeText(`${filePath}:${firstLine}`)}
                              title={t('경로 복사')}
                              aria-label={t('경로 복사')}
                              className="ms-auto inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-sm border-0 bg-transparent px-1.5 py-0.5 text-[11px] text-ink-muted hover:bg-hover hover:text-ink-primary"
                            >
                              <LinkExternalIcon size={11} />
                            </button>
                          );
                        })()}
                      </div>
                      <ul className="m-0 flex list-none flex-col p-0">
                        {refs.map((ref, idx) => (
                          <li
                            key={`${ref.filePath}:${ref.line}:${idx}`}
                            className="flex items-baseline gap-3 px-3 py-1.5"
                          >
                            <span className="w-9 shrink-0 text-right font-mono text-[11px] text-ink-faint tabular-nums">
                              {ref.line}
                            </span>
                            <code
                              className="min-w-0 flex-1 overflow-x-auto whitespace-pre font-mono text-xs text-syn-plain"
                              dangerouslySetInnerHTML={{
                                __html: highlightLine(ref.preview, detectHighlightLanguage(filePath)),
                              }}
                            />
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div
      className={`pointer-events-none fixed z-[60] max-w-[340px] animate-[panel-enter_120ms_cubic-bezier(0.16,1,0.3,1)] rounded-md border border-border-strong bg-elevated px-[11px] py-2${
        hint.placeAbove ? ' -translate-y-full' : ''
      }`}
      style={{ left: `${hint.x}px`, top: `${hint.y}px` }}
      role="tooltip"
    >
      <span className="mb-[3px] block font-mono text-xs font-semibold text-ink-primary">
        {hint.name}
      </span>
      <p className="m-0 break-keep whitespace-normal font-sans text-xs leading-[1.5] text-ink-body">
        {hint.note}
      </p>
      {callers && callers.length > 0 && (
        <div className="mt-1.5 border-t border-border-subtle pt-1.5 font-mono text-[11px] text-ink-muted">
          {t(
            '다른 파일 {0}곳에서 사용 중 · 클릭해 보기',
            new Set(callers.map((r) => r.filePath)).size,
          )}
        </div>
      )}
    </div>,
    document.body,
  );
}
