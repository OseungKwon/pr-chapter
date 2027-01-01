import type { ReviewSession } from '../../shared/types';

export const OVERVIEW_GROUP_ID = '__pr-overview__';

export type ParsedRoute =
  | { kind: 'home' }
  | { kind: 'local'; groupId?: string }
  | { kind: 'pr'; prRef: string; groupId?: string };

export type PrRoute = Extract<ParsedRoute, { kind: 'pr' }>;

export function parseRoute(pathname: string, search = ''): ParsedRoute {
  const params = new URLSearchParams(search);
  const groupId = params.get('group') || undefined;

  const fullPrMatch = pathname.match(/^\/pr\/([^/]+)\/([^/]+)\/(\d+)\/?$/);
  if (fullPrMatch) {
    const [, owner, repo, num] = fullPrMatch;
    return {
      kind: 'pr',
      prRef: `https://github.com/${owner}/${repo}/pull/${num}`,
      groupId,
    };
  }

  const shortPrMatch = pathname.match(/^\/pr\/(\d+)\/?$/);
  if (shortPrMatch) {
    return { kind: 'pr', prRef: shortPrMatch[1], groupId };
  }

  if (pathname === '/local' || pathname === '/local/') {
    return { kind: 'local', groupId };
  }

  return { kind: 'home' };
}

export function buildSessionPath(session: ReviewSession, groupId?: string): string {
  let base = '/';
  if (session.meta.kind === 'github-pr') {
    const urlMatch = session.meta.prUrl?.match(/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/i);
    if (urlMatch) {
      base = `/pr/${urlMatch[1]}/${urlMatch[2]}/${urlMatch[3]}`;
    } else if (session.meta.prNumber) {
      base = `/pr/${session.meta.prNumber}`;
    }
  } else if (session.meta.kind === 'git-diff') {
    base = '/local';
  }

  if (base !== '/' && groupId && groupId !== '__pr-overview__') {
    const params = new URLSearchParams({ group: groupId });
    return `${base}?${params.toString()}`;
  }
  return base;
}

export function matchesPrRoute(session: ReviewSession, route: PrRoute): boolean {
  if (session.meta.kind !== 'github-pr') return false;
  if (/^\d+$/.test(route.prRef)) return session.meta.prNumber === Number(route.prRef);
  const canonicalRoute = parseRoute(buildSessionPath(session));
  return canonicalRoute.kind === 'pr'
    && canonicalRoute.prRef.toLowerCase() === route.prRef.toLowerCase();
}

export function syncBrowserUrl(path: string, mode: 'push' | 'replace' = 'replace') {
  if (typeof window === 'undefined') return;
  const current = `${window.location.pathname}${window.location.search}`;
  if (current === path) return;
  if (mode === 'push') {
    window.history.pushState(null, '', path);
  } else {
    window.history.replaceState(null, '', path);
  }
}
