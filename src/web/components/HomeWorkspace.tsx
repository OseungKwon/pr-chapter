import { useEffect, useMemo, useState } from 'react';
import {
  GearIcon,
  GitBranchIcon,
  GitPullRequestIcon,
  InboxIcon,
  RepoIcon,
  SearchIcon,
  SyncIcon,
} from '@primer/octicons-react';
import type { EnvironmentInfo, PrListFilter, PrListItem } from '../../shared/types';
import { useLanguage } from '../lib/i18n';
import { isDirectPrRef } from '../lib/prHelpers';
import { Button, cn, ICON_SIZE } from './ui';
import { RecentReposSection } from './home/RecentReposSection';
import { PrListSection } from './home/PrListSection';
import { LocalGitSection } from './home/LocalGitSection';

type HomeSection = 'repos' | 'global-review-requested' | 'authored' | 'all' | 'git';

interface HomeWorkspaceProps {
  envInfo: EnvironmentInfo | null;
  onOpenSettings: () => void;
  onChangeCwd: (cwd: string) => Promise<EnvironmentInfo>;
  onApply: (payload: {
    source: 'pr' | 'git';
    prRef?: string;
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
  { id: 'git', label: '로컬 git diff', Icon: GitBranchIcon },
];

export function HomeWorkspace({
  envInfo,
  onOpenSettings,
  onChangeCwd,
  onApply,
}: HomeWorkspaceProps) {
  const { t } = useLanguage();
  const [section, setSection] = useState<HomeSection>('repos');
  const [search, setSearch] = useState('');
  const [hideDrafts, setHideDrafts] = useState(false);

  const [prList, setPrList] = useState<PrListItem[]>([]);
  const [prLoading, setPrLoading] = useState(false);
  const [prError, setPrError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const isPrSection =
    section === 'global-review-requested' || section === 'authored' || section === 'all';

  useEffect(() => {
    if (!isPrSection) return;
    let active = true;
    setPrLoading(true);
    setPrError(null);
    const filter = section as PrListFilter;
    const refreshParam = refreshTick > 0 ? '&refresh=1' : '';
    fetch(`/api/prs?filter=${filter}${refreshParam}`)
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
          setPrError(err instanceof Error ? err.message : 'PR 목록을 불러오지 못했어요.');
        }
      })
      .finally(() => {
        if (active) setPrLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isPrSection, section, envInfo?.cwd, refreshTick]);

  const filteredPrs = useMemo(() => {
    const q = search.trim().toLowerCase();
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
  }, [prList, search, hideDrafts]);

  return (
    <div className="flex min-h-screen w-full bg-canvas text-ink-primary max-[960px]:flex-col">
      <aside
        className="flex w-rail shrink-0 flex-col border-r border-border-subtle bg-rail max-[960px]:w-full max-[960px]:border-r-0 max-[960px]:border-b"
        aria-label={t('PR 홈')}
      >
        <div className="flex h-topbar items-center justify-between border-b border-border-subtle px-4">
          <span className="text-[15px] font-bold tracking-[-0.02em] text-ink-primary">
            pr-chapter
          </span>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            aria-label={t('설정')}
            title={t('설정')}
            onClick={onOpenSettings}
          >
            <GearIcon size={ICON_SIZE.sm} />
          </Button>
        </div>

        <nav className="flex flex-1 flex-col gap-0.5 p-3 max-[960px]:flex-row max-[960px]:flex-wrap max-[960px]:gap-1.5">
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
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-topbar shrink-0 items-center gap-3 border-b border-border-subtle bg-elevated px-6 max-[960px]:px-4">
          {section === 'git' ? (
            <h1 className="m-0 text-[14px] font-semibold tracking-[-0.01em] text-ink-primary">
              {t('로컬 git diff')}
            </h1>
          ) : (
            <form
              className="flex min-w-0 flex-1 items-center gap-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (isPrSection && isDirectPrRef(search)) {
                  void onApply({ source: 'pr', prRef: search.trim() });
                }
              }}
            >
              <SearchIcon size={14} className="shrink-0 text-ink-muted" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  section === 'repos'
                    ? t('저장소 이름 또는 경로 검색...')
                    : t('예: 418, PR URL, 제목·작성자·레포 검색')
                }
                aria-label={
                  section === 'repos'
                    ? t('저장소 이름 또는 경로 검색...')
                    : t('PR 번호 · URL 또는 검색')
                }
                className="w-full min-w-0 border-0 bg-transparent text-[13px] text-ink-primary outline-none placeholder:text-ink-muted"
              />
            </form>
          )}

          {isPrSection && (
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                aria-pressed={hideDrafts}
                onClick={() => setHideDrafts((v) => !v)}
                className={cn(
                  'h-[26px] cursor-pointer rounded-full border px-2.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-accent-border focus-visible:outline-offset-1',
                  hideDrafts
                    ? 'border-accent-border bg-accent-soft font-semibold text-ink-primary'
                    : 'border-border bg-transparent text-ink-muted hover:border-border-strong hover:text-ink-primary',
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
                disabled={prLoading}
                onClick={() => setRefreshTick((v) => v + 1)}
              >
                <SyncIcon size={ICON_SIZE.xs} className={prLoading ? 'spin' : undefined} />
              </Button>
            </div>
          )}
        </header>

        <div className="flex-1 overflow-y-auto px-6 py-6 max-[960px]:px-4">
          <div className="mx-auto flex w-full max-w-[1080px] flex-col gap-4">
            {section === 'repos' && (
              <RecentReposSection
                envInfo={envInfo}
                search={search}
                onChangeCwd={onChangeCwd}
                onOpenPr={(prRef) => onApply({ source: 'pr', prRef })}
              />
            )}

            {isPrSection && (
              <PrListSection
                loading={prLoading}
                error={prError}
                prs={filteredPrs}
                onOpenPr={(prRef) => onApply({ source: 'pr', prRef })}
              />
            )}

            {section === 'git' && (
              <LocalGitSection
                onOpenGitDiff={(base) => onApply({ source: 'git', base })}
              />
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
