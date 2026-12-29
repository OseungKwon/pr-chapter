import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Columns2,
  FolderGit2,
  GitCommitHorizontal,
  GitMerge,
  GitPullRequest,
  Loader2,
  Menu,
  MessageSquare,
  Rows2,
  Search,
  Settings2,
  SlidersHorizontal,
} from 'lucide-react';
import type { ReviewSession, ThemeId, ViewMode } from '../../shared/types';

interface TopBarProps {
  session: ReviewSession;
  theme: ThemeId;
  viewMode: ViewMode;
  commentCount: number;
  deltaCount: number;
  deltaOnly: boolean;
  activeGroupReviewed: boolean;
  isFeatureGroup: boolean;
  analyzingLabel?: string | null;
  onChangeTheme: (theme: ThemeId) => void;
  onChangeViewMode: (mode: ViewMode) => void;
  onToggleDeltaOnly: () => void;
  onMarkDeltaSeen: () => void;
  onToggleReviewed: () => void;
  onOpenSourceDialog: () => void;
  onOpenPalette: () => void;
  onOpenSubmitDialog: () => void;
  onOpenPrStatusDialog: () => void;
  onToggleMobileRail: () => void;
}

const THEMES: Array<{ id: ThemeId; label: string; swatch: string }> = [
  { id: 'one-dark', label: 'One Dark', swatch: '#1c2029' },
  { id: 'github-dimmed', label: 'GitHub Dimmed', swatch: '#22272e' },
  { id: 'github-dark', label: 'GitHub Dark', swatch: '#090c10' },
  { id: 'github-light', label: 'GitHub Light', swatch: '#ffffff' },
  { id: 'one-light', label: 'One Light', swatch: '#f0f1f4' },
];

export function TopBar({
  session,
  theme,
  viewMode,
  commentCount,
  deltaCount,
  deltaOnly,
  activeGroupReviewed,
  isFeatureGroup,
  analyzingLabel,
  onChangeTheme,
  onChangeViewMode,
  onToggleDeltaOnly,
  onMarkDeltaSeen,
  onToggleReviewed,
  onOpenSourceDialog,
  onOpenPalette,
  onOpenSubmitDialog,
  onOpenPrStatusDialog,
  onToggleMobileRail,
}: TopBarProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!settingsOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setSettingsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSettingsOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [settingsOpen]);

  const cleanRepoName = session.meta.repoName.replace(/\s*\(demo\)\s*$/i, '');

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="mobile-menu-btn"
          aria-label="기능 목록 열기"
          onClick={onToggleMobileRail}
        >
          <Menu size={16} strokeWidth={1.75} />
        </button>

        <span className="repo-title" title={session.meta.repoName}>
          <FolderGit2 size={14} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} />
          <span>{cleanRepoName}</span>
        </span>

        <button
          type="button"
          className="btn pr-list-trigger"
          onClick={onOpenSourceDialog}
          title="열린 PR 목록 보기 및 소스 변경"
        >
          <GitPullRequest size={13} strokeWidth={1.85} />
          <span>PR 목록</span>
          <ChevronDown size={13} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} />
        </button>

        {analyzingLabel && (
          <span className="analyzing-pill" role="status" aria-live="polite">
            <Loader2 size={12} strokeWidth={2.2} className="spin" />
            <span>{analyzingLabel}</span>
          </span>
        )}
      </div>

      <div className="topbar-right">
        {deltaCount > 0 && (
          <button
            type="button"
            className={`btn btn-ghost delta-toggle-btn${deltaOnly ? ' active' : ''}`}
            aria-pressed={deltaOnly}
            onClick={onToggleDeltaOnly}
            title="이전 리뷰 기준점 이후 새로 변경된 블록만 보기"
          >
            <GitCommitHorizontal size={14} strokeWidth={1.75} />
            <span className="btn-label-long">새 변경 {deltaCount}</span>
          </button>
        )}

        <button
          type="button"
          className="btn btn-ghost topbar-search-btn"
          onClick={onOpenPalette}
          aria-label="빠른 검색"
        >
          <Search size={14} strokeWidth={1.75} />
          <span className="btn-label-long">검색</span>
          <span className="shortcut-hint btn-label-long">⌘K</span>
        </button>

        <div className="popover-anchor" ref={popoverRef}>
          <button
            type="button"
            className="btn btn-ghost"
            aria-haspopup="menu"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen((v) => !v)}
          >
            <Settings2 size={14} strokeWidth={1.75} />
            <span className="btn-label-long">보기 설정</span>
          </button>

          {settingsOpen && (
            <div className="settings-popover" role="menu" aria-label="보기 및 분석 설정">
              <div className="popover-section">
                <div className="popover-label">Diff 보기</div>
                <div className="popover-segmented">
                  <button
                    type="button"
                    className="popover-seg-btn"
                    aria-pressed={viewMode === 'unified'}
                    onClick={() => onChangeViewMode('unified')}
                  >
                    <Rows2 size={13} strokeWidth={1.75} />
                    <span>Unified</span>
                  </button>
                  <button
                    type="button"
                    className="popover-seg-btn"
                    aria-pressed={viewMode === 'split'}
                    onClick={() => onChangeViewMode('split')}
                  >
                    <Columns2 size={13} strokeWidth={1.75} />
                    <span>Split</span>
                  </button>
                </div>
              </div>

              <div className="popover-divider" />

              <div className="popover-section">
                <div className="popover-label">테마</div>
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
                          <Check
                            size={13}
                            strokeWidth={2.2}
                            style={{ marginLeft: 'auto', color: 'var(--accent)' }}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="popover-divider" />

              <button
                type="button"
                className="popover-menu-item"
                onClick={() => {
                  setSettingsOpen(false);
                  onOpenSourceDialog();
                }}
              >
                <SlidersHorizontal size={13} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} />
                <span>소스 · AI CLI 변경</span>
              </button>

              {deltaCount > 0 && (
                <button
                  type="button"
                  className="popover-menu-item"
                  onClick={() => {
                    setSettingsOpen(false);
                    onMarkDeltaSeen();
                  }}
                >
                  <GitCommitHorizontal size={13} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} />
                  <span>현재 시점을 재리뷰 기준점으로 저장</span>
                </button>
              )}
            </div>
          )}
        </div>

        <div className="topbar-sep" aria-hidden="true" />

        {session.meta.kind === 'github-pr' && (
          <button type="button" className="btn btn-ghost" onClick={onOpenPrStatusDialog}>
            <GitMerge size={14} strokeWidth={1.75} />
            <span className="btn-label-long">PR · 머지</span>
          </button>
        )}

        <button
          type="button"
          className="btn"
          onClick={onOpenSubmitDialog}
        >
          <MessageSquare size={14} strokeWidth={1.75} />
          <span className="btn-label-long">리뷰 제출</span>
          {commentCount > 0 && <span className="comment-count-badge">{commentCount}</span>}
        </button>

        {isFeatureGroup && (
          <button
            type="button"
            className={`btn review-toggle-btn ${activeGroupReviewed ? 'btn-done' : 'btn-primary'}`}
            onClick={onToggleReviewed}
          >
            <Check size={14} strokeWidth={2.1} />
            <span className="btn-label-long">
              {activeGroupReviewed ? '리뷰 완료됨' : '이 기능 리뷰 완료'}
            </span>
            <span className="btn-label-short">
              {activeGroupReviewed ? '완료됨' : '완료'}
            </span>
          </button>
        )}
      </div>
    </header>
  );
}
