import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { test } from 'node:test';
import { createDemoSession } from './fixtures/sampleSession.js';
import { parseUnifiedDiff } from '../src/cli/diffParser.js';
import { startViewerServer } from '../src/cli/server.js';
import type { AnalyzeProgressEvent, Language, ReviewSession } from '../src/shared/types.js';
import { resolveLanguage, translate } from '../src/web/lib/messages.js';

test('uses the first supported browser locale and defaults to English', () => {
  assert.equal(resolveLanguage(['es-ES', 'ko-KR', 'en-US']), 'ko');
  assert.equal(resolveLanguage(['en-GB', 'ko-KR']), 'en');
  assert.equal(resolveLanguage(['fr-FR']), 'en');
  assert.equal(resolveLanguage([]), 'en');
});

test('translates labels and interpolates values while preserving unknown messages', () => {
  assert.equal(translate('en', '설정'), 'Settings');
  assert.equal(translate('ko', '설정'), '설정');
  assert.equal(translate('en', '{0} 분석 실패. {1}', 'PR #42', 'Timeout'), 'Could not analyze PR #42. Timeout');
  assert.equal(translate('ko', '{0} 분석 실패. {1}', 'PR #42', 'Timeout'), 'PR #42 분석 실패. Timeout');
  assert.equal(translate('en', 'An unknown CLI message'), 'An unknown CLI message');
  assert.equal(translate('ko', '파일 {0}개 · 변경 구간 {1}개', 2, 5), '파일 2개 · 변경 구간 5개');
  assert.equal(translate('en', '파일 {0}개 · 변경 구간 {1}개', 2, 5), '2 files · 5 hunks');
  assert.equal(translate('en', '변경 구간 · 매핑'), 'hunks · mapped');
});

test('reanalysis requests localized AI output and reuses only the same language cache', {
  skip: process.platform === 'win32' ? 'The fake CLI uses a POSIX executable script.' : false,
}, async (t) => {
  const directory = await mkdtemp(join(os.tmpdir(), 'pr-chapter-analysis-language-'));
  const originalPath = process.env.PATH;
  t.after(async () => {
    if (originalPath === undefined) delete process.env.PATH;
    else process.env.PATH = originalPath;
    await rm(directory, { recursive: true, force: true });
  });
  process.env.PATH = [directory, dirname(process.execPath), originalPath].filter(Boolean).join(delimiter);
  t.mock.method(os, 'homedir', () => directory);

  const hunks = parseUnifiedDiff([
    'diff --git a/src/widget.ts b/src/widget.ts',
    '--- a/src/widget.ts',
    '+++ b/src/widget.ts',
    '@@ -1 +1 @@',
    '-export const size = 1;',
    '+export const size = 24;',
  ].join('\n'));
  assert.equal(hunks.length, 1);

  await writeFile(join(directory, 'codex'), `#!/usr/bin/env node
const prompt = require('node:fs').readFileSync(0, 'utf8');
const instruction = prompt.match(/Write every group title, group summary, and symbol description in (English|Korean)[.]/);
if (!instruction) process.exit(1);
const english = instruction[1] === 'English';
const refreshed = process.argv.includes('refresh-fixture');
console.log(JSON.stringify({
  groups: [{
    title: english ? 'Widget size' : '위젯 크기',
    summary: english
      ? (refreshed ? 'Sets the size to 24.' : 'Increases the size.')
      : '크기를 늘립니다.',
    logicHunkIds: [${JSON.stringify(hunks[0].id)}],
    testHunkIds: [],
  }],
  symbolNotes: { size: english ? 'Widget size.' : '위젯의 크기입니다.' },
}));
`, { mode: 0o755 });

  const initialSession: ReviewSession = {
    ...await createDemoSession(),
    meta: { kind: 'git-diff', title: 'Local changes', subtitle: 'Working tree' },
    hunks: Object.fromEntries(hunks.map((hunk) => [hunk.id, hunk])),
  };
  const viewer = await startViewerServer({ cwd: directory, port: 0, initialSession });
  t.after(viewer.close);

  const analyze = async (
    language: Language,
    options: { engine?: 'codex' | 'none'; model?: string; refreshCache?: boolean; noCache?: boolean } = {},
  ) => {
    const response = await fetch(`${viewer.url}/api/reanalyze/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language, engine: 'codex', noCache: false, ...options }),
    });
    assert.equal(response.status, 200);
    const events = (await response.text())
      .split('\n')
      .filter((line) => line.startsWith('data: '))
      .map((line) => JSON.parse(line.slice(6)) as AnalyzeProgressEvent);
    const result = events.at(-1);
    const parsed = events.find((event) => event.type === 'progress' && event.stage === 'parse');
    assert.equal(parsed?.detail, '파일 {0}개 · 변경 구간 {1}개');
    assert.deepEqual(parsed?.detailValues, [1, 1]);
    assert.equal(result?.type, 'done', result?.error);
    assert.ok(result?.session);
    return result.session;
  };
  const korean = await analyze('ko');
  assert.equal(korean.groups[0].title, '위젯 크기');
  assert.equal(korean.groups[0].summary, '크기를 늘립니다.');
  assert.equal(korean.symbolNotes?.size, '위젯의 크기입니다.');

  const english = await analyze('en');
  assert.equal(english.cached, false);
  assert.equal(english.groups[0].title, 'Widget size');
  assert.equal(english.groups[0].summary, 'Increases the size.');
  assert.equal(english.symbolNotes?.size, 'Widget size.');
  assert.equal((await analyze('en')).id, english.id);
  assert.equal((await analyze('ko')).id, korean.id);

  const refreshed = await analyze('en', { refreshCache: true, model: 'refresh-fixture' });
  assert.equal(refreshed.cached, false);
  assert.notEqual(refreshed.id, english.id);
  assert.equal(refreshed.groups[0].summary, 'Sets the size to 24.');
  const reused = await analyze('en');
  assert.equal(reused.id, refreshed.id);
  assert.equal(reused.groups[0].summary, 'Sets the size to 24.');
  assert.equal((await analyze('ko')).id, korean.id);

  const cacheDisabled = await analyze('en', { noCache: true, refreshCache: true });
  assert.equal(cacheDisabled.cached, false);
  assert.notEqual(cacheDisabled.id, refreshed.id);
  assert.equal((await analyze('en')).id, refreshed.id);

  assert.equal((await analyze('en', { engine: 'none' })).groups[0].title, 'Changes in widget.ts');
});
