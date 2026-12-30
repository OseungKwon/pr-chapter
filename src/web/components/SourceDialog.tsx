import { useLanguage } from '../lib/i18n';
import { readLocalCache, writeLocalCache } from '../lib/localCache';
import { useDelayedLoading } from '../lib/useDelayedLoading';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  GearIcon,
  GitPullRequestIcon,
  HomeIcon,
  InboxIcon,
  InfoIcon,
  SearchIcon,
  SyncIcon,
  XIcon,
} from '@primer/octicons-react';
import type {
  EnvironmentInfo,
  PrListFilter,
  PrListItem,
  PrListState,
  ReviewSession,
} from '../../shared/types';
import { PrListRow } from './PrListRow';
import { Button, cn, DialogFooter, DialogHeader, DialogShell, DialogTitle, ICON_SIZE } from './ui';

interface SourceDialogProps {
  open: boolean;
  session: ReviewSession;
  envInfo: EnvironmentInfo | null;
  variant?: 'modal' | 'home';
  onClose: () => void;
  onGoHome?: () => void;
  onOpenSettings: () => void;
  onApply: (payload: {
    source: 'pr' | 'git';
    prRef?: string;
    headSha?: string;
    base?: string;
  }) => Promise<void>;
}

type ModalNavId = 'global-review-requested' | 'authored' | 'all';

const NAV_ITEMS: Array<{
  id: ModalNavId;
  label: string;
  Icon: typeof GitPullRequestIcon;
}> = [
  { id: 'global-review-requested', label: '내 리뷰 요청', Icon: InboxIcon },
  { id: 'authored', label: '내가 올린 PR', Icon: GitPullRequestIcon },
  { id: 'all', label: '전체 열린 PR', Icon: GitPullRequestIcon },
];

const PR_STATE_OPTIONS: Array<{ value: PrListState; label: string }> = [
  { value: 'open', label: '열림' },
  { value: 'merged', label: '머지됨' },
  { value: 'closed', label: '닫힘' },
];

const SOURCE_PR_CACHE_KEY = 'pr-chapter:source-pr-cache';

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

