import { useLanguage } from '../lib/i18n';
import { useEffect, useRef, useState } from 'react';
import {
  CheckIcon,
  ChevronDownIcon,
  ColumnsIcon,
  CommentIcon,
  GitCommitIcon,
  GitMergeIcon,
  RowsIcon,
  SearchIcon,
  SlidersIcon,
  ThreeBarsIcon,
} from '@primer/octicons-react';
import { ICON_SIZE } from './ui';
import type { ReviewSession, ThemeId, ViewMode } from '../../shared/types';

interface TopBarProps {
  session: ReviewSession;
  theme: ThemeId;
  viewMode: ViewMode;
  commentCount: number;
  deltaCount: number;
  deltaOnly: boolean;
  switchingTargetLabel?: string | null;
  onChangeTheme: (theme: ThemeId) => void;
  onChangeViewMode: (mode: ViewMode) => void;
  onToggleDeltaOnly: () => void;
  onOpenSourceDialog: () => void;
  onOpenPalette: () => void;
  onOpenSubmitDialog: () => void;
  onOpenPrStatusDialog: () => void;
  onToggleMobileRail: () => void;
  mobileRailTriggerRef: React.Ref<HTMLButtonElement>;
  mobileRailOpen: boolean;
}

const THEMES: Array<{ id: ThemeId; label: string; swatch: string }> = [
  { id: 'one-dark', label: 'One Dark', swatch: '#282c34' },
  { id: 'github-dimmed', label: 'GitHub Dimmed', swatch: '#191e24' },
  { id: 'github-dark', label: 'GitHub Dark', swatch: '#090c10' },
  { id: 'github-light', label: 'GitHub Light', swatch: '#ffffff' },
  { id: 'one-light', label: 'One Light', swatch: '#fafafa' },
];

