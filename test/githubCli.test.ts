import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os, { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { test } from 'node:test';
import { readCachedSession, readSeenSnapshot, writeCachedSession, writeSeenSnapshot } from '../src/cli/cacheStore.js';
import { createDemoSession } from './fixtures/sampleSession.js';
import { describeGithubCliError, githubCliEnvironment } from '../src/cli/githubCli.js';
import { startViewerServer } from '../src/cli/server.js';
import { loadLocalGitDiff } from '../src/cli/gitSource.js';
import { parseUnifiedDiff } from '../src/cli/diffParser.js';
import type { AnalyzeProgressEvent, EnvironmentInfo, PrListResponse, ReviewSession } from '../src/shared/types.js';

test('macOS GUI launches can find Homebrew gh while preserving PATH priority', () => {
  const env = { PATH: ['/custom/bin', '/usr/bin', '/usr/local/bin'].join(delimiter) };
  const result = githubCliEnvironment(env, 'darwin');
  assert.deepEqual(result.PATH?.split(delimiter), [
    '/custom/bin', '/usr/bin', '/usr/local/bin', '/opt/homebrew/bin',
  ]);
  assert.notEqual(result, env);
  assert.equal(githubCliEnvironment(env, 'linux'), env);
  assert.equal(githubCliEnvironment(env, 'win32'), env);
});

test('a missing gh executable is reported separately from authentication', () => {
  assert.match(describeGithubCliError({ code: 'ENOENT' }) ?? '', /gh\)를 찾지 못했어요/);
  assert.match(describeGithubCliError({ code: 4 }) ?? '', /gh auth login/);
  assert.match(
    describeGithubCliError({ code: 1, stderr: 'gh: Bad credentials (HTTP 401)' }) ?? '',
    /gh auth status/,
  );
  assert.match(describeGithubCliError({ killed: true }) ?? '', /시간이 초과/);
});

test('account refresh recovers after a GitHub API connection error', {
  skip: process.platform === 'win32' ? 'The gh fixture uses a POSIX shell.' : false,
}, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'pr-chapter-gh-'));
  const originalPath = process.env.PATH;
  t.after(async () => {
    if (originalPath === undefined) delete process.env.PATH;
    else process.env.PATH = originalPath;
    await rm(dir, { recursive: true, force: true });
  });
  process.env.PATH = dir;

  const gh = join(dir, 'gh');
  const mockAccountLookup = (command: string) => writeFile(
    gh,
    `#!/bin/sh
case "$1:$2" in
  repo:view) printf '%s\\n' '{"nameWithOwner":"example/project"}' ;;
  api:user) ${command} ;;
  *) exit 2 ;;
esac
`,
    { mode: 0o755 },
  );
  await mockAccountLookup("printf '%s\\n' 'error connecting to api.github.com' >&2; exit 1");
  const server = await startViewerServer({
    cwd: dir,
    port: 0,
    initialSession: await createDemoSession(),
  });
  t.after(server.close);

  const getEnvironment = async (): Promise<EnvironmentInfo> => {
    const response = await fetch(`${server.url}/api/environment`);
    assert.equal(response.status, 200);
    return await response.json() as EnvironmentInfo;
  };
  const failed = await getEnvironment();
  assert.match(failed.githubError ?? '', /GitHub API에 연결하지 못했어요/);
  assert.equal(failed.githubUser, undefined);

  await mockAccountLookup("printf '%s\\n' 'test-user'");
  const refreshed = await getEnvironment();
  assert.equal(refreshed.githubUser, 'test-user');
  assert.equal(refreshed.githubError, undefined);
});

