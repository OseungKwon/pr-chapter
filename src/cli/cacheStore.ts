import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_CACHE_TTL_DAYS, type CacheTtlDays } from '../shared/cacheSettings.js';
import type { DiffHunk, PrSourceMeta, ReviewSession } from '../shared/types.js';

const CACHE_SCHEMA_VERSION = 2;
const MAX_CACHE_FILES = 50;
const DAY_MS = 24 * 60 * 60 * 1000;

interface CacheEnvelope {
  schemaVersion: number;
  savedAt: string;
  session: ReviewSession;
}

export function computeDiffHash(hunks: DiffHunk[]): string {
  const normalized = hunks
    .map((h) => {
      const body = h.lines
        .filter((l) => l.type !== 'context')
        .map((l) => `${l.type}:${l.content}`)
        .join('\n');
      return `${h.filePath}|${h.header}|${body}`;
    })
    .join('\n---\n');
  return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 16);
}

function getCacheRoot(): string {
  return path.join(os.homedir(), '.cache', 'pr-chapter');
}

function getRepoCacheDir(cwd: string): string {
  const repoHash = crypto.createHash('sha256').update(cwd).digest('hex').slice(0, 12);
  return path.join(getCacheRoot(), repoHash);
}

export function computePrCacheId(prUrl: string | undefined): string | undefined {
  if (!prUrl) return undefined;
  try {
    const url = new URL(prUrl);
    const prPath = /^\/(?:[^/]+\/){2}pull\/[1-9]\d*\/?$/i.exec(url.pathname);
    if (!prPath) return undefined;
    const pr = (url.host + prPath[0].replace(/\/$/, '')).toLowerCase();
    return crypto.createHash('sha256').update(pr).digest('hex').slice(0, 24);
  } catch {
    return undefined;
  }
}

const prSyncFileMetaCache = new Map<string, { mtime: number; headSha?: string; valid: boolean }>();

export async function readCachedPrSyncMap(
  cwd: string,
  ttlDays: CacheTtlDays = DEFAULT_CACHE_TTL_DAYS,
): Promise<Map<string, Set<string>>> {
  const result = new Map<string, Set<string>>();
  const dirPath = getRepoCacheDir(cwd);
  const cutoff = Date.now() - ttlDays * DAY_MS;

  const files = await fs.readdir(dirPath).catch(() => []);
  const livePaths = new Set<string>();
  for (const file of files) {
    const match = /^pr-([a-f0-9]{24})-[a-f0-9]{16}-[\w-]+\.json$/.exec(file);
    if (!match) continue;
    const prId = match[1];
    if (await hasMergeMarker(dirPath, prId)) continue;
    const fullPath = path.join(dirPath, file);
    livePaths.add(fullPath);
    const mtime = await readCacheMtime(fullPath);
    if (mtime === undefined || mtime <= cutoff) {
      prSyncFileMetaCache.delete(fullPath);
      continue;
    }
    let meta = prSyncFileMetaCache.get(fullPath);
    if (!meta || meta.mtime !== mtime) {
      const envelope = await readFreshCacheEnvelope(fullPath, cutoff);
      meta = {
        mtime,
        valid: Boolean(envelope && envelope.schemaVersion === CACHE_SCHEMA_VERSION && envelope.session?.meta),
        headSha: envelope?.session?.headSha,
      };
      prSyncFileMetaCache.set(fullPath, meta);
    }
    if (!meta.valid) continue;
    const set = result.get(prId) ?? new Set<string>();
    if (meta.headSha) set.add(meta.headSha);
    result.set(prId, set);
  }
  for (const key of prSyncFileMetaCache.keys()) {
    if (key.startsWith(dirPath + path.sep) && !livePaths.has(key)) {
      prSyncFileMetaCache.delete(key);
    }
  }
  return result;
}

