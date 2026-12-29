import { useLanguage } from '../lib/i18n';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircleIcon,
  CheckIcon,
  FileDiffIcon,
  GitBranchIcon,
  GitPullRequestDraftIcon,
  GitPullRequestIcon,
  GearIcon,
  MarkGithubIcon,
  PeopleIcon,
  SearchIcon,
  SyncIcon,
  XIcon,
} from '@primer/octicons-react';
import type { EnvironmentInfo, PrListFilter, PrListItem, ReviewSession } from '../../shared/types';
import {
  Button,
  cn,
  DialogFooter,
  DialogHeader,
  DialogShell,
  DialogTitle,
  ICON_SIZE,
} from './ui';

interface SourceDialogProps {
  open: boolean;
  session: ReviewSession;
  envInfo: EnvironmentInfo | null;
  variant?: 'modal' | 'home';
  onClose: () => void;
  onOpenSettings: () => void;
  onApply: (payload: {
    source: 'pr' | 'git';
    prRef?: string;
    base?: string;
  }) => Promise<void>;
}

const SOURCE_OPTIONS: Array<{
  value: 'pr' | 'git';
  label: string;
  Icon: typeof MarkGithubIcon;
}> = [
  { value: 'pr', label: 'GitHub PR', Icon: MarkGithubIcon },
  { value: 'git', label: '로컬 git diff', Icon: GitBranchIcon },
];

const PR_FILTER_TABS: Array<{ value: PrListFilter; label: string }> = [
  { value: 'global-review-requested', label: '내 리뷰 요청' },
  { value: 'authored', label: '내가 올린 PR' },
  { value: 'review-requested', label: '현재 레포 리뷰' },
  { value: 'all', label: '전체 열린 PR' },
];

