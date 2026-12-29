import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { DiffHunk, ExternalCallerRef } from '../shared/types.js';

const execFileAsync = promisify(execFile);

const EXPORTED_SYMBOL_RE =
  /\bexport\s+(?:async\s+)?(?:function|const|class|interface|type)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g;

const MAX_SYMBOLS_TO_SCAN = 12;
const MAX_CALLERS_PER_HUNK = 8;

function extractExportedSymbols(hunk: DiffHunk): string[] {
  const found = new Set<string>();
  const text = hunk.lines
    .filter((l) => l.type !== 'context')
    .map((l) => l.content)
    .join('\n');

  EXPORTED_SYMBOL_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = EXPORTED_SYMBOL_RE.exec(text)) !== null) {
    if (m[1] && m[1].length >= 3) found.add(m[1]);
  }
  return Array.from(found);
}

/**
 * Scans the local repository with `git grep` to find external references
 * outside the PR's changed files for exported symbols modified in each hunk.
 */
export async function attachExternalCallers(
  hunks: DiffHunk[],
  cwd: string,
  signal?: AbortSignal,
): Promise<DiffHunk[]> {
  const prFiles = new Set(hunks.map((h) => h.filePath));
  const hunkExports = new Map<string, string[]>();
  const uniqueSymbols = new Set<string>();

  for (const h of hunks) {
    if (h.isNoise || h.isTest) continue;
    const syms = extractExportedSymbols(h);
    if (syms.length > 0) {
      hunkExports.set(h.id, syms);
      for (const s of syms) {
        if (uniqueSymbols.size < MAX_SYMBOLS_TO_SCAN) {
          uniqueSymbols.add(s);
        }
      }
    }
  }

  if (uniqueSymbols.size === 0) return hunks;

  const refsBySymbol = new Map<string, ExternalCallerRef[]>();
  await Promise.all(
    Array.from(uniqueSymbols).map(async (symbol) => {
      try {
        const { stdout } = await execFileAsync(
          'git',
          ['grep', '-n', '-I', '-w', '--max-count=15', symbol],
          { cwd, maxBuffer: 4 * 1024 * 1024, signal },
        );
        const matches: ExternalCallerRef[] = [];
        for (const rawLine of stdout.split('\n')) {
          if (!rawLine.trim()) continue;
          const firstColon = rawLine.indexOf(':');
          const secondColon = rawLine.indexOf(':', firstColon + 1);
          if (firstColon === -1 || secondColon === -1) continue;

          const filePath = rawLine.slice(0, firstColon);
          if (prFiles.has(filePath)) continue;

          const lineNo = Number.parseInt(rawLine.slice(firstColon + 1, secondColon), 10);
          const preview = rawLine.slice(secondColon + 1).trim().slice(0, 140);
          if (!Number.isFinite(lineNo)) continue;

          matches.push({ symbol, filePath, line: lineNo, preview });
          if (matches.length >= MAX_CALLERS_PER_HUNK) break;
        }
        if (matches.length > 0) {
          refsBySymbol.set(symbol, matches);
        }
      } catch {
        // git grep exits 1 when no matches are found or outside git repo
      }
    }),
  );

  return hunks.map((h) => {
    const syms = hunkExports.get(h.id);
    if (!syms) return h;
    const callers: ExternalCallerRef[] = [];
    const seen = new Set<string>();
    for (const s of syms) {
      for (const ref of refsBySymbol.get(s) ?? []) {
        const key = `${ref.filePath}:${ref.line}`;
        if (seen.has(key)) continue;
        seen.add(key);
        callers.push(ref);
        if (callers.length >= MAX_CALLERS_PER_HUNK) break;
      }
      if (callers.length >= MAX_CALLERS_PER_HUNK) break;
    }
    return callers.length > 0 ? { ...h, externalCallers: callers } : h;
  });
}
