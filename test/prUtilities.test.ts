import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPrStackMap } from '../src/shared/prStack.js';
import { computeOverlapsFromFileMap } from '../src/cli/conflictRadar.js';
import { buildEditorHref } from '../src/web/lib/editorLink.js';
import { detectHighlightLanguage } from '../src/web/lib/highlight.js';

test('buildPrStackMap links stacked PRs, bridges merged parents, and guards against cycles', () => {
  const openPrs = [
    { number: 10, headRefName: 'feat/a', baseRefName: 'main', repoFullName: 'org/repo' },
    { number: 12, headRefName: 'feat/c', baseRefName: 'feat/b', repoFullName: 'org/repo' },
    { number: 13, headRefName: 'feat/d', baseRefName: 'feat/c', repoFullName: 'org/repo' },
    { number: 20, headRefName: 'standalone', baseRefName: 'main', repoFullName: 'org/repo' },
  ];
  const mergedPrs = [
    { number: 11, headRefName: 'feat/b', baseRefName: 'feat/a', repoFullName: 'org/repo' },
  ];

  const map = buildPrStackMap(openPrs, mergedPrs);
  assert.equal(map.has(20), false);
  assert.deepEqual(map.get(10), {
    parentPrNumber: undefined,
    childPrNumbers: [12],
    depth: 0,
    chainLength: 4,
  });
  assert.deepEqual(map.get(12), {
    parentPrNumber: 10,
    childPrNumbers: [13],
    depth: 2,
    chainLength: 4,
  });
  assert.deepEqual(map.get(13), {
    parentPrNumber: 12,
    childPrNumbers: [],
    depth: 3,
    chainLength: 4,
  });

  const cyclic = buildPrStackMap([
    { number: 1, headRefName: 'a', baseRefName: 'b', repoFullName: 'org/repo' },
    { number: 2, headRefName: 'b', baseRefName: 'a', repoFullName: 'org/repo' },
  ]);
  assert.equal(cyclic.get(1)?.parentPrNumber, 2);
  assert.equal(cyclic.get(2)?.parentPrNumber, 1);
});

test('computeOverlapsFromFileMap ranks high severity for 3+ non-lock files and preserves lockfile-only overlaps', () => {
  const prs = [
    { number: 1, title: 'PR 1', url: 'https://github.com/org/repo/pull/1' },
    { number: 2, title: 'PR 2', url: 'https://github.com/org/repo/pull/2' },
    { number: 3, title: 'PR 3', url: 'https://github.com/org/repo/pull/3' },
  ];
  const fileMap = new Map<number, string[]>([
    [1, ['src/a.ts', 'src/b.ts', 'src/c.ts', 'package-lock.json']],
    [2, ['src/a.ts', 'src/b.ts', 'src/c.ts']],
    [3, ['package-lock.json']],
  ]);

  const overlaps = computeOverlapsFromFileMap(prs, fileMap);
  assert.equal(overlaps[1]?.length, 2);
  assert.equal(overlaps[1]?.[0].otherPrNumber, 2);
  assert.equal(overlaps[1]?.[0].severity, 'high');
  assert.equal(overlaps[1]?.[1].otherPrNumber, 3);
  assert.equal(overlaps[1]?.[1].severity, 'medium');
  assert.deepEqual(overlaps[1]?.[1].overlappingFiles, ['package-lock.json']);
});

test('buildEditorHref normalizes leading slashes, encodes paths, and supports custom templates', () => {
  assert.equal(
    buildEditorHref('/Users/dev/my repo/', 'src/pages/[id].tsx', 42, 'vscode-url'),
    'vscode://file/Users/dev/my%20repo/src/pages/%5Bid%5D.tsx:42',
  );
  assert.equal(
    buildEditorHref('C:/work/repo', '/src/index.ts', 7, 'cursor-url'),
    'cursor://file/C:/work/repo/src/index.ts:7',
  );
  assert.equal(
    buildEditorHref('/Users/dev/repo', 'a.ts', 12, 'antigravity-url'),
    'antigravity://file/Users/dev/repo/a.ts:12',
  );
  assert.equal(
    buildEditorHref('/Users/dev/repo', 'a.ts', 12, 'custom', 'vscode-insiders'),
    'vscode-insiders://file/Users/dev/repo/a.ts:12',
  );
  assert.equal(
    buildEditorHref('/Users/dev/repo', 'a.ts', 12, 'custom', 'idea://open?file={path}&line={line}'),
    'idea://open?file=/Users/dev/repo/a.ts&line=12',
  );
  assert.equal(buildEditorHref('/Users/dev/repo', 'a.ts', 1, 'custom', '  '), null);
  assert.equal(buildEditorHref('/Users/dev/repo', 'a.ts', 1, 'copy'), null);
});

test('detectHighlightLanguage maps common extensions and Dockerfiles', () => {
  assert.equal(detectHighlightLanguage('src/app.tsx'), 'typescript');
  assert.equal(detectHighlightLanguage('scripts/run.py'), 'python');
  assert.equal(detectHighlightLanguage('infra/Dockerfile.prod'), 'dockerfile');
  assert.equal(detectHighlightLanguage('README'), 'plaintext');
});
