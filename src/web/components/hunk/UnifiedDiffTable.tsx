import { Fragment, memo, useMemo } from 'react';
import { PlusIcon } from '@primer/octicons-react';
import type {
  CommentSide,
  DiffHunk,
  DiffLine,
  ExistingPrComment,
  InlineCommentDraft,
} from '../../../shared/types';
import { useLanguage } from '../../lib/i18n';
import {
  annotateSymbolsInHtml,
  highlightLineWithMarks,
  type TextRange,
} from '../../lib/inlineDiff';
import { HunkCommentRow } from './HunkCommentRow';
import type { ActiveSymbolHint } from './HunkSymbolTooltip';
import { isLineInRange, type CommentRange } from './useLineSelection';

interface WordDiffEntry {
  ranges: TextRange[];
  kind: 'diff-word-add' | 'diff-word-del';
}

interface UnifiedDiffTableProps {
  hunk: DiffHunk;
  symbolNotes?: Record<string, string>;
  unifiedWordDiff: Map<number, WordDiffEntry>;
  commentsByKey: Map<string, InlineCommentDraft[]>;
  existingByKey: Map<string, ExistingPrComment[]>;
  activeRange: CommentRange | null;
  composerRange: CommentRange | null;
  isDragging: boolean;
  editingCommentId: string | null;
  freshLineKeys: Set<string>;
  activeHint: ActiveSymbolHint | null;
  onStartLineSelect: (side: CommentSide, line: number, shiftKey: boolean) => void;
  onExtendLineSelect: (side: CommentSide, line: number) => void;
  onQuickCompose: (range: CommentRange) => void;
  onStartEdit: (id: string) => void;
  onCancelEdit: () => void;
  onUpdateComment: (id: string, body: string) => void;
  onDeleteComment: (id: string) => void;
  onSaveNewComment: (range: CommentRange, body: string) => void;
  onCancelNewComment: () => void;
}

function getCommentKeyForLine(line: DiffLine): { side: CommentSide; line: number } | null {
  if (line.type === 'del' && line.oldLine !== null) {
    return { side: 'LEFT', line: line.oldLine };
  }
  if (line.newLine !== null) {
    return { side: 'RIGHT', line: line.newLine };
  }
  return null;
}

export const UnifiedDiffTable = memo(function UnifiedDiffTable({
  hunk,
  symbolNotes,
  unifiedWordDiff,
  commentsByKey,
  existingByKey,
  activeRange,
  composerRange,
  isDragging,
  editingCommentId,
  freshLineKeys,
  activeHint,
  onStartLineSelect,
  onExtendLineSelect,
  onQuickCompose,
  onStartEdit,
  onCancelEdit,
  onUpdateComment,
  onDeleteComment,
  onSaveNewComment,
  onCancelNewComment,
}: UnifiedDiffTableProps) {
  const { t } = useLanguage();
  const highlightedLines = useMemo(
    () =>
      hunk.lines.map((line, idx) => {
        const markInfo = unifiedWordDiff.get(idx);
        return annotateSymbolsInHtml(
          highlightLineWithMarks(
            line.content,
            hunk.language,
            markInfo?.ranges,
            markInfo?.kind ?? 'diff-word-add',
          ),
          symbolNotes,
        );
      }),
    [hunk.lines, hunk.language, unifiedWordDiff, symbolNotes],
  );

  return (
    <table className="diff-table">
      <tbody>
        {hunk.lines.map((line, idx) => {
          const sign = line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' ';
          const highlighted = highlightedLines[idx];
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
            !isDragging &&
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
            <Fragment key={idx}>
              <tr
                data-line-key={rowKey}
                className={`diff-row line-${line.type}${
                  isFreshLine ? ' line-context-fresh' : ''
                }${isSelected ? ' line-comment-selected' : ''}${
                  isSelectionStart ? ' line-comment-start' : ''
                }${isSelectionEnd ? ' line-comment-end' : ''}`}
                onMouseEnter={() => {
                  if (target) onExtendLineSelect(target.side, target.line);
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
                        onStartLineSelect(target.side, target.line, e.shiftKey);
                      }}
                      onClick={(e) => {
                        if (e.detail === 0) {
                          onQuickCompose({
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

              <HunkCommentRow
                filePath={hunk.filePath}
                existingComments={lineExisting}
                draftComments={lineComments}
                editingCommentId={editingCommentId}
                composerRange={composerRange}
                isComposingHere={isComposingHere}
                onStartEdit={onStartEdit}
                onCancelEdit={onCancelEdit}
                onUpdateComment={onUpdateComment}
                onDeleteComment={onDeleteComment}
                onSaveNewComment={onSaveNewComment}
                onCancelNewComment={onCancelNewComment}
              />
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
});
