import { useLanguage } from '../lib/i18n';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightIcon,
  CheckIcon,
  CopyIcon,
  GitBranchIcon,
  LinkExternalIcon,
  PencilIcon,
  PlusIcon,
  SyncIcon,
  TrashIcon,
  UnfoldIcon,
  CommentIcon,
} from '@primer/octicons-react';
import { cn, ICON_SIZE } from './ui';
import type {
  CommentSide,
  DiffHunk,
  DiffLine,
  ExistingPrComment,
  HunkLayer,
  InlineCommentDraft,
  ViewMode,
} from '../../shared/types';
import {
  annotateSymbolsInHtml,
  buildAlignedSplitRows,
  highlightLineWithMarks,
} from '../lib/inlineDiff';
import { highlightLine } from '../lib/highlight';
import { CommentComposer } from './CommentComposer';
import { MarkdownBody } from './MarkdownBody';

interface HunkCardProps {
  hunk: DiffHunk;
  viewMode: ViewMode;
  comments: InlineCommentDraft[];
  existingComments?: ExistingPrComment[];
  symbolNotes?: Record<string, string>;
  repoRoot?: string;
  isDeltaChanged?: boolean;
  onAddComment: (payload: {
    hunkId: string;
    filePath: string;
    side: CommentSide;
    line: number;
    startSide?: CommentSide;
    startLine?: number;
    body: string;
  }) => void;
  onUpdateComment: (id: string, body: string) => void;
  onDeleteComment: (id: string) => void;
  onExpandContext: (hunkId: string, direction: 'up' | 'down') => Promise<void>;
}

const LAYER_LABEL: Record<HunkLayer, string> = {
  config: '설정',
  types: '타입',
  logic: '핵심 로직',
  caller: '호출부',
  test: '테스트',
  noise: '노이즈',
};

const LAYER_TEXT_CLASS: Partial<Record<HunkLayer, string>> = {
  types: 'text-warn',
  logic: 'text-accent',
  test: 'text-success',
};

const ICON_BTN_CLASS =
  'inline-flex h-[26px] w-[26px] cursor-pointer items-center justify-center rounded-sm border-0 bg-transparent text-ink-muted transition-colors duration-120 hover:bg-hover hover:text-ink-primary max-[960px]:h-8 max-[960px]:w-8';

const CONTEXT_EXPAND_BTN_CLASS =
  'inline-flex h-[30px] w-full cursor-pointer items-center justify-center gap-1.5 border-x-0 border-y border-border-subtle bg-canvas px-3 font-mono text-xs text-ink-muted transition-colors duration-150 ease-[var(--ease-out-expo)] hover:not-disabled:bg-accent-soft hover:not-disabled:text-accent disabled:bg-subtle disabled:text-accent motion-reduce:duration-[1ms]';

interface CommentRange {
  side: CommentSide;
  startLine: number;
  endLine: number;
}

function normalizeRange(side: CommentSide, a: number, b: number): CommentRange {
  return {
    side,
    startLine: Math.min(a, b),
    endLine: Math.max(a, b),
  };
}

function isLineInRange(
  range: CommentRange | null,
  side: CommentSide | undefined,
  lineNo: number | undefined,
): boolean {
  if (!range || !side || lineNo === undefined || range.side !== side) return false;
  return lineNo >= range.startLine && lineNo <= range.endLine;
}

