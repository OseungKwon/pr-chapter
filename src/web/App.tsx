import { useLanguage } from './lib/i18n';
import { DEFAULT_CACHE_TTL_DAYS } from '../shared/cacheSettings';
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
import { usePrHeadUpdate } from './lib/usePrHeadUpdate';
import { usePrStatus } from './lib/usePrStatus';
import { buildSessionPath, parseRoute, syncBrowserUrl } from './lib/routes';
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
import { AiFallbackBanner } from './components/AiFallbackBanner';

export function App() {
  const { language, t } = useLanguage();
  const [session, setSession] = useState<ReviewSession | null>(null);
  const [loadError, setLoadError] = useState<{ message: string; status?: number } | null>(null);
  const [theme, setTheme] = useState<ThemeId>(() => loadSavedTheme());
  const [viewMode, setViewMode] = useState<ViewMode>(() => loadViewMode());
  const [activeGroupId, setActiveGroupId] = useState<string>('');
  const [selectedLayer, setSelectedLayer] = useState<HunkLayer | 'all'>('all');
  const [testsOpen, setTestsOpen] = useState(false);
  const [comments, setComments] = useState<InlineCommentDraft[]>([]);
  const [sourceDialogOpen, setSourceDialogOpen] = useState(false);
  const [showHome, setShowHome] = useState(false);
  const [settingsDialogOpen, setSettingsDialogOpen] = useState(false);
  const [envInfo, setEnvInfo] = useState<EnvironmentInfo | null>(null);
  const [envLoading, setEnvLoading] = useState(true);
  const [envError, setEnvError] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppSettings>({
    defaultEngine: 'auto',
    model: '',
    reasoningEffort: 'default',
    aiTimeoutSeconds: 180,
    useCache: true,
    cacheTtlDays: DEFAULT_CACHE_TTL_DAYS,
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
  const [analyzeError, setAnalyzeError] = useState<{ message: string; target?: string } | null>(null);
  const [cancelledTarget, setCancelledTarget] = useState<string | null>(null);
  const [refreshBlocked, setRefreshBlocked] = useState(false);
  const analyzeRequestRef = useRef<AbortController | null>(null);
  const lastAnalyzeRef = useRef<{
    source: 'current' | 'pr' | 'git' | 'demo';
    prRef?: string;
    base?: string;
    engine?: 'auto' | 'agy' | 'claude' | 'gemini' | 'codex' | 'none';
    model?: string;
    reasoningEffort?: AppSettings['reasoningEffort'];
    noCache?: boolean;
    refreshLatest?: boolean;
  } | null>(null);
  const readingScrollRef = useRef<HTMLDivElement | null>(null);
  const isSwitching = analyzingState?.mode === 'switch';
  const switchingTargetLabel = isSwitching ? analyzingState.targetLabel : null;
  const { update: prUpdate, dismiss: dismissPrUpdate } = usePrHeadUpdate(session, Boolean(analyzingState));
  const prStatusState = usePrStatus(session, Boolean(analyzingState));

  useEffect(() => () => analyzeRequestRef.current?.abort(), []);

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
      document.title = t('{0} 분석 중 · pr-chapter', switchingTargetLabel);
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
  }, [session, switchingTargetLabel, t]);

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
      if (!signal?.aborted) setEnvError("GitHub 계정 상태를 확인하지 못했어요.");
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
    if (!session) return;
    if (showHome) {
      syncBrowserUrl('/', 'replace');
      return;
    }
    const targetPath = buildSessionPath(session, activeGroupId ?? undefined);
    syncBrowserUrl(targetPath, 'replace');
  }, [session, activeGroupId, showHome]);

  useEffect(() => {
    const onPopState = () => {
      const route = parseRoute(window.location.pathname, window.location.search);
      if (route.kind === 'home') {
        setShowHome(true);
        return;
      }
      setShowHome(false);
      if (route.kind === 'pr' && route.groupId) {
        setActiveGroupId(route.groupId);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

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
        if (!res.ok) {
          if (active) setLoadError({ message: "세션을 불러오지 못했어요 ({0})", status: res.status });
          return null;
        }
        return (await res.json()) as ReviewSession;
      })
      .then((data) => {
        if (!active || !data) return;
        const route = parseRoute(window.location.pathname, window.location.search);
        applySession(data);
        if (route.kind === 'pr' && route.groupId) {
          setActiveGroupId(route.groupId);
        }
        syncBrowserUrl(buildSessionPath(data, route.kind === 'pr' ? route.groupId : undefined), 'replace');
      })
      .catch((err) => {
        if (active) {
          setLoadError({ message: err instanceof Error ? err.message : "로컬 서버에 연결하지 못했어요." });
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
        window.scrollTo(0, 0);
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
        setAnalyzeError({ message: "주변 코드 컨텍스트를 불러오지 못했어요." });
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
    refreshLatest?: boolean;
  }) => {
    if (payload.refreshLatest && (
      comments.length > 0 || readingScrollRef.current?.querySelector('[data-comment-composer], .comment-composer')
    )) {
      setRefreshBlocked(true);
      return;
    }
    setRefreshBlocked(false);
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
    lastAnalyzeRef.current = { ...resolvedPayload, refreshLatest: payload.refreshLatest };
    setAnalyzeError(null);
    setCancelledTarget(null);
    let mode: 'switch' | 'reanalyze' = 'reanalyze';
    let targetLabel = session?.meta.title ?? t('현재 변경 내역');

    if (payload.source === 'demo') {
      mode = session?.meta.kind === 'demo' ? 'reanalyze' : 'switch';
      targetLabel = t('샘플 데모 PR');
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
      targetLabel = base ? t('{0} 기준 diff', base) : t('로컬 git diff');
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
        body: JSON.stringify({ ...resolvedPayload, language, refreshCache: payload.source === 'current' }),
        signal: request.signal,
      });
      if (!res.ok || !res.body) {
        throw new Error("재분석 스트림에 연결하지 못했어요.");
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
              const receivedBytes = evt.receivedBytes ?? prev.receivedBytes;
              const nextLogs = evt.logChunk
                ? [...prev.logs.slice(-39), evt.logChunk]
                : prev.logs;
              return {
                ...prev,
                stage,
                completedStages: stageChanged ? [...prev.completedStages, prev.stage] : prev.completedStages,
                stageStartedAt: stageChanged ? receivedAt : prev.stageStartedAt,
                label: evt.label === undefined
                  ? (stageChanged ? undefined : prev.label)
                  : { message: evt.label, values: evt.labelValues },
                detail: evt.detail === undefined
                  ? (stageChanged ? undefined : prev.detail)
                  : { message: evt.detail, values: evt.detailValues },
                receivedBytes,
                aiBlocks: stage === 'ai' ? (evt.aiBlocks ?? prev.aiBlocks) : undefined,
                firstOutputAt: stage === 'ai' && receivedBytes > 0
                  ? (prev.firstOutputAt ?? receivedAt)
                  : undefined,
                logs: nextLogs,
              };
            });
          } else if (evt.type === 'done' && evt.session) {
            finalSession = evt.session;
          } else if (evt.type === 'error') {
            throw new Error(evt.error ?? "재분석에 실패했어요.");
          }
        }
      }

      if (request.signal.aborted) return;
      if (!finalSession) {
        throw new Error("분석 결과를 받지 못했어요.");
      }
      applySession(finalSession);
    } catch (err) {
      if (!request.signal.aborted) {
        const message = err instanceof Error ? err.message : "재분석에 실패했어요.";
        setAnalyzeError({ message, target: targetLabel });
      }
    } finally {
      request.abort();
      if (analyzeRequestRef.current === request) {
        analyzeRequestRef.current = null;
        setAnalyzingState(null);
      }
    }
  };

  const handleCancelAnalysis = () => {
    const request = analyzeRequestRef.current;
    if (!request || !analyzingState) return;
    analyzeRequestRef.current = null;
    request.abort();
    setCancelledTarget(analyzingState.targetLabel);
    setAnalyzingState(null);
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
      throw new Error(data.error ?? t('저장소 경로를 변경하지 못했어요.'));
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
      throw new Error(data.error ?? t('설정을 저장하지 못했어요.'));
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
          <div className="error-banner">{t(loadError.message, loadError.status)}</div>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div
        className="workbench"
        role="status"
        aria-label={t('변경 내역을 불러오는 중입니다...')}
      >
        <aside className="rail" aria-hidden="true">
          <div className="rail-list rail-skeleton">
            <span className="skeleton-line" />
            <span className="skeleton-line" />
            <span className="skeleton-line" />
          </div>
        </aside>
        <div className="main-pane" aria-hidden="true">
          <header className="topbar" />
          <div className="reading-scroll">
            <div className="reading-inner review-skeleton">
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
          </div>
        </div>
      </div>
    );
  }

  if (showHome || !activeGroup) {
    return (
      <>
        <SourceDialog
          variant="home"
          open
          session={session}
          envInfo={envInfo}
          onClose={() => setShowHome(false)}
          onOpenSettings={() => setSettingsDialogOpen(true)}
          onApply={async (payload) => {
            setShowHome(false);
            await handleReanalyze(payload);
          }}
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
      </>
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
    if (!ownerGroup) return;

    setActiveGroupId(ownerGroup.id);
    setSelectedLayer('all');
    if (ownerGroup.testHunkIds.includes(comment.hunkId)) {
      setTestsOpen(true);
    }

    const focusTarget = (attemptsLeft: number) => {
      const commentEl = document.getElementById(`inline-comment-${comment.id}`);
      const target = commentEl ?? document.getElementById(comment.hunkId);
      if (commentEl) {
        commentEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        commentEl.focus({ preventScroll: true });
        commentEl.classList.remove('is-focused-comment');
        void commentEl.offsetWidth;
        commentEl.classList.add('is-focused-comment');
        window.setTimeout(() => {
          commentEl.classList.remove('is-focused-comment');
        }, 1800);
        return;
      }
      if (attemptsLeft > 0) {
        requestAnimationFrame(() => focusTarget(attemptsLeft - 1));
        return;
      }
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };

    requestAnimationFrame(() => focusTarget(6));
  };

  const isReanalyzing = analyzingState?.mode === 'reanalyze';
  const effectiveViewMode: ViewMode = isMobileViewport ? 'unified' : viewMode;

  return (
    <div className="grid min-h-screen grid-cols-[var(--rail-width)_minmax(0,1fr)] bg-canvas max-[960px]:grid-cols-1">
      <SidebarRail
        session={session}
        activeGroupId={isOverviewActive ? OVERVIEW_GROUP_ID : activeGroup.id}
        mobileOpen={mobileRailOpen && isMobileViewport}
        isMobileViewport={isMobileViewport}
        switchingTargetLabel={switchingTargetLabel}
        onSelectGroup={handleSelectGroup}
        onGoHome={() => {
          syncBrowserUrl('/', 'push');
          setShowHome(true);
        }}
        onCloseMobile={closeMobileRail}
        onOpenSettingsDialog={() => setSettingsDialogOpen(true)}
        onOpenPrStatusDialog={() => setPrStatusOpen(true)}
      />

      <div className="flex min-h-screen min-w-0 flex-col bg-canvas" inert={isMobileViewport && mobileRailOpen}>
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

        {!analyzingState && session.aiFallbackReason && (
          <AiFallbackBanner
            key={session.id}
            reason={session.aiFallbackReason}
            onRetry={handleRetryAi}
            onChangeEngine={() => setSettingsDialogOpen(true)}
          />
        )}
        <main className="flex-1 px-8 pt-6 pb-[72px] max-[960px]:px-3 max-[960px]:pt-4 max-[960px]:pb-12" ref={readingScrollRef}>
          {analyzingState && (
            <AnalyzeProgress progress={analyzingState} onCancel={handleCancelAnalysis} />
          )}
          {isSwitching ? (
            <div className="mx-auto flex max-w-reading flex-col gap-4 transition-opacity duration-150 motion-reduce:duration-[1ms]" aria-hidden="true">
              <div className="grid gap-3 p-4">
                <span className="block h-3.5 w-[36%] rounded-full bg-border-strong" />
                <span className="block h-2 w-[76%] rounded-full bg-border-strong" />
                <span className="block h-2 w-[54%] rounded-full bg-border-strong" />
              </div>
              <div className="rounded-lg border border-border-subtle">
                <div className="grid gap-3 rounded-t-lg border-b border-border-subtle bg-surface p-4">
                  <span className="block h-2 w-[30%] rounded-full bg-border-strong" />
                </div>
                <div className="grid gap-3 p-4">
                  <span className="block h-2 w-[46%] rounded-full bg-border-strong" />
                  <span className="ms-[4%] block h-2 w-[60%] rounded-full bg-border-strong" />
                  <span className="ms-[8%] block h-2 w-[37%] rounded-full bg-border-strong" />
                  <span className="ms-[8%] block h-2 w-[49%] rounded-full bg-border-strong" />
                  <span className="ms-[4%] block h-2 w-[24%] rounded-full bg-border-strong" />
                </div>
              </div>
            </div>
          ) : (
            <div
              className={`mx-auto flex max-w-reading flex-col gap-4 transition-opacity duration-150 motion-reduce:duration-[1ms]${
                isReanalyzing ? ' pointer-events-none opacity-50' : ''
              }`}
            >
            {prUpdate && session.meta.prUrl && (
              <div className="grid animate-[pr-update-enter_380ms_cubic-bezier(0.22,1,0.36,1)_both] grid-rows-[1fr] motion-reduce:duration-[1ms]">
                <div className="min-h-0 overflow-hidden">
                  <div className="sticky top-[calc(var(--topbar-height)+8px)] z-[5] flex animate-[pr-update-inner-enter_380ms_cubic-bezier(0.22,1,0.36,1)_both] flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-border-strong bg-surface px-3 py-1.5 text-sm text-ink-primary motion-reduce:duration-[1ms]">
                    <span role="status" className="me-auto min-w-0 truncate font-semibold">
                      {t('새 커밋이 올라왔어요')}
                      {prUpdate.latestMessage && (
                        <span className="ml-2 font-mono text-xs text-ink-muted">
                          {prUpdate.sha.slice(0, 7)} {prUpdate.latestMessage}
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      className="inline-flex h-[30px] shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-sm border border-accent bg-accent px-3 text-sm font-semibold text-accent-ink transition-colors duration-120 hover:border-accent-hover hover:bg-accent-hover"
                      onClick={() => void handleReanalyze({
                        source: 'pr', prRef: session.meta.prUrl, refreshLatest: true,
                      })}
                    >
                      {t('다시 분석')}
                    </button>
                    <button
                      type="button"
                      className="inline-flex h-[30px] shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-sm border border-transparent bg-transparent px-3 text-sm font-semibold text-ink-body transition-colors duration-120 hover:bg-surface hover:text-ink-primary"
                      onClick={() => {
                        setRefreshBlocked(false);
                        dismissPrUpdate();
                      }}
                    >
                      {t('나중에')}
                    </button>
                    {refreshBlocked && (
                      <span className="basis-full text-ink-body" role="status">{t('코멘트를 먼저 마무리해 주세요.')}</span>
                    )}
                  </div>
                </div>
              </div>
            )}
            {deltaOnly && deltaHunkSet.size > 0 && (
              <div
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-success-soft px-3 py-2 text-sm text-ink-body"
                role="status"
              >
                <span>
                  {t('이전 확인 이후 새로 바뀐 블록 {0}만 보고 있어요.', t('{0}개', deltaHunkSet.size))}
                </span>
                <div className="inline-flex shrink-0 items-center gap-3">
                  <button
                    type="button"
                    className="ml-auto inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-xs font-medium text-ink-muted hover:underline hover:underline-offset-2"
                    onClick={() => setDeltaOnly(false)}
                  >
                    {t('전체 보기')}
                  </button>
                  <button
                    type="button"
                    className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-xs font-semibold text-accent hover:underline hover:underline-offset-2"
                    onClick={handleMarkDeltaSeen}
                    title={t('지금 상태를 기준으로 저장해서 다음 새 커밋만 다시 보여줘요')}
                  >
                    {t('모두 확인함')}
                  </button>
                </div>
              </div>
            )}
            {cancelledTarget && (
              <div className="flex items-center gap-2 text-sm text-ink-body">
                <span role="status">{t('{0} 분석을 취소했어요.', cancelledTarget)}</span>
                <button
                  type="button"
                  className="ml-auto inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-xs font-medium text-ink-muted hover:underline hover:underline-offset-2"
                  onClick={() => setCancelledTarget(null)}
                >
                  {t('닫기')}
                </button>
              </div>
            )}
            {analyzeError && (
              <div
                className="flex items-center justify-between gap-3 rounded-md bg-danger-soft p-3 text-sm text-danger"
                role="alert"
              >
                <span>
                  {analyzeError.target
                    ? t('{0} 분석 실패. {1}', analyzeError.target, t(analyzeError.message))
                    : t(analyzeError.message)}
                </span>
                <div className="inline-flex shrink-0 items-center gap-3">
                  <button
                    type="button"
                    className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-xs font-semibold text-accent hover:underline hover:underline-offset-2"
                    onClick={handleRetryAnalysis}
                  >
                    {t('재시도')}
                  </button>
                  <button
                    type="button"
                    className="ml-auto inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-xs font-medium text-ink-muted hover:underline hover:underline-offset-2"
                    onClick={() => setAnalyzeError(null)}
                  >
                    {t('닫기')}
                  </button>
                </div>
              </div>
            )}
            {isOverviewActive ? (
              <PrOverview
                session={session}
                prStatus={prStatusState.status}
                statusLoading={prStatusState.loading}
                onRefreshStatus={() => void prStatusState.refresh()}
                onStatusChange={prStatusState.setStatus}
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
                <div className="rounded-lg border-0 bg-rail px-6 py-8 text-center text-ink-muted">
                  {deltaOnly
                    ? t('이전 리뷰 이후 새로 바뀐 노이즈 블록이 없어요.')
                    : t('분리된 노이즈 변경이 없어요.')}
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
                  <div className="rounded-lg border-0 bg-rail px-6 py-8 text-center text-ink-muted">
                    {deltaOnly
                      ? t('이전 리뷰 이후 이 기능에서 새로 바뀐 블록이 없어요.')
                      : t('이 계층에는 변경 블록이 없어요. 상단에서 전체를 선택해 확인해 주세요.')}
                  </div>
                )}

                <CollapsibleDrawer
                  id="tests-drawer"
                  title={t('관련 테스트 {0}개 블록', visibleTestHunks.length)}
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
          void prStatusState.refresh();
        }}
      />

      <PrStatusDialog
        open={prStatusOpen}
        session={session}
        status={prStatusState.status}
        loading={prStatusState.loading}
        statusError={prStatusState.error}
        onRefresh={prStatusState.refresh}
        onStatusChange={prStatusState.setStatus}
        onClose={() => setPrStatusOpen(false)}
      />
    </div>
  );
}
