import { useLanguage } from '../lib/i18n';
import { ChevronRightIcon } from '@primer/octicons-react';
import { ICON_SIZE } from './ui';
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
    <section className="drawer" id={id}>
      <button
        type="button"
        className="drawer-trigger"
        aria-expanded={open}
        onClick={onToggle}
      >
        <span className="drawer-trigger-left">
          <ChevronRightIcon
            size={ICON_SIZE.sm}
            className={`drawer-chevron${open ? ' open' : ''}`}
          />
          <span>{title}</span>
        </span>
        <span className="drawer-trigger-right">
          +{additions} -{deletions} · {open ? t('접기') : t('펼치기 (t)')}
        </span>
      </button>

      <div className={`drawer-panel${open ? ' open' : ''}`} aria-hidden={!open}>
        <div className="drawer-panel-inner">
          <div className="drawer-body">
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
