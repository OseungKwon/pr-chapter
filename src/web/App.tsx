import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CommentSide,
  DiffHunk,
  DiffLine,
  HunkLayer,
  InlineCommentDraft,
  ReviewSession,
  ThemeId,
  ViewMode,
} from '../shared/types';
import {
  loadComments,
  loadReviewedGroups,
  loadSavedTheme,
  loadViewMode,
  saveComments,
  saveReviewedGroups,
  saveTheme,
  saveViewMode,
} from './lib/storage';
import { SidebarRail } from './components/SidebarRail';
import { TopBar } from './components/TopBar';
import { FeatureBrief } from './components/FeatureBrief';
import { HunkCard } from './components/HunkCard';
import { CollapsibleDrawer } from './components/CollapsibleDrawer';
import { SourceDialog } from './components/SourceDialog';
import { CommandPalette } from './components/CommandPalette';
import { ReviewSubmitDialog } from './components/ReviewSubmitDialog';

export function App() {
  const [session, setSession] = useState<ReviewSession | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemeId>(() => loadSavedTheme());
  const [viewMode, setViewMode] = useState<ViewMode>(() => loadViewMode());
  const [activeGroupId, setActiveGroupId] = useState<string>('');
  const [selectedLayer, setSelectedLayer] = useState<HunkLayer | 'all'>('all');
  const [testsOpen, setTestsOpen] = useState(false);
  const [reviewedIds, setReviewedIds] = useState<Set<string>>(new Set());
  const [comments, setComments] = useState<InlineCommentDraft[]>([]);
  const [sourceDialogOpen, setSourceDialogOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [submitDialogOpen, setSubmitDialogOpen] = useState(false);
  const [mobileRailOpen, setMobileRailOpen] = useState(false);
  const readingScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    saveTheme(theme);
  }, [theme]);

  useEffect(() => {
    saveViewMode(viewMode);
  }, [viewMode]);

  const applySession = useCallback((next: ReviewSession) => {
    setSession(next);
    const firstId = next.groups[0]?.id ?? '';
    setActiveGroupId(firstId);
    setSelectedLayer('all');
    setTestsOpen(false);
    setReviewedIds(loadReviewedGroups(next.id));
    setComments(loadComments(next.diffHash || next.id));
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/session')
      .then(async (res) => {
        if (!res.ok) throw new Error(`세션을 불러오지 못했습니다 (${res.status})`);
        return (await res.json()) as ReviewSession;
      })
      .then((data) => {
        if (active) applySession(data);
      })
      .catch((err) => {
        if (active) {
          setLoadError(err instanceof Error ? err.message : '로컬 서버 연결에 실패했습니다.');
        }
      });
    return () => {
      active = false;
    };
  }, [applySession]);

  const activeGroup = useMemo(() => {
    if (!session) return null;
    return session.groups.find((g) => g.id === activeGroupId) ?? session.groups[0] ?? null;
  }, [session, activeGroupId]);

  const handleSelectGroup = useCallback(
    (id: string, hunkId?: string) => {
      setActiveGroupId(id);
      setSelectedLayer('all');

      if (hunkId && session) {
        const targetGroup = session.groups.find((g) => g.id === id);
        if (targetGroup?.testHunkIds.includes(hunkId)) {
          setTestsOpen(true);
        } else {
          setTestsOpen(false);
        }
        requestAnimationFrame(() => {
          document.getElementById(hunkId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      } else {
        setTestsOpen(false);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [session],
  );

  const handleToggleReviewed = useCallback(() => {
    if (!session || !activeGroup || activeGroup.kind !== 'feature') return;
    setReviewedIds((prev) => {
      const next = new Set(prev);
      if (next.has(activeGroup.id)) {
        next.delete(activeGroup.id);
      } else {
        next.add(activeGroup.id);
      }
      saveReviewedGroups(session.id, next);
      return next;
    });
  }, [session, activeGroup]);

  const persistComments = useCallback(
    (updater: (prev: InlineCommentDraft[]) => InlineCommentDraft[]) => {
      if (!session) return;
      const key = session.diffHash || session.id;
      setComments((prev) => {
        const next = updater(prev);
        saveComments(key, next);
        return next;
      });
    },
    [session],
  );

  const handleAddComment = useCallback(
    (payload: {
      hunkId: string;
      filePath: string;
      side: CommentSide;
      line: number;
      startSide?: CommentSide;
      startLine?: number;
      body: string;
    }) => {
      persistComments((prev) => [
        ...prev,
        {
          id: `c-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          hunkId: payload.hunkId,
          filePath: payload.filePath,
          side: payload.side,
          line: payload.line,
          startSide: payload.startSide,
          startLine: payload.startLine,
          body: payload.body,
          createdAt: new Date().toISOString(),
        },
      ]);
    },
    [persistComments],
  );

  const handleUpdateComment = useCallback(
    (id: string, body: string) => {
      persistComments((prev) => prev.map((c) => (c.id === id ? { ...c, body } : c)));
    },
    [persistComments],
  );

  const handleDeleteComment = useCallback(
    (id: string) => {
      persistComments((prev) => prev.filter((c) => c.id !== id));
    },
    [persistComments],
  );

  const handleExpandContext = useCallback(
    async (hunkId: string, direction: 'up' | 'down') => {
      if (!session) return;
      const hunk = session.hunks[hunkId];
      if (!hunk || hunk.lines.length === 0) return;

      const step = 20;
      let start: number;
      let end: number;

      if (direction === 'up') {
        const firstLine = hunk.lines[0].newLine ?? hunk.lines[0].oldLine ?? hunk.newStart;
        if (firstLine <= 1) return;
        end = firstLine - 1;
        start = Math.max(1, end - step + 1);
      } else {
        const last = hunk.lines[hunk.lines.length - 1];
        const lastLine = last.newLine ?? last.oldLine ?? hunk.newStart + hunk.newLines;
        start = lastLine + 1;
        end = start + step - 1;
      }

      const qs = new URLSearchParams({
        path: hunk.filePath,
        start: String(start),
        end: String(end),
      });
      const res = await fetch(`/api/file-context?${qs.toString()}`);
      if (!res.ok) return;
      const data = (await res.json()) as { lines: DiffLine[]; totalLines: number };
      if (!data.lines || data.lines.length === 0) return;

      setSession((prev) => {
        if (!prev) return prev;
        const target = prev.hunks[hunkId];
        if (!target) return prev;
        const nextLines =
          direction === 'up' ? [...data.lines, ...target.lines] : [...target.lines, ...data.lines];
        return {
          ...prev,
          hunks: {
            ...prev.hunks,
            [hunkId]: {
              ...target,
              lines: nextLines,
            },
          },
        };
      });
    },
    [session],
  );

  // Global keyboard shortcuts
  useEffect(() => {
    if (!session) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const isInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }

      if (sourceDialogOpen || paletteOpen || submitDialogOpen || isInput) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const idx = session.groups.findIndex((g) => g.id === activeGroup?.id);
      if (e.key === '/') {
        e.preventDefault();
        setPaletteOpen(true);
      } else if (e.key === 'j' && idx >= 0 && idx < session.groups.length - 1) {
        e.preventDefault();
        handleSelectGroup(session.groups[idx + 1].id);
      } else if (e.key === 'k' && idx > 0) {
        e.preventDefault();
        handleSelectGroup(session.groups[idx - 1].id);
      } else if (e.key === 'r') {
        e.preventDefault();
        handleToggleReviewed();
      } else if (e.key === 't') {
        e.preventDefault();
        setTestsOpen((v) => !v);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    session,
    activeGroup,
    sourceDialogOpen,
    paletteOpen,
    submitDialogOpen,
    handleSelectGroup,
    handleToggleReviewed,
  ]);

  const handleReanalyze = async (payload: {
    source: 'current' | 'pr' | 'git' | 'demo';
    prRef?: string;
    base?: string;
    engine: 'auto' | 'claude' | 'gemini' | 'codex' | 'none';
    noCache: boolean;
  }) => {
    const res = await fetch('/api/reanalyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as ReviewSession & { error?: string };
    if (!res.ok) {
      throw new Error(data.error ?? '재분석에 실패했습니다.');
    }
    applySession(data);
  };

  if (loadError) {
    return (
      <div className="reading-scroll">
        <div className="reading-inner">
          <div className="error-banner">{loadError}</div>
        </div>
      </div>
    );
  }

  if (!session || !activeGroup) {
    return (
      <div className="reading-scroll">
        <div className="reading-inner">
          <div className="empty-state">변경 내역을 불러오는 중입니다...</div>
        </div>
      </div>
    );
  }

  const resolveHunks = (ids: string[]): DiffHunk[] =>
    ids.map((id) => session.hunks[id]).filter((h): h is DiffHunk => Boolean(h));

  const logicHunks = resolveHunks(activeGroup.logicHunkIds);
  const testHunks = resolveHunks(activeGroup.testHunkIds);
  const noiseHunks = resolveHunks(activeGroup.noiseHunkIds);

  const visibleLogicHunks =
    selectedLayer === 'all'
      ? logicHunks
      : logicHunks.filter((h) => h.layer === selectedLayer);

  const handleJumpToTests = () => {
    setTestsOpen(true);
    requestAnimationFrame(() => {
      document.getElementById('tests-drawer')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const handleJumpToComment = (comment: InlineCommentDraft) => {
    const ownerGroup = session.groups.find(
      (g) =>
        g.logicHunkIds.includes(comment.hunkId) ||
        g.testHunkIds.includes(comment.hunkId) ||
        g.noiseHunkIds.includes(comment.hunkId),
    );
    if (ownerGroup) {
      handleSelectGroup(ownerGroup.id, comment.hunkId);
    }
  };

  return (
    <div className="workbench">
      <SidebarRail
        session={session}
        activeGroupId={activeGroup.id}
        reviewedIds={reviewedIds}
        mobileOpen={mobileRailOpen}
        onSelectGroup={handleSelectGroup}
        onCloseMobile={() => setMobileRailOpen(false)}
      />

      <div className="main-pane">
        <TopBar
          session={session}
          theme={theme}
          viewMode={viewMode}
          commentCount={comments.length}
          activeGroupReviewed={reviewedIds.has(activeGroup.id)}
          isFeatureGroup={activeGroup.kind === 'feature'}
          onChangeTheme={setTheme}
          onChangeViewMode={setViewMode}
          onToggleReviewed={handleToggleReviewed}
          onOpenSourceDialog={() => setSourceDialogOpen(true)}
          onOpenPalette={() => setPaletteOpen(true)}
          onOpenSubmitDialog={() => setSubmitDialogOpen(true)}
          onToggleMobileRail={() => setMobileRailOpen((v) => !v)}
        />

        <main className="reading-scroll" ref={readingScrollRef}>
          <div className="reading-inner">
            <FeatureBrief
              group={activeGroup}
              logicHunks={logicHunks}
              testCount={testHunks.length}
              selectedLayer={selectedLayer}
              onSelectLayer={setSelectedLayer}
              onJumpToTests={handleJumpToTests}
            />

            {activeGroup.kind === 'noise' ? (
              noiseHunks.length > 0 ? (
                noiseHunks.map((h) => (
                  <HunkCard
                    key={h.id}
                    hunk={h}
                    viewMode={viewMode}
                    comments={comments.filter((c) => c.hunkId === h.id)}
                    symbolNotes={session.symbolNotes}
                    onAddComment={handleAddComment}
                    onUpdateComment={handleUpdateComment}
                    onDeleteComment={handleDeleteComment}
                    onExpandContext={handleExpandContext}
                  />
                ))
              ) : (
                <div className="empty-state">분리된 노이즈 변경이 없습니다.</div>
              )
            ) : (
              <>
                {visibleLogicHunks.length > 0 ? (
                  visibleLogicHunks.map((h) => (
                    <HunkCard
                      key={h.id}
                      hunk={h}
                      viewMode={viewMode}
                      comments={comments.filter((c) => c.hunkId === h.id)}
                      symbolNotes={session.symbolNotes}
                      onAddComment={handleAddComment}
                      onUpdateComment={handleUpdateComment}
                      onDeleteComment={handleDeleteComment}
                      onExpandContext={handleExpandContext}
                    />
                  ))
                ) : (
                  <div className="empty-state">
                    이 계층에는 변경 블록이 없습니다. 상단에서 전체를 선택해 확인하세요.
                  </div>
                )}

                <CollapsibleDrawer
                  id="tests-drawer"
                  title={`관련 테스트 ${testHunks.length}개 블록`}
                  hunks={testHunks}
                  open={testsOpen}
                  viewMode={viewMode}
                  comments={comments}
                  symbolNotes={session.symbolNotes}
                  onToggle={() => setTestsOpen((v) => !v)}
                  onAddComment={handleAddComment}
                  onUpdateComment={handleUpdateComment}
                  onDeleteComment={handleDeleteComment}
                  onExpandContext={handleExpandContext}
                />
              </>
            )}
          </div>
        </main>
      </div>

      <SourceDialog
        open={sourceDialogOpen}
        session={session}
        onClose={() => setSourceDialogOpen(false)}
        onApply={handleReanalyze}
      />

      <CommandPalette
        open={paletteOpen}
        session={session}
        onClose={() => setPaletteOpen(false)}
        onSelect={handleSelectGroup}
      />

      <ReviewSubmitDialog
        open={submitDialogOpen}
        session={session}
        comments={comments}
        onClose={() => setSubmitDialogOpen(false)}
        onDeleteComment={handleDeleteComment}
        onJumpToComment={handleJumpToComment}
        onSubmitted={() => {
          persistComments(() => []);
        }}
      />
    </div>
  );
}