test('confirmed merges remove PR caches while queued merges and other sessions keep theirs', {
  skip: process.platform === 'win32' ? 'The gh fixture uses a POSIX shell.' : false,
}, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'pr-chapter-merge-cache-'));
  const originalPath = process.env.PATH;
  t.after(async () => {
    if (originalPath === undefined) delete process.env.PATH;
    else process.env.PATH = originalPath;
    await rm(dir, { recursive: true, force: true });
  });
  process.env.PATH = dir;
  t.mock.method(os, 'homedir', () => dir);

  const demo = await createDemoSession();
  const session = {
    ...demo,
    meta: {
      ...demo.meta,
      kind: 'github-pr' as const,
      prNumber: 42,
      prUrl: 'https://github.com/example/project/pull/42',
    },
  };
  const otherPr = {
    ...session,
    meta: { ...session.meta, prUrl: 'https://github.com/another/project/pull/42' },
  };
  const local = { ...demo, meta: { ...demo.meta, kind: 'git-diff' as const } };
  const diff = 'a'.repeat(16);
  const oldDiff = 'b'.repeat(16);
  await writeCachedSession(dir, diff, 'codex', session);
  await writeCachedSession(dir, diff, 'codex-en', session);
  await writeCachedSession(dir, oldDiff, 'heuristic-en', session);
  await writeCachedSession(dir, diff, 'codex', otherPr);
  await writeCachedSession(dir, diff, 'codex', local);

  const cacheRoot = join(dir, '.cache', 'pr-chapter');
  const [bucket] = await readdir(cacheRoot);
  const cacheDir = join(cacheRoot, bucket);
  await writeFile(join(cacheDir, `${oldDiff}-codex.json`), JSON.stringify({ schemaVersion: 2, session }));
  await writeSeenSnapshot(dir, 'pr-42', []);
  assert.ok(await readCachedSession(dir, oldDiff, 'codex', session.meta));

  const setState = (state: 'OPEN' | 'MERGED') => writeFile(join(dir, 'gh'), `#!/bin/sh
[ "$3" = "${session.meta.prUrl}" ] || exit 2
case "$1:$2" in
  pr:merge) exit 0 ;;
  pr:view) printf '%s\\n' '{"state":"${state}"}' ;;
  *) exit 2 ;;
esac
`, { mode: 0o755 });

  const server = await startViewerServer({ cwd: dir, port: 0, initialSession: session });
  t.after(server.close);
  for (const endpoint of ['/api/pr/merge', '/api/review/submit']) {
    for (const sessionId of [undefined, 'previous-tab']) {
      const response = await fetch(`${server.url}${endpoint}`, {
        method: 'POST',
        body: JSON.stringify({ sessionId }),
      });
      assert.equal(response.status, 409, endpoint);
    }
  }
  const merge = async () => {
    const response = await fetch(`${server.url}/api/pr/merge`, {
      method: 'POST',
      body: JSON.stringify({ sessionId: session.id }),
    });
    assert.equal(response.status, 200);
    return await response.json();
  };
  await setState('OPEN');
  assert.equal((await merge()).status.state, 'OPEN');
  assert.ok(await readCachedSession(dir, diff, 'codex-en', session.meta));

  await setState('MERGED');
  assert.equal((await merge()).status.state, 'MERGED');
  assert.equal((await readdir(cacheDir)).filter((name) => name.endsWith('.json')).length, 3);
  assert.equal(await readCachedSession(dir, diff, 'codex-en', session.meta), null);
  assert.equal(await readCachedSession(dir, oldDiff, 'codex', session.meta), null);
  assert.ok(await readCachedSession(dir, diff, 'codex', otherPr.meta));
  assert.ok(await readCachedSession(dir, diff, 'codex', local.meta));
  assert.ok(await readSeenSnapshot(dir, 'pr-42'));

  await writeCachedSession(dir, diff, 'codex', session);
  assert.equal((await readdir(cacheDir)).filter((name) => name.endsWith('.json')).length, 3);

  await writeFile(join(cacheDir, `${oldDiff}-codex.json`), JSON.stringify({ schemaVersion: 2, session }));
  const statusResponse = await fetch(`${server.url}/api/pr/status?session=${session.id}`);
  assert.equal(statusResponse.status, 200);
  assert.equal((await statusResponse.json()).state, 'MERGED');
  assert.equal((await readdir(cacheDir)).filter((name) => name.endsWith('.json')).length, 3);
});

