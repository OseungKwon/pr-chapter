import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, utimes } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  readCachedSession,
  readSeenSnapshot,
  writeCachedSession,
  writeSeenSnapshot,
} from '../src/cli/cacheStore.js';
import { createDemoSession } from './fixtures/sampleSession.js';
import { startViewerServer } from '../src/cli/server.js';

test('analysis cache expires on read and is cleaned at startup and after changing retention', async (t) => {
  const directory = await mkdtemp(join(os.tmpdir(), 'pr-chapter-cache-ttl-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  t.mock.method(os, 'homedir', () => directory);

  const demo = await createDemoSession();
  const local = { ...demo, meta: { ...demo.meta, kind: 'git-diff' as const } };
  const expiredOnRead = 'a'.repeat(16);
  const expiredOnStartup = 'b'.repeat(16);
  const expiresAfterSettingChange = 'c'.repeat(16);
  const fresh = 'd'.repeat(16);
  const engine = 'heuristic';
  for (const diff of [expiredOnRead, expiredOnStartup, expiresAfterSettingChange, fresh]) {
    await writeCachedSession(directory, diff, engine, local);
  }
  await writeSeenSnapshot(directory, 'local', []);

  const cacheRoot = join(directory, '.cache', 'pr-chapter');
  const [bucket] = await readdir(cacheRoot);
  const cacheDir = join(cacheRoot, bucket);
  const ageFile = async (name: string, days: number) => {
    const old = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    await utimes(join(cacheDir, name), old, old);
  };
  await ageFile(`${expiredOnRead}-${engine}.json`, 8);
  await ageFile(`${expiredOnStartup}-${engine}.json`, 8);
  await ageFile(`${expiresAfterSettingChange}-${engine}.json`, 2);
  await ageFile('delta-local.json', 30);
  assert.ok(await readCachedSession(directory, expiredOnRead, engine, local.meta, 14));
  assert.equal(await readCachedSession(directory, expiredOnRead, engine, local.meta), null);
  assert.ok(!(await readdir(cacheDir)).includes(`${expiredOnRead}-${engine}.json`));

  const server = await startViewerServer({ cwd: directory, port: 0, initialSession: local });
  t.after(server.close);
  assert.ok(!(await readdir(cacheDir)).includes(`${expiredOnStartup}-${engine}.json`));
  assert.ok((await readdir(cacheDir)).includes(`${expiresAfterSettingChange}-${engine}.json`));
  const settingsUrl = `${server.url}/api/settings`;
  const defaultSettings = await (await fetch(settingsUrl)).json();
  assert.equal(defaultSettings.cacheTtlDays, 7);

  const saved = await fetch(settingsUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...defaultSettings, cacheTtlDays: 1 }),
  });
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).cacheTtlDays, 1);
  assert.ok(!(await readdir(cacheDir)).includes(`${expiresAfterSettingChange}-${engine}.json`));
  assert.ok(await readCachedSession(directory, fresh, engine, local.meta, 1));
  assert.ok(await readSeenSnapshot(directory, 'local'));
});
