import { GitPullRequestIcon, InboxIcon, RepoIcon } from '@primer/octicons-react';
import type { PrListItem, PrListState } from '../../../shared/types';

export type HomeSection = 'repos' | 'global-review-requested' | 'authored' | 'all';

export interface HomeApplyPayload {
  source: 'pr' | 'git';
  prRef?: string;
  headSha?: string;
  base?: string;
}

export interface RepoPrEntry {
  loading: boolean;
  prs: PrListItem[];
  error?: string;
  cached?: boolean;
}

export interface PrListCacheEntry {
  loading: boolean;
  prs: PrListItem[];
  error: string | null;
  failedRepos?: string[];
  cached?: boolean;
}

export const NAV_ITEMS: Array<{
  id: HomeSection;
  label: string;
  Icon: typeof RepoIcon;
}> = [
  { id: 'repos', label: '저장소', Icon: RepoIcon },
  { id: 'global-review-requested', label: '내 리뷰 요청', Icon: InboxIcon },
  { id: 'authored', label: '내가 올린 PR', Icon: GitPullRequestIcon },
  { id: 'all', label: '전체 열린 PR', Icon: GitPullRequestIcon },
];

export const PR_STATE_OPTIONS: Array<{ value: PrListState; label: string }> = [
  { value: 'open', label: '열림' },
  { value: 'merged', label: '머지됨' },
  { value: 'closed', label: '닫힘' },
];

export const HOME_REPOS_CACHE_KEY = 'pr-chapter:home-repos';
export const HOME_REPO_PRS_CACHE_KEY = 'pr-chapter:home-repo-prs';
export const HOME_PR_LIST_CACHE_KEY = 'pr-chapter:home-pr-cache';

export function repoPrKey(cwd: string, state: PrListState): string {
  return `${cwd}|${state}`;
}

export function isGithubPrUrl(value: string): boolean {
  return /^https?:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+/i.test(value.trim());
}

export function matchesPrQuery(item: PrListItem, q: string): boolean {
  if (!q) return true;
  return (
    String(item.number).includes(q) ||
    `#${item.number}`.includes(q) ||
    item.title.toLowerCase().includes(q) ||
    item.author.toLowerCase().includes(q) ||
    (item.repoFullName?.toLowerCase().includes(q) ?? false) ||
    item.headRefName.toLowerCase().includes(q)
  );
}

export function serializeCachedPrs(
  entries: Record<string, { prs: PrListItem[]; cached?: boolean }>,
): Record<string, PrListItem[]> {
  const serialized: Record<string, PrListItem[]> = {};
  for (const [k, v] of Object.entries(entries)) {
    if (v.cached) serialized[k] = v.prs;
  }
  return serialized;
}
