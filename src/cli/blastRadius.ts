import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { DiffHunk, ExternalCallerRef } from '../shared/types.js';

const execFileAsync = promisify(execFile);

const EXPORTED_SYMBOL_RE =
  /\bexport\s+(?:async\s+)?(?:function|const|class|interface|type)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g;

const MAX_SYMBOLS_TO_SCAN = 12;
const MAX_CALLERS_PER_HUNK = 8;
const TEST_FILE_RE = /(^|\/)(__tests__|tests?)\/|\.(test|spec)\.[A-Za-z0-9]+$/i;

function classifyCallerKind(filePath: string): 'caller' | 'test' {
  return TEST_FILE_RE.test(filePath) ? 'test' : 'caller';
}

export async function scanExternalCallers(
  symbol: string,
  excludeFiles: Set<string>,
  cwd: string,
  signal?: AbortSignal,
  reportError = false,
): Promise<ExternalCallerRef[]> {
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['grep', '-n', '-I', '-w', '-F', '--max-count=15', '-e', symbol],
      { cwd, maxBuffer: 4 * 1024 * 1024, timeout: 10_000, signal },
    );
    const matches: ExternalCallerRef[] = [];
    for (const rawLine of stdout.split('\n')) {
      if (!rawLine.trim()) continue;
      const firstColon = rawLine.indexOf(':');
      const secondColon = rawLine.indexOf(':', firstColon + 1);
      if (firstColon === -1 || secondColon === -1) continue;

      const filePath = rawLine.slice(0, firstColon);
      if (excludeFiles.has(filePath)) continue;

      const lineNo = Number.parseInt(rawLine.slice(firstColon + 1, secondColon), 10);
      const preview = rawLine.slice(secondColon + 1).trim().slice(0, 140);
      if (!Number.isFinite(lineNo)) continue;

      matches.push({ symbol, filePath, line: lineNo, preview, kind: classifyCallerKind(filePath) });
      if (matches.length >= MAX_CALLERS_PER_HUNK * 2) break;
    }
    matches.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'caller' ? -1 : 1;
      return a.filePath.localeCompare(b.filePath);
    });
    return matches.slice(0, MAX_CALLERS_PER_HUNK);
  } catch (error) {
    if (reportError && (error as { code?: unknown }).code !== 1) throw error;
    return [];
  }
}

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

export function getCallerTargets(hunks: DiffHunk[]): Array<{ symbol: string; filePath: string }> {
  const targets = new Map<string, { symbol: string; filePath: string }>();
  for (const hunk of hunks) {
    if (hunk.isNoise || hunk.isTest) continue;
    for (const symbol of extractExportedSymbols(hunk)) {
      targets.set(JSON.stringify([symbol, hunk.filePath]), { symbol, filePath: hunk.filePath });
      if (targets.size >= MAX_SYMBOLS_TO_SCAN) return [...targets.values()];
    }
  }
  return [...targets.values()];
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
      const matches = await scanExternalCallers(symbol, prFiles, cwd, signal);
      if (matches.length > 0) {
        refsBySymbol.set(symbol, matches);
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
