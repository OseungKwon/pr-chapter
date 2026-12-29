import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { createDemoSession } from '../src/cli/demoData.js';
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
