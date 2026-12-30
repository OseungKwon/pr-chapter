import assert from 'node:assert/strict';
import test from 'node:test';
import type { DiffHunk, ReviewSession } from '../shared/types.js';
import {
  buildIncrementalPrompt,
  mergeIncrementalGroups,
  planIncrementalGrouping,
} from '../src/cli/incrementalGrouper.js';

function makeHunk(id: string, filePath: string, lineContent: string, layer: DiffHunk['layer'] = 'logic'): DiffHunk {
  return {
    id,
    filePath,
    header: '@@ -1,1 +1,1 @@',
    oldStart: 1,
    oldLines: 1,
    newStart: 1,
    newLines: 1,
    additions: 1,
    deletions: 0,
    layer,
    isNoise: false,
    symbols: [],
    lines: [{ type: 'add', content: lineContent, newLine: 1 }],
  };
}

function makePrevSession(hunks: DiffHunk[]): ReviewSession {
  const hunkRecord: Record<string, DiffHunk> = {};
  for (const h of hunks) hunkRecord[h.id] = h;
  return {
    id: 'prev-1',
    diffHash: 'abc',
    cached: true,
    generatedAt: new Date().toISOString(),
    engine: 'codex',
    engineLabel: 'Codex CLI',
    availableCliEngines: ['codex'],
    meta: { kind: 'github-pr', title: 'Test PR', subtitle: '#1' },
    coverage: {
      totalHunks: hunks.length,
      mappedHunks: hunks.length,
      logicHunks: hunks.length,
      testHunks: 0,
      noiseHunks: 0,
      totalAdditions: hunks.length,
      totalDeletions: 0,
    },
    groups: [
      {
        id: 'auth',
        kind: 'feature',
        title: '인증 흐름',
        summary: '토큰 검증',
        logicHunkIds: hunks.map((h) => h.id),
        testHunkIds: [],
        noiseHunkIds: [],
      },
    ],
    hunks: hunkRecord,
  };
}

test('planIncrementalGrouping keeps unchanged hunks and selects only new hunks', () => {
  const prevHunks = [
    makeHunk('p1', 'src/a.ts', 'const a = 1;'),
    makeHunk('p2', 'src/b.ts', 'const b = 2;'),
    makeHunk('p3', 'src/c.ts', 'const c = 3;'),
  ];
  const prevSession = makePrevSession(prevHunks);
  const newHunks = [
    makeHunk('n1', 'src/a.ts', 'const a = 1;'),
    makeHunk('n2', 'src/b.ts', 'const b = 2;'),
    makeHunk('n3', 'src/c.ts', 'const c = 3;'),
    makeHunk('n4', 'src/d.ts', 'const d = 4;'),
  ];

  const plan = planIncrementalGrouping(prevSession, newHunks);
  assert.ok(plan);
  assert.equal(plan.changedHunks.length, 1);
  assert.equal(plan.changedHunks[0].id, 'n4');
  assert.equal(plan.unchangedByGroup.get('auth')?.length, 3);

  const { prompt, shortIdToReal } = buildIncrementalPrompt(plan, prevSession.meta, 'ko');
  assert.match(prompt, /auth/);
  assert.equal(shortIdToReal.get('h1'), 'n4');

  const merged = mergeIncrementalGroups(
    plan,
    [
      { id: 'auth', title: '인증 흐름', summary: '토큰 검증', hunkIds: ['h1'] },
    ],
    shortIdToReal,
    'ko',
  );
  assert.equal(merged.length, 1);
  assert.deepEqual(merged[0].logicHunkIds.sort(), ['n1', 'n2', 'n3', 'n4']);
});

test('planIncrementalGrouping returns null when changed ratio exceeds threshold', () => {
  const prevHunks = [
    makeHunk('p1', 'src/a.ts', 'const a = 1;'),
    makeHunk('p2', 'src/b.ts', 'const b = 2;'),
  ];
  const prevSession = makePrevSession(prevHunks);
  const newHunks = [
    makeHunk('n1', 'src/a.ts', 'const a = 1;'),
    makeHunk('n2', 'src/x.ts', 'const x = 9;'),
  ];

  assert.equal(planIncrementalGrouping(prevSession, newHunks), null);
});
