import type { DiffHunk, DiffLine } from '../shared/types.js';
import { classifyHunk } from './noiseClassifier.js';
import { detectStructuralNoise } from './moveRenameDetector.js';

const EXT_TO_LANG: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  py: 'python',
  go: 'go',
  rs: 'rust',
  java: 'java',
  kt: 'kotlin',
  swift: 'swift',
  rb: 'ruby',
  php: 'php',
  cs: 'csharp',
  cpp: 'cpp',
  cc: 'cpp',
  c: 'c',
  h: 'c',
  hpp: 'cpp',
  css: 'css',
  scss: 'scss',
  html: 'xml',
  xml: 'xml',
  svg: 'xml',
  json: 'json',
  yml: 'yaml',
  yaml: 'yaml',
  toml: 'ini',
  md: 'markdown',
  sql: 'sql',
  sh: 'bash',
  zsh: 'bash',
  bash: 'bash',
  dockerfile: 'dockerfile',
};

export function inferLanguage(filePath: string): string {
  const lower = filePath.toLowerCase();
  const base = lower.split('/').pop() ?? '';
  if (base === 'dockerfile' || base.startsWith('dockerfile.')) return 'dockerfile';
  const ext = base.includes('.') ? base.split('.').pop() ?? '' : '';
  return EXT_TO_LANG[ext] ?? 'plaintext';
}

const HUNK_HEADER_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?:\s?(.*))?$/;

function unquoteGitPath(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('"') || !trimmed.endsWith('"')) return trimmed;
  const inner = trimmed.slice(1, -1);
  const bytes: number[] = [];
  for (let i = 0; i < inner.length; i++) {
    if (inner[i] === '\\' && i + 1 < inner.length) {
      const next = inner[i + 1];
      if (next >= '0' && next <= '7' && i + 3 < inner.length) {
        const oct = inner.slice(i + 1, i + 4);
        if (/^[0-7]{3}$/.test(oct)) {
          bytes.push(Number.parseInt(oct, 8));
          i += 3;
          continue;
        }
      }
      const escMap: Record<string, number> = { n: 10, r: 13, t: 9, '\\': 92, '"': 34 };
      bytes.push(escMap[next] ?? next.charCodeAt(0));
      i++;
    } else {
      const encoded = Buffer.from(inner[i], 'utf8');
      for (const b of encoded) bytes.push(b);
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

export function parseUnifiedDiff(rawDiff: string): DiffHunk[] {
  const lines = rawDiff.replace(/\r\n/g, '\n').split('\n');
  const hunks: DiffHunk[] = [];

  let currentFile = '';
  let oldPath: string | undefined;
  let hunkIndex = 0;

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    if (line.startsWith('diff --git ')) {
      const quotedMatch = line.match(/^diff --git "a\/(.+?)" "b\/(.+)"$/);
      const match = quotedMatch ?? line.match(/^diff --git a\/(.+?) b\/(.+)$/);
      if (match) {
        const fromPath = quotedMatch ? unquoteGitPath(`"${match[1]}"`) : match[1];
        const toPath = quotedMatch ? unquoteGitPath(`"${match[2]}"`) : match[2];
        oldPath = fromPath !== toPath ? fromPath : undefined;
        currentFile = toPath;
      } else {
        currentFile = '';
        oldPath = undefined;
      }
      i++;
      continue;
    }

    if (line.startsWith('+++ b/') || line.startsWith('+++ "b/')) {
      const raw = line.slice(4).trim();
      const unquoted = unquoteGitPath(raw);
      currentFile = unquoted.startsWith('b/') ? unquoted.slice(2) : unquoted;
      i++;
      continue;
    }

    if (line.startsWith('--- a/') || line.startsWith('--- "a/')) {
      const raw = line.slice(4).trim();
      const unquoted = unquoteGitPath(raw);
      const candidateOld = unquoted.startsWith('a/') ? unquoted.slice(2) : unquoted;
      if (currentFile && candidateOld !== currentFile) {
        oldPath = candidateOld;
      }
      i++;
      continue;
    }

    const headerMatch = line.match(HUNK_HEADER_RE);
    if (headerMatch && currentFile) {
      const oldStart = Number.parseInt(headerMatch[1], 10);
      const oldLines = headerMatch[2] ? Number.parseInt(headerMatch[2], 10) : 1;
      const newStart = Number.parseInt(headerMatch[3], 10);
      const newLines = headerMatch[4] ? Number.parseInt(headerMatch[4], 10) : 1;
      const sectionHeading = headerMatch[5]?.trim() || undefined;

      const hunkLines: DiffLine[] = [];
      let oldCursor = oldStart;
      let newCursor = newStart;
      let oldRemaining = oldLines;
      let newRemaining = newLines;
      let additions = 0;
      let deletions = 0;

      i++;
      while (i < lines.length) {
        const l = lines[i];
        if (l.startsWith('diff --git ') || l.startsWith('@@ ')) {
          break;
        }
        if (oldRemaining <= 0 && newRemaining <= 0 && (l.startsWith('--- ') || l.startsWith('+++ '))) {
          break;
        }
        if (l.startsWith('\\ No newline at end of file')) {
          i++;
          continue;
        }
        if (l.startsWith('+')) {
          hunkLines.push({ type: 'add', oldLine: null, newLine: newCursor++, content: l.slice(1) });
          newRemaining--;
          additions++;
        } else if (l.startsWith('-')) {
          hunkLines.push({ type: 'del', oldLine: oldCursor++, newLine: null, content: l.slice(1) });
          oldRemaining--;
          deletions++;
        } else if (l.startsWith(' ') || l === '') {
          // Stop if trailing empty line after end of diff
          if (l === '' && i === lines.length - 1) {
            i++;
            break;
          }
          hunkLines.push({
            type: 'context',
            oldLine: oldCursor++,
            newLine: newCursor++,
            content: l.startsWith(' ') ? l.slice(1) : l,
          });
          oldRemaining--;
          newRemaining--;
        }
        i++;
      }

      hunkIndex++;
      const isNewOrDeletedFile =
        (oldStart === 0 && oldLines === 0) || (newStart === 0 && newLines === 0);
      let trailingContext = 0;
      for (let k = hunkLines.length - 1; k >= 0; k--) {
        if (hunkLines[k].type === 'context') trailingContext++;
        else break;
      }
      const canExpandContext = !isNewOrDeletedFile;
      const canExpandDown = canExpandContext && trailingContext >= 3;

      const language = inferLanguage(currentFile);
      const baseHunk: DiffHunk = {
        id: `hunk-${hunkIndex}`,
        filePath: currentFile,
        oldPath,
        language,
        header: `@@ -${oldStart},${oldLines} +${newStart},${newLines} @@`,
        sectionHeading,
        oldStart,
        oldLines,
        newStart,
        newLines,
        additions,
        deletions,
        lines: hunkLines,
        layer: 'logic',
        isTest: false,
        isNoise: false,
        canExpandContext,
        canExpandDown,
      };

      hunks.push(classifyHunk(baseHunk));
      continue;
    }

    i++;
  }

  return detectStructuralNoise(hunks);
}
