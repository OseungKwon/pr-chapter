import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AnalyzeProgressEvent,
  AppSettings,
  CommentSide,
  DiffHunk,
  DiffLine,
  EnvironmentInfo,
  HunkLayer,
  InlineCommentDraft,
  ReviewSession,
  ThemeId,
  ViewMode,
} from '../shared/types';

import {
  loadComments,
  loadSavedTheme,
  loadViewMode,
  saveComments,
  saveTheme,
  saveViewMode,
} from './lib/storage';
import { SidebarRail } from './components/SidebarRail';
import { TopBar } from './components/TopBar';
import { FeatureBrief } from './components/FeatureBrief';
import { HunkCard } from './components/HunkCard';
import { CollapsibleDrawer } from './components/CollapsibleDrawer';
import { SourceDialog } from './components/SourceDialog';
import { SettingsDialog } from './components/SettingsDialog';
import { CommandPalette } from './components/CommandPalette';
import { ReviewSubmitDialog } from './components/ReviewSubmitDialog';
import { PrStatusDialog } from './components/PrStatusDialog';
import { OVERVIEW_GROUP_ID, PrOverview } from './components/PrOverview';
import { AnalyzeProgress, type AnalyzeProgressState } from './components/AnalyzeProgress';

export function App() {
  const [session, setSession] = useState<ReviewSession | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemeId>(() => loadSavedTheme());
  const [viewMode, setViewMode] = useState<ViewMode>(() => loadViewMode());
  const [activeGroupId, setActiveGroupId] = useState<string>('');
  const [selectedLayer, setSelectedLayer] = useState<HunkLayer | 'all'>('all');
  const [testsOpen, setTestsOpen] = useState(false);
  const [comments, setComments] = useState<InlineCommentDraft[]>([]);
  const [sourceDialogOpen, setSourceDialogOpen] = useState(false);
  const [settingsDialogOpen, setSettingsDialogOpen] = useState(false);
  const [envInfo, setEnvInfo] = useState<EnvironmentInfo | null>(null);
  const [envLoading, setEnvLoading] = useState(true);
  const [envError, setEnvError] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppSettings>({
    defaultEngine: 'auto',
    model: '',
    reasoningEffort: 'default',
    useCache: true,
  });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [submitDialogOpen, setSubmitDialogOpen] = useState(false);
  const [prStatusOpen, setPrStatusOpen] = useState(false);
  const [mobileRailOpen, setMobileRailOpen] = useState(false);
  const mobileRailTriggerRef = useRef<HTMLButtonElement>(null);
  const closeMobileRail = useCallback(() => {
    setMobileRailOpen(false);
    requestAnimationFrame(() => {
      if (!document.querySelector('dialog[open]')) {
        mobileRailTriggerRef.current?.focus({ preventScroll: true });
      }
    });
  }, []);
  const [deltaOnly, setDeltaOnly] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(
    () => typeof window !== 'undefined' && window.innerWidth <= 960,
  );
  const [analyzingState, setAnalyzingState] = useState<AnalyzeProgressState | null>(null);
  const [analyzingNow, setAnalyzingNow] = useState(0);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const analyzeRequestRef = useRef<AbortController | null>(null);
  const lastAnalyzeRef = useRef<{
    source: 'current' | 'pr' | 'git' | 'demo';
    prRef?: string;
    base?: string;
    engine?: 'auto' | 'agy' | 'claude' | 'gemini' | 'codex' | 'none';
    model?: string;
    reasoningEffort?: AppSettings['reasoningEffort'];
    noCache?: boolean;
  } | null>(null);
  const readingScrollRef = useRef<HTMLDivElement | null>(null);
  const analyzingStartedAt = analyzingState?.startedAt;
  const isSwitching = analyzingState?.mode === 'switch';
  const switchingTargetLabel = isSwitching ? analyzingState.targetLabel : null;

  useEffect(() => {
    if (analyzingStartedAt === undefined) return;
    const timer = window.setInterval(() => setAnalyzingNow(performance.now()), 1000);
    return () => window.clearInterval(timer);
  }, [analyzingStartedAt]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    saveTheme(theme);
  }, [theme]);

  useEffect(() => {
    saveViewMode(viewMode);
  }, [viewMode]);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 960px)');
    const sync = () => {
      setIsMobileViewport(mq.matches);
      if (!mq.matches) setMobileRailOpen(false);
    };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (switchingTargetLabel) {
      document.title = `${switchingTargetLabel} 분석 중 · pr-chapter`;
      return;
    }
    if (!session) {
      document.title = 'pr-chapter';
      return;
    }
    const prefix =
      session.meta.kind === 'github-pr' && session.meta.prNumber
        ? `#${session.meta.prNumber} `
        : '';
    document.title = `${prefix}${session.meta.title} · pr-chapter`;
  }, [session, switchingTargetLabel]);

  const applySession = useCallback((next: ReviewSession) => {
    setSession(next);
    const firstId = next.groups[0]?.id ?? '';
    setActiveGroupId(firstId);
    setSelectedLayer('all');
    setTestsOpen(false);
    setDeltaOnly(false);
    setComments(loadComments(next.diffHash || next.id));
  }, []);

  const refreshEnvironment = useCallback(async (signal?: AbortSignal) => {
    setEnvLoading(true);
    setEnvError(null);
    try {
      const res = await fetch('/api/environment', { signal });
      if (!res.ok) throw new Error();
      const data = (await res.json()) as EnvironmentInfo;
      if (!signal?.aborted) setEnvInfo(data);
    } catch {
      if (!signal?.aborted) setEnvError('GitHub 계정 상태를 확인하지 못했어요.');
    } finally {
      if (!signal?.aborted) setEnvLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void refreshEnvironment(controller.signal);
    return () => controller.abort();
  }, [refreshEnvironment]);

  useEffect(() => {
    let active = true;
    fetch('/api/settings')
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as AppSettings;
      })
      .then((data) => {
        if (active && data) setSettings(data);
      })
      .catch(() => {
        // fallback to default settings
      });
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

  const isOverviewActive = activeGroupId === OVERVIEW_GROUP_ID;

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
      if (!res.ok) {
        setAnalyzeError('주변 코드 컨텍스트를 불러오지 못했습니다.');
        return;
      }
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
    if (!session || isSwitching || mobileRailOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const isInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }

      if (
        sourceDialogOpen ||
        settingsDialogOpen ||
        paletteOpen ||
        submitDialogOpen ||
        prStatusOpen ||
        isInput
      ) {
        return;
      }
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
      } else if (e.key === 't') {
        e.preventDefault();
        setTestsOpen((v) => !v);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    session,
    isSwitching,
    mobileRailOpen,
    activeGroup,
    sourceDialogOpen,
    settingsDialogOpen,
    paletteOpen,
    submitDialogOpen,
    prStatusOpen,
    handleSelectGroup,
  ]);

  const handleMarkDeltaSeen = async () => {
    const res = await fetch('/api/delta/mark-seen', { method: 'POST' });
    if (!res.ok) return;
    const next = (await res.json()) as ReviewSession;
    setSession(next);
    setDeltaOnly(false);
  };

  const handleReanalyze = async (payload: {
    source: 'current' | 'pr' | 'git' | 'demo';
    prRef?: string;
    base?: string;
    engine?: 'auto' | 'agy' | 'claude' | 'gemini' | 'codex' | 'none';
    model?: string;
    reasoningEffort?: AppSettings['reasoningEffort'];
    noCache?: boolean;
  }) => {
    const resolvedEngine = payload.engine ?? settings.defaultEngine;
    const resolvedPayload = {
      source: payload.source,
      prRef: payload.prRef,
      base: payload.base,
      engine: resolvedEngine,
      model: payload.model ?? settings.model,
      reasoningEffort: payload.reasoningEffort ?? settings.reasoningEffort,
      noCache: payload.noCache ?? !settings.useCache,
    };
    lastAnalyzeRef.current = resolvedPayload;
    setAnalyzeError(null);
    let mode: 'switch' | 'reanalyze' = 'reanalyze';
    let targetLabel = session?.meta.title ?? '현재 변경 내역';

    if (payload.source === 'demo') {
      mode = session?.meta.kind === 'demo' ? 'reanalyze' : 'switch';
      targetLabel = '샘플 데모 PR';
    } else if (payload.source === 'pr') {
      const ref = (payload.prRef ?? '').trim();
      const numMatch = ref.match(/^#?(\d+)$/);
      const isSamePr =
        session?.meta.kind === 'github-pr' &&
        numMatch !== null &&
        String(session.meta.prNumber) === numMatch[1];
      mode = isSamePr ? 'reanalyze' : 'switch';
      const prNumber = numMatch?.[1] ?? ref.match(/\/pull\/(\d+)\/?(?:[?#].*)?$/)?.[1];
      targetLabel = prNumber ? `PR #${prNumber}` : 'GitHub PR';
    } else if (payload.source === 'git') {
      const base = (payload.base ?? '').trim();
      const isSameGit = session?.meta.kind === 'git-diff' && !base;
      mode = isSameGit ? 'reanalyze' : 'switch';
      targetLabel = base ? `${base} 기준 diff` : '로컬 git diff';
    }

    analyzeRequestRef.current?.abort();
    const request = new AbortController();
    analyzeRequestRef.current = request;
    if (mode === 'switch') {
      window.scrollTo({ top: 0, behavior: 'instant' });
      setMobileRailOpen(false);
      setPaletteOpen(false);
      setSubmitDialogOpen(false);
      setPrStatusOpen(false);
    }
    const startedAt = performance.now();
    setAnalyzingNow(startedAt);
    setAnalyzingState({
      targetLabel,
      mode,
      stage: payload.source === 'current' ? 'parse' : 'fetch',
      completedStages: [],
      startedAt,
      stageStartedAt: startedAt,
      receivedBytes: 0,
      logs: [],
    });
    try {
      const res = await fetch('/api/reanalyze/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(resolvedPayload),
        signal: request.signal,
      });
      if (!res.ok || !res.body) {
        throw new Error('재분석 스트림 연결에 실패했습니다.');
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finalSession: ReviewSession | null = null;

      while (true) {
        const { value, done } = await reader.read();
        if (request.signal.aborted) return;
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() ?? '';

        for (const rawEvent of parts) {
          const line = rawEvent
            .split('\n')
            .find((l) => l.startsWith('data:'));
          if (!line) continue;
          const jsonText = line.slice(5).trim();
          if (!jsonText) continue;
          const evt = JSON.parse(jsonText) as AnalyzeProgressEvent;

          if (evt.type === 'progress') {
            const receivedAt = performance.now();
            setAnalyzingState((prev) => {
              if (!prev || prev.startedAt !== startedAt) return prev;
              const stage = evt.stage ?? prev.stage;
              const stageChanged = stage !== prev.stage;
              const nextLogs = evt.logChunk
                ? [...prev.logs.slice(-39), evt.logChunk]
                : prev.logs;
              return {
                ...prev,
                stage,
                completedStages: stageChanged ? [...prev.completedStages, prev.stage] : prev.completedStages,
                stageStartedAt: stageChanged ? receivedAt : prev.stageStartedAt,
                label: evt.label ?? (stageChanged ? undefined : prev.label),
                detail: evt.detail ?? (stageChanged ? undefined : prev.detail),
                receivedBytes:
                  typeof evt.receivedBytes === 'number' ? evt.receivedBytes : prev.receivedBytes,
                logs: nextLogs,
              };
            });
          } else if (evt.type === 'done' && evt.session) {
            finalSession = evt.session;
          } else if (evt.type === 'error') {
            throw new Error(evt.error ?? '재분석에 실패했습니다.');
          }
        }
      }

      if (!finalSession) {
        throw new Error('분석 결과를 받지 못했습니다.');
      }
      applySession(finalSession);
    } catch (err) {
      if (!request.signal.aborted) {
        const message = err instanceof Error ? err.message : '재분석에 실패했습니다.';
        setAnalyzeError(`${targetLabel} 분석 실패. ${message}`);
      }
    } finally {
      if (analyzeRequestRef.current === request) {
        analyzeRequestRef.current = null;
        setAnalyzingState(null);
      }
    }
  };

  const handleRetryAnalysis = () => {
    const lastRequest = lastAnalyzeRef.current;
    if (lastRequest) void handleReanalyze(lastRequest);
  };

  const handleRetryAi = () => {
    const prev = lastAnalyzeRef.current;
    void handleReanalyze({
      source: 'current',
      engine: prev?.engine ?? settings.defaultEngine,
      model: prev?.model ?? settings.model,
      reasoningEffort: prev?.reasoningEffort ?? settings.reasoningEffort,
      noCache: true,
    });
  };

  const handleChangeCwd = async (cwd: string): Promise<EnvironmentInfo> => {
    const res = await fetch('/api/environment', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cwd }),
    });
    const data = (await res.json()) as EnvironmentInfo & { error?: string };
    if (!res.ok) {
      throw new Error(data.error ?? '저장소 경로를 변경하지 못했습니다.');
    }
    setEnvInfo(data);
    setEnvError(null);
    return data;
  };

  const handleSaveSettings = async (next: AppSettings, reanalyze: boolean) => {
    const res = await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
    });
    const data = (await res.json()) as AppSettings & { error?: string };
    if (!res.ok) {
      throw new Error(data.error ?? '설정을 저장하지 못했습니다.');
    }
    setSettings(data);
    if (reanalyze) {
      void handleReanalyze({
        source: 'current',
        engine: data.defaultEngine,
        model: data.model,
        reasoningEffort: data.reasoningEffort,
        noCache: !data.useCache,
      });
    }
  };

  const deltaHunkSet = useMemo(
    () => new Set(session?.delta?.changedHunkIds ?? []),
    [session],
  );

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

  const visibleLogicHunks = logicHunks.filter((h) => {
    if (selectedLayer !== 'all' && h.layer !== selectedLayer) return false;
    if (deltaOnly && !deltaHunkSet.has(h.id)) return false;
    return true;
  });

  const visibleNoiseHunks = deltaOnly
    ? noiseHunks.filter((h) => deltaHunkSet.has(h.id))
    : noiseHunks;

  const visibleTestHunks = deltaOnly
    ? testHunks.filter((h) => deltaHunkSet.has(h.id))
    : testHunks;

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

  const isReanalyzing = analyzingState?.mode === 'reanalyze';
  const effectiveViewMode: ViewMode = isMobileViewport ? 'unified' : viewMode;

  return (
    <div className="workbench">
      <SidebarRail
        session={session}
        activeGroupId={isOverviewActive ? OVERVIEW_GROUP_ID : activeGroup.id}
        mobileOpen={mobileRailOpen && isMobileViewport}
        isMobileViewport={isMobileViewport}
        switchingTargetLabel={switchingTargetLabel}
        onSelectGroup={handleSelectGroup}
        onCloseMobile={closeMobileRail}
        onRetryAi={handleRetryAi}
        onOpenSettingsDialog={() => setSettingsDialogOpen(true)}
        onOpenPrStatusDialog={() => setPrStatusOpen(true)}
      />

      <div className="main-pane" inert={isMobileViewport && mobileRailOpen}>
        <TopBar
          session={session}
          theme={theme}
          viewMode={viewMode}
          commentCount={comments.length}
          deltaCount={deltaHunkSet.size}
          deltaOnly={deltaOnly}
          switchingTargetLabel={switchingTargetLabel}
          onChangeTheme={setTheme}
          onChangeViewMode={setViewMode}
          onToggleDeltaOnly={() => setDeltaOnly((v) => !v)}
          onOpenSourceDialog={() => setSourceDialogOpen(true)}
          onOpenPalette={() => setPaletteOpen(true)}
          onOpenSubmitDialog={() => setSubmitDialogOpen(true)}
          onOpenPrStatusDialog={() => setPrStatusOpen(true)}
          mobileRailTriggerRef={mobileRailTriggerRef}
          mobileRailOpen={isMobileViewport && mobileRailOpen}
          onToggleMobileRail={() => setMobileRailOpen((v) => !v)}
        />

        <main className="reading-scroll" ref={readingScrollRef}>
          {analyzingState && <AnalyzeProgress progress={analyzingState} now={analyzingNow} />}
          {isSwitching ? (
            <div className="reading-inner review-skeleton" aria-hidden="true">
              <div className="review-skeleton-brief">
                <span className="skeleton-line" />
                <span className="skeleton-line" />
                <span className="skeleton-line" />
              </div>
              <div className="review-skeleton-diff">
                <div className="review-skeleton-file">
                  <span className="skeleton-line" />
                </div>
                <div className="review-skeleton-code">
                  <span className="skeleton-line" />
                  <span className="skeleton-line" />
                  <span className="skeleton-line" />
                  <span className="skeleton-line" />
                  <span className="skeleton-line" />
                </div>
              </div>
            </div>
          ) : (
            <div className={`reading-inner${isReanalyzing ? ' is-reanalyzing' : ''}`}>
            {deltaOnly && deltaHunkSet.size > 0 && (
              <div className="delta-filter-bar" role="status">
                <span>
                  이전 확인 이후 새로 바뀐 블록 <strong>{deltaHunkSet.size}개</strong>만 보고 있습니다.
                </span>
                <div className="inline-error-actions">
                  <button
                    type="button"
                    className="rail-inline-btn muted"
                    onClick={() => setDeltaOnly(false)}
                  >
                    전체 보기
                  </button>
                  <button
                    type="button"
                    className="rail-inline-btn"
                    onClick={handleMarkDeltaSeen}
                    title="지금 상태를 기준으로 저장해서 다음 새 커밋만 다시 표시합니다"
                  >
                    모두 확인함
                  </button>
                </div>
              </div>
            )}
            {analyzeError && (
              <div className="error-banner inline-error-bar" role="alert">
                <span>{analyzeError}</span>
                <div className="inline-error-actions">
                  <button type="button" className="rail-inline-btn" onClick={handleRetryAnalysis}>
                    재시도
                  </button>
                  <button
                    type="button"
                    className="rail-inline-btn muted"
                    onClick={() => setAnalyzeError(null)}
                  >
                    닫기
                  </button>
                </div>
              </div>
            )}
            {isOverviewActive ? (
              <PrOverview
                session={session}
                onStartReview={() => {
                  const first = session.groups[0];
                  if (first) handleSelectGroup(first.id);
                }}
                onOpenPrStatusDialog={() => setPrStatusOpen(true)}
              />
            ) : (
              <>
            <FeatureBrief
              group={activeGroup}
              logicHunks={logicHunks}
              testCount={testHunks.length}
              selectedLayer={selectedLayer}
              onSelectLayer={setSelectedLayer}
              onJumpToTests={handleJumpToTests}
            />

            {activeGroup.kind === 'noise' ? (
              visibleNoiseHunks.length > 0 ? (
                visibleNoiseHunks.map((h) => (
                  <HunkCard
                    key={h.id}
                    hunk={h}
                    viewMode={effectiveViewMode}
                    comments={comments.filter((c) => c.hunkId === h.id)}
                    existingComments={(session.existingComments ?? []).filter(
                      (c) => c.filePath === h.filePath,
                    )}
                    symbolNotes={session.symbolNotes}
                    repoRoot={session.repoRoot}
                    isDeltaChanged={deltaHunkSet.has(h.id)}
                    onAddComment={handleAddComment}
                    onUpdateComment={handleUpdateComment}
                    onDeleteComment={handleDeleteComment}
                    onExpandContext={handleExpandContext}
                  />
                ))
              ) : (
                <div className="empty-state">
                  {deltaOnly
                    ? '이전 리뷰 이후 새로 변경된 노이즈 블록이 없습니다.'
                    : '분리된 노이즈 변경이 없습니다.'}
                </div>
              )
            ) : (
              <>
                {visibleLogicHunks.length > 0 ? (
                  visibleLogicHunks.map((h) => (
                    <HunkCard
                      key={h.id}
                      hunk={h}
                      viewMode={effectiveViewMode}
                      comments={comments.filter((c) => c.hunkId === h.id)}
                      existingComments={(session.existingComments ?? []).filter(
                        (c) => c.filePath === h.filePath,
                      )}
                      symbolNotes={session.symbolNotes}
                      repoRoot={session.repoRoot}
                      isDeltaChanged={deltaHunkSet.has(h.id)}
                      onAddComment={handleAddComment}
                      onUpdateComment={handleUpdateComment}
                      onDeleteComment={handleDeleteComment}
                      onExpandContext={handleExpandContext}
                    />
                  ))
                ) : (
                  <div className="empty-state">
                    {deltaOnly
                      ? '이전 리뷰 이후 이 기능에서 새로 변경된 블록이 없습니다.'
                      : '이 계층에는 변경 블록이 없습니다. 상단에서 전체를 선택해 확인하세요.'}
                  </div>
                )}

                <CollapsibleDrawer
                  id="tests-drawer"
                  title={`관련 테스트 ${visibleTestHunks.length}개 블록`}
                  hunks={visibleTestHunks}
                  open={testsOpen}
                  viewMode={effectiveViewMode}
                  comments={comments}
                  existingComments={session.existingComments}
                  symbolNotes={session.symbolNotes}
                  repoRoot={session.repoRoot}
                  deltaHunkSet={deltaHunkSet}
                  onToggle={() => setTestsOpen((v) => !v)}
                  onAddComment={handleAddComment}
                  onUpdateComment={handleUpdateComment}
                  onDeleteComment={handleDeleteComment}
                  onExpandContext={handleExpandContext}
                />
              </>
            )}
              </>
            )}
            </div>
          )}
        </main>
      </div>

      <SourceDialog
        open={sourceDialogOpen}
        session={session}
        envInfo={envInfo}
        onClose={() => setSourceDialogOpen(false)}
        onOpenSettings={() => setSettingsDialogOpen(true)}
        onApply={handleReanalyze}
      />

      <SettingsDialog
        open={settingsDialogOpen}
        session={session}
        settings={settings}
        envInfo={envInfo}
        envLoading={envLoading}
        envError={envError}
        onRefreshEnvironment={refreshEnvironment}
        onClose={() => setSettingsDialogOpen(false)}
        onSave={handleSaveSettings}
        onChangeCwd={handleChangeCwd}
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

      <PrStatusDialog
        open={prStatusOpen}
        session={session}
        onClose={() => setPrStatusOpen(false)}
      />
    </div>
  );
}
