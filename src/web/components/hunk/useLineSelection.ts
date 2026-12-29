import { useEffect, useRef, useState } from 'react';
import type { CommentSide } from '../../../shared/types';

export interface CommentRange {
  side: CommentSide;
  startLine: number;
  endLine: number;
}

export function normalizeRange(side: CommentSide, a: number, b: number): CommentRange {
  return {
    side,
    startLine: Math.min(a, b),
    endLine: Math.max(a, b),
  };
}

export function isLineInRange(
  range: CommentRange | null,
  side: CommentSide | undefined,
  lineNo: number | undefined,
): boolean {
  if (!range || !side || lineNo === undefined || range.side !== side) return false;
  return lineNo >= range.startLine && lineNo <= range.endLine;
}

export function useLineSelection() {
  const [composerRange, setComposerRange] = useState<CommentRange | null>(null);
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

  return {
    composerRange,
    setComposerRange,
    dragSelection,
    activeRange,
    startLineSelect,
    extendLineSelect,
  };
}
