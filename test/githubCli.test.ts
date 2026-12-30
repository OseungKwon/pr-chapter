import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os, { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { readCachedSession, readSeenSnapshot, writeCachedSession, writeSeenSnapshot } from '../src/cli/cacheStore.js';
import { createDemoSession } from './fixtures/sampleSession.js';
import { describeGithubCliError, githubCliEnvironment } from '../src/cli/githubCli.js';
import { startViewerServer } from '../src/cli/server.js';
import type { EnvironmentInfo } from '../src/shared/types.js';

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
  const merge = async () => {
    const response = await fetch(`${server.url}/api/pr/merge`, { method: 'POST', body: '{}' });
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
  const statusResponse = await fetch(`${server.url}/api/pr/status`);
  assert.equal(statusResponse.status, 200);
  assert.equal((await statusResponse.json()).state, 'MERGED');
  assert.equal((await readdir(cacheDir)).filter((name) => name.endsWith('.json')).length, 3);
});
