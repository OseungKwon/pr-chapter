import type { PrListItem, PrOverlapConflict } from '../shared/types.js';
import { execGh } from './githubCli.js';

const LOCKFILE_RE =
  /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|Cargo\.lock|poetry\.lock|Gemfile\.lock|composer\.lock)$/i;

const CACHE_TTL_MS = 2 * 60 * 1000;
const overlapCache = new Map<string, { fetchedAt: number; overlaps: Record<number, PrOverlapConflict[]> }>();
const inFlightRequests = new Map<string, Promise<Record<number, PrOverlapConflict[]>>>();

export function computeOverlapsFromFileMap(
  prs: Array<Pick<PrListItem, 'number' | 'title' | 'url'>>,
  fileMap: Map<number, string[]>,
): Record<number, PrOverlapConflict[]> {
  const fileToPrs = new Map<string, number[]>();
  for (const pr of prs) {
    const files = fileMap.get(pr.number) ?? [];
    for (const file of files) {
      const list = fileToPrs.get(file) ?? [];
      list.push(pr.number);
      fileToPrs.set(file, list);
    }
  }

  const prByNum = new Map(prs.map((p) => [p.number, p]));
  const result: Record<number, PrOverlapConflict[]> = {};

  for (const pr of prs) {
    const sharedByOther = new Map<number, string[]>();
    const files = fileMap.get(pr.number) ?? [];
    for (const file of files) {
      const peers = fileToPrs.get(file) ?? [];
      for (const otherNum of peers) {
        if (otherNum === pr.number) continue;
        const arr = sharedByOther.get(otherNum) ?? [];
        arr.push(file);
        sharedByOther.set(otherNum, arr);
      }
    }

    const conflicts: PrOverlapConflict[] = [];
    for (const [otherNum, overlappingFiles] of sharedByOther.entries()) {
      const other = prByNum.get(otherNum);
      if (!other) continue;
      const nonLockFiles = overlappingFiles.filter((f) => !LOCKFILE_RE.test(f));
      const severity: 'high' | 'medium' = nonLockFiles.length >= 3 ? 'high' : 'medium';
      conflicts.push({
        otherPrNumber: other.number,
        otherPrTitle: other.title,
        otherPrUrl: other.url,
        overlappingFiles: nonLockFiles.length > 0 ? nonLockFiles : overlappingFiles,
        severity,
      });
    }

    if (conflicts.length > 0) {
      conflicts.sort((a, b) => {
        if (a.severity !== b.severity) return a.severity === 'high' ? -1 : 1;
        return b.overlappingFiles.length - a.overlappingFiles.length;
      });
      result[pr.number] = conflicts;
    }
  }

  return result;
}

async function fetchPrFilesBatch(
  cwd: string,
  prs: PrListItem[],
): Promise<Map<number, string[]> | null> {
  const fileMap = new Map<number, string[]>();
  if (prs.length === 0) return fileMap;

  let repoFullName = prs.find((p) => p.repoFullName)?.repoFullName;
  if (!repoFullName) {
    for (const pr of prs) {
      const match = pr.url?.match(/github\.com\/([^/]+\/[^/]+)\/pull\//i);
      if (match?.[1]) {
        repoFullName = match[1];
        break;
      }
    }
  }
  if (!repoFullName) {
    try {
      const { stdout } = await execGh(['repo', 'view', '--json', 'nameWithOwner'], {
        cwd,
        timeout: 8000,
      });
      const parsed = JSON.parse(stdout) as { nameWithOwner?: string };
      if (parsed.nameWithOwner?.includes('/')) repoFullName = parsed.nameWithOwner.trim();
    } catch {
      return null;
    }
  }
  if (!repoFullName || !repoFullName.includes('/')) return null;
  const [owner, name] = repoFullName.split('/');

  const aliases = prs
    .map(
      (pr) =>
        `pr_${pr.number}: pullRequest(number: ${pr.number}) { files(first: 100) { nodes { path } } }`,
    )
    .join('\n');
  const query = `query { repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) {\n${aliases}\n} }`;

  const { stdout } = await execGh(
    ['api', 'graphql', '-f', `query=${query}`],
    { cwd, timeout: 15000, maxBuffer: 4 * 1024 * 1024 },
  );
  const parsed = JSON.parse(stdout) as {
    data?: {
      repository?: Record<string, { files?: { nodes?: Array<{ path?: string }> } } | null>;
    };
  };
  const repoNode = parsed.data?.repository ?? {};
  for (const pr of prs) {
    const nodes = repoNode[`pr_${pr.number}`]?.files?.nodes ?? [];
    fileMap.set(
      pr.number,
      nodes.map((n) => n.path).filter((p): p is string => Boolean(p)),
    );
  }
  return fileMap;
}

export async function detectPrOverlaps(
  cwd: string,
  openPrs: PrListItem[],
  forceRefresh = false,
): Promise<Record<number, PrOverlapConflict[]>> {
  if (openPrs.length < 2) return {};

  const cached = overlapCache.get(cwd);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.overlaps;
  }

  if (!forceRefresh) {
    const pending = inFlightRequests.get(cwd);
    if (pending) return pending;
  }

  const targetPrs = openPrs.slice(0, 20);
  let promise!: Promise<Record<number, PrOverlapConflict[]>>;
  promise = (async () => {
    try {
      const fileMap = await fetchPrFilesBatch(cwd, targetPrs);
      if (!fileMap) return {};
      const overlaps = computeOverlapsFromFileMap(targetPrs, fileMap);
      overlapCache.set(cwd, { fetchedAt: Date.now(), overlaps });
      return overlaps;
    } finally {
      if (inFlightRequests.get(cwd) === promise) {
        inFlightRequests.delete(cwd);
      }
    }
  })();

  inFlightRequests.set(cwd, promise);
  return promise;
}