export async function readCachedSessionByPrUrl(
  cwd: string,
  prUrl: string,
  expectedHeadSha: string | undefined,
  ttlDays: CacheTtlDays = DEFAULT_CACHE_TTL_DAYS,
  filter?: { language?: 'ko' | 'en'; engine?: string },
): Promise<ReviewSession | null> {
  const prId = computePrCacheId(prUrl);
  if (!prId) return null;
  const dirPath = getRepoCacheDir(cwd);
  if (await hasMergeMarker(dirPath, prId)) return null;
  const cutoff = Date.now() - ttlDays * DAY_MS;
  const prefix = `pr-${prId}-`;
  const safeEngine = filter?.engine?.replace(/[^a-z0-9_-]/gi, '');
  const langSuffix = filter?.language === 'en' ? '-en' : '';
  const files = await fs.readdir(dirPath).catch(() => []);

  let newest: { mtime: number; session: ReviewSession } | null = null;
  for (const file of files) {
    if (!file.startsWith(prefix) || !isAnalysisFile(file)) continue;
    if (filter?.language === 'en' && !file.endsWith('-en.json')) continue;
    if (filter?.language === 'ko' && file.endsWith('-en.json')) continue;
    if (safeEngine && !file.endsWith(`-${safeEngine}${langSuffix}.json`)) continue;
    const fullPath = path.join(dirPath, file);
    const mtime = await readCacheMtime(fullPath);
    if (mtime === undefined || mtime <= cutoff) continue;
    const envelope = await readFreshCacheEnvelope(fullPath, cutoff);
    if (!envelope || envelope.schemaVersion !== CACHE_SCHEMA_VERSION || !envelope.session?.meta) continue;
    if (expectedHeadSha && envelope.session.headSha !== expectedHeadSha) continue;
    if (!newest || mtime > newest.mtime) {
      newest = { mtime, session: envelope.session };
    }
  }
  return newest ? { ...newest.session, cached: true } : null;
}

export async function readLatestCachedSessionForPr(
  cwd: string,
  prUrl: string,
  engineKey: string,
  ttlDays: CacheTtlDays = DEFAULT_CACHE_TTL_DAYS,
): Promise<ReviewSession | null> {
  const prId = computePrCacheId(prUrl);
  if (!prId) return null;
  const dirPath = getRepoCacheDir(cwd);
  if (await hasMergeMarker(dirPath, prId)) return null;
  const cutoff = Date.now() - ttlDays * DAY_MS;
  const safeEngine = engineKey.replace(/[^a-z0-9_-]/gi, '');
  const prefix = `pr-${prId}-`;
  const suffix = `-${safeEngine}.json`;
  const files = await fs.readdir(dirPath).catch(() => []);

  let newest: { mtime: number; session: ReviewSession } | null = null;
  for (const file of files) {
    if (!file.startsWith(prefix) || !file.endsWith(suffix) || !isAnalysisFile(file)) continue;
    const fullPath = path.join(dirPath, file);
    const mtime = await readCacheMtime(fullPath);
    if (mtime === undefined || mtime <= cutoff) continue;
    const envelope = await readFreshCacheEnvelope(fullPath, cutoff);
    if (!envelope) continue;
    if (!newest || mtime > newest.mtime) {
      newest = { mtime, session: envelope.session };
    }
  }
  return newest ? { ...newest.session, cached: true } : null;
}

function getPrCacheId(meta: PrSourceMeta): string | undefined {
  if (meta.kind !== 'github-pr') return undefined;
  return computePrCacheId(meta.prUrl);
}

function getCacheFilePath(dir: string, diffHash: string, engineKey: string, prId?: string): string {
  const safeEngine = engineKey.replace(/[^a-z0-9_-]/gi, '');
  const prefix = prId ? `pr-${prId}-` : '';
  return path.join(dir, `${prefix}${diffHash}-${safeEngine}.json`);
}

function getMergeMarker(dir: string, prId: string): string {
  return path.join(dir, 'merged', prId);
}

async function hasMergeMarker(dir: string, prId: string): Promise<boolean> {
  return fs.access(getMergeMarker(dir, prId)).then(() => true, () => false);
}

function isAnalysisFile(name: string): boolean {
  return /^(?:pr-[a-f0-9]{24}-)?[a-f0-9]{16}-[\w-]+\.json$/.test(name);
}