const RAIL_ITEM_CLASS =
  'flex h-[30px] w-full cursor-pointer items-center gap-[7px] rounded-sm border-0 bg-transparent px-2 text-left text-xs font-medium text-ink-muted transition-colors duration-120 hover:bg-hover hover:text-ink-primary max-[680px]:w-auto';

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}h`;
  return `${Math.floor(diffHour / 24)}d`;
}

function renderPrStateIcon(item: PrListItem) {
  if (item.isDraft) {
    return (
      <GitPullRequestDraftIcon
        size={14}
        className="mt-0.5 shrink-0 self-start text-ink-muted"
        aria-label="Draft"
      />
    );
  }
  if (item.reviewDecision === 'APPROVED') {
    return (
      <CheckCircleIcon
        size={14}
        className="mt-0.5 shrink-0 self-start text-success"
        aria-label="Approved"
      />
    );
  }
  if (item.reviewDecision === 'CHANGES_REQUESTED') {
    return (
      <FileDiffIcon
        size={14}
        className="mt-0.5 shrink-0 self-start text-danger"
        aria-label="Changes requested"
      />
    );
  }
  return (
    <GitPullRequestIcon
      size={14}
      className="mt-0.5 shrink-0 self-start text-success"
      aria-label="Open"
    />
  );
}

function isDirectPrRef(value: string): boolean {
  const trimmed = value.trim();
  return /^\d+$/.test(trimmed) || /^https?:\/\/github\.com\//i.test(trimmed);
}

export function SourceDialog({
  open,
  session,
  envInfo,
  variant = 'modal',
  onClose,
  onOpenSettings,
  onApply,
}: SourceDialogProps) {
  const { t } = useLanguage();
  const isHome = variant === 'home';
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [source, setSource] = useState<'pr' | 'git'>('pr');
  const [prRef, setPrRef] = useState('');
  const [base, setBase] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [prFilter, setPrFilter] = useState<PrListFilter>('all');
  const [hideDrafts, setHideDrafts] = useState(false);
  const [prList, setPrList] = useState<PrListItem[]>([]);
  const [prListLoading, setPrListLoading] = useState(false);
  const [prListError, setPrListError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    if ((!isHome && !open) || source !== 'pr') return;
    let active = true;
    setPrListLoading(true);
    setPrListError(null);
    const refreshParam = refreshTick > 0 ? '&refresh=1' : '';
    fetch(`/api/prs?filter=${prFilter}${refreshParam}`)
      .then(async (res) => {
        const data = (await res.json()) as { prs?: PrListItem[]; error?: string };
        if (!res.ok) throw new Error(data.error ?? 'PR 목록을 불러오지 못했어요.');
        return data.prs ?? [];
      })
      .then((list) => {
        if (active) setPrList(list);
      })
      .catch((err) => {
        if (active) {
          setPrList([]);
          setPrListError(err instanceof Error ? err.message : 'PR 목록 조회 실패');
        }
      })
      .finally(() => {
        if (active) setPrListLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isHome, open, source, prFilter, envInfo?.cwd, refreshTick]);

  useEffect(() => {
    if (isHome) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
      return;
    }
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) {
      setError(null);
      if (session.meta.kind === 'github-pr' && session.meta.prNumber) {
        setPrRef(String(session.meta.prNumber));
      }
      el.showModal();
      requestAnimationFrame(() => searchInputRef.current?.focus());
    } else if (!open && el.open) {
      el.close();
    }
  }, [isHome, open, session.meta.kind, session.meta.prNumber]);

  const filteredPrList = useMemo(() => {
    const q = prRef.trim().toLowerCase();
    const filterByText = q.length > 0 && !isDirectPrRef(q);
    return prList.filter((item) => {
      if (hideDrafts && item.isDraft) return false;
      if (!filterByText) return true;
      return (
        String(item.number).includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.author.toLowerCase().includes(q) ||
        (item.repoFullName?.toLowerCase().includes(q) ?? false) ||
        item.headRefName.toLowerCase().includes(q)
      );
    });
  }, [prList, prRef, hideDrafts]);

  const submitSource = (nextSource: 'pr' | 'git', nextPrRef?: string) => {
    const ref = (nextPrRef ?? prRef).trim();
    if (nextSource === 'pr' && !ref) {
      setError(t('PR 번호 또는 URL을 입력하거나 목록에서 선택해 주세요.'));
      return;
    }
    setError(null);
    if (!isHome) onClose();
    void onApply({ source: nextSource, prRef: ref, base: base.trim() });
  };

  const listHeightClass = isHome
    ? 'min-h-[420px] max-h-[540px] max-[680px]:min-h-[240px] max-[680px]:max-h-[360px]'
    : 'min-h-[310px] max-h-[360px] max-[680px]:min-h-[220px] max-[680px]:max-h-[260px]';

  const formContent = (
    <form
      className="flex flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        submitSource(source);
      }}
    >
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
          'grid max-[680px]:min-h-0 max-[680px]:grid-cols-1',
          isHome
            ? 'min-h-[460px] grid-cols-[240px_minmax(0,1fr)]'
            : 'min-h-[360px] grid-cols-[204px_minmax(0,1fr)]',
        )}
      >
        <aside
          className="flex flex-col gap-4 border-r border-border-subtle bg-rail px-3 py-3.5 max-[680px]:border-r-0 max-[680px]:border-b"
          aria-label={t('소스')}
        >
          <div className="flex flex-col gap-[5px]">
            <span className="px-2 text-xs font-bold text-ink-muted">{t('소스')}</span>
            <div className="flex flex-col gap-0.5 max-[680px]:flex-row max-[680px]:flex-wrap">
              {SOURCE_OPTIONS.map(({ value, label, Icon }) => {
                const active = source === value;
                return (
                  <button
                    key={value}
                    type="button"
                    className={cn(
                      RAIL_ITEM_CLASS,
                      active && 'bg-surface font-semibold text-ink-primary',
                    )}
                    aria-current={active ? 'true' : undefined}
                    onClick={() => {
                      setError(null);
                      setSource(value);
                    }}
                  >
                    <Icon size={13} className="shrink-0" />
                    <span>{t(label)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {source === 'pr' && (
            <>
              <div className="flex flex-col gap-[5px]">
                <span className="px-2 text-xs font-bold text-ink-muted">PR</span>
                <div
                  className="flex flex-col gap-0.5 max-[680px]:flex-row max-[680px]:flex-wrap"
                  role="tablist"
                  aria-orientation="vertical"
                >
                  {PR_FILTER_TABS.map((tab) => {
                    const active = prFilter === tab.value;
                    return (
                      <button
                        key={tab.value}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        className={cn(
                          RAIL_ITEM_CLASS,
                          active && 'bg-surface font-semibold text-ink-primary',
                        )}
                        onClick={() => setPrFilter(tab.value)}
                      >
                        <span>{t(tab.label)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-[5px]">
                <label className="inline-flex cursor-pointer items-center gap-2 px-2 text-xs text-ink-muted">
                  <input
                    type="checkbox"
                    checked={hideDrafts}
                    onChange={(e) => setHideDrafts(e.target.checked)}
                  />
                  <span>{t('Draft 제외')}</span>
                </label>
              </div>
            </>
          )}

          {envInfo && (
            <div className="mt-auto flex items-center justify-between gap-2 border-t border-border-subtle px-2 pt-2.5">
              <div className="flex min-w-0 flex-col gap-px text-xs">
                <span className="truncate font-mono text-ink-primary">
                  {envInfo.repoFullName ?? envInfo.repoName}
                </span>
                {envInfo.githubUser && (
                  <span className="truncate font-mono text-ink-muted">
                    @{envInfo.githubUser}
                  </span>
                )}
              </div>
              <button
                type="button"
                className="shrink-0 cursor-pointer border-0 bg-transparent p-0 text-xs font-medium text-ink-body hover:text-ink-primary hover:underline"
                onClick={() => {
                  onClose();
                  onOpenSettings();
                }}
              >
                {t('변경')}
              </button>
            </div>
          )}
        </aside>

        <div className="flex min-w-0 flex-col bg-elevated">
          {source === 'pr' && (
            <>
              <div className="flex items-center gap-2 border-b border-border-subtle py-2.5 pr-3 pl-3.5">
                <SearchIcon size={14} className="shrink-0 text-ink-muted" />
                <input
                  ref={searchInputRef}
                  id="pr-ref-input"
                  type="text"
                  className="min-w-0 flex-1 border-0 bg-transparent text-md text-ink-primary outline-none"
                  aria-label={t('PR 번호 · URL 또는 검색')}
                  placeholder={t('예: 418, PR URL, 제목·작성자·레포 검색')}
                  value={prRef}
                  onChange={(e) => {
                    setError(null);
                    setPrRef(e.target.value);
                  }}
                />
                <Button
                  variant="ghost"
                  size="sm"
                  iconOnly
                  aria-label={t('목록 새로고침')}
                  title={t('새로고침')}
                  disabled={prListLoading}
                  onClick={() => setRefreshTick((v) => v + 1)}
                >
                  <SyncIcon
                    size={ICON_SIZE.xs}
                    className={cn(prListLoading && 'animate-[pr-chapter-spin_0.9s_linear_infinite]')}
                  />
                </Button>
              </div>

              {prListLoading ? (
                <ul
                  className={cn('m-0 flex flex-1 list-none flex-col overflow-y-auto p-0', listHeightClass)}
                  role="status"
                  aria-label={t('목록 불러오는 중...')}
                >
                  {[76, 62, 70, 54].map((w, idx) => (
                    <li
                      key={idx}
                      className="flex flex-col gap-2 border-t border-border-subtle px-3 py-[13px] first:border-t-0"
                      aria-hidden="true"
                    >
                      <span
                        className="block rounded-full bg-border-strong opacity-45"
                        style={{ width: `${w}%`, height: 11 }}
                      />
                      <span
                        className="block rounded-full bg-border-strong opacity-45"
                        style={{ width: `${Math.max(34, w - 26)}%`, height: 9 }}
                      />
                    </li>
                  ))}
                </ul>
              ) : prListError ? (
                <div
                  className={cn(
                    'flex flex-1 items-center justify-center break-keep px-3.5 py-5 text-center text-sm leading-[1.55] text-ink-muted',
                    listHeightClass,
                  )}
                >
                  {t(prListError)}
                </div>
              ) : filteredPrList.length === 0 ? (
                <div
                  className={cn(
                    'flex flex-1 items-center justify-center break-keep px-3.5 py-5 text-center text-sm leading-[1.55] text-ink-muted',
                    listHeightClass,
                  )}
                >
                  {t('조건에 맞는 열린 PR이 없어요.')}
                </div>
              ) : (
                <ul
                  className={cn(
                    'm-0 flex flex-1 list-none flex-col overflow-y-auto p-0',
                    listHeightClass,
                  )}
                >
                  {filteredPrList.map((item) => {
                    const targetRef =
                      item.repoFullName && item.url ? item.url : String(item.number);
                    const isSelected =
                      prRef === targetRef ||
                      (!item.repoFullName && prRef === String(item.number));
                    const relTime = formatRelativeTime(item.updatedAt);
                    return (
                      <li
                        key={item.url ?? `${item.repoFullName ?? ''}-${item.number}`}
                        className="border-t border-border-subtle first:border-t-0"
                      >
                        <button
                          type="button"
                          className={cn(
                            'flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-none border-0 bg-transparent px-3 py-2.5 text-left transition-colors duration-120 hover:bg-rail focus-visible:bg-hover focus-visible:outline-none',
                            isSelected && 'bg-accent-soft',
                          )}
                          aria-current={isSelected ? 'true' : undefined}
                          onClick={() => submitSource('pr', targetRef)}
                        >
                          {renderPrStateIcon(item)}
                          <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
                            <span className="overflow-hidden text-ellipsis whitespace-nowrap text-md font-semibold text-ink-primary">
                              {item.repoFullName && (
                                <span className="mr-1.5 inline-block rounded-[4px] bg-surface px-1.5 py-px font-mono text-[10.5px] font-medium text-ink-body">
                                  {item.repoFullName}
                                </span>
                              )}
                              #{item.number} {item.title}
                            </span>
                            <span className="flex items-center justify-between gap-2 overflow-hidden whitespace-nowrap font-mono text-xs text-ink-muted">
                              <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
                                {item.author}
                                {item.headRefName ? ` · ${item.headRefName}` : ''}
                                {item.isDraft ? ' · Draft' : ''}
                              </span>
                              <span className="inline-flex shrink-0 items-center gap-2 tabular-nums">
                                {typeof item.reviewerCount === 'number' &&
                                  item.reviewerCount > 0 && (
                                    <span
                                      className={cn(
                                        'inline-flex items-center gap-[3px]',
                                        item.approvedCount === item.reviewerCount
                                          ? 'text-success'
                                          : 'text-ink-muted',
                                      )}
                                    >
                                      <PeopleIcon size={11} />
                                      <span>
                                        {item.approvedCount ?? 0}/{item.reviewerCount}
                                      </span>
                                    </span>
                                  )}
                                {typeof item.additions === 'number' &&
                                  typeof item.deletions === 'number' && (
                                    <span className="inline-flex items-center gap-1">
                                      <span className="text-success">+{item.additions}</span>
                                      <span className="text-danger">-{item.deletions}</span>
                                    </span>
                                  )}
                                {relTime && <span>{relTime}</span>}
                              </span>
                            </span>
                          </span>
                          {isSelected && (
                            <CheckIcon size={ICON_SIZE.sm} className="shrink-0 text-accent" />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}

          {source === 'git' && (
            <div className="flex-1 p-5">
              <div className="flex flex-col gap-[7px]">
                <label htmlFor="git-base-input" className="text-sm font-medium text-ink-muted">
                  {t('기준 브랜치 (비우면 자동 감지)')}
                </label>
                <input
                  id="git-base-input"
                  type="text"
                  className="h-9 rounded-md border border-border bg-canvas px-3 text-md text-ink-primary transition-[border-color,background-color,box-shadow] duration-120 hover:border-border-strong focus:border-border-strong focus:shadow-[0_0_0_3px_var(--accent-soft)] focus:outline-none"
                  placeholder={t('예: main 또는 origin/main')}
                  value={base}
                  onChange={(e) => setBase(e.target.value)}
                />
              </div>
            </div>
          )}

          {error && (
            <div className="m-3 rounded-md bg-danger-soft p-3 text-sm text-danger">
              {t(error)}
            </div>
          )}
        </div>
      </div>

      <DialogFooter className="rounded-b-[11px] bg-rail">
        {!isHome && (
          <Button variant="ghost" onClick={onClose}>
            {t('취소')}
          </Button>
        )}
        <Button type="submit" variant="primary">
          {t('열기')}
        </Button>
      </DialogFooter>
    </form>
  );

  if (isHome) {
    return (
      <main
        className="flex min-h-screen w-full items-center justify-center bg-canvas px-4 py-6"
        aria-label={t('PR 전환')}
      >
        <div className="w-[min(960px,100%)] overflow-hidden rounded-xl border border-border bg-elevated shadow-[0_20px_56px_rgba(0,0,0,0.28)]">
          {formContent}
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
        if (e.target === dialogRef.current) onClose();
      }}
    >
      {formContent}
    </DialogShell>
  );
}
