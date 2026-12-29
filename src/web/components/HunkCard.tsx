import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronsDownUp,
  Copy,
  FileCode2,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  CommentSide,
  DiffHunk,
  DiffLine,
  HunkLayer,
  InlineCommentDraft,
  ViewMode,
} from '../../shared/types';
import {
  annotateSymbolsInHtml,
  buildAlignedSplitRows,
  highlightLineWithMarks,
} from '../lib/inlineDiff';
import { CommentComposer } from './CommentComposer';

interface HunkCardProps {
  hunk: DiffHunk;
  viewMode: ViewMode;
  comments: InlineCommentDraft[];
  symbolNotes?: Record<string, string>;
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
  symbolNotes,
  onAddComment,
  onUpdateComment,
  onDeleteComment,
  onExpandContext,
}: HunkCardProps) {
  const [copied, setCopied] = useState(false);
  const [composerRange, setComposerRange] = useState<CommentRange | null>(null);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [expanding, setExpanding] = useState<'up' | 'down' | null>(null);
  const [hoveredSymbol, setHoveredSymbol] = useState<string | null>(null);
  const [activeHint, setActiveHint] = useState<{
    name: string;
    note: string;
    lineKey?: string;
    fallbackToBar: boolean;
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

  const hunkSymbolChips = useMemo(() => {
    if (!symbolNotes || !hunk.symbols) return [];
    return hunk.symbols
      .filter((sym) => Boolean(symbolNotes[sym]))
      .map((sym) => ({ name: sym, note: symbolNotes[sym] }));
  }, [hunk.symbols, symbolNotes]);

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
    setExpanding(direction);
    try {
      await onExpandContext(hunk.id, direction);
    } finally {
      setExpanding(null);
    }
  };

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

  const renderCommentsList = (lineComments: InlineCommentDraft[]) => {
    if (lineComments.length === 0) return null;
    return lineComments.map((c) => {
      const hasRange = c.startLine !== undefined && c.startLine !== c.line;
      const lineLabel = hasRange
        ? `${c.startLine}-${c.line}번 줄 (${Math.abs(c.line - c.startLine!) + 1}줄)`
        : `${c.line}번 줄`;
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
        <div key={c.id} className="inline-comment-card">
          <div className="inline-comment-head">
            <span className="inline-comment-meta">
              {c.side === 'LEFT' ? '변경 전' : '변경 후'} {lineLabel}
            </span>
            <div className="inline-comment-actions">
              <button
                type="button"
                className="icon-btn"
                aria-label="코멘트 수정"
                onClick={() => setEditingCommentId(c.id)}
              >
                <Pencil size={12} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label="코멘트 삭제"
                onClick={() => onDeleteComment(c.id)}
              >
                <Trash2 size={12} strokeWidth={1.75} />
              </button>
            </div>
          </div>
          <p className="inline-comment-body">{c.body}</p>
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
    <article className={`hunk-card${dragSelection ? ' selecting-lines' : ''}`} id={hunk.id}>
      <header className="hunk-header">
        <div className="hunk-file-info">
          <FileCode2
            size={14}
            strokeWidth={1.75}
            style={{ flexShrink: 0, color: 'var(--text-muted)' }}
          />
          <span className="hunk-path" title={hunk.filePath}>
            {hunk.filePath}
          </span>
          <span className="hunk-range">{hunk.header}</span>
        </div>

        <div className="hunk-right">
          <span className={`layer-badge layer-${hunk.layer}`}>
            {hunk.isNoise && hunk.noiseReason ? hunk.noiseReason : LAYER_LABEL[hunk.layer]}
          </span>
          <span className="hunk-delta">
            <span className="stat-add">+{hunk.additions}</span>
            <span className="stat-del">-{hunk.deletions}</span>
          </span>
          <button
            type="button"
            className="icon-btn"
            onClick={handleCopyPath}
            title="파일 경로와 줄 번호 복사"
            aria-label="파일 경로와 줄 번호 복사"
          >
            {copied ? <Check size={13} strokeWidth={2} /> : <Copy size={13} strokeWidth={1.75} />}
          </button>
        </div>
      </header>

      {hunkSymbolChips.length > 0 && (
        <div className="symbol-strip" aria-label="이 블록의 주요 심볼">
          <div className="symbol-strip-chips">
            {hunkSymbolChips.map((chip) => {
              const isSelected = hoveredSymbol === chip.name || activeHint?.name === chip.name;
              return (
                <span
                  key={chip.name}
                  className={`symbol-chip${isSelected ? ' active' : ''}`}
                  tabIndex={0}
                  onMouseEnter={() => setHoveredSymbol(chip.name)}
                  onMouseLeave={() =>
                    setHoveredSymbol((prev) => (prev === chip.name ? null : prev))
                  }
                  onFocus={() => setHoveredSymbol(chip.name)}
                  onBlur={() => setHoveredSymbol((prev) => (prev === chip.name ? null : prev))}
                >
                  <code className="symbol-chip-name">{chip.name}</code>
                </span>
              );
            })}
          </div>

          {((hoveredSymbol && symbolNotes?.[hoveredSymbol]) || activeHint?.fallbackToBar) && (
            <span className="symbol-strip-note" role="status">
              <span className="symbol-strip-comment">//</span>{' '}
              {(hoveredSymbol && symbolNotes?.[hoveredSymbol]) || activeHint?.note}
            </span>
          )}
        </div>
      )}

      {(hunk.movedFrom || (hunk.renameSummary && hunk.renameSummary.length > 0)) && (
        <div className="structural-note">
          {hunk.movedFrom && (
            <span>
              이동 원본: <code>{hunk.movedFrom.filePath}:{hunk.movedFrom.oldStart}</code> (유사도{' '}
              {hunk.movedFrom.similarity}%)
            </span>
          )}
          {hunk.renameSummary && hunk.renameSummary.length > 0 && (
            <span className="rename-chips">
              {hunk.renameSummary.map((r, i) => (
                <span key={i} className="rename-chip">
                  <code>{r.from}</code>
                  <ArrowRight size={11} strokeWidth={1.75} />
                  <code>{r.to}</code>
                </span>
              ))}
            </span>
          )}
        </div>
      )}

      {hunk.canExpandContext && firstLineNo > 1 && (
        <button
          type="button"
          className="context-expand-btn"
          disabled={expanding !== null}
          onClick={() => handleExpand('up')}
        >
          <ChevronsDownUp size={13} strokeWidth={1.75} />
          <span>{expanding === 'up' ? '불러오는 중...' : '위 20줄 펼치기'}</span>
        </button>
      )}

      <div
        className="diff-scroll"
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

          const hasGhostSpace = Boolean(lineKey) && freeSpace >= 220;
          setActiveHint({
            name,
            note,
            lineKey,
            fallbackToBar: !hasGhostSpace,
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

                const rowKey = `${hunk.id}:${idx}`;
                const showGhostNote =
                  activeHint !== null &&
                  !activeHint.fallbackToBar &&
                  activeHint.lineKey === rowKey;

                return (
                  <FragmentRow key={idx}>
                    <tr
                      data-line-key={rowKey}
                      className={`diff-row line-${line.type}${isSelected ? ' line-comment-selected' : ''}${
                        isSelectionStart ? ' line-comment-anchor' : ''
                      }`}
                      onMouseEnter={() => {
                        if (target) extendLineSelect(target.side, target.line);
                      }}
                    >
                      <td className="diff-num">{line.oldLine ?? ''}</td>
                      <td className="diff-num diff-num-action">
                        {line.newLine ?? ''}
                        {target && (
                          <button
                            type="button"
                            className="line-comment-btn"
                            aria-label={`${target.line}번 줄에 코멘트 추가`}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              startLineSelect(target.side, target.line, e.shiftKey);
                            }}
                          >
                            <Plus size={12} strokeWidth={2.2} />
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
                            <span className="inline-ghost-note" role="status">
                              // {activeHint.note}
                            </span>
                          )}
                        </span>
                      </td>
                    </tr>

                    {(lineComments.length > 0 || isComposingHere) && (
                      <tr className="comment-row">
                        <td colSpan={4}>
                          <div className="comment-row-inner">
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
                const rightSelected = isLineInRange(
                  activeRange,
                  rightTarget?.side,
                  rightTarget?.line,
                );

                const rowComments = [
                  ...(leftTarget ? commentsByKey.get(`LEFT:${leftTarget.line}`) ?? [] : []),
                  ...(rightTarget ? commentsByKey.get(`RIGHT:${rightTarget.line}`) ?? [] : []),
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
                        }${leftSelected ? ' line-comment-selected' : ''}`}
                        onMouseEnter={() => {
                          if (leftTarget) extendLineSelect(leftTarget.side, leftTarget.line);
                        }}
                      >
                        {row.left?.line.oldLine ?? ''}
                        {leftTarget && (
                          <button
                            type="button"
                            className="line-comment-btn"
                            aria-label={`변경 전 ${leftTarget.line}번 줄에 코멘트 추가`}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              startLineSelect(leftTarget.side, leftTarget.line, e.shiftKey);
                            }}
                          >
                            <Plus size={12} strokeWidth={2.2} />
                          </button>
                        )}
                      </td>
                      <td
                        className={`diff-code split-code ${
                          row.left ? `split-cell-${row.left.line.type}` : 'split-empty'
                        }${leftSelected ? ' line-comment-selected' : ''}`}
                        onMouseEnter={() => {
                          if (leftTarget) extendLineSelect(leftTarget.side, leftTarget.line);
                        }}
                        dangerouslySetInnerHTML={{ __html: leftHtml || ' ' }}
                      />

                      <td
                        className={`diff-num diff-num-action split-divider ${
                          row.right ? `split-cell-${row.right.line.type}` : 'split-empty'
                        }${rightSelected ? ' line-comment-selected' : ''}`}
                        onMouseEnter={() => {
                          if (rightTarget) extendLineSelect(rightTarget.side, rightTarget.line);
                        }}
                      >
                        {row.right?.line.newLine ?? ''}
                        {rightTarget && (
                          <button
                            type="button"
                            className="line-comment-btn"
                            aria-label={`${rightTarget.line}번 줄에 코멘트 추가`}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              startLineSelect(rightTarget.side, rightTarget.line, e.shiftKey);
                            }}
                          >
                            <Plus size={12} strokeWidth={2.2} />
                          </button>
                        )}
                      </td>
                      <td
                        className={`diff-code split-code ${
                          row.right ? `split-cell-${row.right.line.type}` : 'split-empty'
                        }${rightSelected ? ' line-comment-selected' : ''}`}
                        onMouseEnter={() => {
                          if (rightTarget) extendLineSelect(rightTarget.side, rightTarget.line);
                        }}
                        dangerouslySetInnerHTML={{ __html: rightHtml || ' ' }}
                      />
                    </tr>

                    {(rowComments.length > 0 || isComposingHere) && (
                      <tr className="comment-row">
                        <td colSpan={4}>
                          <div className="comment-row-inner">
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
          className="context-expand-btn"
          disabled={expanding !== null}
          onClick={() => handleExpand('down')}
        >
          <ChevronsDownUp size={13} strokeWidth={1.75} />
          <span>{expanding === 'down' ? '불러오는 중...' : '아래 20줄 펼치기'}</span>
        </button>
      )}
    </article>
  );
}

function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
