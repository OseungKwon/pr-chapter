import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRightIcon, SyncIcon, UnfoldIcon } from '@primer/octicons-react';
import type { DiffHunk, ExistingPrComment, InlineCommentDraft } from '../../shared/types';
import { useLanguage } from '../lib/i18n';
import { useReviewWorkspace } from '../context/ReviewWorkspaceContext';
import { buildAlignedSplitRows } from '../lib/inlineDiff';
import { cn, ICON_SIZE } from './ui';
import { HunkHeader } from './hunk/HunkHeader';
import { UnifiedDiffTable } from './hunk/UnifiedDiffTable';
import { SplitDiffTable } from './hunk/SplitDiffTable';
import {
  HunkSymbolTooltip,
  resolveSymbolHintFromMouseOver,
  type ActiveSymbolHint,
} from './hunk/HunkSymbolTooltip';
import { useLineSelection, type CommentRange } from './hunk/useLineSelection';

interface HunkCardProps {
  hunk: DiffHunk;
  collapsible?: boolean;
}

const CONTEXT_EXPAND_BTN_CLASS =
  'inline-flex h-[30px] w-full cursor-pointer items-center justify-center gap-1.5 border-x-0 border-y border-border-subtle bg-canvas px-3 font-mono text-xs text-ink-muted transition-colors duration-150 ease-[var(--ease-out-expo)] hover:not-disabled:bg-accent-soft hover:not-disabled:text-accent disabled:bg-subtle disabled:text-accent motion-reduce:duration-[1ms]';