test('staged hunk context comes from the index, even when the working tree differs', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'pr-chapter-staged-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  t.mock.method(os, 'homedir', () => cwd);
  const git = (...args: string[]) => execFileSync('git', args, { cwd });
  const file = join(cwd, 'sample.txt');
  git('init', '-q');
  const original = Array.from({ length: 20 }, (_, i) => `line-${i + 1}`);
  await writeFile(file, original.join('\n') + '\n');
  git('add', 'sample.txt');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'base');
  await writeFile(file, ['inserted', ...original].join('\n') + '\n');
  git('add', 'sample.txt');
  await writeFile(file, ['unstaged', ...original].map((line) => `working-${line}`).join('\n') + '\n');

  const staged = await loadLocalGitDiff(cwd, { staged: true });
  const [hunk] = parseUnifiedDiff(staged.rawDiff);
  const session = { ...await createDemoSession(), meta: staged.meta, headSha: staged.headSha };
  const server = await startViewerServer({ cwd, port: 0, initialSession: session });
  t.after(server.close);

  const start = (hunk.lines.at(-1)?.newLine ?? 0) + 1;
  const params = new URLSearchParams({ session: session.id, path: hunk.filePath, start: String(start) });
  const response = await fetch(`${server.url}/api/file-context?${params}`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).lines[0].content, original[start - 2]);
});

test('opening a cached PR refreshes its comments and latest seen snapshot', {
  skip: process.platform === 'win32' ? 'The gh fixture uses a POSIX shell.' : false,
}, async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'pr-chapter-cached-pr-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  t.mock.method(os, 'homedir', () => cwd);
  const previousPath = process.env.PATH;
  process.env.PATH = cwd;
  t.after(() => {
    if (previousPath === undefined) delete process.env.PATH;
    else process.env.PATH = previousPath;
  });

  const demo = await createDemoSession();
  const hunks = Object.values(demo.hunks);
  const prUrl = 'https://github.com/example/project/pull/42';
  const cached: ReviewSession = {
    ...demo,
    headSha: 'a'.repeat(40),
    meta: { ...demo.meta, kind: 'github-pr', prUrl, prNumber: 42 },
    existingComments: [],
    delta: { previousSha: 'old', previousSeenAt: 'old', changedHunkIds: hunks.map((hunk) => hunk.id) },
  };
  await writeCachedSession(cwd, cached.diffHash, 'heuristic', cached);
  const snapshot = await writeSeenSnapshot(cwd, 'pr-42', hunks, cached.headSha);
  await writeFile(join(cwd, 'gh'), `#!/bin/sh
[ "$1" = api ] && [ "$2" = 'repos/example/project/pulls/42/comments?per_page=100' ] || exit 2
printf '%s\\n' '[[{"id":42,"path":"src/example.ts","line":2,"body":"new comment"}]]'
`, { mode: 0o755 });

  const server = await startViewerServer({ cwd, port: 0, initialSession: demo });
  t.after(server.close);
  const response = await fetch(`${server.url}/api/reanalyze`, {
    method: 'POST',
    body: JSON.stringify({ source: 'pr', prRef: prUrl, headSha: cached.headSha, engine: 'none' }),
  });
  assert.equal(response.status, 200);
  const session = await response.json() as ReviewSession;
  assert.equal(session.cached, true);
  assert.equal(session.existingComments?.[0]?.body, 'new comment');
  assert.deepEqual(session.delta, {
    previousSha: cached.headSha,
    previousSeenAt: snapshot.seenAt,
    changedHunkIds: [],
  });
});

