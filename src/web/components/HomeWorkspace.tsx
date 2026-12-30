import { useLanguage } from '../lib/i18n';
import { readLocalCache, writeLocalCache } from '../lib/localCache';
import { useDelayedLoading } from '../lib/useDelayedLoading';
import { cn } from '../lib/cn';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRightIcon,
  FileDirectoryIcon,
  GearIcon,
  GitBranchIcon,
  GitPullRequestIcon,
  InboxIcon,
  InfoIcon,
  LinkIcon,
  PlusIcon,
  RepoIcon,
  SearchIcon,
  SyncIcon,
  TrashIcon,
} from '@primer/octicons-react';
import type {
  EnvironmentInfo,
  PrListFilter,
  PrListItem,
  PrListState,
  RecentRepo,
} from '../../shared/types';
import { PrListRow } from './PrListRow';
import { Button, ICON_SIZE } from './ui';

type HomeSection = 'repos' | 'global-review-requested' | 'authored' | 'all';

interface HomeWorkspaceProps {
  envInfo: EnvironmentInfo | null;
  onOpenSettings: () => void;
  onChangeCwd: (cwd: string) => Promise<EnvironmentInfo>;
  onApply: (payload: {
    source: 'pr' | 'git';
    prRef?: string;
    headSha?: string;
    base?: string;
  }) => Promise<void>;
}

const NAV_ITEMS: Array<{
  id: HomeSection;
  label: string;
  Icon: typeof RepoIcon;
}> = [
  { id: 'repos', label: '저장소', Icon: RepoIcon },
  { id: 'global-review-requested', label: '내 리뷰 요청', Icon: InboxIcon },
  { id: 'authored', label: '내가 올린 PR', Icon: GitPullRequestIcon },
  { id: 'all', label: '전체 열린 PR', Icon: GitPullRequestIcon },
];

const PR_STATE_OPTIONS: Array<{ value: PrListState; label: string }> = [
  { value: 'open', label: '열림' },
  { value: 'merged', label: '머지됨' },
  { value: 'closed', label: '닫힘' },
];

const HOME_REPOS_CACHE_KEY = 'pr-chapter:home-repos';
const HOME_REPO_PRS_CACHE_KEY = 'pr-chapter:home-repo-prs';
const HOME_PR_LIST_CACHE_KEY = 'pr-chapter:home-pr-cache';

function isGithubPrUrl(value: string): boolean {
  return /^https?:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+/i.test(value.trim());
}

