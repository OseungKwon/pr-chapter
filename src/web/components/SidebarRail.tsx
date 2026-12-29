import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  FileCode2,
  Filter,
  GitPullRequest,
  Layers,
} from 'lucide-react';
import type { FeatureGroup, ReviewSession } from '../../shared/types';

interface SidebarRailProps {
  session: ReviewSession;
  activeGroupId: string;
  reviewedIds: Set<string>;
  mobileOpen: boolean;
  onSelectGroup: (id: string, hunkId?: string) => void;
  onCloseMobile: () => void;
}

export function SidebarRail({
  session,
  activeGroupId,
  reviewedIds,
  mobileOpen,
  onSelectGroup,
  onCloseMobile,
}: SidebarRailProps) {
  const [railMode, setRailMode] = useState<'feature' | 'file'>('feature');

  const featureGroups = session.groups.filter((g) => g.kind === 'feature');
  const noiseGroups = session.groups.filter((g) => g.kind === 'noise');
  const coveragePct =
    session.coverage.totalHunks === 0
      ? 100
      : Math.round((session.coverage.mappedHunks / session.coverage.totalHunks) * 100);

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
            groupTitle: g.kind === 'noise' ? '노이즈' : g.title,
            firstHunkId: hid,
            hunkCount: 1,
            additions: h.additions,
            deletions: h.deletions,
          });
        }
      }
    }

    return Array.from(map.values()).sort((a, b) => a.filePath.localeCompare(b.filePath));
  }, [session]);

  const renderItem = (group: FeatureGroup) => {
    const isActive = group.id === activeGroupId;
    const isReviewed = reviewedIds.has(group.id);
    const total =
      group.logicHunkIds.length + group.testHunkIds.length + group.noiseHunkIds.length;

    return (
      <button
        key={group.id}
        type="button"
        className={`group-item${isActive ? ' active' : ''}${isReviewed ? ' reviewed' : ''}${
          group.kind === 'noise' ? ' noise' : ''
        }`}
        aria-current={isActive ? 'page' : undefined}
        onClick={() => {
          onSelectGroup(group.id);
          onCloseMobile();
        }}
      >
        <div className="group-item-top">
          <div className="group-title-wrap">
            {group.kind === 'noise' ? (
              <Filter size={13} strokeWidth={1.75} className="group-check" />
            ) : isReviewed ? (
              <CheckCircle2 size={14} strokeWidth={1.85} className="group-check" />
            ) : (
              <Circle size={14} strokeWidth={1.6} className="group-check" />
            )}
            <span className="group-item-title">{group.title}</span>
          </div>
          <span className="group-item-count">{total}</span>
        </div>

        <div className="group-item-meta">
          {group.kind === 'noise' ? (
            <span>자동 분리됨</span>
          ) : (
            <span>
              로직 {group.logicHunkIds.length}
              {group.testHunkIds.length > 0 ? ` · 테스트 ${group.testHunkIds.length}` : ''}
            </span>
          )}
        </div>
      </button>
    );
  };

  return (
    <>
      {mobileOpen && <div className="rail-backdrop" onClick={onCloseMobile} aria-hidden="true" />}
      <aside className={`rail${mobileOpen ? ' open' : ''}`} aria-label="기능별 변경 목록">
        <div className="rail-header">
          <div className="brand-row">
            <span className="brand-name">
              <Layers size={14} strokeWidth={1.85} />
              pr-lens
            </span>
            <div className="brand-tags">
              {session.cached && <span className="cache-pill">캐시</span>}
              {session.meta.isSynthetic && <span className="synthetic-pill">샘플</span>}
            </div>
          </div>

          <h2 className="pr-heading">{session.meta.title}</h2>
          <div className="pr-sub" title={session.meta.subtitle}>
            <GitPullRequest
              size={11}
              strokeWidth={1.75}
              style={{ verticalAlign: '-1px', marginRight: 5 }}
            />
            {session.meta.prNumber ? `#${session.meta.prNumber} ` : ''}
            {session.meta.subtitle}
          </div>

          <div className="coverage-line" aria-label="변경 블록 매핑 현황">
            <span className="coverage-main">
              <strong>
                {session.coverage.mappedHunks}/{session.coverage.totalHunks}
              </strong>{' '}
              hunks · <span className="coverage-pct">{coveragePct}%</span>
            </span>
            <span className="coverage-delta">
              <span className="stat-add">+{session.coverage.totalAdditions}</span>
              <span className="stat-del">-{session.coverage.totalDeletions}</span>
            </span>
          </div>
        </div>

        <div className="rail-tabs" role="tablist" aria-label="목록 보기 방식">
          <button
            type="button"
            role="tab"
            aria-selected={railMode === 'feature'}
            className={`rail-tab${railMode === 'feature' ? ' active' : ''}`}
            onClick={() => setRailMode('feature')}
          >
            기능별 {featureGroups.length}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={railMode === 'file'}
            className={`rail-tab${railMode === 'file' ? ' active' : ''}`}
            onClick={() => setRailMode('file')}
          >
            파일별 {fileEntries.length}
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
                    onCloseMobile();
                  }}
                >
                  <div className="file-item-top">
                    <span className="file-item-name" title={file.filePath}>
                      <FileCode2 size={13} strokeWidth={1.75} style={{ flexShrink: 0, color: 'var(--text-muted)' }} />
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

        <div className="rail-footer">
          <div className="rail-footer-row">
            <span>{session.engineLabel}</span>
            <span>
              {featureGroups.filter((g) => reviewedIds.has(g.id)).length}/{featureGroups.length}{' '}
              완료
            </span>
          </div>
          <div className="kbd-hints">
            <span>j/k 이동</span>
            <span>r 완료</span>
            <span>t 테스트</span>
            <span>⌘K 검색</span>
          </div>
        </div>
      </aside>
    </>
  );
}