test('aggregated PR lists report partial and total repository failures', {
  skip: process.platform === 'win32' ? 'The gh fixture uses a POSIX shell.' : false,
}, async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'pr-chapter-pr-list-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  t.mock.method(os, 'homedir', () => cwd);
  const previousPath = process.env.PATH;
  process.env.PATH = cwd;
  t.after(() => {
    if (previousPath === undefined) delete process.env.PATH;
    else process.env.PATH = previousPath;
  });
  const config = join(cwd, '.config', 'pr-chapter');
  await mkdir(config, { recursive: true });
  const repos = ['good', 'bad'].map((repoName) => ({
    cwd: join(cwd, repoName),
    repoName,
    repoFullName: `example/${repoName}`,
  }));
  await Promise.all(repos.map((repo) => mkdir(repo.cwd)));
  await writeFile(join(config, 'repos.json'), JSON.stringify(repos));
  const gh = join(cwd, 'gh');
  await writeFile(gh, `#!/bin/sh
[ "$1:$2" = pr:list ] && [ "${'$'}{PWD##*/}" = good ] || exit 4
printf '%s\\n' '[{"number":1,"title":"Available PR","url":"https://github.com/example/good/pull/1","headRefName":"change","baseRefName":"main","updatedAt":"2026-01-01"}]'
`, { mode: 0o755 });
  const server = await startViewerServer({ cwd, port: 0, initialSession: await createDemoSession() });
  t.after(server.close);

  const url = `${server.url}/api/prs?filter=all&refresh=1`;
  const partial = await fetch(url);
  assert.equal(partial.status, 200);
  const partialResult = await partial.json() as PrListResponse;
  assert.deepEqual(partialResult.failedRepos, ['example/bad']);
  assert.equal(partialResult.prs?.[0]?.title, 'Available PR');

  await writeFile(gh, '#!/bin/sh\nexit 4\n', { mode: 0o755 });
  const failed = await fetch(url);
  assert.equal(failed.status, 502);
  const failedResult = await failed.json() as PrListResponse;
  assert.deepEqual(failedResult.failedRepos, ['example/good', 'example/bad']);
  assert.match(failedResult.error ?? '', /gh auth login/);
});

