import { useLanguage } from '../lib/i18n';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ChevronRightIcon,
  FileCodeIcon,
  FilterIcon,
  GearIcon,
  GitMergeIcon,
  HomeIcon,
  XIcon,
} from '@primer/octicons-react';
import { Badge, Button, cn, ICON_SIZE } from './ui';
import { OVERVIEW_GROUP_ID } from './PrOverview';
import type { FeatureGroup, ReviewSession } from '../../shared/types';

interface SidebarRailProps {
  session: ReviewSession;
  activeGroupId: string;
  mobileOpen: boolean;
  isMobileViewport: boolean;
  switchingTargetLabel?: string | null;
  onSelectGroup: (id: string, hunkId?: string) => void;
  onGoHome: () => void;
  onCloseMobile: () => void;
  onOpenSettingsDialog?: () => void;
  onOpenPrStatusDialog?: () => void;
}

const RAIL_ITEM_CLASS =
  'flex w-full cursor-pointer flex-col gap-[3px] rounded-md border-0 bg-transparent px-3 py-[9px] text-left text-inherit transition-colors duration-120 hover:bg-elevated';

const RAIL_TAB_CLASS =
  'relative cursor-pointer border-0 bg-transparent py-[9px] text-sm font-medium text-ink-muted transition-colors duration-120 hover:text-ink-primary';

