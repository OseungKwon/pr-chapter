import type { DiffLine } from '../../shared/types';
import { highlightLine } from './highlight';

export interface TextRange {
  start: number;
  end: number;
}

export interface WordDiffPair {
  delRanges: TextRange[];
  addRanges: TextRange[];
}

export interface AlignedSplitRow {
  left: { line: DiffLine; index: number } | null;
  right: { line: DiffLine; index: number } | null;
  wordDiff?: WordDiffPair;
}

const TOKEN_RE = /[A-Za-z0-9_$]+|\s+|[^\sA-Za-z0-9_$]/g;

function tokenize(line: string): Array<{ text: string; start: number; end: number }> {
  const tokens: Array<{ text: string; start: number; end: number }> = [];
  let match: RegExpExecArray | null;
  TOKEN_RE.lastIndex = 0;
  while ((match = TOKEN_RE.exec(line)) !== null) {
    tokens.push({
      text: match[0],
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  return tokens;
}

function mergeRanges(ranges: TextRange[]): TextRange[] {
  if (ranges.length <= 1) return ranges;
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const merged: TextRange[] = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = sorted[i];
    if (curr.start <= prev.end) {
      prev.end = Math.max(prev.end, curr.end);
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
}

export function computeWordDiff(oldLine: string, newLine: string): WordDiffPair | null {
  if (oldLine === newLine) return null;
  const a = tokenize(oldLine);
  const b = tokenize(newLine);

  // Skip overly long lines to stay snappy
  if (a.length > 160 || b.length > 160 || a.length === 0 || b.length === 0) {
    return null;
  }

  const m = a.length;
  const n = b.length;
  const dp: Int32Array[] = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i].text === b[j].text) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const lcsLen = dp[0][0];
  const similarity = (2 * lcsLen) / (m + n);
  if (similarity < 0.45) {
    return null;
  }

  const delRanges: TextRange[] = [];
  const addRanges: TextRange[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i].text === b[j].text) {
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      delRanges.push({ start: a[i].start, end: a[i].end });
      i++;
    } else {
      addRanges.push({ start: b[j].start, end: b[j].end });
      j++;
    }
  }
  while (i < m) {
    delRanges.push({ start: a[i].start, end: a[i].end });
    i++;
  }
  while (j < n) {
    addRanges.push({ start: b[j].start, end: b[j].end });
    j++;
  }

  const trimmedDel = mergeRanges(delRanges).filter(
    (r) => oldLine.slice(r.start, r.end).trim().length > 0,
  );
  const trimmedAdd = mergeRanges(addRanges).filter(
    (r) => newLine.slice(r.start, r.end).trim().length > 0,
  );

  // Merge neighboring non-whitespace ranges separated only by a single space
  const bridgeSingleSpaces = (src: string, ranges: TextRange[]): TextRange[] => {
    if (ranges.length <= 1) return ranges;
    const out: TextRange[] = [{ ...ranges[0] }];
    for (let k = 1; k < ranges.length; k++) {
      const prev = out[out.length - 1];
      const curr = ranges[k];
      const gap = src.slice(prev.end, curr.start);
      if (gap.length > 0 && /^\s+$/.test(gap) && gap.length <= 2) {
        prev.end = curr.end;
      } else {
        out.push({ ...curr });
      }
    }
    return out;
  };

  return {
    delRanges: bridgeSingleSpaces(oldLine, trimmedDel),
    addRanges: bridgeSingleSpaces(newLine, trimmedAdd),
  };
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function decodeEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

/**
 * Wraps character offset ranges in `<mark>` tags while preserving highlight.js span tags.
 */
export function highlightLineWithMarks(
  code: string,
  language: string,
  ranges: TextRange[] | undefined,
  markClass: 'diff-word-add' | 'diff-word-del',
): string {
  const baseHtml = highlightLine(code, language);
  if (!ranges || ranges.length === 0) return baseHtml;

  const parts = baseHtml.split(/(<[^>]+>)/g);
  let cursor = 0;
  let rangeIdx = 0;
  const out: string[] = [];
  let inMark = false;
  const markIndicesByRange = new Map<number, number[]>();
  let activeRangeIdx = -1;

  const openMark = (rIdx: number) => {
    const outIdx = out.length;
    out.push(`<mark class="${markClass}" data-r="${rIdx}">`);
    inMark = true;
    activeRangeIdx = rIdx;
    const list = markIndicesByRange.get(rIdx) ?? [];
    list.push(outIdx);
    markIndicesByRange.set(rIdx, list);
  };

  const closeMark = () => {
    if (!inMark) return;
    out.push('</mark>');
    inMark = false;
    activeRangeIdx = -1;
  };

  for (const part of parts) {
    if (!part) continue;
    if (part.startsWith('<')) {
      // Close mark cleanly before span boundaries so HTML stays strictly valid
      closeMark();
      out.push(part);
      continue;
    }

    const plain = decodeEntities(part);
    const partEnd = cursor + plain.length;
    let localPos = 0;

    while (rangeIdx < ranges.length && ranges[rangeIdx].end <= cursor) {
      rangeIdx++;
    }

    let r = rangeIdx;
    while (r < ranges.length && ranges[r].start < partEnd) {
      const ovStart = Math.max(ranges[r].start, cursor) - cursor;
      const ovEnd = Math.min(ranges[r].end, partEnd) - cursor;

      if (ovStart > localPos) {
        closeMark();
        out.push(escapeHtml(plain.slice(localPos, ovStart)));
      }
      if (ovEnd > ovStart) {
        if (!inMark || activeRangeIdx !== r) {
          closeMark();
          openMark(r);
        }
        out.push(escapeHtml(plain.slice(ovStart, ovEnd)));
      }
      localPos = Math.max(localPos, ovEnd);
      if (ranges[r].end <= partEnd) {
        r++;
      } else {
        break;
      }
    }

    if (localPos < plain.length) {
      closeMark();
      out.push(escapeHtml(plain.slice(localPos)));
    }
    cursor = partEnd;
    rangeIdx = r;
  }

  closeMark();

  // Apply mark-start / mark-end only to the outer edges of each contiguous range
  for (const indices of markIndicesByRange.values()) {
    const firstIdx = indices[0];
    const lastIdx = indices[indices.length - 1];
    out[firstIdx] = out[firstIdx].replace(
      `class="${markClass}"`,
      firstIdx === lastIdx
        ? `class="${markClass} mark-start mark-end"`
        : `class="${markClass} mark-start"`,
    );
    if (lastIdx !== firstIdx) {
      out[lastIdx] = out[lastIdx].replace(
        `class="${markClass}"`,
        `class="${markClass} mark-end"`,
      );
    }
  }

  return out.join('');
}

function escapeAttr(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const symbolRegexCache = new WeakMap<Record<string, string>, RegExp | null>();

function getSymbolRegex(symbolNotes: Record<string, string>): RegExp | null {
  if (symbolRegexCache.has(symbolNotes)) {
    return symbolRegexCache.get(symbolNotes) ?? null;
  }
  const keys = Object.keys(symbolNotes).filter((k) => k.length >= 2);
  if (keys.length === 0) {
    symbolRegexCache.set(symbolNotes, null);
    return null;
  }
  const escapedKeys = keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`\\b(${escapedKeys.join('|')})\\b`, 'g');
  symbolRegexCache.set(symbolNotes, re);
  return re;
}

/**
 * Adds hover tooltip attributes to known symbols inside already-highlighted HTML.
 */
export function annotateSymbolsInHtml(
  html: string,
  symbolNotes: Record<string, string> | undefined,
): string {
  if (!symbolNotes) return html;
  const re = getSymbolRegex(symbolNotes);
  if (!re) return html;

  return html
    .split(/(<[^>]+>|&(?:#\d+|#x[\da-fA-F]+|[a-zA-Z]+);)/g)
    .map((part) => {
      if (!part || part.startsWith('<') || part.startsWith('&')) return part;
      re.lastIndex = 0;
      return part.replace(re, (match) => {
        const note = symbolNotes[match];
        if (!note) return match;
        return `<span class="syn-symbol-hint" data-symbol-name="${escapeAttr(match)}" data-symbol-note="${escapeAttr(note)}">${match}</span>`;
      });
    })
    .join('');
}

/**
 * Aligns unified DiffLines into Split rows and computes intra-line word diffs for paired lines.
 */
export function buildAlignedSplitRows(lines: DiffLine[]): {
  rows: AlignedSplitRow[];
  unifiedWordDiff: Map<number, { ranges: TextRange[]; kind: 'diff-word-add' | 'diff-word-del' }>;
} {
  const rows: AlignedSplitRow[] = [];
  const unifiedWordDiff = new Map<
    number,
    { ranges: TextRange[]; kind: 'diff-word-add' | 'diff-word-del' }
  >();

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.type === 'context') {
      rows.push({
        left: { line, index: i },
        right: { line, index: i },
      });
      i++;
      continue;
    }

    const delBlock: Array<{ line: DiffLine; index: number }> = [];
    while (i < lines.length && lines[i].type === 'del') {
      delBlock.push({ line: lines[i], index: i });
      i++;
    }

    const addBlock: Array<{ line: DiffLine; index: number }> = [];
    while (i < lines.length && lines[i].type === 'add') {
      addBlock.push({ line: lines[i], index: i });
      i++;
    }

    const maxLen = Math.max(delBlock.length, addBlock.length);
    for (let k = 0; k < maxLen; k++) {
      const left = delBlock[k] ?? null;
      const right = addBlock[k] ?? null;
      let wordDiff: WordDiffPair | undefined;

      if (left && right) {
        const pair = computeWordDiff(left.line.content, right.line.content);
        if (pair) {
          wordDiff = pair;
          if (pair.delRanges.length > 0) {
            unifiedWordDiff.set(left.index, { ranges: pair.delRanges, kind: 'diff-word-del' });
          }
          if (pair.addRanges.length > 0) {
            unifiedWordDiff.set(right.index, { ranges: pair.addRanges, kind: 'diff-word-add' });
          }
        }
      }

      rows.push({ left, right, wordDiff });
    }
  }

  return { rows, unifiedWordDiff };
}