test('streams a usable diff before AI and reuses background lookups for the same session', {
  skip: process.platform === 'win32' ? 'The CLI fixtures use a POSIX shell.' : false,
}, async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'pr-chapter-progressive-'));
  const previousPath = process.env.PATH;
  t.after(async () => {
    if (previousPath === undefined) delete process.env.PATH;
    else process.env.PATH = previousPath;
    await rm(cwd, { recursive: true, force: true });
  });
  t.mock.method(os, 'homedir', () => cwd);
  process.env.PATH = [cwd, dirname(process.execPath)].join(delimiter);
  const title = 'Progressive PR';
  await writeFile(join(cwd, 'gh'), `#!/bin/sh
case "$1:$2" in
  pr:diff) printf '%s\\n' 'diff --git a/example.ts b/example.ts' '--- a/example.ts' '+++ b/example.ts' '@@ -1 +1 @@' '-export const catalog = 1;' '+export const catalog = 2;' ;;
  pr:view) printf '%s\\n' '{"number":42,"title":"${title}","url":"https://github.com/example/project/pull/42","headRefOid":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","state":"OPEN"}' ;;
  api:repos/example/project/pulls/43/comments*)
    printf '%s\\n' '[[{"id":43,"path":"another.ts","line":2,"body":"another PR comment"}]]' ;;
  api:repos/example/project/pulls/42/comments*)
    if [ ! -f allow-comments ]; then exit 4; fi
    printf '%s\\n' '[[{"id":42,"path":"example.ts","line":1,"body":"existing comment"}]]' ;;
  *) exit 2 ;;
esac
`, { mode: 0o755 });
  await writeFile(join(cwd, 'git'), `#!/bin/sh
case "$1" in
  rev-parse) pwd ;;
  grep) printf '%s\\n' scan >> scans; printf '%s\\n' 'caller.ts:12:use(catalog);' ;;
  *) exit 2 ;;
esac
`, { mode: 0o755 });
  await writeFile(join(cwd, 'codex'), `#!/usr/bin/env node
const { existsSync, readFileSync, writeFileSync } = require('node:fs');
const prompt = readFileSync(0, 'utf8');
if (!prompt.includes('example.ts') || !prompt.includes('export const catalog = 2')) process.exit(1);
writeFileSync('prompt.txt', prompt);
const timer = setInterval(() => {
  if (!existsSync('allow-ai')) return;
  clearInterval(timer);
  console.log(JSON.stringify({
    groups: [{ id: 'g1', title: 'Catalog update', summary: 'Changes the catalog.' }],
    fileMap: { 'example.ts': 'g1' },
    symbolNotes: { catalog: 'Value used by the catalog.' },
  }));
}, 20);
`, { mode: 0o755 });

  const server = await startViewerServer({ cwd, port: 0, initialSession: await createDemoSession() });
  t.after(server.close);
  const request = new AbortController();
  const body = JSON.stringify({
    source: 'pr', prRef: 'https://github.com/example/project/pull/42',
    engine: 'codex', noCache: true, language: 'en',
  });
  try {
    const response = await fetch(`${server.url}/api/reanalyze/stream`, {
      method: 'POST',
      body,
      signal: request.signal,
    });
    assert.ok(response.body);
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    const readEvent = async (): Promise<AnalyzeProgressEvent> => {
      while (!buffer.includes('\n\n')) {
        const { value, done } = await reader.read();
        assert.equal(done, false, 'stream ended before the expected event');
        buffer += value;
      }
      const boundary = buffer.indexOf('\n\n');
      const event = JSON.parse(buffer.slice(6, boundary)) as AnalyzeProgressEvent;
      buffer = buffer.slice(boundary + 2);
      return event;
    };
    let event = await readEvent();
    while (event.type === 'progress') event = await readEvent();
    assert.equal(event.type, 'diff');
    const preview = event.session;
    assert.ok(preview?.analysisPending);
    assert.equal(preview.meta.title, title);
    assert.equal(preview.groups.length, 0);
    const query = new URLSearchParams({ session: preview.id });
    const commentsUrl = `${server.url}/api/session/comments?${query}`;
    assert.equal((await fetch(commentsUrl)).status, 502);
    assert.equal((await fetch(`${server.url}/api/session/callers?${query}`)).status, 204);
    const callersQuery = new URLSearchParams({ ...Object.fromEntries(query), symbol: 'catalog', excludeFile: 'example.ts' });
    const callersResponse = await fetch(`${server.url}/api/blast-radius?${callersQuery}`);
    assert.equal((await callersResponse.json()).callers[0].filePath, 'caller.ts');
    assert.equal(await readFile(join(cwd, 'scans'), 'utf8'), 'scan\n');

    await writeFile(join(cwd, 'allow-ai'), '');
    event = await readEvent();
    while (event.type === 'progress') event = await readEvent();
    assert.equal(event.type, 'done');
    assert.equal(event.session?.id, preview.id);
    assert.equal(event.session?.groups[0]?.title, 'Catalog update', event.session?.aiFallbackReason);
    assert.equal(event.session?.symbolNotes?.catalog, 'Value used by the catalog.');
    await writeFile(join(cwd, 'allow-comments'), '');
    const loaded = await fetch(commentsUrl);
    assert.equal((await loaded.json()).comments[0].body, 'existing comment');
    assert.equal((await fetch(`${server.url}/api/session/comments?session=old-review`)).status, 409);
    const otherPrQuery = new URLSearchParams({
      session: 'old-review',
      pr: 'https://github.com/example/project/pull/43',
    });
    const otherComments = await fetch(`${server.url}/api/session/comments?${otherPrQuery}`);
    assert.equal(otherComments.status, 200);
    assert.equal((await otherComments.json()).comments[0].body, 'another PR comment');
    otherPrQuery.set('pr', 'https://example.invalid/example/project/pull/43');
    assert.equal((await fetch(`${server.url}/api/session/comments?${otherPrQuery}`)).status, 400);

    const streamPrompt = await readFile(join(cwd, 'prompt.txt'), 'utf8');
    const syncResponse = await fetch(`${server.url}/api/reanalyze`, { method: 'POST', body });
    assert.equal(syncResponse.status, 200);
    assert.equal((await syncResponse.json()).engine, 'codex');
    assert.equal(await readFile(join(cwd, 'prompt.txt'), 'utf8'), streamPrompt);
  } finally {
    request.abort();
  }
});
