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
      const match = line.match(/^diff --git a\/(.+?) b\/(.+)$/);
      if (match) {
        oldPath = match[1] !== match[2] ? match[1] : undefined;
        currentFile = match[2];
      }
      i++;
      continue;
    }

    if (line.startsWith('+++ b/')) {
      currentFile = line.slice(6).trim();
      i++;
      continue;
    }

    if (line.startsWith('--- a/')) {
      const candidateOld = line.slice(6).trim();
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
      let additions = 0;
      let deletions = 0;

      i++;
      while (i < lines.length) {
        const l = lines[i];
        if (
          l.startsWith('diff --git ') ||
          l.startsWith('@@ ') ||
          l.startsWith('--- ') ||
          l.startsWith('+++ ')
        ) {
          break;
        }
        if (l.startsWith('\\ No newline at end of file')) {
          i++;
          continue;
        }
        if (l.startsWith('+')) {
          hunkLines.push({ type: 'add', oldLine: null, newLine: newCursor++, content: l.slice(1) });
          additions++;
        } else if (l.startsWith('-')) {
          hunkLines.push({ type: 'del', oldLine: oldCursor++, newLine: null, content: l.slice(1) });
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
        }
        i++;
      }

      hunkIndex++;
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
        canExpandContext: true,
      };

      hunks.push(classifyHunk(baseHunk));
      continue;
    }

    i++;
  }

  return detectStructuralNoise(hunks);
}
