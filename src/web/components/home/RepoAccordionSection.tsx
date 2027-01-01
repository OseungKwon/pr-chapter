import {
  ChevronRightIcon,
  FileDirectoryIcon,
  GitBranchIcon,
  GitPullRequestIcon,
  InfoIcon,
  LinkIcon,
  PlusIcon,
  RepoIcon,
  TrashIcon,
} from '@primer/octicons-react';
import type { PrListState } from '../../../shared/types';
import { cn } from '../../lib/cn';
import { useLanguage } from '../../lib/i18n';
import { PrListRow } from '../PrListRow';
import { Button, ICON_SIZE } from '../ui';
import { matchesPrQuery, repoPrKey } from './homeUtils';
import type { HomeReposModel } from './useHomeWorkspace';

interface RepoAccordionSectionProps {
  activeCwd?: string;
  model: HomeReposModel;
  prState: PrListState;
  hideDrafts: boolean;
  query: string;
  pastedUrl: string | null;
}

export function RepoAccordionSection({
  activeCwd,
  model,
  prState,
  hideDrafts,
  query,
  pastedUrl,
}: RepoAccordionSectionProps) {
  const { t } = useLanguage();
  const {
    totalCount: totalRepoCount,
    items: repos,
    showSkeleton,
    showPathForm,
    togglePathForm: onTogglePathForm,
    newRepoInputRef,
    newRepoPath,
    setNewRepoPath: onChangeNewRepoPath,
    busy,
    error,
    setError: onSetError,
    selectRepo: onSelectRepo,
    pickFolder: onPickFolder,
    removeRepo: onRemoveRepo,
    expandedRepos,
    toggleExpand: onToggleExpand,
    repoPrs,
    openPr: onOpenRepoPr,
    openLocalGit: onOpenLocalGit,
  } = model;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-ink-muted tabular-nums">
          {t('저장소')} {repos.length}
        </span>
        <div className="flex items-center gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => void onPickFolder()}
          >
            <FileDirectoryIcon size={ICON_SIZE.xs} />
            <span>{t('폴더 선택')}</span>
          </Button>
          <Button variant="ghost" size="sm" onClick={onTogglePathForm}>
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
              onSetError('저장소 경로를 입력해 주세요.');
              newRepoInputRef.current?.focus();
              return;
            }
            void onSelectRepo(trimmed);
          }}
        >
          <input
            ref={newRepoInputRef}
            type="text"
            value={newRepoPath}
            onChange={(e) => onChangeNewRepoPath(e.target.value)}
            placeholder={t('/path/to/local/repo')}
            aria-label={t('기준 저장소 경로')}
            className="h-9 min-w-0 flex-1 rounded-md border border-border bg-elevated px-3 font-mono text-xs text-ink-primary outline-none transition-colors placeholder:text-ink-muted focus:border-border-strong focus:shadow-[0_0_0_3px_var(--accent-soft)]"
          />
          <Button type="submit" variant="primary" disabled={busy} className="h-9">
            {t('저장소 연결')}
          </Button>
        </form>
      )}

      {error && (
        <div className="rounded-md bg-danger-soft px-3 py-2.5 text-xs text-danger">{t(error)}</div>
      )}

      <div className="overflow-hidden rounded-lg border border-border bg-elevated">
        {showSkeleton ? (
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
        ) : repos.length === 0 ? (
          <div className="flex items-center gap-2 bg-rail px-4 py-5 text-sm text-ink-muted">
            <RepoIcon size={14} className="shrink-0 text-ink-faint" />
            <span>{t('등록된 저장소가 없어요.')}</span>
          </div>
        ) : (
          <ul className="m-0 flex list-none flex-col divide-y divide-border-subtle p-0">
            {repos.map((repo) => {
              const isActive = activeCwd === repo.cwd;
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
                      onClick={() => onToggleExpand(repo)}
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
                            <span
                              title={t('CLI가 실행 중인 기준 저장소')}
                              className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[10.5px] font-semibold text-ink-primary"
                            >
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
                        <span
                          title={repo.cwd}
                          className="truncate font-mono text-xs text-ink-muted"
                        >
                          {repo.cwd.replace(/^\/Users\/[^/]+/, '~')}
                        </span>
                      </span>
                      <span className="flex w-7 shrink-0 justify-end">
                        {repo.repoFullName && repoState && (repoState.cached || !repoState.loading) && (
                          <span
                            className={cn(
                              'rounded-full bg-surface px-2 py-0.5 font-mono text-[11px] font-medium text-ink-body tabular-nums transition-opacity duration-150',
                              repoState.loading && 'opacity-50',
                            )}
                          >
                            {visibleRepoPrs.length}
                          </span>
                        )}
                      </span>
                    </button>
                    <div className="flex h-[26px] w-[26px] shrink-0 items-center justify-center">
                      {totalRepoCount > 1 && (
                        <Button
                          variant="ghost"
                          size="sm"
                          iconOnly
                          aria-label={t('저장소 제거')}
                          title={t('저장소 제거')}
                          onClick={() => {
                            const label = repo.repoFullName ?? repo.repoName;
                            if (window.confirm(t("'{0}' 저장소를 목록에서 제거할까요?", label))) {
                              void onRemoveRepo(repo.cwd);
                            }
                          }}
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
                              onClick={() => void onOpenLocalGit(repo.cwd)}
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
                              <div
                                key={idx}
                                className="flex items-start gap-2.5 py-2.5 pr-4 pl-3"
                                aria-hidden="true"
                              >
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
                            <span>
                              {prState === 'merged'
                                ? t('조건에 맞는 머지된 PR이 없어요.')
                                : prState === 'closed'
                                  ? t('조건에 맞는 닫힌 PR이 없어요.')
                                  : t('조건에 맞는 열린 PR이 없어요.')}
                            </span>
                          </div>
                        ) : (
                          <div
                            className={cn(
                              'flex flex-col gap-1.5 transition-opacity duration-150',
                              repoState?.loading && 'opacity-60',
                            )}
                          >
                            {(() => {
                              const prByNum = new Map(visibleRepoPrs.map((p) => [p.number, p]));
                              const findRoot = (num: number): number => {
                                const seen = new Set<number>();
                                let cur = num;
                                while (!seen.has(cur)) {
                                  seen.add(cur);
                                  const parent = prByNum.get(cur)?.stack?.parentPrNumber;
                                  if (parent === undefined || !prByNum.has(parent)) break;
                                  cur = parent;
                                }
                                return cur;
                              };
                              const stacks = new Map<number, typeof visibleRepoPrs>();
                              const standalone: typeof visibleRepoPrs = [];
                              for (const item of visibleRepoPrs) {
                                if (!item.stack) {
                                  standalone.push(item);
                                  continue;
                                }
                                const root = findRoot(item.number);
                                const arr = stacks.get(root) ?? [];
                                arr.push(item);
                                stacks.set(root, arr);
                              }
                              const stackGroups = Array.from(stacks.values()).map((group) =>
                                [...group].sort(
                                  (a, b) => (a.stack?.depth ?? 0) - (b.stack?.depth ?? 0),
                                ),
                              );
                              return (
                                <>
                                  {stackGroups.map((group) => (
                                    <ul
                                      key={group[0].number}
                                      className="m-0 flex list-none flex-col p-0"
                                      aria-label={`Stack ${group.length}`}
                                    >
                                      {group.map((item, idx) => {
                                        const depth = item.stack?.depth ?? 0;
                                        return (
                                          <li
                                            key={item.url ?? item.number}
                                            className={cn(
                                              'relative',
                                              depth > 0 && 'pl-5',
                                            )}
                                          >
                                            {idx > 0 && (
                                              <span
                                                aria-hidden="true"
                                                className="pointer-events-none absolute top-0 left-2.5 h-1/2 w-2.5 rounded-bl-sm border-b border-l border-border-strong/70"
                                              />
                                            )}
                                            {idx < group.length - 1 && (
                                              <span
                                                aria-hidden="true"
                                                className="pointer-events-none absolute top-1/2 bottom-0 left-2.5 w-px bg-border-strong/70"
                                              />
                                            )}
                                            <PrListRow
                                              item={item}
                                              compact
                                              onSelect={() => void onOpenRepoPr(repo.cwd, item)}
                                            />
                                          </li>
                                        );
                                      })}
                                    </ul>
                                  ))}
                                  {standalone.length > 0 && (
                                    <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                                      {standalone.map((item) => (
                                        <li key={item.url ?? item.number}>
                                          <PrListRow
                                            item={item}
                                            compact
                                            onSelect={() => void onOpenRepoPr(repo.cwd, item)}
                                          />
                                        </li>
                                      ))}
                                    </ul>
                                  )}
                                </>
                              );
                            })()}
                          </div>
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
  );
}