export function HunkCard({
  hunk,
  viewMode,
  comments,
  existingComments = [],
  symbolNotes,
  repoRoot,
  isDeltaChanged,
  onAddComment,
  onUpdateComment,
  onDeleteComment,
  onExpandContext,
}: HunkCardProps) {
  const { t } = useLanguage();
  const diffScrollRef = useRef<HTMLDivElement>(null);
  const [hasHorizontalOverflow, setHasHorizontalOverflow] = useState(false);

  useEffect(() => {
    const scrollArea = diffScrollRef.current;
    const table = scrollArea?.querySelector('table');
    if (!scrollArea || !table) return;
    const measure = () => setHasHorizontalOverflow(scrollArea.scrollWidth > scrollArea.clientWidth + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(scrollArea);
    observer.observe(table);
    measure();
    return () => observer.disconnect();
  }, [viewMode]);

  const [copied, setCopied] = useState(false);
  const [callersOpen, setCallersOpen] = useState(false);
  const [composerRange, setComposerRange] = useState<CommentRange | null>(null);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [expanding, setExpanding] = useState<'up' | 'down' | null>(null);
  const [freshLineKeys, setFreshLineKeys] = useState<Set<string>>(new Set());
  const cardRef = useRef<HTMLElement | null>(null);
  const expandTimerRef = useRef<number | null>(null);
  const [activeHint, setActiveHint] = useState<{
    name: string;
    note: string;
    lineKey?: string;
    floating: boolean;
    x: number;
    y: number;
  } | null>(null);
  const [dragSelection, setDragSelection] = useState<{
    side: CommentSide;
    anchorLine: number;
    currentLine: number;
  } | null>(null);

  const dragRef = useRef(dragSelection);
  dragRef.current = dragSelection;

  useEffect(() => {
    if (!dragSelection) return;
    const onMouseUp = () => {
      const current = dragRef.current;
      if (current) {
        setComposerRange(normalizeRange(current.side, current.anchorLine, current.currentLine));
      }
      setDragSelection(null);
    };
    window.addEventListener('mouseup', onMouseUp);
    return () => window.removeEventListener('mouseup', onMouseUp);
  }, [dragSelection]);

  const activeRange: CommentRange | null = dragSelection
    ? normalizeRange(dragSelection.side, dragSelection.anchorLine, dragSelection.currentLine)
    : composerRange;

  const { rows: splitRows, unifiedWordDiff } = useMemo(
    () => buildAlignedSplitRows(hunk.lines),
    [hunk.lines],
  );

  const commentsByKey = useMemo(() => {
    const map = new Map<string, InlineCommentDraft[]>();
    for (const c of comments) {
      const key = `${c.side}:${c.line}`;
      const list = map.get(key) ?? [];
      list.push(c);
      map.set(key, list);
    }
    return map;
  }, [comments]);

  const existingByKey = useMemo(() => {
    const map = new Map<string, ExistingPrComment[]>();
    for (const c of existingComments) {
      const key = `${c.side}:${c.line}`;
      const list = map.get(key) ?? [];
      list.push(c);
      map.set(key, list);
    }
    return map;
  }, [existingComments]);

  const editorHref = repoRoot
    ? `vscode://file/${repoRoot.replace(/\/+$/, '')}/${hunk.filePath}:${hunk.newStart}`
    : null;

  const firstLineNo = hunk.lines[0]?.newLine ?? hunk.lines[0]?.oldLine ?? hunk.newStart;

  const handleCopyPath = async () => {
    try {
      await navigator.clipboard.writeText(`${hunk.filePath}:${hunk.newStart}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleExpand = async (direction: 'up' | 'down') => {
    const prevHeight = cardRef.current?.getBoundingClientRect().height ?? 0;
    const prevScrollY = window.scrollY;
    const prevLines = new Set(
      hunk.lines.map((l) => `${l.type}:${l.oldLine ?? ''}:${l.newLine ?? ''}`),
    );
    setExpanding(direction);
    try {
      await onExpandContext(hunk.id, direction);
      requestAnimationFrame(() => {
        if (direction === 'up' && cardRef.current) {
          const nextHeight = cardRef.current.getBoundingClientRect().height;
          const delta = nextHeight - prevHeight;
          if (delta > 0) {
            window.scrollTo({ top: prevScrollY + delta });
          }
        }
      });
      if (expandTimerRef.current) window.clearTimeout(expandTimerRef.current);
      // Highlight lines that were not present before expansion
      setFreshLineKeys(prevLines);
      expandTimerRef.current = window.setTimeout(() => {
        setFreshLineKeys(new Set());
      }, 850);
    } finally {
      setExpanding(null);
    }
  };

  useEffect(() => {
    return () => {
      if (expandTimerRef.current) window.clearTimeout(expandTimerRef.current);
    };
  }, []);

  const startLineSelect = (side: CommentSide, line: number, shiftKey: boolean) => {
    if (shiftKey && composerRange && composerRange.side === side) {
      setComposerRange(normalizeRange(side, composerRange.startLine, line));
      return;
    }
    setComposerRange(null);
    setDragSelection({ side, anchorLine: line, currentLine: line });
  };

  const extendLineSelect = (side: CommentSide, line: number) => {
    setDragSelection((prev) => {
      if (!prev || prev.side !== side) return prev;
      if (prev.currentLine === line) return prev;
      return { ...prev, currentLine: line };
    });
  };

  const saveNewComment = (range: CommentRange, body: string) => {
    const isMulti = range.startLine !== range.endLine;
    onAddComment({
      hunkId: hunk.id,
      filePath: hunk.filePath,
      side: range.side,
      line: range.endLine,
      startSide: isMulti ? range.side : undefined,
      startLine: isMulti ? range.startLine : undefined,
      body,
    });
    setComposerRange(null);
  };

  const renderExistingComments = (items: ExistingPrComment[]) => {
    if (items.length === 0) return null;
    return items.map((c) => (
      <div
        key={c.id}
        className="rounded-md border border-border-subtle bg-rail px-3 py-2"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-[5px] font-mono text-xs font-semibold text-accent">
            <CommentIcon size={12} />@{c.author}
          </span>
          {c.url && (
            <a
              href={c.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs text-ink-muted no-underline hover:text-ink-primary"
              title={t('GitHub에서 보기')}
            >
              GitHub <LinkExternalIcon size={11} />
            </a>
          )}
        </div>
        <MarkdownBody content={c.body} />
      </div>
    ));
  };

  const renderCommentsList = (lineComments: InlineCommentDraft[]) => {
    if (lineComments.length === 0) return null;
    return lineComments.map((c) => {
      const hasRange = c.startLine !== undefined && c.startLine !== c.line;
      const lineLabel = hasRange
        ? t('{0}-{1}번 줄 ({2}줄)', c.startLine, c.line, Math.abs(c.line - c.startLine!) + 1)
        : t('{0}번 줄', c.line);
      return editingCommentId === c.id ? (
        <CommentComposer
          key={c.id}
          filePath={c.filePath}
          startLine={c.startLine}
          line={c.line}
          side={c.side}
          initialBody={c.body}
          onSave={(body) => {
            onUpdateComment(c.id, body);
            setEditingCommentId(null);
          }}
          onCancel={() => setEditingCommentId(null)}
        />
      ) : (
        <div
          key={c.id}
          id={`inline-comment-${c.id}`}
          tabIndex={-1}
          className="inline-comment-card rounded-md border border-border bg-rail p-3 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-border"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-xs text-ink-muted">
              {c.side === 'LEFT' ? t('변경 전') : t('변경 후')} {lineLabel}
            </span>
            <div className="inline-flex gap-0.5">
              <button
                type="button"
                className={ICON_BTN_CLASS}
                aria-label={t('코멘트 수정')}
                onClick={() => setEditingCommentId(c.id)}
              >
                <PencilIcon size={12} />
              </button>
              <button
                type="button"
                className={ICON_BTN_CLASS}
                aria-label={t('코멘트 삭제')}
                onClick={() => onDeleteComment(c.id)}
              >
                <TrashIcon size={12} />
              </button>
            </div>
          </div>
          <MarkdownBody content={c.body} />
        </div>
      );
    });
  };

  const getCommentKeyForLine = (line: DiffLine): { side: CommentSide; line: number } | null => {
    if (line.type === 'del' && line.oldLine !== null) {
      return { side: 'LEFT', line: line.oldLine };
    }
    if (line.newLine !== null) {
      return { side: 'RIGHT', line: line.newLine };
    }
    return null;
  };

  return (
    <article
      ref={cardRef}
      className={cn(
        'group/card overflow-visible rounded-lg border border-border-subtle bg-elevated',
        dragSelection && 'selecting-lines select-none',
      )}
      id={hunk.id}
    >
      <header className="flex min-h-10 items-center justify-between gap-3 rounded-t-lg border-b border-border-subtle bg-surface px-4 max-[960px]:min-h-0 max-[960px]:flex-wrap max-[960px]:gap-2 max-[960px]:px-3 max-[960px]:py-2">
        <div className="flex min-w-0 items-center gap-2 font-mono text-sm max-[960px]:flex-auto">
          <span
            className="overflow-hidden text-ellipsis whitespace-nowrap font-semibold text-ink-primary"
            title={hunk.filePath}
          >
            {hunk.filePath}
          </span>
          <span className="shrink-0 text-xs text-ink-muted max-[960px]:hidden">
            {hunk.header}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2 max-[960px]:w-full max-[960px]:flex-wrap max-[960px]:justify-start max-[960px]:gap-x-2 max-[960px]:gap-y-1">
          <span
            className={cn(
              'whitespace-nowrap font-mono text-xs font-medium text-ink-muted',
              LAYER_TEXT_CLASS[hunk.layer],
            )}
          >
            {t(hunk.isNoise && hunk.noiseReason ? hunk.noiseReason : LAYER_LABEL[hunk.layer])}
          </span>
          <span className="inline-flex gap-1.5 font-mono text-xs">
            <span className="text-success">+{hunk.additions}</span>
            <span className="text-danger">-{hunk.deletions}</span>
          </span>
          {isDeltaChanged && (
            <span className="inline-flex items-center gap-[5px] whitespace-nowrap text-xs font-medium text-success">
              <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
              {t('새 변경')}
            </span>
          )}
          {hunk.externalCallers && hunk.externalCallers.length > 0 && (
            <button
              type="button"
              className={cn(
                'inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-sm border-0 bg-transparent px-1.5 py-0.5 font-mono text-xs text-ink-muted transition-colors duration-120 hover:bg-accent-soft hover:text-accent',
                callersOpen && 'bg-accent-soft text-accent',
              )}
              aria-expanded={callersOpen}
              onClick={() => setCallersOpen((v) => !v)}
              title={t('PR에 포함되지 않은 저장소 내 외부 호출부 보기')}
            >
              <GitBranchIcon size={12} />
              <span>{t('외부 호출부 {0}', hunk.externalCallers.length)}</span>
            </button>
          )}
          <span className="inline-flex items-center gap-0.5 opacity-[0.72] transition-opacity duration-120 group-hover/card:opacity-100 group-focus-within/card:opacity-100 max-[960px]:ms-auto max-[960px]:opacity-100">
            {editorHref && (
              <a
                href={editorHref}
                className={ICON_BTN_CLASS}
                title={t('VS Code에서 바로 열기')}
                aria-label={t('VS Code에서 바로 열기')}
              >
                <LinkExternalIcon size={13} />
              </a>
            )}
            <button
              type="button"
              className={ICON_BTN_CLASS}
              onClick={handleCopyPath}
              title={t('파일 경로와 줄 번호 복사')}
              aria-label={t('파일 경로와 줄 번호 복사')}
            >
              {copied ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
            </button>
          </span>
        </div>
      </header>

      {callersOpen && hunk.externalCallers && hunk.externalCallers.length > 0 && (
        <div
          className="flex animate-[panel-enter_200ms_cubic-bezier(0.16,1,0.3,1)] flex-col gap-2 border-b border-border bg-subtle px-4 py-3 motion-reduce:duration-[1ms]"
          aria-label={t('PR 밖 외부 호출부')}
        >
          <div className="text-xs font-semibold text-ink-muted">
            {t('PR에 포함되지 않은 외부 참조 ({0}곳)', hunk.externalCallers.length)}
          </div>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {hunk.externalCallers.map((ref, idx) => {
              const refHref = repoRoot
                ? `vscode://file/${repoRoot.replace(/\/+$/, '')}/${ref.filePath}:${ref.line}`
                : null;
              return (
                <li
                  key={`${ref.filePath}:${ref.line}:${idx}`}
                  className="flex flex-col gap-1 rounded-sm border border-border-subtle bg-elevated px-3 py-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 font-mono text-xs text-ink-primary">
                      <code>{ref.filePath}:{ref.line}</code>
                      <span className="rounded-sm bg-accent-soft px-1.5 py-px text-accent">
                        {ref.symbol}
                      </span>
                    </span>
                    {refHref && (
                      <a
                        href={refHref}
                        className="inline-flex items-center gap-1 text-xs text-ink-muted no-underline hover:text-accent"
                      >
                        {t('열기')} <LinkExternalIcon size={11} />
                      </a>
                    )}
                  </div>
                  <div
                    className="overflow-x-auto whitespace-pre font-mono text-sm text-syn-plain"
                    dangerouslySetInnerHTML={{
                      __html: highlightLine(ref.preview, hunk.language),
                    }}
                  />
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {(hunk.movedFrom || (hunk.renameSummary && hunk.renameSummary.length > 0)) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border-subtle bg-subtle px-4 py-2 text-sm text-ink-muted">
          {hunk.movedFrom && (
            <span>
              {t('이동 원본:')}{' '}
              <code className="font-mono text-xs text-ink-primary">
                {hunk.movedFrom.filePath}:{hunk.movedFrom.oldStart}
              </code>{' '}
              {t('(유사도 {0}%)', hunk.movedFrom.similarity)}
            </span>
          )}
          {hunk.renameSummary && hunk.renameSummary.length > 0 && (
            <span className="inline-flex flex-wrap gap-1.5">
              {hunk.renameSummary.map((r, i) => (
                <span
                  key={i}
                  className="inline-flex items-center gap-1 rounded-sm bg-surface px-[7px] py-0.5"
                >
                  <code className="font-mono text-xs text-ink-primary">{r.from}</code>
                  <ArrowRightIcon size={11} />
                  <code className="font-mono text-xs text-ink-primary">{r.to}</code>
                </span>
              ))}
            </span>
          )}
        </div>
      )}

      {hunk.canExpandContext && firstLineNo > 1 && (
        <button
          type="button"
          className={CONTEXT_EXPAND_BTN_CLASS}
          disabled={expanding !== null}
          aria-busy={expanding === 'up'}
          onClick={() => handleExpand('up')}
        >
          <span className="inline-flex items-center gap-1.5 transition-opacity duration-150">
            {expanding === 'up' ? (
              <SyncIcon size={ICON_SIZE.xs} className="animate-[pr-chapter-spin_0.9s_linear_infinite]" />
            ) : (
              <UnfoldIcon size={ICON_SIZE.xs} />
            )}
            <span>{expanding === 'up' ? t('위 20줄 불러오는 중') : t('위 20줄 펼치기')}</span>
          </span>
        </button>
      )}

      {hasHorizontalOverflow && (
        <div
          className="flex items-center gap-1.5 border-b border-border-subtle bg-elevated px-3 py-1 text-xs text-ink-muted"
          aria-hidden="true"
        >
          <ArrowRightIcon size={ICON_SIZE.xs} />
          {t('가로로 스크롤해 코드 더 보기')}
        </div>
      )}
      <div
        ref={diffScrollRef}
        className="overflow-x-auto rounded-b-lg focus-visible:outline-offset-[-2px]"
        tabIndex={hasHorizontalOverflow ? 0 : undefined}
        role={hasHorizontalOverflow ? 'region' : undefined}
        aria-label={hasHorizontalOverflow ? t('{0} 변경 코드, 가로 스크롤 가능', hunk.filePath) : undefined}
        onMouseOver={(e) => {
          const el = (e.target as HTMLElement | null)?.closest('.syn-symbol-hint') as HTMLElement | null;
          if (!el) return;
          const name = el.dataset.symbolName;
          const note = el.dataset.symbolNote;
          if (!name || !note) return;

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

          setActiveHint({
            name,
            note,
            lineKey,
            floating: !fitsInline,
            x: clampedX,
            y,
          });
        }}
        onMouseOut={(e) => {
          const el = (e.target as HTMLElement | null)?.closest('.syn-symbol-hint');
          if (!el) return;
          const related = e.relatedTarget as HTMLElement | null;
          if (related && el.contains(related)) return;
          setActiveHint(null);
        }}
      >
        {viewMode === 'unified' ? (
          <table className="diff-table">
            <tbody>
              {hunk.lines.map((line, idx) => {
                const sign = line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' ';
                const markInfo = unifiedWordDiff.get(idx);
                const highlighted = annotateSymbolsInHtml(
                  highlightLineWithMarks(
                    line.content,
                    hunk.language,
                    markInfo?.ranges,
                    markInfo?.kind ?? 'diff-word-add',
                  ),
                  symbolNotes,
                );
                const target = getCommentKeyForLine(line);
                const lineComments = target
                  ? commentsByKey.get(`${target.side}:${target.line}`) ?? []
                  : [];
                const lineExisting = target
                  ? existingByKey.get(`${target.side}:${target.line}`) ?? []
                  : [];
                const isSelected = target
                  ? isLineInRange(activeRange, target.side, target.line)
                  : false;
                const isComposingHere =
                  !dragSelection &&
                  target !== null &&
                  composerRange !== null &&
                  composerRange.side === target.side &&
                  composerRange.endLine === target.line;

                const isSelectionStart =
                  activeRange !== null &&
                  target !== null &&
                  activeRange.side === target.side &&
                  activeRange.startLine === target.line;
                const isSelectionEnd =
                  activeRange !== null &&
                  target !== null &&
                  activeRange.side === target.side &&
                  activeRange.endLine === target.line;

                const rowKey = `${hunk.id}:${idx}`;
                const lineIdentity = `${line.type}:${line.oldLine ?? ''}:${line.newLine ?? ''}`;
                const isFreshLine = freshLineKeys.size > 0 && !freshLineKeys.has(lineIdentity);
                const showGhostNote =
                  activeHint !== null && !activeHint.floating && activeHint.lineKey === rowKey;

                return (
                  <FragmentRow key={idx}>
                    <tr
                      data-line-key={rowKey}
                      className={`diff-row line-${line.type}${
                        isFreshLine ? ' line-context-fresh' : ''
                      }${isSelected ? ' line-comment-selected' : ''}${
                        isSelectionStart ? ' line-comment-start' : ''
                      }${isSelectionEnd ? ' line-comment-end' : ''}`}
                      onMouseEnter={() => {
                        if (target) extendLineSelect(target.side, target.line);
                      }}
                    >
                      <td className="diff-num">{line.oldLine ?? ''}</td>
                      <td className="diff-num diff-num-action">
                        {line.newLine ?? ''}
                        {target && !isSelected && (
                          <button
                            type="button"
                            className="line-comment-btn"
                            aria-label={t('{0}번 줄에 코멘트 추가', target.line)}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              startLineSelect(target.side, target.line, e.shiftKey);
                            }}
                            onClick={(e) => {
                              if (e.detail === 0) {
                                setComposerRange({
                                  side: target.side,
                                  startLine: target.line,
                                  endLine: target.line,
                                });
                              }
                            }}
                          >
                            <PlusIcon size={12} />
                          </button>
                        )}
                      </td>
                      <td className="diff-sign" aria-hidden="true">
                        {sign}
                      </td>
                      <td className="diff-code">
                        <span className="diff-code-wrap">
                          <span dangerouslySetInnerHTML={{ __html: highlighted }} />
                          {showGhostNote && activeHint && (
                            <span
                              className="pointer-events-none absolute left-[calc(100%+24px)] top-1/2 -translate-y-1/2 select-none whitespace-nowrap font-sans text-sm italic leading-[1.2] text-syn-comment"
                              role="status"
                            >
                              // {activeHint.note}
                            </span>
                          )}
                        </span>
                      </td>
                    </tr>

                    {(lineExisting.length > 0 || lineComments.length > 0 || isComposingHere) && (
                      <tr className="comment-row">
                        <td colSpan={4}>
                          <div className="comment-row-inner">
                            {renderExistingComments(lineExisting)}
                            {renderCommentsList(lineComments)}
                            {isComposingHere && composerRange && (
                              <CommentComposer
                                filePath={hunk.filePath}
                                startLine={
                                  composerRange.startLine !== composerRange.endLine
                                    ? composerRange.startLine
                                    : undefined
                                }
                                line={composerRange.endLine}
                                side={composerRange.side}
                                onSave={(body) => saveNewComment(composerRange, body)}
                                onCancel={() => setComposerRange(null)}
                              />
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </FragmentRow>
                );
              })}
            </tbody>
          </table>
        ) : (
          <table className="diff-table split-table">
            <tbody>
              {splitRows.map((row, idx) => {
                const leftHtml = row.left
                  ? annotateSymbolsInHtml(
                      highlightLineWithMarks(
                        row.left.line.content,
                        hunk.language,
                        row.wordDiff?.delRanges,
                        'diff-word-del',
                      ),
                      symbolNotes,
                    )
                  : '';
                const rightHtml = row.right
                  ? annotateSymbolsInHtml(
                      highlightLineWithMarks(
                        row.right.line.content,
                        hunk.language,
                        row.wordDiff?.addRanges,
                        'diff-word-add',
                      ),
                      symbolNotes,
                    )
                  : '';

                const leftTarget =
                  row.left?.line.type === 'del' &&
                  row.left.line.oldLine !== null &&
                  row.left.line.oldLine !== undefined
                    ? ({ side: 'LEFT', line: row.left.line.oldLine } as const)
                    : null;
                const rightTarget =
                  row.right?.line.newLine !== null && row.right?.line.newLine !== undefined
                    ? ({ side: 'RIGHT', line: row.right.line.newLine } as const)
                    : null;

                const leftSelected = isLineInRange(activeRange, leftTarget?.side, leftTarget?.line);
                const leftStart =
                  activeRange !== null &&
                  leftTarget !== null &&
                  activeRange.side === leftTarget.side &&
                  activeRange.startLine === leftTarget.line;
                const leftEnd =
                  activeRange !== null &&
                  leftTarget !== null &&
                  activeRange.side === leftTarget.side &&
                  activeRange.endLine === leftTarget.line;
                const rightSelected = isLineInRange(
                  activeRange,
                  rightTarget?.side,
                  rightTarget?.line,
                );
                const rightStart =
                  activeRange !== null &&
                  rightTarget !== null &&
                  activeRange.side === rightTarget.side &&
                  activeRange.startLine === rightTarget.line;
                const rightEnd =
                  activeRange !== null &&
                  rightTarget !== null &&
                  activeRange.side === rightTarget.side &&
                  activeRange.endLine === rightTarget.line;

                const rowComments = [
                  ...(leftTarget ? commentsByKey.get(`LEFT:${leftTarget.line}`) ?? [] : []),
                  ...(rightTarget ? commentsByKey.get(`RIGHT:${rightTarget.line}`) ?? [] : []),
                ];
                const rowExisting = [
                  ...(leftTarget ? existingByKey.get(`LEFT:${leftTarget.line}`) ?? [] : []),
                  ...(rightTarget ? existingByKey.get(`RIGHT:${rightTarget.line}`) ?? [] : []),
                ];
                const isComposingHere =
                  !dragSelection &&
                  composerRange !== null &&
                  ((leftTarget &&
                    composerRange.side === 'LEFT' &&
                    composerRange.endLine === leftTarget.line) ||
                    (rightTarget &&
                      composerRange.side === 'RIGHT' &&
                      composerRange.endLine === rightTarget.line));

                return (
                  <FragmentRow key={idx}>
                    <tr className="diff-row split-row">
                      <td
                        className={`diff-num diff-num-action ${
                          row.left ? `split-cell-${row.left.line.type}` : 'split-empty'
                        }${leftSelected ? ' line-comment-selected' : ''}${
                          leftStart ? ' line-comment-start' : ''
                        }${leftEnd ? ' line-comment-end' : ''}`}
                        onMouseEnter={() => {
                          if (leftTarget) extendLineSelect(leftTarget.side, leftTarget.line);
                        }}
                      >
                        {row.left?.line.oldLine ?? ''}
                        {leftTarget && !leftSelected && (
                          <button
                            type="button"
                            className="line-comment-btn"
                            aria-label={t('변경 전 {0}번 줄에 코멘트 추가', leftTarget.line)}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              startLineSelect(leftTarget.side, leftTarget.line, e.shiftKey);
                            }}
                            onClick={(e) => {
                              if (e.detail === 0) {
                                setComposerRange({
                                  side: leftTarget.side,
                                  startLine: leftTarget.line,
                                  endLine: leftTarget.line,
                                });
                              }
                            }}
                          >
                            <PlusIcon size={12} />
                          </button>
                        )}
                      </td>
                      <td
                        className={`diff-code split-code ${
                          row.left ? `split-cell-${row.left.line.type}` : 'split-empty'
                        }${leftSelected ? ' line-comment-selected' : ''}${
                          leftStart ? ' line-comment-start' : ''
                        }${leftEnd ? ' line-comment-end' : ''}`}
                        onMouseEnter={() => {
                          if (leftTarget) extendLineSelect(leftTarget.side, leftTarget.line);
                        }}
                        dangerouslySetInnerHTML={{ __html: leftHtml || ' ' }}
                      />

                      <td
                        className={`diff-num diff-num-action split-divider ${
                          row.right ? `split-cell-${row.right.line.type}` : 'split-empty'
                        }${rightSelected ? ' line-comment-selected' : ''}${
                          rightStart ? ' line-comment-start' : ''
                        }${rightEnd ? ' line-comment-end' : ''}`}
                        onMouseEnter={() => {
                          if (rightTarget) extendLineSelect(rightTarget.side, rightTarget.line);
                        }}
                      >
                        {row.right?.line.newLine ?? ''}
                        {rightTarget && !rightSelected && (
                          <button
                            type="button"
                            className="line-comment-btn"
                            aria-label={t('{0}번 줄에 코멘트 추가', rightTarget.line)}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              startLineSelect(rightTarget.side, rightTarget.line, e.shiftKey);
                            }}
                            onClick={(e) => {
                              if (e.detail === 0) {
                                setComposerRange({
                                  side: rightTarget.side,
                                  startLine: rightTarget.line,
                                  endLine: rightTarget.line,
                                });
                              }
                            }}
                          >
                            <PlusIcon size={12} />
                          </button>
                        )}
                      </td>
                      <td
                        className={`diff-code split-code ${
                          row.right ? `split-cell-${row.right.line.type}` : 'split-empty'
                        }${rightSelected ? ' line-comment-selected' : ''}${
                          rightStart ? ' line-comment-start' : ''
                        }${rightEnd ? ' line-comment-end' : ''}`}
                        onMouseEnter={() => {
                          if (rightTarget) extendLineSelect(rightTarget.side, rightTarget.line);
                        }}
                        dangerouslySetInnerHTML={{ __html: rightHtml || ' ' }}
                      />
                    </tr>

                    {(rowExisting.length > 0 || rowComments.length > 0 || isComposingHere) && (
                      <tr className="comment-row">
                        <td colSpan={4}>
                          <div className="comment-row-inner">
                            {renderExistingComments(rowExisting)}
                            {renderCommentsList(rowComments)}
                            {isComposingHere && composerRange && (
                              <CommentComposer
                                filePath={hunk.filePath}
                                startLine={
                                  composerRange.startLine !== composerRange.endLine
                                    ? composerRange.startLine
                                    : undefined
                                }
                                line={composerRange.endLine}
                                side={composerRange.side}
                                onSave={(body) => saveNewComment(composerRange, body)}
                                onCancel={() => setComposerRange(null)}
                              />
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </FragmentRow>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {hunk.canExpandContext && (
        <button
          type="button"
          className={CONTEXT_EXPAND_BTN_CLASS}
          disabled={expanding !== null}
          aria-busy={expanding === 'down'}
          onClick={() => handleExpand('down')}
        >
          <span className="inline-flex items-center gap-1.5 transition-opacity duration-150">
            {expanding === 'down' ? (
              <SyncIcon size={ICON_SIZE.xs} className="animate-[pr-chapter-spin_0.9s_linear_infinite]" />
            ) : (
              <UnfoldIcon size={ICON_SIZE.xs} />
            )}
            <span>{expanding === 'down' ? t('아래 20줄 불러오는 중') : t('아래 20줄 펼치기')}</span>
          </span>
        </button>
      )}
      {activeHint?.floating && (
        <div
          className="pointer-events-none fixed z-[60] max-w-[340px] animate-[panel-enter_120ms_cubic-bezier(0.16,1,0.3,1)] rounded-md border border-border-strong bg-elevated px-[11px] py-2"
          style={{ left: `${activeHint.x}px`, top: `${activeHint.y}px` }}
          role="tooltip"
        >
          <span className="mb-[3px] block font-mono text-xs font-semibold text-ink-primary">
            {activeHint.name}
          </span>
          <p className="m-0 break-keep whitespace-normal font-sans text-xs leading-[1.5] text-ink-body">
            {activeHint.note}
          </p>
        </div>
      )}
    </article>
  );
}

function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
