import { ChevronDown, ChevronRight, FlaskConical } from 'lucide-react';
import type {
  CommentSide,
  DiffHunk,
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
  symbolNotes?: Record<string, string>;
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
  symbolNotes,
  onToggle,
  onAddComment,
  onUpdateComment,
  onDeleteComment,
  onExpandContext,
}: CollapsibleDrawerProps) {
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
          {open ? (
            <ChevronDown size={15} strokeWidth={1.75} />
          ) : (
            <ChevronRight size={15} strokeWidth={1.75} />
          )}
          <FlaskConical size={14} strokeWidth={1.75} style={{ color: 'var(--status-success)' }} />
          <span>{title}</span>
        </span>
        <span className="drawer-trigger-right">
          +{additions} -{deletions} · {open ? '접기' : '펼치기 (t)'}
        </span>
      </button>

      {open && (
        <div className="drawer-body">
          {hunks.map((h) => (
            <HunkCard
              key={h.id}
              hunk={h}
              viewMode={viewMode}
              comments={comments.filter((c) => c.hunkId === h.id)}
              symbolNotes={symbolNotes}
              onAddComment={onAddComment}
              onUpdateComment={onUpdateComment}
              onDeleteComment={onDeleteComment}
              onExpandContext={onExpandContext}
            />
          ))}
        </div>
      )}
    </section>
  );
}
