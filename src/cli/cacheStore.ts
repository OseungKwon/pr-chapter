import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { DiffHunk, ReviewSession } from '../shared/types.js';

const CACHE_SCHEMA_VERSION = 2;
const MAX_CACHE_FILES = 50;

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

function getRepoCacheDir(cwd: string): string {
  const repoHash = crypto.createHash('sha256').update(cwd).digest('hex').slice(0, 12);
  return path.join(os.homedir(), '.cache', 'pr-chapter', repoHash);
}

function getCacheFilePath(cwd: string, diffHash: string, engineKey: string): string {
  const safeEngine = engineKey.replace(/[^a-z0-9_-]/gi, '');
  return path.join(getRepoCacheDir(cwd), `${diffHash}-${safeEngine}.json`);
}

export async function readCachedSession(
  cwd: string,
  diffHash: string,
  engineKey: string,
): Promise<ReviewSession | null> {
  const filePath = getCacheFilePath(cwd, diffHash, engineKey);
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw) as CacheEnvelope;
    if (parsed.schemaVersion !== CACHE_SCHEMA_VERSION || !parsed.session) {
      return null;
    }
    return {
      ...parsed.session,
      cached: true,
    };
  } catch {
    return null;
  }
}

export async function writeCachedSession(
  cwd: string,
  diffHash: string,
  engineKey: string,
  session: ReviewSession,
): Promise<void> {
  const dir = getRepoCacheDir(cwd);
  const filePath = getCacheFilePath(cwd, diffHash, engineKey);
  try {
    await fs.mkdir(dir, { recursive: true });
    const envelope: CacheEnvelope = {
      schemaVersion: CACHE_SCHEMA_VERSION,
      savedAt: new Date().toISOString(),
      session: { ...session, cached: false },
    };
    await fs.writeFile(filePath, JSON.stringify(envelope), 'utf8');
    await pruneOldCacheFiles(dir);
  } catch {
    // Caching is best-effort; never fail review loading on cache errors
  }
}

async function pruneOldCacheFiles(dir: string): Promise<void> {
  try {
    const entries = await fs.readdir(dir);
    const jsonFiles = entries.filter((name) => name.endsWith('.json'));
    if (jsonFiles.length <= MAX_CACHE_FILES) return;

    const withStats = await Promise.all(
      jsonFiles.map(async (name) => {
        const full = path.join(dir, name);
        const stat = await fs.stat(full);
        return { full, mtimeMs: stat.mtimeMs };
      }),
    );

    withStats.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const toRemove = withStats.slice(MAX_CACHE_FILES);
    await Promise.all(toRemove.map((f) => fs.unlink(f.full).catch(() => undefined)));
  } catch {
    // ignore cleanup failures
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
