import type { DiffHunk, RenamePair } from '../shared/types.js';

const RESERVED_KEYWORDS = new Set([
  'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue',
  'default', 'delete', 'do', 'else', 'enum', 'export', 'extends', 'false',
  'finally', 'for', 'from', 'function', 'if', 'import', 'in', 'instanceof',
  'interface', 'let', 'new', 'null', 'of', 'private', 'protected', 'public',
  'readonly', 'return', 'static', 'super', 'switch', 'this', 'throw', 'true',
  'try', 'type', 'typeof', 'undefined', 'var', 'void', 'while', 'def', 'self',
  'None', 'True', 'False', 'func', 'struct', 'impl', 'pub', 'fn', 'match',
]);

function normalizeCodeLines(lines: string[]): string[] {
  return lines
    .map((l) => l.trim().replace(/\s+/g, ' '))
    .filter((l) => l.length > 0);
}

function tokenBigramSet(text: string): Set<string> {
  const compact = text.replace(/\s+/g, '');
  const set = new Set<string>();
  if (compact.length < 2) {
    if (compact.length > 0) set.add(compact);
    return set;
  }
  for (let i = 0; i < compact.length - 1; i++) {
    set.add(compact.slice(i, i + 2));
  }
  return set;
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

const STRING_OR_IDENT_RE =
  /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|([A-Za-z_$][A-Za-z0-9_$]*)/g;

function tokenizeWithMask(line: string): { skeleton: string; identifiers: string[] } {
  const identifiers: string[] = [];
  const skeleton = line.replace(STRING_OR_IDENT_RE, (full, strLit: string | undefined, word: string | undefined) => {
    if (strLit !== undefined) return strLit;
    if (!word || RESERVED_KEYWORDS.has(word)) return full;
    identifiers.push(word);
    return '$ID';
  });
  return { skeleton: skeleton.replace(/\s+/g, ' ').trim(), identifiers };
}

function detectPureRename(delLines: string[], addLines: string[]): RenamePair[] | null {
  const normDel = normalizeCodeLines(delLines);
  const normAdd = normalizeCodeLines(addLines);
  if (normDel.length === 0 || normDel.length !== normAdd.length) return null;

  const forwardMap = new Map<string, string>();
  const reverseMap = new Map<string, string>();
  let renamedCount = 0;

  for (let i = 0; i < normDel.length; i++) {
    const dTok = tokenizeWithMask(normDel[i]);
    const aTok = tokenizeWithMask(normAdd[i]);

    if (dTok.skeleton !== aTok.skeleton) return null;
    if (dTok.identifiers.length !== aTok.identifiers.length) return null;

    for (let j = 0; j < dTok.identifiers.length; j++) {
      const from = dTok.identifiers[j];
      const to = aTok.identifiers[j];

      const existingForward = forwardMap.get(from);
      if (existingForward !== undefined && existingForward !== to) return null;
      const existingReverse = reverseMap.get(to);
      if (existingReverse !== undefined && existingReverse !== from) return null;

      forwardMap.set(from, to);
      reverseMap.set(to, from);
      if (from !== to) renamedCount++;
    }
  }

  if (renamedCount === 0) return null;

  const pairs: RenamePair[] = [];
  for (const [from, to] of forwardMap.entries()) {
    if (from !== to) {
      pairs.push({ from, to });
    }
  }
  return pairs.length > 0 ? pairs : null;
}

/**
 * Pure structural noise detector (Pass 1: moved code blocks, Pass 2: 1:1 pure renames).
 * Designed with a pure function signature so a WASM tree-sitter implementation can replace it later.
 */
export function detectStructuralNoise(hunks: DiffHunk[]): DiffHunk[] {
  const result = hunks.map((h) => ({ ...h }));

  // Pass 1: Detect code moved across files or locations (min 4 changed lines)
  const delCandidates: Array<{ idx: number; norm: string; bigrams: Set<string>; lineCount: number }> = [];
  const addCandidates: Array<{ idx: number; norm: string; bigrams: Set<string>; lineCount: number }> = [];

  for (let i = 0; i < result.length; i++) {
    const h = result[i];
    if (h.isNoise) continue;

    const dels = normalizeCodeLines(h.lines.filter((l) => l.type === 'del').map((l) => l.content));
    const adds = normalizeCodeLines(h.lines.filter((l) => l.type === 'add').map((l) => l.content));

    if (dels.length >= 4 && adds.length === 0) {
      const norm = dels.join('\n');
      delCandidates.push({ idx: i, norm, bigrams: tokenBigramSet(norm), lineCount: dels.length });
    } else if (adds.length >= 4 && dels.length === 0) {
      const norm = adds.join('\n');
      addCandidates.push({ idx: i, norm, bigrams: tokenBigramSet(norm), lineCount: adds.length });
    }
  }

  const matchedDels = new Set<number>();
  for (const add of addCandidates) {
    let bestDel: (typeof delCandidates)[number] | null = null;
    let bestSim = 0;

    for (const del of delCandidates) {
      if (matchedDels.has(del.idx)) continue;
      if (Math.abs(del.lineCount - add.lineCount) > 2) continue;
      const sim = del.norm === add.norm ? 1 : jaccardSimilarity(del.bigrams, add.bigrams);
      if (sim >= 0.92 && sim > bestSim) {
        bestSim = sim;
        bestDel = del;
      }
    }

    if (bestDel) {
      matchedDels.add(bestDel.idx);
      const src = result[bestDel.idx];
      const dst = result[add.idx];
      const roundedSim = Math.round(bestSim * 100);

      result[bestDel.idx] = {
        ...src,
        layer: 'noise',
        isTest: false,
        isNoise: true,
        noiseReason: `코드 이동 (${dst.filePath.split('/').pop()}로)`,
      };
      result[add.idx] = {
        ...dst,
        layer: 'noise',
        isTest: false,
        isNoise: true,
        noiseReason: '코드 이동',
        movedFrom: {
          filePath: src.filePath,
          oldStart: src.oldStart,
          similarity: roundedSim,
        },
      };
    }
  }

  // Pass 2: Detect pure 1:1 identifier renames within a hunk
  for (let i = 0; i < result.length; i++) {
    const h = result[i];
    if (h.isNoise) continue;

    const delLines = h.lines.filter((l) => l.type === 'del').map((l) => l.content);
    const addLines = h.lines.filter((l) => l.type === 'add').map((l) => l.content);
    const renamePairs = detectPureRename(delLines, addLines);
    if (renamePairs) {
      result[i] = {
        ...h,
        layer: 'noise',
        isTest: false,
        isNoise: true,
        noiseReason: '변수·심볼 리네이밍',
        renameSummary: renamePairs.slice(0, 6),
      };
    }
  }

  return result;
}