export function SidebarRail({
  session,
  activeGroupId,
  mobileOpen,
  isMobileViewport,
  switchingTargetLabel,
  onSelectGroup,
  onGoHome,
  onCloseMobile,
  onOpenSettingsDialog,
  onOpenPrStatusDialog,
}: SidebarRailProps) {
  const { t } = useLanguage();
  const [railMode, setRailMode] = useState<'feature' | 'file'>('feature');
  const coverageId = useId();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const railRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (mobileOpen) closeButtonRef.current?.focus();
  }, [mobileOpen]);

  const featureGroups = session.groups.filter((g) => g.kind === 'feature');
  const noiseGroups = session.groups.filter((g) => g.kind === 'noise');
  const showOverview =
    session.meta.kind === 'github-pr' ||
    Boolean(session.meta.body) ||
    (session.meta.commitMessages?.length ?? 0) > 0;
  const coveragePct =
    session.coverage.totalHunks === 0
      ? 100
      : Math.round((session.coverage.mappedHunks / session.coverage.totalHunks) * 100);
  const isOverviewActive = activeGroupId === OVERVIEW_GROUP_ID;
  const coverageSummary = (
    <span
      className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 font-mono text-xs text-ink-muted"
      id={coverageId}
    >
      <span>
        <strong className="font-semibold text-ink-primary">
          {session.coverage.mappedHunks}/{session.coverage.totalHunks}
        </strong>{' '}
        {t('hunks · 매핑')}{' '}
        <span className="font-semibold text-success">{coveragePct}%</span>
      </span>
      <span className="inline-flex gap-1.5">
        <span className="text-success">+{session.coverage.totalAdditions}</span>
        <span className="text-danger">-{session.coverage.totalDeletions}</span>
      </span>
    </span>
  );

  const fileEntries = useMemo(() => {
    const map = new Map<
      string,
      {
        filePath: string;
        groupId: string;
        groupTitle: string;
        firstHunkId: string;
        hunkCount: number;
        additions: number;
        deletions: number;
      }
    >();

    for (const g of session.groups) {
      const ids = [...g.logicHunkIds, ...g.testHunkIds, ...g.noiseHunkIds];
      for (const hid of ids) {
        const h = session.hunks[hid];
        if (!h) continue;
        const existing = map.get(h.filePath);
        if (existing) {
          existing.hunkCount += 1;
          existing.additions += h.additions;
          existing.deletions += h.deletions;
        } else {
          map.set(h.filePath, {
            filePath: h.filePath,
            groupId: g.id,
            groupTitle: g.kind === 'noise' ? t('노이즈') : g.title,
            firstHunkId: hid,
            hunkCount: 1,
            additions: h.additions,
            deletions: h.deletions,
          });
        }
      }
    }

    return Array.from(map.values()).sort((a, b) => a.filePath.localeCompare(b.filePath));
  }, [session, t]);

  const renderItem = (group: FeatureGroup) => {
    const isActive = group.id === activeGroupId;
    const total =
      group.logicHunkIds.length + group.testHunkIds.length + group.noiseHunkIds.length;

    return (
      <button
        key={group.id}
        type="button"
        className={cn(
          RAIL_ITEM_CLASS,
          isActive && 'bg-surface',
          group.kind === 'noise' && !isActive && 'opacity-[0.78]',
        )}
        aria-current={isActive ? 'page' : undefined}
        onClick={() => {
          onSelectGroup(group.id);
          if (mobileOpen) onCloseMobile();
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {group.kind === 'noise' && (
              <FilterIcon
                size={ICON_SIZE.xs}
                className={cn('shrink-0', isActive ? 'text-accent' : 'text-ink-faint')}
              />
            )}
            <span
              className={cn(
                'overflow-hidden text-ellipsis whitespace-nowrap text-md leading-[1.35]',
                isActive ? 'font-semibold text-ink-primary' : 'font-medium text-ink-body',
              )}
            >
              {group.title}
            </span>
          </div>
          <span className="shrink-0 font-mono text-xs text-ink-faint">{total}</span>
        </div>

        <div
          className={cn(
            'text-xs text-ink-muted',
            group.kind === 'noise' && 'pl-[21px]',
          )}
        >
          {group.kind === 'noise' ? (
            <span>{t('자동 분리됨')}</span>
          ) : (
            <span>
              {t('로직 {0}', group.logicHunkIds.length)}
              {group.testHunkIds.length > 0 ? t(' · 테스트 {0}', group.testHunkIds.length) : ''}
            </span>
          )}
        </div>
      </button>
    );
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}
      <aside
        id="review-navigation"
        ref={railRef}
        data-rail-open={mobileOpen ? 'true' : undefined}
        className={cn(
          'sticky top-0 flex h-screen min-w-0 flex-col border-r border-border-subtle bg-rail',
          'max-[960px]:fixed max-[960px]:inset-y-0 max-[960px]:left-0 max-[960px]:z-[60] max-[960px]:w-rail max-[960px]:transition-transform max-[960px]:duration-200 max-[960px]:ease-out',
          mobileOpen ? 'max-[960px]:translate-x-0' : 'max-[960px]:-translate-x-full',
        )}
        aria-label={t('기능별 변경 목록')}
        role={mobileOpen ? 'dialog' : undefined}
        aria-modal={mobileOpen || undefined}
        inert={isMobileViewport && !mobileOpen}
        onKeyDown={(event) => {
          if (!mobileOpen) return;
          if (event.key === 'Escape') {
            event.preventDefault();
            onCloseMobile();
            return;
          }
          if (event.key !== 'Tab' || !railRef.current) return;
          const controls = [...railRef.current.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
            .filter((button) => button.getClientRects().length > 0);
          const boundary = event.shiftKey ? controls.at(0) : controls.at(-1);
          if (document.activeElement !== boundary) return;
          event.preventDefault();
          (event.shiftKey ? controls.at(-1) : controls.at(0))?.focus();
        }}
      >
        <div className="px-4 pt-4 pb-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-sm font-semibold tracking-[-0.01em] text-ink-primary">
              pr-chapter
            </span>
            <div className="inline-flex items-center gap-1">
              {!switchingTargetLabel && session.meta.isSynthetic && !mobileOpen && (
                <div className="inline-flex items-center gap-1">
                  <Badge variant="warn">{t('샘플')}</Badge>
                </div>
              )}
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                className="text-ink-muted hover:bg-hover hover:text-ink-primary max-[960px]:h-8 max-[960px]:w-8"
                aria-label={t('홈으로 이동')}
                title={t('홈으로 이동')}
                onClick={() => {
                  onGoHome();
                  if (mobileOpen) onCloseMobile();
                }}
              >
                <HomeIcon size={ICON_SIZE.sm} />
              </Button>
              {mobileOpen && (
                <button
                  ref={closeButtonRef}
                  type="button"
                  className="ms-auto inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-sm border-0 bg-transparent text-ink-muted hover:bg-hover hover:text-ink-primary"
                  aria-label={t('기능 목록 닫기')}
                  onClick={onCloseMobile}
                >
                  <XIcon size={ICON_SIZE.sm} />
                </button>
              )}
            </div>
          </div>

          {switchingTargetLabel ? (
            <>
              <h2 className="mt-3 text-base font-semibold leading-[1.4] text-ink-primary [text-wrap:balance]">
                {switchingTargetLabel}
              </h2>
              <div className="font-mono text-xs leading-[1.45] text-ink-body [overflow-wrap:anywhere]">
                {t('새 변경 내역 분석 중...')}
              </div>
            </>
          ) : (
            <>
              <h2 className="mt-3 text-base font-semibold leading-[1.4] text-ink-primary [text-wrap:balance]">
                {session.meta.title}
              </h2>

              {showOverview ? (
                <button
                  type="button"
                  className={cn(
                    'mt-3 grid w-full cursor-pointer gap-1 rounded-md border border-border-subtle px-2.5 py-2 text-left text-sm font-medium transition-colors duration-120 hover:border-border-strong hover:bg-hover hover:text-ink-primary',
                    isOverviewActive
                      ? 'border-border-strong bg-surface font-semibold text-ink-primary'
                      : 'bg-transparent text-ink-body',
                  )}
                  aria-label={t('PR 개요')}
                  aria-describedby={coverageId}
                  aria-current={isOverviewActive ? 'page' : undefined}
                  onClick={() => {
                    onSelectGroup(OVERVIEW_GROUP_ID);
                    if (mobileOpen) onCloseMobile();
                  }}
                >
                  <span className="flex items-center justify-between gap-2">
                    {t('PR 개요')}
                    <ChevronRightIcon size={ICON_SIZE.xs} className="text-ink-muted" aria-hidden="true" />
                  </span>
                  {coverageSummary}
                </button>
              ) : (
                <div className="mt-3 border-t border-border-subtle pt-3">{coverageSummary}</div>
              )}
            </>
          )}
        </div>

        {switchingTargetLabel ? (
          <div className="grid flex-1 content-start gap-6 overflow-y-auto p-4" aria-hidden="true">
            <span className="block h-2 w-[72%] rounded-full bg-border-strong" />
            <span className="block h-2 w-[58%] rounded-full bg-border-strong" />
            <span className="block h-2 w-[66%] rounded-full bg-border-strong" />
          </div>
        ) : (
          <>
            <div className="flex gap-4 border-b border-border-subtle px-4" role="group" aria-label={t('목록 보기 방식')}>
              <button
                type="button"
                aria-pressed={railMode === 'feature'}
                className={cn(
                  RAIL_TAB_CLASS,
                  railMode === 'feature' &&
                    'font-semibold text-ink-primary after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-t-[2px] after:bg-accent after:content-[""]',
                )}
                onClick={() => setRailMode('feature')}
              >
                {t('기능별 {0}', featureGroups.length)}
              </button>
              <button
                type="button"
                aria-pressed={railMode === 'file'}
                className={cn(
                  RAIL_TAB_CLASS,
                  railMode === 'file' &&
                    'font-semibold text-ink-primary after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-t-[2px] after:bg-accent after:content-[""]',
                )}
                onClick={() => setRailMode('file')}
              >
                {t('파일별 {0}', fileEntries.length)}
              </button>
            </div>

            <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto p-2 max-[960px]:overscroll-y-contain">
              {railMode === 'feature' ? (
                <>
                  {featureGroups.map(renderItem)}
                  {noiseGroups.length > 0 && (
                    <>
                      <hr className="m-2 border-0 border-t border-border-subtle" />
                      {noiseGroups.map(renderItem)}
                    </>
                  )}
                </>
              ) : (
                fileEntries.map((file) => {
                  const name = file.filePath.split('/').pop() ?? file.filePath;
                  return (
                    <button
                      key={file.filePath}
                      type="button"
                      className={cn(
                        RAIL_ITEM_CLASS,
                        activeGroupId === file.groupId && 'bg-surface',
                      )}
                      onClick={() => {
                        onSelectGroup(file.groupId, file.firstHunkId);
                        if (mobileOpen) onCloseMobile();
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="inline-flex min-w-0 items-center gap-1.5 overflow-hidden text-ellipsis whitespace-nowrap font-mono text-sm font-medium text-ink-primary"
                          title={file.filePath}
                        >
                          <FileCodeIcon size={ICON_SIZE.xs} className="shrink-0 text-ink-muted" />
                          {name}
                        </span>
                        <span className="inline-flex shrink-0 gap-1.5 font-mono text-xs">
                          <span className="text-success">+{file.additions}</span>
                          <span className="text-danger">-{file.deletions}</span>
                        </span>
                      </div>
                      <div className="flex min-w-0 items-center justify-between gap-1.5 pl-[19px]">
                        <span className="overflow-hidden text-ellipsis whitespace-nowrap font-mono text-xs text-ink-faint">
                          {file.filePath}
                        </span>
                        <span className="shrink-0 text-xs text-accent">{file.groupTitle}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </nav>
          </>
        )}

        <div className="flex flex-col gap-2 border-t border-border-subtle px-4 py-3 text-xs text-ink-faint">
          <div className="flex flex-col gap-1.5 max-[960px]:gap-1">
            <div className="flex items-center gap-1.5 max-[960px]:w-full">
              {!switchingTargetLabel && session.meta.kind === 'github-pr' && onOpenPrStatusDialog && (
                <button
                  type="button"
                  className="hidden h-[30px] w-full cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-sm border border-transparent bg-transparent px-2 text-sm font-medium text-ink-muted transition-colors duration-120 hover:bg-hover hover:text-ink-primary max-[960px]:inline-flex"
                  onClick={() => {
                    if (mobileOpen) onCloseMobile();
                    onOpenPrStatusDialog();
                  }}
                >
                  <GitMergeIcon size={ICON_SIZE.xs} />
                  <span>{t('PR · 머지')}</span>
                </button>
              )}
              {onOpenSettingsDialog && (
                <button
                  type="button"
                  className="inline-flex h-[30px] w-full cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-sm border border-transparent bg-transparent px-2 text-sm font-medium text-ink-muted transition-colors duration-120 hover:bg-hover hover:text-ink-primary"
                  title={t('저장소 · AI · 단축키 설정')}
                  onClick={() => {
                    if (mobileOpen) onCloseMobile();
                    onOpenSettingsDialog();
                  }}
                >
                  <GearIcon size={ICON_SIZE.xs} />
                  <span>{t('설정')}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