export const HunkCard = memo(function HunkCard({ hunk, collapsible = true }: HunkCardProps) {
  const { t } = useLanguage();
  const {
    session,
    effectiveViewMode: viewMode,
    comments: allComments,
    deltaHunkSet,
    collapsedHunks,
    toggleCollapseHunk,
    addComment,
    updateComment,
    deleteComment,
    expandContext,
  } = useReviewWorkspace();

  const comments = useMemo(
    () => allComments.filter((c) => c.hunkId === hunk.id),
    [allComments, hunk.id],
  );
  const existingComments = useMemo(
    () => (session.existingComments ?? []).filter((c) => c.filePath === hunk.filePath),
    [session.existingComments, hunk.filePath],
  );
  const collapsed = collapsible ? collapsedHunks.has(hunk.id) : false;

  const diffScrollRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLElement | null>(null);
  const expandTimerRef = useRef<number | null>(null);
  const [hasHorizontalOverflow, setHasHorizontalOverflow] = useState(false);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [expanding, setExpanding] = useState<'up' | 'down' | null>(null);
  const [freshLineKeys, setFreshLineKeys] = useState<Set<string>>(new Set());
  const [activeHint, setActiveHint] = useState<ActiveSymbolHint | null>(null);
  const [pinnedHint, setPinnedHint] = useState<ActiveSymbolHint | null>(null);

  const {
    composerRange,
    setComposerRange,
    dragSelection,
    activeRange,
    startLineSelect,
    extendLineSelect,
  } = useLineSelection();

  useEffect(() => {
    const scrollArea = diffScrollRef.current;
    const table = scrollArea?.querySelector('table');
    if (!scrollArea || !table) return;
    const measure = () =>
      setHasHorizontalOverflow(scrollArea.scrollWidth > scrollArea.clientWidth + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(scrollArea);
    observer.observe(table);
    measure();
    return () => observer.disconnect();
  }, [hunk.lines, viewMode, collapsed]);

  useEffect(
    () => () => {
      if (expandTimerRef.current) window.clearTimeout(expandTimerRef.current);
    },
    [],
  );

  const { rows: splitRows, unifiedWordDiff } = useMemo(
    () =>
      collapsed
        ? { rows: [], unifiedWordDiff: new Map() }
        : buildAlignedSplitRows(hunk.lines),
    [hunk.lines, collapsed],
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

  const firstLineNo = hunk.lines[0]?.newLine ?? hunk.lines[0]?.oldLine ?? hunk.newStart;

  const handleExpand = async (direction: 'up' | 'down') => {
    const prevHeight = cardRef.current?.getBoundingClientRect().height ?? 0;
    const prevScrollY = window.scrollY;
    const prevLines = new Set(
      hunk.lines.map((l) => `${l.type}:${l.oldLine ?? ''}:${l.newLine ?? ''}`),
    );
    setExpanding(direction);
    try {
      await expandContext(hunk.id, direction);
      requestAnimationFrame(() => {
        if (direction === 'up' && cardRef.current) {
          const nextHeight = cardRef.current.getBoundingClientRect().height;
          const delta = nextHeight - prevHeight;
          if (delta > 0) window.scrollTo({ top: prevScrollY + delta });
        }
      });
      if (expandTimerRef.current) window.clearTimeout(expandTimerRef.current);
      setFreshLineKeys(prevLines);
      expandTimerRef.current = window.setTimeout(() => setFreshLineKeys(new Set()), 850);
    } finally {
      setExpanding(null);
    }
  };

  const saveNewComment = (range: CommentRange, body: string) => {
    const isMulti = range.startLine !== range.endLine;
    addComment({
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

  const sharedTableProps = {
    hunk,
    symbolNotes: session.symbolNotes,
    commentsByKey,
    existingByKey,
    activeRange,
    composerRange,
    isDragging: Boolean(dragSelection),
    editingCommentId,
    onStartLineSelect: startLineSelect,
    onExtendLineSelect: extendLineSelect,
    onQuickCompose: setComposerRange,
    onStartEdit: setEditingCommentId,
    onCancelEdit: () => setEditingCommentId(null),
    onUpdateComment: updateComment,
    onDeleteComment: deleteComment,
    onSaveNewComment: saveNewComment,
    onCancelNewComment: () => setComposerRange(null),
  };

  return (
    <article
      ref={cardRef}
      className={cn(
        'group/card overflow-clip rounded-lg border border-border-subtle bg-elevated',
        !collapsed && '[content-visibility:auto] [contain-intrinsic-size:auto_320px]',
        dragSelection && 'selecting-lines select-none',
      )}
      id={hunk.id}
    >
      <HunkHeader
        hunk={hunk}
        repoRoot={session.repoRoot}
        isDeltaChanged={deltaHunkSet.has(hunk.id)}
        collapsed={collapsed}
        onToggleCollapse={collapsible ? () => toggleCollapseHunk(hunk.id) : undefined}
      />

      {!collapsed && (
        <>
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
                  <SyncIcon
                    size={ICON_SIZE.xs}
                    className="animate-[pr-chapter-spin_0.9s_linear_infinite]"
                  />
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
            className="overflow-x-auto [container-type:inline-size] rounded-b-lg focus-visible:outline-offset-[-2px]"
            tabIndex={hasHorizontalOverflow ? 0 : undefined}
            role={hasHorizontalOverflow ? 'region' : undefined}
            aria-label={
              hasHorizontalOverflow
                ? t('{0} 변경 코드, 가로 스크롤 가능', hunk.filePath)
                : undefined
            }
            onMouseOver={(e) => {
              const next = resolveSymbolHintFromMouseOver(e, viewMode);
              if (next) setActiveHint(next);
            }}
            onClick={(e) => {
              const next = resolveSymbolHintFromMouseOver(e, viewMode);
              if (next) {
                e.stopPropagation();
                setPinnedHint(next);
              }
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
              <UnifiedDiffTable
                {...sharedTableProps}
                unifiedWordDiff={unifiedWordDiff}
                freshLineKeys={freshLineKeys}
                activeHint={activeHint}
              />
            ) : (
              <SplitDiffTable {...sharedTableProps} splitRows={splitRows} />
            )}
          </div>

          {hunk.canExpandContext && hunk.canExpandDown !== false && (
            <button
              type="button"
              className={CONTEXT_EXPAND_BTN_CLASS}
              disabled={expanding !== null}
              aria-busy={expanding === 'down'}
              onClick={() => handleExpand('down')}
            >
              <span className="inline-flex items-center gap-1.5 transition-opacity duration-150">
                {expanding === 'down' ? (
                  <SyncIcon
                    size={ICON_SIZE.xs}
                    className="animate-[pr-chapter-spin_0.9s_linear_infinite]"
                  />
                ) : (
                  <UnfoldIcon size={ICON_SIZE.xs} />
                )}
                <span>
                  {expanding === 'down' ? t('아래 20줄 불러오는 중') : t('아래 20줄 펼치기')}
                </span>
              </span>
            </button>
          )}

          <HunkSymbolTooltip
            hint={pinnedHint ?? activeHint}
            excludeFile={hunk.filePath}
            sessionId={session.id}
            repoRoot={session.repoRoot}
            pinned={pinnedHint !== null}
            onClose={() => setPinnedHint(null)}
          />
        </>
      )}
    </article>
  );
});
