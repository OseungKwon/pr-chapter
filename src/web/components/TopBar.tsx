import { useLanguage } from '../lib/i18n';
import { useEffect, useRef, useState } from 'react';
import {
  CheckIcon,
  ChevronDownIcon,
  ColumnsIcon,
  CodeReviewIcon,
  GitCommitIcon,
  GitMergeIcon,
  RowsIcon,
  SearchIcon,
  SlidersIcon,
  SyncIcon,
  ThreeBarsIcon,
} from '@primer/octicons-react';
import { useReviewWorkspace } from '../context/ReviewWorkspaceContext';
import { Button, cn, ICON_SIZE } from './ui';
import { Tooltip } from './ui/Tooltip';
import type { ThemeId } from '../../shared/types';

const THEMES: Array<{ id: ThemeId; label: string; swatch: string }> = [
  { id: 'one-dark', label: 'One Dark', swatch: '#282c34' },
  { id: 'github-dimmed', label: 'GitHub Dimmed', swatch: '#191e24' },
  { id: 'github-dark', label: 'GitHub Dark', swatch: '#090c10' },
  { id: 'github-light', label: 'GitHub Light', swatch: '#ffffff' },
  { id: 'one-light', label: 'One Light', swatch: '#fafafa' },
];

export function TopBar() {
  const {
    session,
    theme,
    viewMode,
    comments,
    deltaHunkSet,
    deltaOnly,
    switchingTargetLabel,
    prState,
    isAnalyzing,
    hasPendingPrUpdate,
    pendingPrUpdateMessage,
    pendingPrCommits,
    reanalyzeCurrent,
    setTheme: onChangeTheme,
    setViewMode: onChangeViewMode,
    toggleDeltaOnly: onToggleDeltaOnly,
    openModal,
    toggleMobileRail: onToggleMobileRail,
    mobileRailTriggerRef,
    isMobileViewport,
    mobileRailOpen: rawMobileRailOpen,
  } = useReviewWorkspace();
  const commentCount = comments.length;
  const deltaCount = deltaHunkSet.size;
  const mobileRailOpen = isMobileViewport && rawMobileRailOpen;
  const onOpenSourceDialog = () => openModal('source');
  const onOpenPalette = () => openModal('palette');
  const onOpenSubmitDialog = () => openModal('submit');
  const onOpenPrStatusDialog = () => openModal('prStatus');
  const { t } = useLanguage();
  const [displayMenuOpen, setDisplayMenuOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!displayMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setDisplayMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDisplayMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [displayMenuOpen]);

  const cleanRepoName = session.meta.repoName;
  const currentRefLabel =
    session.meta.kind === 'github-pr' && session.meta.prNumber
      ? `#${session.meta.prNumber}`
      : t('로컬');
  const branchHint =
    session.meta.baseRef && session.meta.headRef
      ? `${session.meta.headRef} → ${session.meta.baseRef}`
      : session.meta.subtitle;

  return (
    <header className="sticky top-0 z-[25] flex h-topbar shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-rail px-6 max-[960px]:gap-2 max-[960px]:px-3">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          ref={mobileRailTriggerRef}
          className="hidden h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-sm border-0 bg-transparent text-ink-primary hover:bg-surface max-[960px]:inline-flex"
          aria-controls="review-navigation"
          aria-expanded={mobileRailOpen}
          aria-label={t('기능 목록 열기')}
          onClick={onToggleMobileRail}
        >
          <ThreeBarsIcon size={ICON_SIZE.md} />
        </button>

        <Button
          variant="secondary"
          className="min-w-0 max-w-[min(520px,52vw)] justify-start gap-1.5 border-border-subtle bg-transparent px-[9px] text-sm font-medium text-ink-primary hover:border-border-strong hover:bg-surface max-[960px]:max-w-[58vw] max-[960px]:px-[7px]"
          onClick={onOpenSourceDialog}
          title={
            switchingTargetLabel
              ? t('{0} 분석 중 · 클릭해서 PR 또는 소스 변경', switchingTargetLabel)
              : t('{0} · {1} {2}\n{3}\n클릭해서 PR 또는 소스 변경', cleanRepoName, currentRefLabel, session.meta.title, branchHint)
          }
        >
          {switchingTargetLabel ? (
            <span className="shrink-0 font-mono text-xs font-semibold text-accent">
              {switchingTargetLabel}
            </span>
          ) : (
            <>
              <span className="shrink-0 font-mono text-xs text-ink-muted max-[960px]:hidden">
                {cleanRepoName}
              </span>
              <span className="shrink-0 font-mono text-xs text-ink-muted max-[960px]:hidden" aria-hidden="true">
                /
              </span>
              <span className="shrink-0 font-mono text-xs font-semibold text-accent">
                {currentRefLabel}
              </span>
            </>
          )}
          <ChevronDownIcon size={ICON_SIZE.xs} className="ml-0.5 shrink-0 text-ink-muted" />
        </Button>

        {!switchingTargetLabel && session.meta.headRef && session.meta.baseRef && (
          <div
            className="inline-flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap border-l border-border-subtle pl-3 font-mono text-xs max-[960px]:hidden"
            title={`${session.meta.headRef} → ${session.meta.baseRef}`}
          >
            <span className="overflow-hidden text-ellipsis rounded-sm bg-subtle px-1.5 py-0.5 text-ink-muted">
              {session.meta.headRef}
            </span>
            <span className="text-ink-faint" aria-hidden="true">→</span>
            <span className="shrink-0 overflow-hidden text-ellipsis rounded-sm bg-subtle px-1.5 py-0.5 text-ink-primary">
              {session.meta.baseRef}
            </span>
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {!switchingTargetLabel && deltaCount > 0 && (
          <Button
            variant="ghost"
            className={cn(
              'text-ink-muted hover:text-ink-primary',
              deltaOnly && 'border-accent-border bg-accent-soft text-accent hover:border-accent-border hover:bg-accent-soft hover:text-accent',
            )}
            aria-pressed={deltaOnly}
            aria-label={t('새 변경 {0}건만 보기', deltaCount)}
            onClick={onToggleDeltaOnly}
            title={t('지난번 확인한 이후 새로 바뀐 블록만 보기')}
          >
            <GitCommitIcon size={ICON_SIZE.sm} />
            <span className="max-[960px]:hidden">{t('새 변경 {0}', deltaCount)}</span>
          </Button>
        )}

        <Tooltip
          side="bottom"
          align="right"
          contentClassName={hasPendingPrUpdate ? 'max-w-[320px] px-2.5 py-1.5' : undefined}
          label={
            hasPendingPrUpdate ? (
              pendingPrCommits && pendingPrCommits.length > 0 ? (
                <span className="flex flex-col gap-1">
                  {pendingPrCommits.slice(0, 6).map((c) => (
                    <span key={c.sha} className="flex items-baseline gap-1.5 text-[11px]">
                      <span className="shrink-0 font-mono text-ink-faint">{c.sha}</span>
                      <span className="truncate text-ink-primary">{c.message || '(no message)'}</span>
                    </span>
                  ))}
                  {pendingPrCommits.length > 6 && (
                    <span className="text-[10.5px] text-ink-muted">
                      {t('외 {0}개', pendingPrCommits.length - 6)}
                    </span>
                  )}
                </span>
              ) : (
                pendingPrUpdateMessage || t('다시 분석')
              )
            ) : (
              t('다시 분석')
            )
          }
        >
          <Button
            variant="ghost"
            className={cn(
              'relative px-2',
              hasPendingPrUpdate
                ? 'bg-warn-soft text-warn hover:bg-warn-soft hover:text-warn'
                : 'text-ink-muted hover:text-ink-primary',
            )}
            onClick={reanalyzeCurrent}
            disabled={Boolean(switchingTargetLabel) || isAnalyzing}
            aria-label={
              hasPendingPrUpdate
                ? t('새 커밋이 올라왔어요 · 클릭해 다시 분석')
                : t('다시 분석')
            }
          >
            <SyncIcon size={14} className={cn(isAnalyzing && 'animate-spin')} />
            {hasPendingPrUpdate && (
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-warn"
              />
            )}
          </Button>
        </Tooltip>

        <Button
          variant="ghost"
          className="text-ink-muted hover:text-ink-primary"
          onClick={onOpenPalette}
          disabled={Boolean(switchingTargetLabel)}
          aria-label={t('빠른 검색')}
          title={t('빠른 검색 (⌘K)')}
        >
          <SearchIcon size={14} />
          <span className="max-[960px]:hidden">{t('검색')}</span>
          <span className="ml-0.5 font-mono text-xs text-ink-faint max-[960px]:hidden">⌘K</span>
        </Button>

        <div className="relative" ref={popoverRef}>
          <Button
            variant="ghost"
            className="text-ink-muted hover:text-ink-primary"
            aria-haspopup="menu"
            aria-expanded={displayMenuOpen}
            aria-label={t('화면 설정')}
            title={t('Diff 보기 모드 및 테마')}
            onClick={() => setDisplayMenuOpen((v) => !v)}
          >
            <SlidersIcon size={ICON_SIZE.sm} />
            <span className="max-[960px]:hidden">{t('화면')}</span>
          </Button>

          {displayMenuOpen && (
            <div
              className="absolute right-0 top-[calc(100%+6px)] z-50 flex w-[224px] origin-top-right animate-[panel-enter_160ms_cubic-bezier(0.16,1,0.3,1)] flex-col gap-1 rounded-md border border-border bg-elevated p-1.5 shadow-[0_10px_24px_rgba(0,0,0,0.5)] motion-reduce:duration-[1ms]"
              role="menu"
              aria-label={t('화면 설정')}
            >
              <div className="flex flex-col gap-1.5">
                <div className="px-2 pt-0.5 text-xs font-semibold text-ink-faint">
                  {t('Diff 보기')}
                </div>
                <div className="grid grid-cols-2 gap-[3px] rounded-sm bg-subtle p-0.5">
                  <button
                    type="button"
                    className="inline-flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-[4px] border-0 bg-transparent text-sm font-medium text-ink-muted hover:text-ink-primary aria-pressed:bg-surface aria-pressed:font-semibold aria-pressed:text-ink-primary"
                    aria-pressed={viewMode === 'unified'}
                    title={t('한 컬럼으로 이어서 보기')}
                    onClick={() => onChangeViewMode('unified')}
                  >
                    <RowsIcon size={13} />
                    <span>{t('한 열')}</span>
                  </button>
                  <button
                    type="button"
                    className="inline-flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-[4px] border-0 bg-transparent text-sm font-medium text-ink-muted hover:text-ink-primary aria-pressed:bg-surface aria-pressed:font-semibold aria-pressed:text-ink-primary"
                    aria-pressed={viewMode === 'split'}
                    title={t('변경 전·후를 좌우로 나란히 보기')}
                    onClick={() => onChangeViewMode('split')}
                  >
                    <ColumnsIcon size={13} />
                    <span>{t('나란히')}</span>
                  </button>
                </div>
              </div>

              <div className="my-0.5 h-px bg-border-subtle" />

              <div className="flex flex-col gap-1.5">
                <div className="px-2 pt-0.5 text-xs font-semibold text-ink-faint">
                  {t('테마')}
                </div>
                <div className="flex flex-col gap-px">
                  {THEMES.map((item) => {
                    const active = theme === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={cn(
                          'flex h-8 w-full cursor-pointer items-center gap-2 rounded-sm border-0 bg-transparent px-2 text-left text-sm font-medium text-ink-body hover:bg-surface hover:text-ink-primary',
                          active && 'font-semibold text-ink-primary',
                        )}
                        aria-pressed={active}
                        onClick={() => onChangeTheme(item.id)}
                      >
                        <span
                          className="h-3 w-3 shrink-0 rounded-[3px] border border-border-strong"
                          style={{ backgroundColor: item.swatch }}
                          aria-hidden="true"
                        />
                        <span>{item.label}</span>
                        {active && <CheckIcon size={13} className="ml-auto text-accent" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="mx-1 h-[18px] w-px bg-border max-[960px]:hidden" aria-hidden="true" />

        {!switchingTargetLabel && session.meta.kind === 'github-pr' && (() => {
          const upperState = prState?.toUpperCase();
          return (
            <Button
              variant="ghost"
              className={cn(
                'max-[960px]:px-2',
                upperState === 'MERGED'
                  ? 'bg-merged-soft text-merged hover:bg-merged-soft hover:text-merged'
                  : upperState === 'CLOSED'
                    ? 'bg-danger-soft text-danger hover:bg-danger-soft hover:text-danger'
                    : 'text-ink-muted hover:text-ink-primary',
              )}
              aria-label={t('PR 상태 및 머지')}
              title={t('PR 상태 · CI 체크 · 머지')}
              onClick={onOpenPrStatusDialog}
            >
              <GitMergeIcon size={14} />
              <span className="max-[960px]:hidden">
                {upperState === 'MERGED'
                  ? t('머지됨')
                  : upperState === 'CLOSED'
                    ? t('닫힘')
                    : t('PR · 머지')}
              </span>
            </Button>
          );
        })()}

        <Button
          variant="primary"
          disabled={Boolean(switchingTargetLabel)}
          onClick={onOpenSubmitDialog}
        >
          <CodeReviewIcon size={ICON_SIZE.sm} />
          <span className="max-[960px]:hidden">{t('리뷰 제출')}</span>
          <span className="hidden max-[960px]:inline">{t('제출')}</span>
          {!switchingTargetLabel && commentCount > 0 && (
            <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent-ink px-[5px] font-mono text-xs font-bold text-accent">
              {commentCount}
            </span>
          )}
        </Button>
      </div>
    </header>
  );
}