async function readCacheEnvelope(filePath: string): Promise<CacheEnvelope | null> {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8')) as CacheEnvelope | null;
  } catch {
    return null;
  }
}

async function readCacheMtime(filePath: string): Promise<number | undefined> {
  const stat = await fs.lstat(filePath).catch(() => undefined);
  return stat?.isFile() ? stat.mtimeMs : undefined;
}

async function removeOldFile(filePath: string, cutoff: number): Promise<void> {
  // A concurrent reanalysis may have already replaced the file with a fresh result.
  const mtime = await readCacheMtime(filePath);
  if (mtime !== undefined && mtime <= cutoff) await fs.rm(filePath, { force: true }).catch(() => undefined);
}

async function readFreshCacheEnvelope(filePath: string, cutoff: number): Promise<CacheEnvelope | null> {
  const mtime = await readCacheMtime(filePath);
  if (mtime === undefined) return null;
  if (mtime <= cutoff) {
    await removeOldFile(filePath, cutoff);
    return null;
  }
  return readCacheEnvelope(filePath);
}

export async function readCachedSession(
  cwd: string,
  diffHash: string,
  engineKey: string,
  meta: PrSourceMeta,
  ttlDays: CacheTtlDays = DEFAULT_CACHE_TTL_DAYS,
): Promise<ReviewSession | null> {
  const dir = getRepoCacheDir(cwd);
  const prId = getPrCacheId(meta);
  if (meta.kind === 'github-pr' && (!prId || await hasMergeMarker(dir, prId))) return null;

  const cutoff = Date.now() - ttlDays * DAY_MS;
  let cached = await readFreshCacheEnvelope(getCacheFilePath(dir, diffHash, engineKey, prId), cutoff);
  if (!cached && prId) {
    cached = await readFreshCacheEnvelope(getCacheFilePath(dir, diffHash, engineKey), cutoff);
  }
  if (cached?.schemaVersion !== CACHE_SCHEMA_VERSION || !cached.session?.meta) return null;
  if (prId ? getPrCacheId(cached.session.meta) !== prId : cached.session.meta.kind === 'github-pr') return null;
  return { ...cached.session, cached: true };
}

export async function writeCachedSession(
  cwd: string,
  diffHash: string,
  engineKey: string,
  session: ReviewSession,
  ttlDays: CacheTtlDays = DEFAULT_CACHE_TTL_DAYS,
): Promise<void> {
  const dir = getRepoCacheDir(cwd);
  const prId = getPrCacheId(session.meta);
  if (session.meta.kind === 'github-pr' && (!prId || await hasMergeMarker(dir, prId))) return;
  const filePath = getCacheFilePath(dir, diffHash, engineKey, prId);
  const temporary = `${filePath}.${crypto.randomUUID()}.tmp`;
  try {
    await fs.mkdir(dir, { recursive: true });
    const envelope: CacheEnvelope = {
      schemaVersion: CACHE_SCHEMA_VERSION,
      savedAt: new Date().toISOString(),
      session: { ...session, cached: false },
    };
    await fs.writeFile(temporary, JSON.stringify(envelope), 'utf8');
    await fs.rename(temporary, filePath);
    // A merge may have been observed by another process while this entry was being written.
    if (prId && await hasMergeMarker(dir, prId)) await fs.rm(filePath, { force: true });
    await pruneRepositoryCache(dir, Date.now() - ttlDays * DAY_MS);
  } catch {
    // Caching is best-effort; never fail review loading on cache errors
  } finally {
    await fs.rm(temporary, { force: true }).catch(() => undefined);
  }
}

