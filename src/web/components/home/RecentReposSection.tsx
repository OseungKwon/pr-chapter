import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRightIcon,
  FileDirectoryIcon,
  GitPullRequestIcon,
  InfoIcon,
  PlusIcon,
  RepoIcon,
  TrashIcon,
} from '@primer/octicons-react';
import type { EnvironmentInfo, PrListItem, RecentRepo } from '../../../shared/types';
import { useLanguage } from '../../lib/i18n';
import { PrStateIcon } from '../PrStateIcon';
import { PrRowMeta } from '../PrRowMeta';
import { Badge, Button, Callout, cn, ICON_SIZE, Input, Skeleton } from '../ui';

interface RecentReposSectionProps {
  envInfo: EnvironmentInfo | null;
  search: string;
  onChangeCwd: (cwd: string) => Promise<EnvironmentInfo>;
  onOpenPr: (prRef: string) => Promise<void>;
}

export function RecentReposSection({
  envInfo,
  search,
  onChangeCwd,
  onOpenPr,
}: RecentReposSectionProps) {
  const { t } = useLanguage();
  const newRepoInputRef = useRef<HTMLInputElement | null>(null);
  const [repos, setRepos] = useState<RecentRepo[]>([]);
  const [reposLoading, setReposLoading] = useState(false);
  const [newRepoPath, setNewRepoPath] = useState('');
  const [repoBusy, setRepoBusy] = useState(false);
  const [repoError, setRepoError] = useState<string | null>(null);
  const [expandedRepos, setExpandedRepos] = useState<Record<string, boolean>>({});
  const [repoPrs, setRepoPrs] = useState<
    Record<string, { loading: boolean; prs: PrListItem[]; error?: string }>
  >({});

  const loadRepos = useCallback(async () => {
    setReposLoading(true);
    try {
      const res = await fetch('/api/repos');
      if (!res.ok) return;
      const data = (await res.json()) as { repos?: RecentRepo[] };
      setRepos(data.repos ?? []);
    } catch {
      // ignore
    } finally {
      setReposLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRepos();
  }, [loadRepos, envInfo?.cwd]);

  const filteredRepos = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return repos;
    return repos.filter(
      (r) =>
        r.repoName.toLowerCase().includes(q) ||
        (r.repoFullName?.toLowerCase().includes(q) ?? false) ||
        r.cwd.toLowerCase().includes(q),
    );
  }, [repos, search]);

  const upsertAndReloadRepo = (updated: EnvironmentInfo) => {
    setNewRepoPath('');
    setRepos((prev) => [
      {
        cwd: updated.cwd,
        repoName: updated.repoName,
        repoFullName: updated.repoFullName,
        lastUsedAt: Date.now(),
      },
      ...prev.filter((r) => r.cwd !== updated.cwd),
    ]);
    void loadRepos();
  };

  const handleSelectRepo = async (cwd: string) => {
    setRepoBusy(true);
    setRepoError(null);
    try {
      const updated = await onChangeCwd(cwd);
      upsertAndReloadRepo(updated);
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
      const updated = await onChangeCwd(data.cwd);
      upsertAndReloadRepo(updated);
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

  const toggleRepoExpand = async (cwd: string) => {
    const willOpen = !expandedRepos[cwd];
    setExpandedRepos((prev) => ({ ...prev, [cwd]: willOpen }));
    if (!willOpen || repoPrs[cwd]?.loading) return;

    setRepoPrs((prev) => ({ ...prev, [cwd]: { loading: true, prs: prev[cwd]?.prs ?? [] } }));
    try {
      const params = new URLSearchParams({ filter: 'all', cwd });
      const res = await fetch(`/api/prs?${params}`);
      const contentType = res.headers.get('content-type') ?? '';
      if (!contentType.includes('application/json')) {
        throw new Error('로컬 서버가 이전 버전이에요. pr-chapter를 다시 시작해 주세요.');
      }
      const data = (await res.json()) as { prs?: PrListItem[]; error?: string };
      if (!res.ok) throw new Error(data.error ?? 'PR 목록을 불러오지 못했어요.');
      setRepoPrs((prev) => ({ ...prev, [cwd]: { loading: false, prs: data.prs ?? [] } }));
    } catch (err) {
      setRepoPrs((prev) => ({
        ...prev,
        [cwd]: {
          loading: false,
          prs: [],
          error: err instanceof Error ? err.message : 'PR 목록을 불러오지 못했어요.',
        },
      }));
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
    void onOpenPr(item.url ?? String(item.number));
  };

  const handleRemoveRepo = async (cwd: string) => {
    try {
      const res = await fetch('/api/repos', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cwd }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { repos?: RecentRepo[] };
      if (data.repos) setRepos(data.repos);
    } catch {
      // ignore
    }
  };

  return (
    <>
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
        <Input
          ref={newRepoInputRef}
          value={newRepoPath}
          onChange={(e) => {
            setNewRepoPath(e.target.value);
            setRepoError(null);
          }}
          placeholder={t('/path/to/local/repo')}
          aria-label={t('기준 저장소 경로')}
          className="min-w-0 flex-1 bg-elevated font-mono text-xs placeholder:text-ink-muted"
        />
        <Button
          type="button"
          variant="secondary"
          disabled={repoBusy}
          onClick={() => void handlePickRepoFolder()}
          className="h-9"
        >
          <FileDirectoryIcon size={ICON_SIZE.xs} />
          <span>{t('폴더 선택')}</span>
        </Button>
        <Button type="submit" variant="primary" disabled={repoBusy} className="h-9">
          <PlusIcon size={ICON_SIZE.xs} />
          <span>{t('저장소 추가')}</span>
        </Button>
      </form>

      {repoError && (
        <Callout variant="danger" size="sm">
          {t(repoError)}
        </Callout>
      )}

      <div className="overflow-hidden rounded-lg border border-border bg-elevated">
        {reposLoading && repos.length === 0 ? (
          <div
            className="flex flex-col divide-y divide-border-subtle"
            role="status"
            aria-label={t('목록 불러오는 중...')}
          >
            {[52, 42, 60].map((w, idx) => (
              <div key={idx} className="flex items-center gap-3 px-4 py-3.5" aria-hidden="true">
                <Skeleton className="h-4 w-4 shrink-0 rounded" />
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <Skeleton className="h-3 bg-border-strong/45" style={{ width: `${w}%` }} />
                  <Skeleton
                    className="h-2.5 bg-border-strong/30"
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
              const expanded = Boolean(expandedRepos[repo.cwd]);
              const repoState = repoPrs[repo.cwd];
              return (
                <li key={repo.cwd} className="flex flex-col">
                  <div className="flex items-center gap-2 pr-2 transition-colors hover:bg-rail">
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => void toggleRepoExpand(repo.cwd)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 border-0 bg-transparent px-4 py-3 text-left focus-visible:outline-2 focus-visible:outline-accent-border focus-visible:outline-offset-[-2px]"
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
                            <Badge
                              variant="accent"
                              className="shrink-0 px-2 text-[10.5px] font-semibold text-ink-primary"
                            >
                              {t('현재')}
                            </Badge>
                          )}
                        </span>
                        <span className="truncate font-mono text-xs text-ink-muted">
                          {repo.cwd}
                        </span>
                      </span>
                    </button>
                    {!isActive && (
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

                  {expanded && (
                    <div className="border-t border-border-subtle bg-canvas/60">
                      {repoState?.loading ? (
                        <div
                          className="flex flex-col divide-y divide-border-subtle"
                          role="status"
                          aria-label={t('목록 불러오는 중...')}
                        >
                          {[62, 48].map((w, idx) => (
                            <div
                              key={idx}
                              className="flex items-center gap-3 px-10 py-3"
                              aria-hidden="true"
                            >
                              <Skeleton className="h-3.5 w-3.5 shrink-0" />
                              <Skeleton
                                className="h-2.5 bg-border-strong/45"
                                style={{ width: `${w}%` }}
                              />
                            </div>
                          ))}
                        </div>
                      ) : repoState?.error ? (
                        <div className="flex items-center gap-2 px-10 py-3 text-xs text-ink-muted">
                          <InfoIcon size={13} className="shrink-0 text-ink-faint" />
                          <span>{t(repoState.error)}</span>
                        </div>
                      ) : !repoState?.prs.length ? (
                        <div className="flex items-center gap-2 px-10 py-3 text-xs text-ink-muted">
                          <GitPullRequestIcon size={13} className="shrink-0 text-ink-faint" />
                          <span>{t('조건에 맞는 열린 PR이 없어요.')}</span>
                        </div>
                      ) : (
                        <ul className="m-0 flex list-none flex-col divide-y divide-border-subtle p-0">
                          {repoState.prs.map((item) => (
                            <li key={item.url ?? item.number}>
                              <button
                                type="button"
                                onClick={() => void handleOpenRepoPr(repo.cwd, item)}
                                className="flex w-full cursor-pointer items-center gap-2.5 border-0 bg-transparent py-2.5 pr-4 pl-10 text-left transition-colors hover:bg-rail focus-visible:outline-2 focus-visible:outline-accent-border focus-visible:outline-offset-[-2px]"
                              >
                                <PrStateIcon item={item} size={15} />
                                <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink-primary">
                                  #{item.number} {item.title}
                                </span>
                                <PrRowMeta item={item} peopleIconSize={11} />
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