function matchesPrQuery(item: PrListItem, q: string): boolean {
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

export function HomeWorkspace({
  envInfo,
  onOpenSettings,
  onChangeCwd,
  onApply,
}: HomeWorkspaceProps) {
  const { t } = useLanguage();
  const [section, setSection] = useState<HomeSection>('repos');
  const [search, setSearch] = useState('');
  const [prState, setPrState] = useState<PrListState>('open');
  const [hideDrafts, setHideDrafts] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);

  // Recent repos (hydrated from localStorage so refresh & new tabs paint immediately)
  const newRepoInputRef = useRef<HTMLInputElement | null>(null);
  const initialReposCache = useMemo(
    () => readLocalCache<RecentRepo[] | null>(HOME_REPOS_CACHE_KEY, null),
    [],
  );
  const [repos, setRepos] = useState<RecentRepo[]>(() => initialReposCache ?? []);
  const [hasReposCache, setHasReposCache] = useState(() => initialReposCache !== null);
  const [reposLoading, setReposLoading] = useState(false);
  const [showPathForm, setShowPathForm] = useState(false);
  const [newRepoPath, setNewRepoPath] = useState('');
  const [repoBusy, setRepoBusy] = useState(false);
  const [repoError, setRepoError] = useState<string | null>(null);
  const [expandedRepos, setExpandedRepos] = useState<Record<string, boolean>>({});
  const [repoPrs, setRepoPrs] = useState<
    Record<string, { loading: boolean; prs: PrListItem[]; error?: string; cached?: boolean }>
  >(() => {
    const saved = readLocalCache<Record<string, PrListItem[]>>(HOME_REPO_PRS_CACHE_KEY, {});
    const hydrated: Record<
      string,
      { loading: boolean; prs: PrListItem[]; cached: boolean }
    > = {};
    for (const [k, prs] of Object.entries(saved)) {
      hydrated[k] = { loading: false, prs, cached: true };
    }
    return hydrated;
  });

  const repoPrKey = (cwd: string, state: PrListState = prState) => `${cwd}|${state}`;

  // PR lists cached by `${filter}|${state}` so tab/filter switches never flash empty skeletons
  const [prCache, setPrCache] = useState<
    Record<string, { loading: boolean; prs: PrListItem[]; error: string | null; cached?: boolean }>
  >(() => {
    const saved = readLocalCache<Record<string, PrListItem[]>>(HOME_PR_LIST_CACHE_KEY, {});
    const hydrated: Record<
      string,
      { loading: boolean; prs: PrListItem[]; error: string | null; cached: boolean }
    > = {};
    for (const [k, prs] of Object.entries(saved)) {
      hydrated[k] = { loading: false, prs, error: null, cached: true };
    }
    return hydrated;
  });
  const [refreshTick, setRefreshTick] = useState(0);
  const [manualRefreshing, setManualRefreshing] = useState(false);

  const isPrSection =
    section === 'global-review-requested' || section === 'authored' || section === 'all';
  const activePrKey = isPrSection ? `${section}|${prState}` : '';
  const activePrEntry = activePrKey ? prCache[activePrKey] : undefined;
  const prList = activePrEntry?.prs ?? [];
  const prLoading = activePrEntry?.loading ?? false;
  const prError = activePrEntry?.error ?? null;
  const showReposSkeleton = useDelayedLoading(reposLoading && !hasReposCache, 150);
  const showPrSkeleton = useDelayedLoading(Boolean(activePrEntry?.loading && !activePrEntry.cached), 150);

  const pastedUrl = isGithubPrUrl(search) ? search.trim() : null;

  const fetchRepoPrs = useCallback(async (cwd: string, state: PrListState = prState, forceRefresh = false) => {
    const key = `${cwd}|${state}`;
    setRepoPrs((prev) => ({
      ...prev,
      [key]: {
        loading: true,
        prs: prev[key]?.prs ?? [],
        cached: prev[key]?.cached ?? false,
      },
    }));
    try {
      const params = new URLSearchParams({ filter: 'all', state, cwd });
      if (forceRefresh) params.set('refresh', '1');
      const res = await fetch(`/api/prs?${params}`);
      const contentType = res.headers.get('content-type') ?? '';
      if (!contentType.includes('application/json')) {
        throw new Error('로컬 서버가 이전 버전이에요. pr-chapter를 다시 시작해 주세요.');
      }
      const data = (await res.json()) as { prs?: PrListItem[]; error?: string };
      if (!res.ok) throw new Error(data.error ?? 'PR 목록을 불러오지 못했어요.');
      setRepoPrs((prev) => {
        const next = { ...prev, [key]: { loading: false, prs: data.prs ?? [], cached: true } };
        const serialized: Record<string, PrListItem[]> = {};
        for (const [k, v] of Object.entries(next)) {
          if (v.cached) serialized[k] = v.prs;
        }
        writeLocalCache(HOME_REPO_PRS_CACHE_KEY, serialized);
        return next;
      });
    } catch (err) {
      setRepoPrs((prev) => ({
        ...prev,
        [key]: {
          loading: false,
          prs: prev[key]?.prs ?? [],
          cached: prev[key]?.cached ?? false,
          error: err instanceof Error ? err.message : 'PR 목록을 불러오지 못했어요.',
        },
      }));
    }
  }, [prState]);

  const loadRepos = useCallback(async () => {
    setReposLoading(true);
    try {
      const res = await fetch('/api/repos');
      const contentType = res.headers.get('content-type') ?? '';
      if (!res.ok || !contentType.includes('application/json')) return;
      const data = (await res.json()) as { repos?: RecentRepo[] };
      if (data?.repos) {
        setRepos(data.repos);
        setHasReposCache(true);
        writeLocalCache(HOME_REPOS_CACHE_KEY, data.repos);
      }
    } catch {
      // keep existing list
    } finally {
      setReposLoading(false);
    }
  }, []);

  useEffect(() => {
    if (section !== 'repos') return;
    void loadRepos();
  }, [section, envInfo?.cwd, loadRepos]);

  // Auto-expand active repository on first load so PRs are visible without extra clicks.
  useEffect(() => {
    if (!envInfo?.cwd) return;
    setExpandedRepos((prev) => {
      if (prev[envInfo.cwd] !== undefined) return prev;
      return { ...prev, [envInfo.cwd]: true };
    });
    if (envInfo.repoFullName && !repoPrs[repoPrKey(envInfo.cwd, prState)]) {
      void fetchRepoPrs(envInfo.cwd, prState);
    }
  }, [envInfo?.cwd, envInfo?.repoFullName, prState, fetchRepoPrs, repoPrs]);

  useEffect(() => {
    if (!isPrSection) return;
    let active = true;
    const key = `${section}|${prState}`;
    setPrCache((prev) => ({
      ...prev,
      [key]: {
        loading: true,
        prs: prev[key]?.prs ?? [],
        error: null,
        cached: prev[key]?.cached ?? false,
      },
    }));
    const filter = section as PrListFilter;
    const refreshParam = refreshTick > 0 ? '&refresh=1' : '';
    fetch(`/api/prs?filter=${filter}&state=${prState}${refreshParam}`)
      .then(async (res) => {
        const data = (await res.json()) as { prs?: PrListItem[]; error?: string };
        if (!res.ok) throw new Error(data.error ?? 'PR 목록을 불러오지 못했어요.');
        return data.prs ?? [];
      })
      .then((list) => {
        if (active) {
          setPrCache((prev) => {
            const next = { ...prev, [key]: { loading: false, prs: list, error: null, cached: true } };
            const serialized: Record<string, PrListItem[]> = {};
            for (const [k, v] of Object.entries(next)) {
              if (v.cached) serialized[k] = v.prs;
            }
            writeLocalCache(HOME_PR_LIST_CACHE_KEY, serialized);
            return next;
          });
        }
      })
      .catch((err) => {
        if (active) {
          setPrCache((prev) => ({
            ...prev,
            [key]: {
              loading: false,
              prs: prev[key]?.prs ?? [],
              cached: prev[key]?.cached ?? false,
              error: err instanceof Error ? err.message : 'PR 목록을 불러오지 못했어요.',
            },
          }));
        }
      })
      .finally(() => {
        if (active) setManualRefreshing(false);
      });
    return () => {
      active = false;
    };
  }, [isPrSection, section, prState, envInfo?.cwd, refreshTick]);

  const query = search.trim().toLowerCase();

  const filteredRepos = useMemo(() => {
    if (!query || pastedUrl) return repos;
    return repos.filter((r) => {
      const repoMatch =
        r.repoName.toLowerCase().includes(query) ||
        (r.repoFullName?.toLowerCase().includes(query) ?? false) ||
        r.cwd.toLowerCase().includes(query);
      const prMatch = (repoPrs[repoPrKey(r.cwd, prState)]?.prs ?? []).some((p) => matchesPrQuery(p, query));
      return repoMatch || prMatch;
    });
  }, [repos, query, pastedUrl, repoPrs, prState]);

  const filteredPrs = useMemo(() => {
    return prList.filter((item) => {
      if (prState === 'open' && hideDrafts && item.isDraft) return false;
      if (pastedUrl) return true;
      return matchesPrQuery(item, query);
    });
  }, [prList, query, prState, hideDrafts, pastedUrl]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [search, section, hideDrafts]);

  const handleSelectRepo = async (cwd: string) => {
    setRepoBusy(true);
    setRepoError(null);
    try {
      const updated = await onChangeCwd(cwd);
      setNewRepoPath('');
      setShowPathForm(false);
      setRepos((prev) => [
        {
          cwd: updated.cwd,
          repoName: updated.repoName,
          repoFullName: updated.repoFullName,
          lastUsedAt: Date.now(),
        },
        ...prev.filter((r) => r.cwd !== updated.cwd),
      ]);
      setExpandedRepos((prev) => ({ ...prev, [updated.cwd]: true }));
      void fetchRepoPrs(updated.cwd, prState, true);
      void loadRepos();
    } catch (err) {
      setRepoError(err instanceof Error ? err.message : '저장소 경로를 변경하지 못했어요.');
    } finally {
      setRepoBusy(false);
    }
  };

  const handlePickRepoFolder = async () => {
    setRepoBusy(true);
    setRepoError(null);
    try {
      const res = await fetch('/api/repos/pick', { method: 'POST' });
      const contentType = res.headers.get('content-type') ?? '';
      if (!contentType.includes('application/json')) {
        throw new Error('로컬 서버가 이전 버전이에요. pr-chapter를 다시 시작해 주세요.');
      }
      const data = (await res.json()) as { cancelled?: boolean; cwd?: string; error?: string };
      if (!res.ok) throw new Error(data.error ?? '폴더 선택 창을 열지 못했어요. 경로를 직접 입력해 주세요.');
      if (data.cancelled || !data.cwd) return;
      await handleSelectRepo(data.cwd);
    } catch (err) {
      setRepoError(err instanceof Error ? err.message : '폴더 선택 창을 열지 못했어요. 경로를 직접 입력해 주세요.');
    } finally {
      setRepoBusy(false);
    }
  };

  const toggleRepoExpand = (repo: RecentRepo) => {
    const willOpen = !expandedRepos[repo.cwd];
    setExpandedRepos((prev) => ({ ...prev, [repo.cwd]: willOpen }));
    const key = repoPrKey(repo.cwd, prState);
    if (willOpen && repo.repoFullName && !repoPrs[key]?.loading && !repoPrs[key]) {
      void fetchRepoPrs(repo.cwd, prState);
    }
  };

  const handleOpenRepoPr = async (cwd: string, item: PrListItem) => {
    if (envInfo?.cwd !== cwd) {
      try {
        await onChangeCwd(cwd);
      } catch (err) {
        setRepoError(err instanceof Error ? err.message : '저장소 경로를 변경하지 못했어요.');
        return;
      }
    }
    void onApply({
      source: 'pr',
      prRef: item.url ?? String(item.number),
      headSha: item.cacheStatus === 'synced' ? item.headSha : undefined,
    });
  };

  const handleRemoveRepo = async (cwd: string) => {
    setRepoError(null);
    try {
      const res = await fetch('/api/repos', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cwd }),
      });
      const data = (await res.json()) as {
        repos?: RecentRepo[];
        activeCwd?: string;
        error?: string;
      };
      if (!res.ok) {
        setRepoError(data.error ?? '저장소를 제거하지 못했어요.');
        return;
      }
      if (data.repos) setRepos(data.repos);
      if (data.activeCwd && data.activeCwd !== envInfo?.cwd) {
        await onChangeCwd(data.activeCwd);
      }
    } catch {
      setRepoError('저장소를 제거하지 못했어요.');
    }
  };

  const handleRefreshVisible = () => {
    setManualRefreshing(true);
    if (section === 'repos') {
      const openCwds = Object.entries(expandedRepos)
        .filter(([, isOpen]) => isOpen)
        .map(([cwd]) => cwd);
      void Promise.all([
        loadRepos(),
        ...openCwds.map((cwd) => fetchRepoPrs(cwd, prState, true)),
      ]).finally(() => setManualRefreshing(false));
      return;
    }
    setRefreshTick((v) => v + 1);
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isPrSection || filteredPrs.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => Math.min(prev + 1, filteredPrs.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter' && !pastedUrl) {
      e.preventDefault();
      const target = filteredPrs[selectedIndex];
      if (target) {
        const ref = target.repoFullName && target.url ? target.url : String(target.number);
        void onApply({ source: 'pr', prRef: ref });
      }
    }
  };

  const handleChangePrState = (next: PrListState) => {
    if (next === prState) return;
    setPrState(next);
    if (section === 'repos') {
      const openCwds = Object.entries(expandedRepos)
        .filter(([, isOpen]) => isOpen)
        .map(([cwd]) => cwd);
      for (const cwd of openCwds) {
        void fetchRepoPrs(cwd, next);
      }
    }
  };

  const anyRepoLoading =
    reposLoading || Object.values(repoPrs).some((state) => state.loading);
  const isManualSpinning = manualRefreshing && (section === 'repos' ? anyRepoLoading : prLoading);

  return (
    <div className="flex min-h-screen w-full bg-canvas text-ink-primary max-[960px]:flex-col">
      <aside
        className="sticky top-0 flex h-screen w-rail shrink-0 flex-col border-r border-border-subtle bg-rail max-[960px]:static max-[960px]:h-auto max-[960px]:w-full max-[960px]:border-r-0 max-[960px]:border-b"
        aria-label={t('PR 홈')}
      >
        <div className="px-4 pt-4 pb-3">
          <div className="flex min-h-[26px] items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-sm font-semibold tracking-[-0.01em] text-ink-primary">
              pr-chapter
            </span>
          </div>
        </div>

        <nav className="flex flex-1 flex-col gap-0.5 px-3 py-1 max-[960px]:flex-row max-[960px]:flex-wrap max-[960px]:gap-1.5 max-[960px]:pb-3">
          {NAV_ITEMS.map(({ id, label, Icon }) => {
            const active = section === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  setSection(id);
                  setSearch('');
                }}
                className={cn(
                  'flex h-[32px] w-full cursor-pointer items-center gap-2.5 rounded-sm border border-transparent px-2.5 text-left text-[13px] font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-accent-border focus-visible:outline-offset-[-1px] max-[960px]:w-auto',
                  active
                    ? 'border-border-subtle bg-surface font-semibold text-ink-primary'
                    : 'bg-transparent text-ink-muted hover:bg-hover hover:text-ink-primary',
                )}
              >
                <Icon size={14} className="shrink-0" />
                <span className="truncate">{t(label)}</span>
              </button>
            );
          })}
        </nav>

        <div className="mt-auto border-t border-border-subtle p-2.5 max-[960px]:p-2">
          <button
            type="button"
            className="inline-flex h-[30px] w-full cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-sm border border-transparent bg-transparent px-2 text-sm font-medium text-ink-muted transition-colors duration-120 hover:bg-hover hover:text-ink-primary"
            title={t('저장소 · AI · 단축키 설정')}
            onClick={onOpenSettings}
          >
            <GearIcon size={ICON_SIZE.xs} />
            <span>{t('설정')}</span>
          </button>
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-[25] flex h-topbar shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-rail px-6 max-[960px]:gap-2 max-[960px]:px-3">
          <form
            className="flex min-w-0 flex-1 items-center gap-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (pastedUrl) {
                void onApply({ source: 'pr', prRef: pastedUrl });
              }
            }}
          >
            <SearchIcon size={14} className="shrink-0 text-ink-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder={
                section === 'repos'
                  ? t('저장소 또는 PR 검색 · URL 붙여넣기...')
                  : t('제목·번호·작성자·레포 검색 또는 URL 붙여넣기...')
              }
              aria-label={t('PR 번호 · URL 또는 검색')}
              className="w-full min-w-0 border-0 bg-transparent text-[13px] text-ink-primary outline-none placeholder:text-ink-muted"
            />
            {pastedUrl && (
              <Button type="submit" variant="primary" size="sm">
                {t('URL로 열기')}
              </Button>
            )}
          </form>

          <div className="flex shrink-0 items-center gap-2">
              <div
                className="inline-flex h-[28px] items-center rounded-sm border border-border bg-canvas p-0.5"
                role="group"
                aria-label={t('PR 상태')}
              >
                {PR_STATE_OPTIONS.map((opt) => {
                  const active = prState === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleChangePrState(opt.value)}
                      className={cn(
                        'h-[22px] cursor-pointer rounded-[3px] border-0 px-2.5 text-[11px] font-medium whitespace-nowrap transition-colors',
                        active
                          ? 'bg-surface font-semibold text-ink-primary'
                          : 'bg-transparent text-ink-muted hover:text-ink-primary',
                      )}
                    >
                      {t(opt.label)}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                aria-pressed={prState === 'open' && hideDrafts}
                disabled={prState !== 'open'}
                onClick={() => setHideDrafts((v) => !v)}
                className={cn(
                  'h-[28px] rounded-sm border px-2.5 text-[11px] font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-accent-border focus-visible:outline-offset-1',
                  prState !== 'open'
                    ? 'cursor-not-allowed border-border-subtle bg-transparent text-ink-faint opacity-45'
                    : hideDrafts
                      ? 'cursor-pointer border-accent-border bg-accent-soft font-semibold text-ink-primary'
                      : 'cursor-pointer border-border bg-transparent text-ink-muted hover:border-border-strong hover:text-ink-primary',
                )}
              >
                {t('Draft 제외')}
              </button>
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                aria-label={t('목록 새로고침')}
                title={t('새로고침')}
                disabled={isManualSpinning}
                onClick={handleRefreshVisible}
              >
                <SyncIcon
                  size={ICON_SIZE.xs}
                  className={cn(isManualSpinning && 'spin')}
                />
              </Button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto px-6 py-6 max-[960px]:px-4">
          <div className="mx-auto flex w-full max-w-[780px] flex-col gap-3">
            {section === 'repos' && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-ink-muted tabular-nums">
                    {t('저장소')} {filteredRepos.length}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={repoBusy}
                      onClick={() => void handlePickRepoFolder()}
                    >
                      <FileDirectoryIcon size={ICON_SIZE.xs} />
                      <span>{t('폴더 선택')}</span>
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setShowPathForm((v) => !v);
                        setRepoError(null);
                        requestAnimationFrame(() => newRepoInputRef.current?.focus());
                      }}
                    >
                      <PlusIcon size={ICON_SIZE.xs} />
                      <span>{t('경로 입력')}</span>
                    </Button>
                  </div>
                </div>

                {showPathForm && (
                  <form
                    className="flex items-center gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const trimmed = newRepoPath.trim();
                      if (!trimmed) {
                        setRepoError('저장소 경로를 입력해 주세요.');
                        newRepoInputRef.current?.focus();
                        return;
                      }
                      void handleSelectRepo(trimmed);
                    }}
                  >
                    <input
                      ref={newRepoInputRef}
                      type="text"
                      value={newRepoPath}
                      onChange={(e) => {
                        setNewRepoPath(e.target.value);
                        setRepoError(null);
                      }}
                      placeholder={t('/path/to/local/repo')}
                      aria-label={t('기준 저장소 경로')}
                      className="h-9 min-w-0 flex-1 rounded-md border border-border bg-elevated px-3 font-mono text-xs text-ink-primary outline-none transition-colors placeholder:text-ink-muted focus:border-border-strong focus:shadow-[0_0_0_3px_var(--accent-soft)]"
                    />
                    <Button type="submit" variant="primary" disabled={repoBusy} className="h-9">
                      {t('저장소 연결')}
                    </Button>
                  </form>
                )}

                {repoError && (
                  <div className="rounded-md bg-danger-soft px-3 py-2.5 text-xs text-danger">
                    {t(repoError)}
                  </div>
                )}

                <div className="overflow-hidden rounded-lg border border-border bg-elevated">
                  {showReposSkeleton ? (
                    <div
                      className="flex flex-col divide-y divide-border-subtle"
                      role="status"
                      aria-label={t('목록 불러오는 중...')}
                    >
                      {[52, 42, 60].map((w, idx) => (
                        <div key={idx} className="flex items-center gap-3 px-4 py-3.5" aria-hidden="true">
                          <span className="h-4 w-4 shrink-0 rounded bg-border-strong/40" />
                          <div className="flex min-w-0 flex-1 flex-col gap-2">
                            <span
                              className="h-3 rounded-full bg-border-strong/45"
                              style={{ width: `${w}%` }}
                            />
                            <span
                              className="h-2.5 rounded-full bg-border-strong/30"
                              style={{ width: `${Math.min(82, w + 22)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : filteredRepos.length === 0 ? (
                    <div className="flex items-center gap-2 bg-rail px-4 py-5 text-sm text-ink-muted">
                      <RepoIcon size={14} className="shrink-0 text-ink-faint" />
                      <span>{t('등록된 저장소가 없어요.')}</span>
                    </div>
                  ) : (
                    <ul className="m-0 flex list-none flex-col divide-y divide-border-subtle p-0">
                      {filteredRepos.map((repo) => {
                        const isActive = envInfo?.cwd === repo.cwd;
                        const expanded = Boolean(expandedRepos[repo.cwd]) || Boolean(query && !pastedUrl);
                        const repoState = repoPrs[repoPrKey(repo.cwd, prState)];
                        const visibleRepoPrs = (repoState?.prs ?? []).filter((item) => {
                          if (prState === 'open' && hideDrafts && item.isDraft) return false;
                          if (pastedUrl) return true;
                          return matchesPrQuery(item, query);
                        });
                        return (
                          <li key={repo.cwd} className="flex flex-col">
                            <div className="flex items-center gap-2 pr-4 transition-colors hover:bg-rail">
                              <button
                                type="button"
                                aria-expanded={expanded}
                                onClick={() => toggleRepoExpand(repo)}
                                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 border-0 bg-transparent py-3 pr-2 pl-4 text-left focus-visible:outline-2 focus-visible:outline-accent-border focus-visible:outline-offset-[-2px]"
                              >
                                <ChevronRightIcon
                                  size={14}
                                  className={cn(
                                    'shrink-0 text-ink-muted transition-transform duration-150',
                                    expanded && 'rotate-90',
                                  )}
                                />
                                <RepoIcon
                                  size={15}
                                  className={cn(
                                    'shrink-0',
                                    isActive ? 'text-ink-primary' : 'text-ink-muted',
                                  )}
                                />
                                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                  <span className="flex items-center gap-2">
                                    <span className="truncate text-[13px] font-semibold text-ink-primary">
                                      {repo.repoFullName ?? repo.repoName}
                                    </span>
                                    {isActive && (
                                      <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[10.5px] font-semibold text-ink-primary">
                                        {t('현재')}
                                      </span>
                                    )}
                                    <span
                                      title={repo.repoFullName ? t('GitHub 연결됨') : t('로컬 전용')}
                                      aria-label={repo.repoFullName ? t('GitHub 연결됨') : t('로컬 전용')}
                                      className={cn(
                                        'inline-flex shrink-0 items-center',
                                        repo.repoFullName ? 'text-success' : 'text-ink-faint',
                                      )}
                                    >
                                      <LinkIcon size={12} />
                                    </span>
                                  </span>
                                  <span className="truncate font-mono text-xs text-ink-muted">
                                    {repo.cwd}
                                  </span>
                                </span>
                                <span className="flex w-7 shrink-0 justify-end">
                                  {repo.repoFullName && repoState && !repoState.loading && (
                                    <span className="rounded-full bg-surface px-2 py-0.5 font-mono text-[11px] font-medium text-ink-body tabular-nums">
                                      {visibleRepoPrs.length}
                                    </span>
                                  )}
                                </span>
                              </button>
                              <div className="flex h-[26px] w-[26px] shrink-0 items-center justify-center">
                                {repos.length > 1 && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    iconOnly
                                    aria-label={t('저장소 제거')}
                                    title={t('저장소 제거')}
                                    onClick={() => void handleRemoveRepo(repo.cwd)}
                                  >
                                    <TrashIcon size={ICON_SIZE.xs} />
                                  </Button>
                                )}
                              </div>
                            </div>

                            {expanded && (
                              <div className="bg-subtle py-1.5 pr-3 pl-9">
                                <div className="border-l border-border pl-2">
                                  {!repo.repoFullName ? (
                                    <div className="flex items-center justify-between gap-3 py-2 pr-2 pl-3 text-xs text-ink-muted">
                                      <span>{t('로컬 전용')}</span>
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={async () => {
                                          if (envInfo?.cwd !== repo.cwd) {
                                            await onChangeCwd(repo.cwd);
                                          }
                                          void onApply({ source: 'git', base: '' });
                                        }}
                                      >
                                        <GitBranchIcon size={ICON_SIZE.xs} />
                                        <span>{t('로컬 git diff')}</span>
                                      </Button>
                                    </div>
                                  ) : repoState?.loading && !repoState.cached ? (
                                    <div
                                      className="flex flex-col gap-1"
                                      role="status"
                                      aria-label={t('목록 불러오는 중...')}
                                    >
                                      {[62, 48].map((w, idx) => (
                                        <div key={idx} className="flex items-start gap-2.5 py-2.5 pr-4 pl-3" aria-hidden="true">
                                          <span className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded-full bg-border-strong/40" />
                                          <div className="flex min-w-0 flex-1 flex-col gap-2">
                                            <span
                                              className="h-2.5 rounded-full bg-border-strong/45"
                                              style={{ width: `${w}%` }}
                                            />
                                            <span
                                              className="h-2 rounded-full bg-border-strong/30"
                                              style={{ width: `${Math.max(28, w - 24)}%` }}
                                            />
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  ) : repoState?.error && !repoState.prs.length ? (
                                    <div className="flex items-center gap-2 py-2.5 pr-4 pl-3 text-xs text-ink-muted">
                                      <InfoIcon size={13} className="shrink-0 text-ink-faint" />
                                      <span>{t(repoState.error)}</span>
                                    </div>
                                  ) : visibleRepoPrs.length === 0 ? (
                                    <div className="flex items-center gap-2 py-2.5 pr-4 pl-3 text-xs text-ink-muted">
                                      <GitPullRequestIcon size={13} className="shrink-0 text-ink-faint" />
                                      <span>{t('조건에 맞는 열린 PR이 없어요.')}</span>
                                    </div>
                                  ) : (
                                    <ul
                                      className={cn(
                                        'm-0 flex list-none flex-col gap-0.5 p-0 transition-opacity duration-150',
                                        repoState?.loading && 'opacity-60',
                                      )}
                                    >
                                      {visibleRepoPrs.map((item) => (
                                        <li key={item.url ?? item.number}>
                                          <PrListRow
                                            item={item}
                                            compact
                                            onSelect={() => void handleOpenRepoPr(repo.cwd, item)}
                                          />
                                        </li>
                                      ))}
                                    </ul>
                                  )}
                                </div>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </>
            )}

            {isPrSection && (
              <div className="min-h-[260px] overflow-hidden rounded-lg border border-border bg-elevated">
                {showPrSkeleton ? (
                  <div
                    className="flex flex-col divide-y divide-border-subtle"
                    role="status"
                    aria-label={t('목록 불러오는 중...')}
                  >
                    {[68, 56, 74, 48].map((w, idx) => (
                      <div key={idx} className="flex items-start gap-3 px-4 py-3.5" aria-hidden="true">
                        <span className="mt-0.5 h-4 w-4 shrink-0 rounded-full bg-border-strong/40" />
                        <div className="flex min-w-0 flex-1 flex-col gap-2">
                          <span
                            className="h-3 rounded-full bg-border-strong/45"
                            style={{ width: `${w}%` }}
                          />
                          <div className="flex items-center justify-between gap-4">
                            <span
                              className="h-2.5 rounded-full bg-border-strong/30"
                              style={{ width: `${Math.max(28, w - 28)}%` }}
                            />
                            <span className="h-2.5 w-16 shrink-0 rounded-full bg-border-strong/30" />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : prError && prList.length === 0 ? (
                  <div className="flex min-h-[260px] items-center justify-center gap-2 bg-rail px-4 py-5 text-sm text-ink-muted">
                    <InfoIcon size={14} className="shrink-0 text-ink-faint" />
                    <span>{t(prError)}</span>
                  </div>
                ) : filteredPrs.length === 0 ? (
                  <div className="flex min-h-[260px] items-center justify-center gap-2 bg-rail px-4 py-5 text-sm text-ink-muted">
                    <GitPullRequestIcon size={14} className="shrink-0 text-ink-faint" />
                    <span>{t('조건에 맞는 열린 PR이 없어요.')}</span>
                  </div>
                ) : (
                  <ul
                    className={cn(
                      'm-0 flex list-none flex-col divide-y divide-border-subtle p-0 transition-opacity duration-150',
                      prLoading && 'opacity-60',
                    )}
                  >
                    {filteredPrs.map((item, idx) => {
                      const targetRef =
                        item.repoFullName && item.url ? item.url : String(item.number);
                      return (
                        <li key={item.url ?? `${item.repoFullName ?? ''}-${item.number}`}>
                          <PrListRow
                            item={item}
                            isHighlighted={idx === selectedIndex}
                            onMouseEnter={() => setSelectedIndex(idx)}
                            onSelect={() =>
                              void onApply({
                                source: 'pr',
                                prRef: targetRef,
                                headSha: item.cacheStatus === 'synced' ? item.headSha : undefined,
                              })
                            }
                          />
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

          </div>
        </div>
      </main>
    </div>
  );
}
