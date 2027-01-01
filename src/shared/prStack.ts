import type { LinkedPrRef, PrListItem, PrStackInfo } from './types.js';

const PR_URL_RE = /https:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/pull\/(\d+)/g;
const PR_REF_RE = /\b([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)#(\d+)\b/g;

/**
 * Builds stack metadata for PRs whose `baseRefName` matches another PR's `headRefName`.
 * Optionally walks through `bridgePrs` (e.g. merged PRs) so chains stay connected when
 * an intermediate PR has already been merged. Safe against cyclic branch references.
 */
export function buildPrStackMap(
  prs: Array<Pick<PrListItem, 'number' | 'headRefName' | 'baseRefName' | 'repoFullName'>>,
  bridgePrs: Array<Pick<PrListItem, 'number' | 'headRefName' | 'baseRefName' | 'repoFullName'>> = [],
): Map<number, PrStackInfo> {
  const byRepoHead = new Map<string, number>();
  for (const pr of prs) {
    if (!pr.headRefName) continue;
    byRepoHead.set(`${pr.repoFullName ?? ''}|${pr.headRefName}`, pr.number);
  }

  const bridgeByRepoHead = new Map<
    string,
    Pick<PrListItem, 'number' | 'headRefName' | 'baseRefName' | 'repoFullName'>
  >();
  for (const bp of bridgePrs) {
    if (!bp.headRefName) continue;
    const key = `${bp.repoFullName ?? ''}|${bp.headRefName}`;
    if (!byRepoHead.has(key)) bridgeByRepoHead.set(key, bp);
  }

  const resolveOpenParent = (
    pr: Pick<PrListItem, 'number' | 'headRefName' | 'baseRefName' | 'repoFullName'>,
  ): { parentNum: number; skipped: number } | undefined => {
    const repo = pr.repoFullName ?? '';
    let base = pr.baseRefName;
    let skipped = 0;
    const seen = new Set<string>();
    while (base && !seen.has(base)) {
      seen.add(base);
      const key = `${repo}|${base}`;
      const openParent = byRepoHead.get(key);
      if (openParent !== undefined && openParent !== pr.number) {
        return { parentNum: openParent, skipped };
      }
      const bridge = bridgeByRepoHead.get(key);
      if (!bridge) break;
      skipped += 1;
      base = bridge.baseRefName;
    }
    return undefined;
  };

  const parentOf = new Map<number, number>();
  const skippedToParent = new Map<number, number>();
  const childrenOf = new Map<number, number[]>();

  for (const pr of prs) {
    if (!pr.baseRefName) continue;
    const resolved = resolveOpenParent(pr);
    if (resolved && resolved.parentNum !== pr.number) {
      parentOf.set(pr.number, resolved.parentNum);
      skippedToParent.set(pr.number, resolved.skipped);
      const list = childrenOf.get(resolved.parentNum) ?? [];
      list.push(pr.number);
      childrenOf.set(resolved.parentNum, list);
    }
  }

  const result = new Map<number, PrStackInfo>();

  const computeDepth = (num: number): number => {
    const visited = new Set<number>();
    let depth = 0;
    let cur = num;
    while (parentOf.has(cur) && !visited.has(cur)) {
      visited.add(cur);
      depth += 1 + (skippedToParent.get(cur) ?? 0);
      cur = parentOf.get(cur)!;
    }
    return depth;
  };

  const findRoot = (num: number): number => {
    const visited = new Set<number>();
    let cur = num;
    while (parentOf.has(cur) && !visited.has(cur)) {
      visited.add(cur);
      cur = parentOf.get(cur)!;
    }
    return cur;
  };

  const chainSizeCache = new Map<number, number>();
  const getChainSize = (root: number): number => {
    if (chainSizeCache.has(root)) return chainSizeCache.get(root)!;
    const visited = new Set<number>();
    let skippedTotal = 0;
    const stack = [root];
    while (stack.length > 0) {
      const node = stack.pop()!;
      if (visited.has(node)) continue;
      visited.add(node);
      for (const child of childrenOf.get(node) ?? []) {
        if (!visited.has(child)) {
          skippedTotal += skippedToParent.get(child) ?? 0;
          stack.push(child);
        }
      }
    }
    const total = visited.size + skippedTotal;
    chainSizeCache.set(root, total);
    return total;
  };

  for (const pr of prs) {
    const parent = parentOf.get(pr.number);
    const children = childrenOf.get(pr.number) ?? [];
    if (parent === undefined && children.length === 0) continue;
    const root = findRoot(pr.number);
    result.set(pr.number, {
      parentPrNumber: parent,
      childPrNumbers: children,
      depth: computeDepth(pr.number),
      chainLength: getChainSize(root),
    });
  }

  return result;
}

/**
 * Extracts GitHub PR links/references mentioned inside a PR description.
 */
export function extractLinkedPrRefs(
  body: string,
  currentRepoFullName?: string,
): LinkedPrRef[] {
  if (!body) return [];
  const seen = new Set<string>();
  const refs: LinkedPrRef[] = [];

  PR_URL_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = PR_URL_RE.exec(body)) !== null) {
    const repo = m[1];
    const num = Number(m[2]);
    const key = `${repo}#${num}`;
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push({
      repoFullName: repo,
      number: num,
      url: `https://github.com/${repo}/pull/${num}`,
      relation: 'body-mention',
    });
  }

  PR_REF_RE.lastIndex = 0;
  while ((m = PR_REF_RE.exec(body)) !== null) {
    const repo = m[1];
    const num = Number(m[2]);
    const key = `${repo}#${num}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (repo === currentRepoFullName) continue;
    refs.push({
      repoFullName: repo,
      number: num,
      url: `https://github.com/${repo}/pull/${num}`,
      relation: 'body-mention',
    });
  }

  return refs;
}
