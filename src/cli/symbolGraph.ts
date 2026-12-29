import path from 'node:path';
import type { DiffHunk } from '../shared/types.js';

export interface SymbolGraphSummary {
  edges: string[];
  hunkSymbols: Map<string, string[]>;
  allDefinedSymbols: string[];
}

const DEF_PATTERNS = [
  /\b(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)/g,
  /\b(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s*)?(?:\(|[A-Za-z_$][A-Za-z0-9_$]*\s*=>)/g,
  /\b(?:export\s+)?(?:class|interface|type|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g,
  /\b(?:def|class)\s+([A-Za-z_][A-Za-z0-9_]*)/g,
  /\bfunc\s+(?:\([^)]+\)\s+)?([A-Za-z_][A-Za-z0-9_]*)/g,
];

const IMPORT_RE = /(?:import|export)\s+(?:type\s+)?(?:[^'"]*from\s+)?['"]([^'"]+)['"]/g;
const CALL_RE = /\b([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/g;

const IGNORE_CALLS = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'return', 'typeof', 'await',
  'console', 'describe', 'it', 'test', 'expect', 'require', 'import', 'String',
  'Number', 'Boolean', 'Array', 'Object', 'Promise', 'Map', 'Set', 'Error',
  'Math', 'Date', 'JSON', 'parseInt', 'parseFloat', 'setTimeout', 'clearTimeout',
]);

function extractDefinitions(text: string): string[] {
  const found = new Set<string>();
  for (const re of DEF_PATTERNS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (m[1] && m[1].length >= 2) found.add(m[1]);
    }
  }
  return Array.from(found);
}

function resolveRelativeImport(fromFile: string, specifier: string, prFiles: Set<string>): string | null {
  if (!specifier.startsWith('.')) return null;
  const dir = path.posix.dirname(fromFile);
  const base = path.posix.normalize(path.posix.join(dir, specifier));

  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.jsx`,
    `${base}/index.ts`,
    `${base}/index.tsx`,
    `${base}/index.js`,
  ];

  // Also handle ESM `.js` import pointing to `.ts` file
  if (base.endsWith('.js')) {
    candidates.push(base.replace(/\.js$/, '.ts'), base.replace(/\.js$/, '.tsx'));
  }

  for (const c of candidates) {
    if (prFiles.has(c)) return c;
  }
  return null;
}

/**
 * Extracts static intra-PR import edges, defined symbols, and referenced symbols
 * purely from diff hunks so the AI prompt gets relational context without reading whole repos.
 */
export function buildSymbolGraph(hunks: DiffHunk[]): SymbolGraphSummary {
  const prFiles = new Set(hunks.map((h) => h.filePath));
  const definedByFile = new Map<string, Set<string>>();
  const allDefined = new Set<string>();
  const edgeSet = new Set<string>();
  const hunkSymbols = new Map<string, string[]>();

  // Pass 1: collect defined symbols per file + heading symbols
  for (const h of hunks) {
    const text = h.lines.map((l) => l.content).join('\n');
    const defs = extractDefinitions(text);
    const headingDefs = h.sectionHeading ? extractDefinitions(h.sectionHeading) : [];
    const fileDefs = definedByFile.get(h.filePath) ?? new Set<string>();

    for (const d of [...defs, ...headingDefs]) {
      fileDefs.add(d);
      allDefined.add(d);
    }
    definedByFile.set(h.filePath, fileDefs);
  }

  // Pass 2: collect intra-PR import edges and cross-file symbol references
  for (const h of hunks) {
    const text = h.lines.map((l) => l.content).join('\n');
    const localSymbols = new Set<string>(extractDefinitions(text));
    if (h.sectionHeading) {
      for (const d of extractDefinitions(h.sectionHeading)) localSymbols.add(d);
    }

    IMPORT_RE.lastIndex = 0;
    let im: RegExpExecArray | null;
    while ((im = IMPORT_RE.exec(text)) !== null) {
      const target = resolveRelativeImport(h.filePath, im[1], prFiles);
      if (target && target !== h.filePath) {
        edgeSet.add(`${h.filePath} -> ${target} (import)`);
      }
    }

    CALL_RE.lastIndex = 0;
    let cm: RegExpExecArray | null;
    while ((cm = CALL_RE.exec(text)) !== null) {
      const sym = cm[1];
      if (!sym || IGNORE_CALLS.has(sym)) continue;
      if (allDefined.has(sym)) {
        localSymbols.add(sym);
        for (const [otherFile, otherDefs] of definedByFile.entries()) {
          if (otherFile !== h.filePath && otherDefs.has(sym)) {
            edgeSet.add(`${h.filePath} -> ${otherFile} (calls ${sym})`);
          }
        }
      }
    }

    if (localSymbols.size > 0) {
      hunkSymbols.set(h.id, Array.from(localSymbols).slice(0, 8));
    }
  }

  return {
    edges: Array.from(edgeSet).slice(0, 30),
    hunkSymbols,
    allDefinedSymbols: Array.from(allDefined).slice(0, 40),
  };
}
