import { useLanguage } from '../lib/i18n';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ChevronRightIcon,
  FileCodeIcon,
  FilterIcon,
  GearIcon,
  GitMergeIcon,
  XIcon,
} from '@primer/octicons-react';
import { ICON_SIZE } from './ui';
import { OVERVIEW_GROUP_ID } from './PrOverview';
import type { FeatureGroup, ReviewSession } from '../../shared/types';

interface SidebarRailProps {
  session: ReviewSession;
  activeGroupId: string;
  mobileOpen: boolean;
  isMobileViewport: boolean;
  switchingTargetLabel?: string | null;
  onSelectGroup: (id: string, hunkId?: string) => void;
  onCloseMobile: () => void;
  onOpenSettingsDialog?: () => void;
  onOpenPrStatusDialog?: () => void;
}

export function SidebarRail({
  session,
  activeGroupId,
  mobileOpen,
  isMobileViewport,
  switchingTargetLabel,
  onSelectGroup,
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
    <span className="coverage-line" id={coverageId}>
      <span className="coverage-main">
        <strong>{session.coverage.mappedHunks}/{session.coverage.totalHunks}</strong>{' '}{t('hunks · 매핑')}{' '}<span className="coverage-pct">{coveragePct}%</span>
      </span>
      <span className="coverage-delta">
        <span className="stat-add">+{session.coverage.totalAdditions}</span>
        <span className="stat-del">-{session.coverage.totalDeletions}</span>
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
        className={`group-item${isActive ? ' active' : ''}${
          group.kind === 'noise' ? ' noise' : ''
        }`}
        aria-current={isActive ? 'page' : undefined}
        onClick={() => {
          onSelectGroup(group.id);
          if (mobileOpen) onCloseMobile();
        }}
      >
        <div className="group-item-top">
          <div className="group-title-wrap">
            {group.kind === 'noise' && (
              <FilterIcon size={ICON_SIZE.xs} className="group-check" />
            )}
            <span className="group-item-title">{group.title}</span>
          </div>
          <span className="group-item-count">{total}</span>
        </div>

        <div className="group-item-meta">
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
      {mobileOpen && <div className="rail-backdrop" onClick={onCloseMobile} aria-hidden="true" />}
      <aside
        id="review-navigation"
        ref={railRef}
        className={`rail${mobileOpen ? ' open' : ''}`}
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
        <div className="rail-header">
          <div className="brand-row">
            <span className="brand-name">pr-chapter</span>
            {mobileOpen && (
              <button ref={closeButtonRef} type="button" className="icon-btn rail-close-btn"
                aria-label={t('기능 목록 닫기')} onClick={onCloseMobile}>
                <XIcon size={ICON_SIZE.sm} />
              </button>
            )}
            {!switchingTargetLabel && session.meta.isSynthetic && !mobileOpen && (
              <div className="brand-tags">
                <span className="synthetic-pill">{t('샘플')}</span>
              </div>
            )}
          </div>

          {switchingTargetLabel ? (
            <>
              <h2 className="pr-heading">{switchingTargetLabel}</h2>
              <div className="pr-sub">{t('새 변경 내역 분석 중...')}</div>
            </>
          ) : (
            <>
              <h2 className="pr-heading">{session.meta.title}</h2>

              {showOverview ? (
                <button
                  type="button"
                  className={`rail-overview-btn${isOverviewActive ? ' active' : ''}`}
                  aria-label={t('PR 개요')}
                  aria-describedby={coverageId}
                  aria-current={isOverviewActive ? 'page' : undefined}
                  onClick={() => {
                    onSelectGroup(OVERVIEW_GROUP_ID);
                    if (mobileOpen) onCloseMobile();
                  }}
                >
                  <span className="rail-overview-label">
                    {t('PR 개요')}
                    <ChevronRightIcon size={ICON_SIZE.xs} aria-hidden="true" />
                  </span>
                  {coverageSummary}
                </button>
              ) : (
                <div className="rail-coverage-summary">{coverageSummary}</div>
              )}
            </>
          )}
        </div>

        {switchingTargetLabel ? (
          <div className="rail-list rail-skeleton" aria-hidden="true">
            <span className="skeleton-line" />
            <span className="skeleton-line" />
            <span className="skeleton-line" />
          </div>
        ) : (
          <>
        <div className="rail-tabs" role="group" aria-label={t('목록 보기 방식')}>
          <button
            type="button"
            aria-pressed={railMode === 'feature'}
            className={`rail-tab${railMode === 'feature' ? ' active' : ''}`}
            onClick={() => setRailMode('feature')}
          >
            {t('기능별 {0}', featureGroups.length)}
          </button>
          <button
            type="button"
            aria-pressed={railMode === 'file'}
            className={`rail-tab${railMode === 'file' ? ' active' : ''}`}
            onClick={() => setRailMode('file')}
          >
            {t('파일별 {0}', fileEntries.length)}
          </button>
        </div>

        <nav className="rail-list">
          {railMode === 'feature' ? (
            <>
              {featureGroups.map(renderItem)}
              {noiseGroups.length > 0 && (
                <>
                  <hr className="rail-divider" />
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
                  className={`file-item${activeGroupId === file.groupId ? ' in-active-group' : ''}`}
                  onClick={() => {
                    onSelectGroup(file.groupId, file.firstHunkId);
                    if (mobileOpen) onCloseMobile();
                  }}
                >
                  <div className="file-item-top">
                    <span className="file-item-name" title={file.filePath}>
                      <FileCodeIcon size={ICON_SIZE.xs} className="shrink-0 text-ink-muted" />
                      {name}
                    </span>
                    <span className="hunk-delta">
                      <span className="stat-add">+{file.additions}</span>
                      <span className="stat-del">-{file.deletions}</span>
                    </span>
                  </div>
                  <div className="file-item-meta">
                    <span className="file-item-dir">{file.filePath}</span>
                    <span className="file-group-label">{file.groupTitle}</span>
                  </div>
                </button>
              );
            })
          )}
        </nav>
          </>
        )}

        <div className="rail-footer">
          <div className="rail-footer-bar">
            <div className="rail-footer-actions">
              {!switchingTargetLabel && session.meta.kind === 'github-pr' && onOpenPrStatusDialog && (
                <button
                  type="button"
                  className="rail-util-btn rail-mobile-only"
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
                  className="rail-util-btn"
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