export async function clearMergedPrCache(cwd: string, meta: PrSourceMeta): Promise<void> {
  const prId = getPrCacheId(meta);
  if (!prId) return;
  const dir = getRepoCacheDir(cwd);
  const marker = getMergeMarker(dir, prId);
  try {
    await fs.mkdir(path.dirname(marker), { recursive: true });
    await fs.writeFile(marker, '', { flag: 'a' });
    const entries = await fs.readdir(dir);
    await Promise.all(entries.filter(isAnalysisFile).map(async (name) => {
      const filePath = path.join(dir, name);
      if (!name.startsWith(`pr-${prId}-`)) {
        // Legacy files are shared by diff hash. Check their stored PR before deleting.
        if (name.startsWith('pr-')) return;
        const legacy = await readCacheEnvelope(filePath);
        if (!legacy?.session?.meta || getPrCacheId(legacy.session.meta) !== prId) return;
      }
      await fs.rm(filePath, { force: true });
    }));
  } catch {
    // Cleanup is best-effort. Keep the merge result successful even if storage is unavailable.
  }
}

async function pruneRepositoryCache(dir: string, cutoff: number): Promise<void> {
  try {
    const entries = await fs.readdir(dir);
    const withStats = (await Promise.all(entries.filter(isAnalysisFile).map(async (name) => {
      const full = path.join(dir, name);
      const mtimeMs = await readCacheMtime(full);
      if (mtimeMs === undefined) return null;
      if (mtimeMs > cutoff) return { full, mtimeMs };
      await removeOldFile(full, cutoff);
      return null;
    }))).filter((entry) => entry !== null);
    withStats.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const toRemove = withStats.slice(MAX_CACHE_FILES);
    await Promise.all(toRemove.map((f) => removeOldFile(f.full, f.mtimeMs)));
  } catch {
    // ignore cleanup failures
  }
}

export async function pruneAnalysisCache(ttlDays: CacheTtlDays): Promise<void> {
  const root = getCacheRoot();
  const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  const cutoff = Date.now() - ttlDays * DAY_MS;
  for (const entry of entries) {
    if (entry.isDirectory() && /^[a-f0-9]{12}$/.test(entry.name)) {
      await pruneRepositoryCache(path.join(root, entry.name), cutoff);
    }
  }
}

export interface SeenSnapshot {
  headSha?: string;
  seenAt: string;
  hunkFingerprints: string[];
}

export function computeHunkFingerprint(h: DiffHunk): string {
  const body = h.lines
    .filter((l) => l.type !== 'context')
    .map((l) => `${l.type}:${l.content}`)
    .join('\n');
  const hash = crypto.createHash('sha256').update(`${h.filePath}|${body}`).digest('hex').slice(0, 12);
  return `${h.filePath}:${hash}`;
}

function getDeltaFilePath(cwd: string, prKey: string): string {
  const safeKey = prKey.replace(/[^a-z0-9_-]/gi, '_').slice(0, 48);
  return path.join(getRepoCacheDir(cwd), `delta-${safeKey}.json`);
}

export async function readSeenSnapshot(cwd: string, prKey: string): Promise<SeenSnapshot | null> {
  try {
    const raw = await fs.readFile(getDeltaFilePath(cwd, prKey), 'utf8');
    return JSON.parse(raw) as SeenSnapshot;
  } catch {
    return null;
  }
}

export function getSeenSnapshotKey(meta: PrSourceMeta): string {
  return meta.prNumber ? `pr-${meta.prNumber}` : meta.headRef ?? meta.title;
}

export function buildReviewDelta(
  hunks: DiffHunk[],
  previous: SeenSnapshot | null,
): ReviewSession['delta'] {
  if (!previous) return undefined;
  const seen = new Set(previous.hunkFingerprints);
  return {
    previousSha: previous.headSha,
    previousSeenAt: previous.seenAt,
    changedHunkIds: hunks.filter((hunk) => !seen.has(computeHunkFingerprint(hunk))).map((hunk) => hunk.id),
  };
}

export async function writeSeenSnapshot(
  cwd: string,
  prKey: string,
  hunks: DiffHunk[],
  headSha?: string,
): Promise<SeenSnapshot> {
  const dir = getRepoCacheDir(cwd);
  const snapshot: SeenSnapshot = {
    headSha,
    seenAt: new Date().toISOString(),
    hunkFingerprints: hunks.map(computeHunkFingerprint),
  };
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(getDeltaFilePath(cwd, prKey), JSON.stringify(snapshot), 'utf8');
  return snapshot;
}