export function TopBar({
  session,
  theme,
  viewMode,
  commentCount,
  deltaCount,
  deltaOnly,
  switchingTargetLabel,
  onChangeTheme,
  onChangeViewMode,
  onToggleDeltaOnly,
  onOpenSourceDialog,
  onOpenPalette,
  onOpenSubmitDialog,
  onOpenPrStatusDialog,
  onToggleMobileRail,
  mobileRailTriggerRef,
  mobileRailOpen,
}: TopBarProps) {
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

  const cleanRepoName = session.meta.repoName.replace(/\s*\(demo\)\s*$/i, '');
  const currentRefLabel =
    session.meta.kind === 'github-pr' && session.meta.prNumber
      ? `#${session.meta.prNumber}`
      : session.meta.kind === 'demo'
        ? t('샘플')
        : t('로컬');
  const branchHint =
    session.meta.baseRef && session.meta.headRef
      ? `${session.meta.headRef} → ${session.meta.baseRef}`
      : session.meta.subtitle;

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          ref={mobileRailTriggerRef}
          className="mobile-menu-btn"
          aria-controls="review-navigation"
          aria-expanded={mobileRailOpen}
          aria-label={t('기능 목록 열기')}
          onClick={onToggleMobileRail}
        >
          <ThreeBarsIcon size={ICON_SIZE.md} />
        </button>

        <button
          type="button"
          className="btn pr-switcher-btn"
          onClick={onOpenSourceDialog}
          title={
            switchingTargetLabel
              ? t('{0} 분석 중 · 클릭해서 PR 또는 소스 변경', switchingTargetLabel)
              : t('{0} · {1} {2}\n{3}\n클릭해서 PR 또는 소스 변경', cleanRepoName, currentRefLabel, session.meta.title, branchHint)
          }
        >
          {switchingTargetLabel ? (
            <span className="pr-switcher-num">{switchingTargetLabel}</span>
          ) : (
            <>
              <span className="pr-switcher-repo">{cleanRepoName}</span>
              <span className="pr-switcher-slash" aria-hidden="true">/</span>
              <span className="pr-switcher-num">{currentRefLabel}</span>
            </>
          )}
          <ChevronDownIcon
            size={ICON_SIZE.xs}
            className="pr-switcher-chevron"
          />
        </button>

        {!switchingTargetLabel && session.meta.headRef && session.meta.baseRef && (
          <div
            className="topbar-branch-flow"
            title={`${session.meta.headRef} → ${session.meta.baseRef}`}
          >
            <span className="pr-branch-chip">{session.meta.headRef}</span>
            <span className="pr-branch-arrow" aria-hidden="true">→</span>
            <span className="pr-branch-chip target">{session.meta.baseRef}</span>
          </div>
        )}

      </div>

      <div className="topbar-right">
        {!switchingTargetLabel && deltaCount > 0 && (
          <button
            type="button"
            className={`btn btn-ghost delta-toggle-btn${deltaOnly ? ' active' : ''}`}
            aria-pressed={deltaOnly}
            aria-label={t('새 변경 {0}건만 보기', deltaCount)}
            onClick={onToggleDeltaOnly}
            title={t('지난번 확인한 이후 새로 바뀐 블록만 보기')}
          >
            <GitCommitIcon size={ICON_SIZE.sm} />
            <span className="btn-label-long">{t('새 변경 {0}', deltaCount)}</span>
          </button>
        )}

        <button
          type="button"
          className="btn btn-ghost topbar-search-btn"
          onClick={onOpenPalette}
          disabled={Boolean(switchingTargetLabel)}
          aria-label={t('빠른 검색')}
          title={t('빠른 검색 (⌘K)')}
        >
          <SearchIcon size={14} />
          <span className="btn-label-long">{t('검색')}</span>
          <span className="shortcut-hint btn-label-long">⌘K</span>
        </button>

        <div className="popover-anchor" ref={popoverRef}>
          <button
            type="button"
            className="btn btn-ghost"
            aria-haspopup="menu"
            aria-expanded={displayMenuOpen}
            aria-label={t('화면 설정')}
            title={t('Diff 보기 모드 및 테마')}
            onClick={() => setDisplayMenuOpen((v) => !v)}
          >
            <SlidersIcon size={ICON_SIZE.sm} />
            <span className="btn-label-long">{t('화면')}</span>
          </button>

          {displayMenuOpen && (
            <div className="settings-popover" role="menu" aria-label={t('화면 설정')}>
              <div className="popover-section">
                <div className="popover-label">{t('Diff 보기')}</div>
                <div className="popover-segmented">
                  <button
                    type="button"
                    className="popover-seg-btn"
                    aria-pressed={viewMode === 'unified'}
                    title={t('한 컬럼으로 이어서 보기')}
                    onClick={() => onChangeViewMode('unified')}
                  >
                    <RowsIcon size={13} />
                    <span>{t('한 열')}</span>
                  </button>
                  <button
                    type="button"
                    className="popover-seg-btn"
                    aria-pressed={viewMode === 'split'}
                    title={t('변경 전·후를 좌우로 나란히 보기')}
                    onClick={() => onChangeViewMode('split')}
                  >
                    <ColumnsIcon size={13} />
                    <span>{t('나란히')}</span>
                  </button>
                </div>
              </div>

              <div className="popover-divider" />

              <div className="popover-section">
                <div className="popover-label">{t('테마')}</div>
                <div className="popover-theme-list">
                  {THEMES.map((t) => {
                    const active = theme === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        className={`popover-menu-item${active ? ' active' : ''}`}
                        aria-pressed={active}
                        onClick={() => onChangeTheme(t.id)}
                      >
                        <span
                          className="popover-swatch"
                          style={{ backgroundColor: t.swatch }}
                          aria-hidden="true"
                        />
                        <span>{t.label}</span>
                        {active && (
                          <CheckIcon
                            size={13}
                            className="ml-auto text-accent"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="topbar-sep" aria-hidden="true" />

        {!switchingTargetLabel && session.meta.kind === 'github-pr' && (
          <button
            type="button"
            className="btn btn-ghost topbar-pr-status-btn"
            aria-label={t('PR 상태 및 머지')}
            title={t('PR 상태 · CI 체크 · 머지')}
            onClick={onOpenPrStatusDialog}
          >
            <GitMergeIcon size={14} />
            <span className="btn-label-long">{t('PR · 머지')}</span>
          </button>
        )}

        <button
          type="button"
          className="btn btn-primary"
          disabled={Boolean(switchingTargetLabel)}
          onClick={onOpenSubmitDialog}
        >
          <CommentIcon size={ICON_SIZE.sm} />
          <span className="btn-label-long">{t('리뷰 제출')}</span>
          <span className="btn-label-short">{t('제출')}</span>
          {!switchingTargetLabel && commentCount > 0 && (
            <span className="comment-count-badge">{commentCount}</span>
          )}
        </button>
      </div>
    </header>
  );
}
