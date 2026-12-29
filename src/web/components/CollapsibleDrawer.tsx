import { useLanguage } from '../lib/i18n';
import { ChevronRightIcon } from '@primer/octicons-react';
import { cn, ICON_SIZE } from './ui';
import type {
  CommentSide,
  DiffHunk,
  ExistingPrComment,
  InlineCommentDraft,
  ViewMode,
} from '../../shared/types';
import { HunkCard } from './HunkCard';

interface CollapsibleDrawerProps {
  id?: string;
  title: string;
  hunks: DiffHunk[];
  open: boolean;
  viewMode: ViewMode;
  comments: InlineCommentDraft[];
  existingComments?: ExistingPrComment[];
  symbolNotes?: Record<string, string>;
  repoRoot?: string;
  deltaHunkSet?: Set<string>;
  onToggle: () => void;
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

export function CollapsibleDrawer({
  id,
  title,
  hunks,
  open,
  viewMode,
  comments,
  existingComments = [],
  symbolNotes,
  repoRoot,
  deltaHunkSet,
  onToggle,
  onAddComment,
  onUpdateComment,
  onDeleteComment,
  onExpandContext,
}: CollapsibleDrawerProps) {
  const { t } = useLanguage();
  if (hunks.length === 0) return null;

  const additions = hunks.reduce((sum, h) => sum + h.additions, 0);
  const deletions = hunks.reduce((sum, h) => sum + h.deletions, 0);

  return (
    <section
      className="overflow-hidden rounded-lg border border-border-subtle bg-rail"
      id={id}
    >
      <button
        type="button"
        className="flex w-full cursor-pointer items-center justify-between gap-3 border-0 bg-transparent px-4 py-3 text-left text-md font-medium text-ink-body transition-colors duration-120 hover:bg-elevated hover:text-ink-primary"
        aria-expanded={open}
        onClick={onToggle}
      >
        <span className="flex items-center gap-2">
          <ChevronRightIcon
            size={ICON_SIZE.sm}
            className={cn(
              'shrink-0 transition-transform duration-[220ms] ease-[var(--ease-out-expo)] motion-reduce:duration-[1ms]',
              open && 'rotate-90',
            )}
          />
          <span>{title}</span>
        </span>
        <span className="font-mono text-xs text-ink-muted">
          +{additions} -{deletions} · {open ? t('접기') : t('펼치기 (t)')}
        </span>
      </button>

      <div
        className={cn(
          'grid transition-[grid-template-rows,opacity] duration-[260ms] ease-[var(--ease-out-expo)] motion-reduce:duration-[1ms]',
          open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
        )}
        aria-hidden={!open}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="flex flex-col gap-4 border-t border-border-subtle bg-canvas p-4">
            {hunks.map((h) => (
              <HunkCard
                key={h.id}
                hunk={h}
                viewMode={viewMode}
                comments={comments.filter((c) => c.hunkId === h.id)}
                existingComments={existingComments.filter((c) => c.filePath === h.filePath)}
                symbolNotes={symbolNotes}
                repoRoot={repoRoot}
                isDeltaChanged={deltaHunkSet?.has(h.id)}
                onAddComment={onAddComment}
                onUpdateComment={onUpdateComment}
                onDeleteComment={onDeleteComment}
                onExpandContext={onExpandContext}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
