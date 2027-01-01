import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  EnvironmentInfo,
  PrListFilter,
  PrListItem,
  PrListResponse,
  PrListState,
  RecentRepo,
} from '../../../shared/types';
import { buildPrStackMap } from '../../../shared/prStack';
import { readLocalCache, writeLocalCache } from '../../lib/localCache';
import { useDelayedLoading } from '../../lib/useDelayedLoading';
import {
  HOME_PR_LIST_CACHE_KEY,
  HOME_REPOS_CACHE_KEY,
  HOME_REPO_PRS_CACHE_KEY,
  isGithubPrUrl,
  matchesPrQuery,
  repoPrKey,
  serializeCachedPrs,
  type HomeApplyPayload,
  type HomeSection,
  type PrListCacheEntry,
  type RepoPrEntry,
} from './homeUtils';

interface UseHomeWorkspaceOptions {
  envInfo: EnvironmentInfo | null;
  onChangeCwd: (cwd: string) => Promise<EnvironmentInfo>;
  onApply: (payload: HomeApplyPayload) => Promise<void>;
}

export function useHomeWorkspace({ envInfo, onChangeCwd, onApply }: UseHomeWorkspaceOptions) {
  const [section, setSection] = useState<HomeSection>('repos');
  const [search, setSearch] = useState('');
  const [prState, setPrState] = useState<PrListState>('open');
  const [hideDrafts, setHideDrafts] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);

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
  const prefetchedRepoKeysRef = useRef<Set<string>>(new Set());
  const [repoPrs, setRepoPrs] = useState<Record<string, RepoPrEntry>>(() => {
    const saved = readLocalCache<Record<string, PrListItem[]>>(HOME_REPO_PRS_CACHE_KEY, {});
    const hydrated: Record<string, RepoPrEntry> = {};
    for (const [k, prs] of Object.entries(saved)) {
      hydrated[k] = { loading: false, prs, cached: true };
    }
    return hydrated;
  });

  const [prCache, setPrCache] = useState<Record<string, PrListCacheEntry>>(() => {
    const saved = readLocalCache<Record<string, PrListItem[]>>(HOME_PR_LIST_CACHE_KEY, {});
    const hydrated: Record<string, PrListCacheEntry> = {};
    for (const [k, prs] of Object.entries(saved)) {
      hydrated[k] = { loading: false, prs, error: null, cached: true };
    }
    return hydrated;
  });
  const [refreshTick, setRefreshTick] = useState(0);
  const [manualRefreshing, setManualRefreshing] = useState(false);

  const isPrSection = section !== 'repos';
  const activePrKey = isPrSection
    ? `${section === 'all' ? (envInfo?.cwd ?? '') : ''}|${section}|${prState}`
    : '';
  const activePrEntry = activePrKey ? prCache[activePrKey] : undefined;
  const prList = activePrEntry?.prs ?? [];
  const prLoading = activePrEntry?.loading ?? false;
  const prError = activePrEntry?.error ?? null;
  const showReposSkeleton = useDelayedLoading(reposLoading && !hasReposCache, 150);
  const showPrSkeleton = useDelayedLoading(
    Boolean(activePrEntry?.loading && !activePrEntry.cached),
    150,
  );
  const pastedUrl = isGithubPrUrl(search) ? search.trim() : null;
  const query = search.trim().toLowerCase();

  const fetchRepoPrs = useCallback(
    async (cwd: string, state: PrListState = prState, forceRefresh = false) => {
      const key = repoPrKey(cwd, state);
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
        const prs = data.prs ?? [];
        setRepoPrs((prev) => {
          const bridgePrs =
            state === 'open' ? (prev[repoPrKey(cwd, 'merged')]?.prs ?? []) : [];
          const stackMap = buildPrStackMap(prs, bridgePrs);
          const prevOverlaps = new Map(
            (prev[key]?.prs ?? []).map((p) => [p.number, p.overlaps]),
          );
          const mergedPrs = prs.map((p) => {
            const cachedOverlaps = prevOverlaps.get(p.number);
            const stack = stackMap.get(p.number);
            return {
              ...p,
              ...(cachedOverlaps && cachedOverlaps.length > 0 ? { overlaps: cachedOverlaps } : {}),
              ...(stack ? { stack } : {}),
            };
          });
          return { ...prev, [key]: { loading: false, prs: mergedPrs, cached: true } };
        });
        setExpandedRepos((prev) => {
          if (prev[cwd] !== undefined) return prev;
          return { ...prev, [cwd]: prs.length > 0 };
        });
        if (state === 'open' && prs.length >= 2) {
          const mergedKey = repoPrKey(cwd, 'merged');
          void fetch(`/api/prs?${new URLSearchParams({ filter: 'all', state: 'merged', cwd })}`)
            .then(async (r) =>
              r.ok ? (((await r.json()) as { prs?: PrListItem[] }).prs ?? []) : [],
            )
            .catch(() => [] as PrListItem[])
            .then((mergedList) => {
              if (mergedList.length === 0) return;
              setRepoPrs((prev) => {
                const entry = prev[key];
                if (!entry) return prev;
                const stackMap = buildPrStackMap(entry.prs, mergedList);
                const updatedOpen = entry.prs.map((p) => {
                  const stack = stackMap.get(p.number);
                  return stack ? { ...p, stack } : { ...p, stack: undefined };
                });
                return {
                  ...prev,
                  [mergedKey]: prev[mergedKey] ?? { loading: false, prs: mergedList, cached: true },
                  [key]: { ...entry, prs: updatedOpen },
                };
              });
            });

          void fetch(
            `/api/prs/overlaps?${new URLSearchParams(forceRefresh ? { cwd, refresh: '1' } : { cwd })}`,
          )
            .then(async (r) =>
              r.ok
                ? ((await r.json()) as { overlaps?: Record<string, PrListItem['overlaps']> }).overlaps
                : undefined,
            )
            .catch(() => undefined)
            .then((map) => {
              if (!map) return;
              setRepoPrs((prev) => {
                const entry = prev[key];
                if (!entry) return prev;
                const merged = entry.prs.map((p) => {
                  const list = map[String(p.number)];
                  return list && list.length > 0 ? { ...p, overlaps: list } : { ...p, overlaps: undefined };
                });
                return { ...prev, [key]: { ...entry, prs: merged } };
              });
            });
        }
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
    },
    [prState],
  );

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

  const repoPrsHydratedRef = useRef(false);
  useEffect(() => {
    if (!repoPrsHydratedRef.current) {
      repoPrsHydratedRef.current = true;
      return;
    }
    const timer = window.setTimeout(() => {
      writeLocalCache(HOME_REPO_PRS_CACHE_KEY, serializeCachedPrs(repoPrs));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [repoPrs]);

  useEffect(() => {
    if (section !== 'repos' || repos.length === 0) return;
    const queue = repos.filter((repo) => {
      if (!repo.repoFullName) return false;
      const key = repoPrKey(repo.cwd, prState);
      if (prefetchedRepoKeysRef.current.has(key)) return false;
      prefetchedRepoKeysRef.current.add(key);
      return true;
    });
    if (queue.length === 0) return;

    let cancelled = false;
    let cursor = 0;
    const concurrency = Math.min(3, queue.length);
    const worker = async () => {
      while (!cancelled && cursor < queue.length) {
        const repo = queue[cursor++];
        if (!repo) break;
        await fetchRepoPrs(repo.cwd, prState);
      }
    };
    for (let i = 0; i < concurrency; i++) {
      void worker();
    }
    return () => {
      cancelled = true;
    };
  }, [section, repos, prState, fetchRepoPrs]);

  useEffect(() => {
    if (!isPrSection) return;
    let active = true;
    const key = `${section === 'all' ? (envInfo?.cwd ?? '') : ''}|${section}|${prState}`;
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
        const data = (await res.json()) as PrListResponse;
        if (!res.ok) throw new Error(data.error ?? 'PR 목록을 불러오지 못했어요.');
        return data;
      })
      .then(({ prs = [], failedRepos }) => {
        if (!active) return;
        setPrCache((prev) => {
          const next = {
            ...prev,
            [key]: { loading: false, prs, error: null, failedRepos, cached: !failedRepos?.length },
          };
          writeLocalCache(HOME_PR_LIST_CACHE_KEY, serializeCachedPrs(next));
          return next;
        });
      })
      .catch((err) => {
        if (!active) return;
        setPrCache((prev) => ({
          ...prev,
          [key]: {
            loading: false,
            prs: prev[key]?.prs ?? [],
            cached: prev[key]?.cached ?? false,
            error: err instanceof Error ? err.message : 'PR 목록을 불러오지 못했어요.',
          },
        }));
      })
      .finally(() => {
        if (active) setManualRefreshing(false);
      });
    return () => {
      active = false;
    };
  }, [isPrSection, section, prState, envInfo?.cwd, refreshTick]);

  const filteredRepos = useMemo(() => {
    if (!query || pastedUrl) return repos;
    return repos.filter((r) => {
      const repoMatch =
        r.repoName.toLowerCase().includes(query) ||
        (r.repoFullName?.toLowerCase().includes(query) ?? false) ||
        r.cwd.toLowerCase().includes(query);
      const prMatch = (repoPrs[repoPrKey(r.cwd, prState)]?.prs ?? []).some((p) =>
        matchesPrQuery(p, query),
      );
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
      if (!res.ok) {
        throw new Error(data.error ?? '폴더 선택 창을 열지 못했어요. 경로를 직접 입력해 주세요.');
      }
      if (data.cancelled || !data.cwd) return;
      await handleSelectRepo(data.cwd);
    } catch (err) {
      setRepoError(
        err instanceof Error
          ? err.message
          : '폴더 선택 창을 열지 못했어요. 경로를 직접 입력해 주세요.',
      );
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

  const handleOpenLocalGit = async (cwd: string) => {
    if (envInfo?.cwd !== cwd) {
      try {
        await onChangeCwd(cwd);
      } catch (err) {
        setRepoError(err instanceof Error ? err.message : '저장소 경로를 변경하지 못했어요.');
        return;
      }
    }
    void onApply({ source: 'git', base: '' });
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
  };

  const anyRepoLoading = reposLoading || Object.values(repoPrs).some((state) => state.loading);
  const isManualSpinning = manualRefreshing && (section === 'repos' ? anyRepoLoading : prLoading);

  return {
    section,
    setSection: (next: HomeSection) => {
      setSection(next);
      setSearch('');
    },
    isPrSection,
    search,
    setSearch,
    query,
    pastedUrl,
    prState,
    handleChangePrState,
    hideDrafts,
    toggleHideDrafts: () => setHideDrafts((v) => !v),
    selectedIndex,
    setSelectedIndex,
    isManualSpinning,
    handleRefreshVisible,
    handleSearchKeyDown,
    repos: {
      totalCount: repos.length,
      items: filteredRepos,
      showSkeleton: showReposSkeleton,
      showPathForm,
      togglePathForm: () => {
        setShowPathForm((v) => !v);
        setRepoError(null);
        requestAnimationFrame(() => newRepoInputRef.current?.focus());
      },
      newRepoInputRef,
      newRepoPath,
      setNewRepoPath: (value: string) => {
        setNewRepoPath(value);
        setRepoError(null);
      },
      busy: repoBusy,
      error: repoError,
      setError: setRepoError,
      expandedRepos,
      repoPrs,
      selectRepo: handleSelectRepo,
      pickFolder: handlePickRepoFolder,
      toggleExpand: toggleRepoExpand,
      openPr: handleOpenRepoPr,
      openLocalGit: handleOpenLocalGit,
      removeRepo: handleRemoveRepo,
    },
    prs: {
      list: prList,
      filtered: filteredPrs,
      loading: prLoading,
      error: prError,
      failedRepos: activePrEntry?.failedRepos,
      showSkeleton: showPrSkeleton,
    },
  };
}

export type HomeReposModel = ReturnType<typeof useHomeWorkspace>['repos'];
