import { Fragment, memo, useMemo } from 'react';
import { PlusIcon } from '@primer/octicons-react';
import type {
  CommentSide,
  DiffHunk,
  ExistingPrComment,
  InlineCommentDraft,
} from '../../../shared/types';
import { useLanguage } from '../../lib/i18n';
import {
  annotateSymbolsInHtml,
  highlightLineWithMarks,
  type AlignedSplitRow,
} from '../../lib/inlineDiff';
import { HunkCommentRow } from './HunkCommentRow';
import { isLineInRange, type CommentRange } from './useLineSelection';

interface SplitDiffTableProps {
  hunk: DiffHunk;
  symbolNotes?: Record<string, string>;
  splitRows: AlignedSplitRow[];
  commentsByKey: Map<string, InlineCommentDraft[]>;
  existingByKey: Map<string, ExistingPrComment[]>;
  activeRange: CommentRange | null;
  composerRange: CommentRange | null;
  isDragging: boolean;
  editingCommentId: string | null;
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

export const SplitDiffTable = memo(function SplitDiffTable({
  hunk,
  symbolNotes,
  splitRows,
  commentsByKey,
  existingByKey,
  activeRange,
  composerRange,
  isDragging,
  editingCommentId,
  onStartLineSelect,
  onExtendLineSelect,
  onQuickCompose,
  onStartEdit,
  onCancelEdit,
  onUpdateComment,
  onDeleteComment,
  onSaveNewComment,
  onCancelNewComment,
}: SplitDiffTableProps) {
  const { t } = useLanguage();
  const highlightedRows = useMemo(
    () =>
      splitRows.map((row) => ({
        leftHtml: row.left
          ? annotateSymbolsInHtml(
              highlightLineWithMarks(
                row.left.line.content,
                hunk.language,
                row.wordDiff?.delRanges,
                'diff-word-del',
              ),
              symbolNotes,
            )
          : '',
        rightHtml: row.right
          ? annotateSymbolsInHtml(
              highlightLineWithMarks(
                row.right.line.content,
                hunk.language,
                row.wordDiff?.addRanges,
                'diff-word-add',
              ),
              symbolNotes,
            )
          : '',
      })),
    [splitRows, hunk.language, symbolNotes],
  );

  return (
    <table className="diff-table split-table">
      <tbody>
        {splitRows.map((row, idx) => {
          const { leftHtml, rightHtml } = highlightedRows[idx];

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
          const rightSelected = isLineInRange(activeRange, rightTarget?.side, rightTarget?.line);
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
          const isComposingHere = Boolean(
            !isDragging &&
              composerRange !== null &&
              ((leftTarget &&
                composerRange.side === 'LEFT' &&
                composerRange.endLine === leftTarget.line) ||
                (rightTarget &&
                  composerRange.side === 'RIGHT' &&
                  composerRange.endLine === rightTarget.line)),
          );

          return (
            <Fragment key={idx}>
              <tr className="diff-row split-row">
                <td
                  className={`diff-num diff-num-action ${
                    row.left ? `split-cell-${row.left.line.type}` : 'split-empty'
                  }${leftSelected ? ' line-comment-selected' : ''}${
                    leftStart ? ' line-comment-start' : ''
                  }${leftEnd ? ' line-comment-end' : ''}`}
                  onMouseEnter={() => {
                    if (leftTarget) onExtendLineSelect(leftTarget.side, leftTarget.line);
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
                        onStartLineSelect(leftTarget.side, leftTarget.line, e.shiftKey);
                      }}
                      onClick={(e) => {
                        if (e.detail === 0) {
                          onQuickCompose({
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
                    if (leftTarget) onExtendLineSelect(leftTarget.side, leftTarget.line);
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
                    if (rightTarget) onExtendLineSelect(rightTarget.side, rightTarget.line);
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
                        onStartLineSelect(rightTarget.side, rightTarget.line, e.shiftKey);
                      }}
                      onClick={(e) => {
                        if (e.detail === 0) {
                          onQuickCompose({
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
                    if (rightTarget) onExtendLineSelect(rightTarget.side, rightTarget.line);
                  }}
                  dangerouslySetInnerHTML={{ __html: rightHtml || ' ' }}
                />
              </tr>

              <HunkCommentRow
                filePath={hunk.filePath}
                existingComments={rowExisting}
                draftComments={rowComments}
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
