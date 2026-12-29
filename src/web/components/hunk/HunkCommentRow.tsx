import {
  CommentIcon,
  LinkExternalIcon,
  PencilIcon,
  TrashIcon,
} from '@primer/octicons-react';
import type { ExistingPrComment, InlineCommentDraft } from '../../../shared/types';
import { useLanguage } from '../../lib/i18n';
import { CommentComposer } from '../CommentComposer';
import { MarkdownBody } from '../MarkdownBody';
import type { CommentRange } from './useLineSelection';

const ICON_BTN_CLASS =
  'inline-flex h-[26px] w-[26px] cursor-pointer items-center justify-center rounded-sm border-0 bg-transparent text-ink-muted transition-colors duration-120 hover:bg-hover hover:text-ink-primary max-[960px]:h-8 max-[960px]:w-8';

interface HunkCommentRowProps {
  filePath: string;
  existingComments: ExistingPrComment[];
  draftComments: InlineCommentDraft[];
  editingCommentId: string | null;
  composerRange: CommentRange | null;
  isComposingHere: boolean;
  onStartEdit: (id: string) => void;
  onCancelEdit: () => void;
  onUpdateComment: (id: string, body: string) => void;
  onDeleteComment: (id: string) => void;
  onSaveNewComment: (range: CommentRange, body: string) => void;
  onCancelNewComment: () => void;
}

export function HunkCommentRow({
  filePath,
  existingComments,
  draftComments,
  editingCommentId,
  composerRange,
  isComposingHere,
  onStartEdit,
  onCancelEdit,
  onUpdateComment,
  onDeleteComment,
  onSaveNewComment,
  onCancelNewComment,
}: HunkCommentRowProps) {
  const { t } = useLanguage();

  if (existingComments.length === 0 && draftComments.length === 0 && !isComposingHere) {
    return null;
  }

  return (
    <tr className="comment-row">
      <td colSpan={4}>
        <div className="comment-row-inner">
          {existingComments.map((c) => (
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
          ))}

          {draftComments.map((c) => {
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
                  onCancelEdit();
                }}
                onCancel={onCancelEdit}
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
                      onClick={() => onStartEdit(c.id)}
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
          })}

          {isComposingHere && composerRange && (
            <CommentComposer
              filePath={filePath}
              startLine={
                composerRange.startLine !== composerRange.endLine
                  ? composerRange.startLine
                  : undefined
              }
              line={composerRange.endLine}
              side={composerRange.side}
              onSave={(body) => onSaveNewComment(composerRange, body)}
              onCancel={onCancelNewComment}
            />
          )}
        </div>
      </td>
    </tr>
  );
}