export function SourceDialog({
  open,
  session,
  envInfo,
  variant = 'modal',
  onClose,
  onGoHome,
  onOpenSettings,
  onApply,
}: SourceDialogProps) {
  const { t } = useLanguage();
  const isHome = variant === 'home';
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isHome) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, isHome]);
  const [nav, setNav] = useState<ModalNavId>('all');
  const [search, setSearch] = useState('');
  const [prState, setPrState] = useState<PrListState>('open');
  const [hideDrafts, setHideDrafts] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [prCache, setPrCache] = useState<
    Record<string, { loading: boolean; prs: PrListItem[]; error: string | null; cached?: boolean }>
  >(() => {
    const saved = readLocalCache<Record<string, PrListItem[]>>(SOURCE_PR_CACHE_KEY, {});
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

  const activeCacheKey = `${envInfo?.cwd ?? ''}|${nav}|${prState}`;
  const activeEntry = prCache[activeCacheKey];
  const prList = activeEntry?.prs ?? [];
  const prListLoading = activeEntry?.loading ?? false;
  const prListError = activeEntry?.error ?? null;
  const showPrSkeleton = useDelayedLoading(
    Boolean(activeEntry?.loading && !activeEntry.cached),
    150,
  );

  const pastedUrl = isGithubPrUrl(search) ? search.trim() : null;

  useEffect(() => {
    if (!isHome && !open) return;
    let active = true;
    const cacheKey = `${envInfo?.cwd ?? ''}|${nav}|${prState}`;
    setPrCache((prev) => ({
      ...prev,
      [cacheKey]: {
        loading: true,
        prs: prev[cacheKey]?.prs ?? [],
        error: null,
        cached: prev[cacheKey]?.cached ?? false,
      },
    }));
    const filter = nav as PrListFilter;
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
            const next = {
              ...prev,
              [cacheKey]: { loading: false, prs: list, error: null, cached: true },
            };
            const serialized: Record<string, PrListItem[]> = {};
            for (const [k, v] of Object.entries(next)) {
              if (v.cached) serialized[k] = v.prs;
            }
            writeLocalCache(SOURCE_PR_CACHE_KEY, serialized);
            return next;
          });
        }
      })
      .catch((err) => {
        if (active) {
          setPrCache((prev) => ({
            ...prev,
            [cacheKey]: {
              loading: false,
              prs: prev[cacheKey]?.prs ?? [],
              cached: prev[cacheKey]?.cached ?? false,
              error: err instanceof Error ? err.message : 'PR 목록을 불러오지 못했어요.',
            },
          }));
        }
      });
    return () => {
      active = false;
    };
  }, [isHome, open, nav, prState, envInfo?.cwd, refreshTick]);

  useEffect(() => {
    if (isHome) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
      return;
    }
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) {
      setSearch('');
      setSelectedIndex(0);
      el.showModal();
      requestAnimationFrame(() => searchInputRef.current?.focus());
    } else if (!open && el.open) {
      el.close();
    }
  }, [isHome, open]);

  const query = search.trim().toLowerCase();

  const filteredPrList = useMemo(() => {
    return prList.filter((item) => {
      if (prState === 'open' && hideDrafts && item.isDraft) return false;
      if (pastedUrl) return true;
      return matchesPrQuery(item, query);
    });
  }, [prList, query, prState, hideDrafts, pastedUrl]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [search, nav, hideDrafts]);

  const openPr = (prRef: string, headSha?: string) => {
    if (!isHome) onClose();
    void onApply({ source: 'pr', prRef, headSha });
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => Math.min(prev + 1, Math.max(0, filteredPrList.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter') {
      if (pastedUrl) {
        e.preventDefault();
        openPr(pastedUrl);
        return;
      }
      const target = filteredPrList[selectedIndex];
      if (target) {
        e.preventDefault();
        const ref = target.repoFullName && target.url ? target.url : String(target.number);
        openPr(ref);
      }
    }
  };

  const content = (
    <div className="flex flex-col">
      <DialogHeader>
        <DialogTitle>{isHome ? 'pr-chapter' : t('PR 전환')}</DialogTitle>
        {isHome ? (
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            aria-label={t('설정')}
            title={t('설정')}
            onClick={onOpenSettings}
          >
            <GearIcon size={ICON_SIZE.md} />
          </Button>
        ) : (
          <Button variant="ghost" size="sm" iconOnly aria-label={t('닫기')} onClick={onClose}>
            <XIcon size={ICON_SIZE.md} />
          </Button>
        )}
      </DialogHeader>

      <div
        className={cn(
          'grid grid-cols-[204px_minmax(0,1fr)] max-[680px]:min-h-0 max-[680px]:grid-cols-1',
          isHome ? 'min-h-[460px] grid-cols-[240px_minmax(0,1fr)]' : 'min-h-[360px]',
        )}
      >
        <aside
          className="flex flex-col gap-3 border-r border-border-subtle bg-rail px-3 py-3 max-[680px]:border-r-0 max-[680px]:border-b"
          aria-label={t('소스')}
        >
          <div className="flex flex-col gap-0.5 max-[680px]:flex-row max-[680px]:flex-wrap" role="tablist">
            {NAV_ITEMS.map(({ id, label, Icon }) => {
              const active = nav === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setNav(id);
                    setSearch('');
                  }}
                  className={cn(
                    'flex h-[32px] w-full cursor-pointer items-center gap-2 rounded-sm border border-transparent px-2.5 text-left text-xs font-medium transition-colors duration-120 focus-visible:outline-2 focus-visible:outline-accent-border max-[680px]:w-auto',
                    active
                      ? 'border-border-subtle bg-surface font-semibold text-ink-primary'
                      : 'bg-transparent text-ink-muted hover:bg-hover hover:text-ink-primary',
                  )}
                >
                  <Icon size={13} className="shrink-0" />
                  <span className="truncate">{t(label)}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-2.5 px-1">
              <div
                className="grid grid-cols-3 gap-0.5 rounded-sm border border-border bg-canvas p-0.5"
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
                      onClick={() => setPrState(opt.value)}
                      className={cn(
                        'h-6 cursor-pointer rounded-[3px] border-0 text-[11px] font-medium transition-colors',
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
              <label
                className={cn(
                  'inline-flex items-center gap-2 px-1 text-xs select-none',
                  prState !== 'open'
                    ? 'cursor-not-allowed text-ink-faint opacity-45'
                    : 'cursor-pointer text-ink-muted',
                )}
              >
                <input
                  type="checkbox"
                  disabled={prState !== 'open'}
                  checked={prState === 'open' && hideDrafts}
                  onChange={(e) => setHideDrafts(e.target.checked)}
                  className="m-0 h-3.5 w-3.5 accent-accent"
                />
                <span>{t('Draft 제외')}</span>
              </label>
            </div>

          {onGoHome && !isHome && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onGoHome();
              }}
              className="mt-auto flex h-[30px] w-full cursor-pointer items-center gap-2 rounded-sm border-t border-border-subtle bg-transparent px-2.5 pt-2 text-left text-xs font-medium text-ink-muted transition-colors hover:text-ink-primary"
            >
              <HomeIcon size={13} className="shrink-0" />
              <span>{t('홈에서 저장소 관리')}</span>
            </button>
          )}
        </aside>

        <div className="flex min-w-0 flex-col bg-elevated">
          <div className="flex items-center gap-2 border-b border-border-subtle py-2.5 pr-3 pl-3.5">
                <SearchIcon size={14} className="shrink-0 text-ink-muted" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder={t('제목·번호·작성자·레포 검색 또는 URL 붙여넣기...')}
                  aria-label={t('PR 번호 · URL 또는 검색')}
                  className="min-w-0 flex-1 border-0 bg-transparent text-[13px] text-ink-primary outline-none placeholder:text-ink-muted"
                />
                {pastedUrl && (
                  <Button variant="primary" size="sm" onClick={() => openPr(pastedUrl)}>
                    {t('URL로 열기')}
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  iconOnly
                  aria-label={t('목록 새로고침')}
                  title={t('새로고침')}
                  disabled={prListLoading}
                  onClick={() => setRefreshTick((v) => v + 1)}
                >
                  <SyncIcon size={ICON_SIZE.xs} className={cn(prListLoading && 'spin')} />
                </Button>
              </div>

              {showPrSkeleton ? (
                <ul
                  className={cn(
                    'm-0 flex flex-1 list-none flex-col divide-y divide-border-subtle overflow-y-auto p-0',
                    isHome ? 'min-h-[420px] max-h-[540px]' : 'min-h-[296px] max-h-[360px]',
                  )}
                  role="status"
                  aria-label={t('목록 불러오는 중...')}
                >
                  {[72, 58, 66, 52].map((w, idx) => (
                    <li key={idx} className="flex items-start gap-3 px-4 py-3.5" aria-hidden="true">
                      <span className="mt-0.5 h-4 w-4 shrink-0 rounded-full bg-border-strong/40" />
                      <div className="flex min-w-0 flex-1 flex-col gap-2">
                        <span
                          className="h-3 rounded-full bg-border-strong/45"
                          style={{ width: `${w}%` }}
                        />
                        <span
                          className="h-2.5 rounded-full bg-border-strong/30"
                          style={{ width: `${Math.max(28, w - 26)}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              ) : prListError ? (
                <div className="flex min-h-[296px] flex-1 items-center justify-center gap-2 px-4 text-xs text-ink-muted">
                  <InfoIcon size={14} className="shrink-0 text-ink-faint" />
                  <span>{t(prListError)}</span>
                </div>
              ) : filteredPrList.length === 0 ? (
                <div className="flex min-h-[296px] flex-1 items-center justify-center gap-2 px-4 text-xs text-ink-muted">
                  <GitPullRequestIcon size={14} className="shrink-0 text-ink-faint" />
                  <span>{t('조건에 맞는 열린 PR이 없어요.')}</span>
                </div>
              ) : (
                <ul
                  className={cn(
                    'm-0 flex flex-1 list-none flex-col divide-y divide-border-subtle overflow-y-auto p-0',
                    isHome ? 'min-h-[420px] max-h-[540px]' : 'min-h-[296px] max-h-[360px]',
                  )}
                >
                  {filteredPrList.map((item, idx) => {
                    const targetRef =
                      item.repoFullName && item.url ? item.url : String(item.number);
                    const isCurrent =
                      session.meta.kind === 'github-pr' &&
                      ((item.url && session.meta.prUrl && item.url === session.meta.prUrl) ||
                        (!item.repoFullName &&
                          session.meta.prNumber !== undefined &&
                          item.number === session.meta.prNumber));
                    return (
                      <li key={item.url ?? `${item.repoFullName ?? ''}-${item.number}`}>
                        <PrListRow
                          item={item}
                          isCurrent={isCurrent}
                          isHighlighted={idx === selectedIndex}
                          onMouseEnter={() => setSelectedIndex(idx)}
                          onSelect={() =>
                            openPr(
                              targetRef,
                              item.cacheStatus === 'synced' ? item.headSha : undefined,
                            )
                          }
                        />
                      </li>
                    );
                  })}
                </ul>
              )}
        </div>
      </div>

      {!isHome && (
        <DialogFooter className="justify-between">
          <span className="inline-flex items-center gap-2 text-[11px] text-ink-muted" aria-hidden="true">
            <kbd className="rounded border border-border bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-ink-body">↑↓</kbd>
            <kbd className="rounded border border-border bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-ink-body">↵</kbd>
            <kbd className="rounded border border-border bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-ink-body">esc</kbd>
          </span>
          <Button variant="ghost" onClick={onClose}>
            {t('닫기')}
          </Button>
        </DialogFooter>
      )}
    </div>
  );

  if (isHome) {
    return (
      <main
        className="flex min-h-screen w-full items-center justify-center bg-canvas px-4 py-6"
        aria-label={t('PR 전환')}
      >
        <div className="w-[min(960px,100%)] overflow-hidden rounded-[12px] border border-border bg-elevated shadow-[0_20px_56px_rgba(0,0,0,0.28)]">
          {content}
        </div>
      </main>
    );
  }

  return (
    <DialogShell
      ref={dialogRef}
      size="lg"
      className="w-[min(760px,calc(100vw-32px))] overflow-hidden"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {content}
    </DialogShell>
  );
}
