import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import type { AppSettings, DiffHunk, ReviewSession, ThemeId, ViewMode } from '../shared/types';
import { useLanguage } from './lib/i18n';
import { loadSavedTheme, loadViewMode, saveTheme, saveViewMode } from './lib/storage';
import { usePrHeadUpdate } from './lib/usePrHeadUpdate';
import { usePrStatus } from './lib/usePrStatus';
import { useDelayedLoading } from './lib/useDelayedLoading';
import { useViewport } from './hooks/useViewport';
import { useEnvironmentAndSettings } from './hooks/useEnvironmentAndSettings';
import { useInlineComments } from './hooks/useInlineComments';
import { useAnalyzeStream } from './hooks/useAnalyzeStream';
import { useAppShortcuts } from './hooks/useAppShortcuts';
import { useReviewSession } from './hooks/useReviewSession';
import { preserveReadingPosition, useReviewDetails } from './hooks/useReviewDetails';
import {
  ReviewWorkspaceProvider,
  type ReviewWorkspaceContextValue,
  type WorkspaceModalId,
} from './context/ReviewWorkspaceContext';
import { AppBootSkeleton, Callout, EmptyState, ReviewPageSkeleton } from './components/ui';
import { SidebarRail } from './components/SidebarRail';
import { TopBar } from './components/TopBar';
import { FeatureBrief } from './components/FeatureBrief';
import { HunkCard } from './components/HunkCard';
import { CollapsibleDrawer } from './components/CollapsibleDrawer';
import { WorkspaceBanners } from './components/WorkspaceBanners';
import { AnalyzeProgress } from './components/AnalyzeProgress';
import { AiFallbackBanner } from './components/AiFallbackBanner';
import { OVERVIEW_GROUP_ID } from './lib/routes';
import { FILE_GROUP_PREFIX } from './lib/fileGroups';

const CHUNK_RELOAD_KEY = 'pr-chapter:chunk-reloaded';

function lazyWithReload<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
) {
  return lazy(() =>
    factory().catch((err) => {
      try {
        const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) ?? '0');
        if (!Number.isFinite(last) || Date.now() - last > 10_000) {
          sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
          window.location.reload();
          return new Promise<{ default: T }>(() => {});
        }
      } catch {
        // ignore storage errors
      }
      throw err;
    }),
  );
}

class ModalErrorBoundary extends Component<
  { children: ReactNode; onReset?: () => void },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch() {
    // Error handled gracefully by closing/resetting the lazy modal.
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="fixed right-4 bottom-4 z-[80] flex items-center gap-3 rounded-md border border-danger/40 bg-elevated px-3.5 py-2.5 text-xs text-ink-primary shadow-lg"
        >
          <span>화면을 불러오지 못했어요. 새로고침해 주세요.</span>
          <button
            type="button"
            className="cursor-pointer rounded-sm border-0 bg-accent px-2 py-1 text-xs font-medium text-accent-ink"
            onClick={() => window.location.reload()}
          >
            새로고침
          </button>
          {this.props.onReset && (
            <button
              type="button"
              className="cursor-pointer rounded-sm border-0 bg-transparent px-1.5 py-1 text-xs text-ink-muted hover:text-ink-primary"
              onClick={() => {
                this.setState({ hasError: false });
                this.props.onReset?.();
              }}
            >
              닫기
            </button>
          )}
        </div>
      );
    }
    return this.props.children;
  }
}

const HomeWorkspace = lazyWithReload(() =>
  import('./components/HomeWorkspace').then((m) => ({ default: m.HomeWorkspace })),
);
const PrOverview = lazyWithReload(() =>
  import('./components/PrOverview').then((m) => ({ default: m.PrOverview })),
);
const SourceDialog = lazyWithReload(() =>
  import('./components/SourceDialog').then((m) => ({ default: m.SourceDialog })),
);
const SettingsDialog = lazyWithReload(() =>
  import('./components/SettingsDialog').then((m) => ({ default: m.SettingsDialog })),
);
const CommandPalette = lazyWithReload(() =>
  import('./components/CommandPalette').then((m) => ({ default: m.CommandPalette })),
);
const ReviewSubmitDialog = lazyWithReload(() =>
  import('./components/ReviewSubmitDialog').then((m) => ({ default: m.ReviewSubmitDialog })),
);
const PrStatusDialog = lazyWithReload(() =>
  import('./components/PrStatusDialog').then((m) => ({ default: m.PrStatusDialog })),
);

export function App() {
  const { t } = useLanguage();
  const [theme, setTheme] = useState<ThemeId>(() => loadSavedTheme());
  const [viewMode, setViewMode] = useState<ViewMode>(() => loadViewMode());
  const [activeModal, setActiveModal] = useState<WorkspaceModalId | null>(null);
  const readingScrollRef = useRef<HTMLDivElement | null>(null);
  const setAnalyzeErrorRef = useRef<(err: { message: string; target?: string } | null) => void>(
    () => {},
  );

  const viewport = useViewport();
  const env = useEnvironmentAndSettings();

  const commentsSyncRef = useRef<(next: import('../shared/types').ReviewSession) => void>(() => {});
  const review = useReviewSession({
    onSyncComments: useCallback((next) => commentsSyncRef.current(next), []),
    onContextError: useCallback((message) => setAnalyzeErrorRef.current({ message }), []),
  });

  const inlineComments = useInlineComments(review.session);
  commentsSyncRef.current = inlineComments.syncForSession;

  const handleBeforeSwitch = useCallback(() => {
    viewport.setMobileRailOpen(false);
    setActiveModal(null);
  }, [viewport.setMobileRailOpen]);

  const hasActiveComments = useCallback(
    () =>
      inlineComments.comments.length > 0 ||
      Boolean(readingScrollRef.current?.querySelector('[data-comment-composer], .comment-composer')),
    [inlineComments.comments.length],
  );

  const visibleSessionIdRef = useRef<string | undefined>(undefined);
  visibleSessionIdRef.current = review.session?.id;
  const applyAnalyzedSession = useCallback((next: ReviewSession, routePrRef?: string) => {
    const update = () => review.applyAnalyzedSession(next, routePrRef);
    if (next.id === visibleSessionIdRef.current) preserveReadingPosition(readingScrollRef.current, update);
    else update();
  }, [review.applyAnalyzedSession]);

  const stream = useAnalyzeStream({
    session: review.session,
    settings: env.settings,
    hasActiveComments,
    onBeforeSwitch: handleBeforeSwitch,
    onSessionReady: applyAnalyzedSession,
  });
  setAnalyzeErrorRef.current = stream.setAnalyzeError;

  const analyzeRouteRef = useRef(stream.reanalyze);
  analyzeRouteRef.current = stream.reanalyze;
  const routePrRef = review.pendingPrRoute?.prRef;
  useEffect(() => {
    if (!routePrRef) return;
    const navigation = new AbortController();
    void analyzeRouteRef.current({ source: 'pr', prRef: routePrRef }, navigation.signal);
    return () => navigation.abort();
  }, [routePrRef]);

  const isStreaming = Boolean(stream.analyzingState);
  const showingPreview = Boolean(stream.previewId && stream.previewId === review.session?.id);
  const isSwitching = stream.analyzingState?.mode === 'switch' && !showingPreview;
  const switchingTargetLabel = isSwitching ? (stream.analyzingState?.targetLabel ?? null) : null;
  const reviewDetails = useReviewDetails(
    review.session,
    !review.showHome && !review.awaitingPrRoute && !isSwitching,
    readingScrollRef,
    review.setExistingComments,
  );
  const preview = review.session?.analysisPending ? review.session : null;
  const completePolledPreview = review.completePolledPreview;
  useEffect(() => {
    if (!preview || isStreaming || review.showHome) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ session: preview.id });
    let timer: number;
    const poll = async () => {
      try {
        const response = await fetch(`/api/session?${query}`, { signal: controller.signal });
        const next = response.status === 409 ? { ...preview, analysisPending: false }
          : response.status === 200 ? await response.json() as ReviewSession
            : null;
        if (controller.signal.aborted) return;
        if (next && !next.analysisPending) {
          preserveReadingPosition(readingScrollRef.current, () => completePolledPreview(next));
          return;
        }
      } catch {
        // The diff remains usable while the viewer reconnects.
      }
      if (!controller.signal.aborted) timer = window.setTimeout(poll, 450);
    };
    timer = window.setTimeout(poll, 450);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [preview, isStreaming, review.showHome, completePolledPreview]);
  const {
    update: prUpdate,
    pendingUpdate: pendingPrUpdate,
    dismiss: dismissPrUpdate,
  } = usePrHeadUpdate(
    review.session,
    Boolean(stream.analyzingState),
  );
  const prStatusState = usePrStatus(review.session, Boolean(stream.analyzingState));
  const isFileView = Boolean(review.activeGroup?.id.startsWith(FILE_GROUP_PREFIX));
  const navigationSession = useMemo(() => {
    const session = review.session;
    return session && (isFileView || !session.groups.length) ? { ...session, groups: review.fileGroups } : session;
  }, [isFileView, review.session, review.fileGroups]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    saveTheme(theme);
  }, [theme]);

  useEffect(() => {
    saveViewMode(viewMode);
  }, [viewMode]);

  useEffect(() => {
    if (switchingTargetLabel) {
      document.title = t('{0} 분석 중 · pr-chapter', switchingTargetLabel);
      return;
    }
    if (!review.session) {
      document.title = 'pr-chapter';
      return;
    }
    const prefix =
      review.session.meta.kind === 'github-pr' && review.session.meta.prNumber
        ? `#${review.session.meta.prNumber} `
        : '';
    document.title = `${prefix}${review.session.meta.title} · pr-chapter`;
  }, [review.session, switchingTargetLabel, t]);

  useAppShortcuts({
    enabled: Boolean(review.session) && !review.showHome && !review.awaitingPrRoute && !isSwitching && !viewport.mobileRailOpen,
    modalOpen: activeModal !== null,
    session: navigationSession,
    activeGroup: review.activeGroup,
    onTogglePalette: () => setActiveModal((m) => (m === 'palette' ? null : 'palette')),
    onOpenPalette: () => setActiveModal('palette'),
    onSelectGroup: review.selectGroup,
    onToggleTests: () => review.setTestsOpen((v) => !v),
  });

  const handleSaveSettings = async (next: AppSettings, reanalyze: boolean) => {
    const saved = await env.saveSettings(next);
    if (reanalyze) {
      void stream.reanalyze({
        source: 'current',
        engine: saved.defaultEngine,
        model: saved.model,
        reasoningEffort: saved.reasoningEffort,
        noCache: !saved.useCache,
      });
    }
  };

  const handleOpenFromHome = useCallback(
    async (payload: {
      source: 'pr' | 'git';
      prRef?: string;
      headSha?: string;
      base?: string;
    }) => {
      if (payload.source === 'pr' && payload.prRef) {
        const match = payload.prRef.match(/github\.com\/([^/]+\/[^/]+)\/pull\/\d+/i);
        if (match) {
          const targetRepo = match[1].toLowerCase();
          try {
            const res = await fetch('/api/repos');
            if (res.ok) {
              const data = (await res.json()) as {
                repos?: Array<{ cwd: string; repoFullName?: string }>;
              };
              const matched = data.repos?.find(
                (r) => r.repoFullName?.toLowerCase() === targetRepo,
              );
              if (matched && matched.cwd !== env.envInfo?.cwd) {
                await env.changeCwd(matched.cwd);
              }
            }
          } catch {
            // proceed opening PR even if repo auto-sync fails
          }
        }
      }
      review.setShowHome(false);
      await stream.reanalyze(payload);
    },
    [env.envInfo?.cwd, env.changeCwd, review.setShowHome, stream.reanalyze],
  );

  const showAllDelta = useCallback(() => review.setDeltaOnly(false), [review.setDeltaOnly]);

  const effectiveViewMode: ViewMode = viewport.isMobileViewport ? 'unified' : viewMode;

  const workspaceValue = useMemo<ReviewWorkspaceContextValue | null>(() => {
    if (!review.session || !review.activeGroup) return null;
    return {
      session: review.session,
      theme,
      setTheme,
      viewMode,
      effectiveViewMode,
      setViewMode,
      activeGroupId: review.isOverviewActive ? OVERVIEW_GROUP_ID : review.activeGroup.id,
      fileGroups: review.fileGroups,
      selectGroup: review.selectGroup,
      comments: inlineComments.comments,
      addComment: inlineComments.addComment,
      updateComment: inlineComments.updateComment,
      deleteComment: inlineComments.deleteComment,
      deltaHunkSet: review.deltaHunkSet,
      deltaOnly: review.deltaOnly,
      toggleDeltaOnly: review.toggleDeltaOnly,
      showAllDelta,
      markDeltaSeen: review.markDeltaSeen,
      collapsedHunks: review.collapsedHunks,
      toggleCollapseHunk: review.toggleCollapseHunk,
      expandContext: review.expandContext,
      switchingTargetLabel,
      prState: prStatusState.status?.state,
      isAnalyzing: Boolean(stream.analyzingState),
      hasPendingPrUpdate: Boolean(pendingPrUpdate),
      pendingPrUpdateMessage: pendingPrUpdate?.latestMessage,
      pendingPrCommits: pendingPrUpdate?.newCommits,
      reanalyzeCurrent: () => {
        if (!review.session) return;
        if (review.session.meta.kind === 'github-pr' && review.session.meta.prUrl) {
          void stream.reanalyze({
            source: 'pr',
            prRef: review.session.meta.prUrl,
            refreshLatest: Boolean(pendingPrUpdate),
            noCache: !pendingPrUpdate,
          });
          return;
        }
        void stream.reanalyze({
          source: 'git',
          base: review.session.meta.baseRef ?? '',
          noCache: true,
        });
      },
      isMobileViewport: viewport.isMobileViewport,
      mobileRailOpen: viewport.mobileRailOpen,
      mobileRailTriggerRef: viewport.mobileRailTriggerRef,
      toggleMobileRail: viewport.toggleMobileRail,
      closeMobileRail: viewport.closeMobileRail,
      openModal: setActiveModal,
      goHome: review.goHome,
    };
  }, [
    review.session,
    review.activeGroup,
    review.fileGroups,
    review.isOverviewActive,
    review.selectGroup,
    review.deltaHunkSet,
    review.deltaOnly,
    review.toggleDeltaOnly,
    showAllDelta,
    review.markDeltaSeen,
    review.collapsedHunks,
    review.toggleCollapseHunk,
    review.expandContext,
    review.goHome,
    theme,
    viewMode,
    effectiveViewMode,
    inlineComments.comments,
    inlineComments.addComment,
    inlineComments.updateComment,
    inlineComments.deleteComment,
    switchingTargetLabel,
    prStatusState.status?.state,
    stream.analyzingState,
    stream.reanalyze,
    pendingPrUpdate,
    viewport.isMobileViewport,
    viewport.mobileRailOpen,
    viewport.mobileRailTriggerRef,
    viewport.toggleMobileRail,
    viewport.closeMobileRail,
  ]);

  const showBootSkeleton = useDelayedLoading(
    !review.session && !review.showHome && !review.loadError,
    150,
  );

  if (review.loadError) {
    return (
      <main className="mx-auto max-w-reading px-6 py-10">
        <Callout variant="danger" role="alert">
          {t(review.loadError.message, review.loadError.status)}
        </Callout>
      </main>
    );
  }

  const settingsDialog =
    review.session && activeModal === 'settings' ? (
      <ModalErrorBoundary onReset={() => setActiveModal(null)}>
        <Suspense fallback={null}>
          <SettingsDialog
            open
            session={review.session}
            settings={env.settings}
            envInfo={env.envInfo}
            envLoading={env.envLoading}
            envError={env.envError}
            onRefreshEnvironment={env.refreshEnvironment}
            onClose={() => setActiveModal(null)}
            onSave={handleSaveSettings}
          />
        </Suspense>
      </ModalErrorBoundary>
    ) : null;

  const homeView = (
    <>
      <Suspense fallback={null}>
        <HomeWorkspace
          envInfo={env.envInfo}
          onOpenSettings={() => setActiveModal('settings')}
          onChangeCwd={env.changeCwd}
          onApply={handleOpenFromHome}
        />
      </Suspense>
      {settingsDialog}
    </>
  );

  if (review.showHome) {
    return homeView;
  }

  if (!review.session) {
    if (!showBootSkeleton) {
      return <div className="min-h-screen bg-canvas" aria-hidden="true" />;
    }
    return (
      <AppBootSkeleton
        variant="review"
        ariaLabel={t('변경 내역을 불러오는 중입니다...')}
      />
    );
  }

  const session = review.session;

  if (!review.activeGroup || !workspaceValue || review.awaitingPrRoute) {
    if (stream.analyzingState || stream.analyzeError || stream.cancelledTarget) {
      return (
        <div className="grid min-h-screen grid-cols-[var(--rail-width)_minmax(0,1fr)] bg-canvas max-[960px]:grid-cols-1">
          <aside className="border-r border-border-subtle bg-rail p-4 max-[960px]:hidden" aria-hidden="true">
            <div className="flex flex-col gap-3">
              <div className="h-3 w-3/4 rounded-full bg-border-strong/40" />
              <div className="h-3 w-1/2 rounded-full bg-border-strong/40" />
              <div className="h-3 w-2/3 rounded-full bg-border-strong/40" />
            </div>
          </aside>
          <div className="flex min-h-screen min-w-0 flex-col bg-canvas">
            <header className="h-[var(--topbar-height)] border-b border-border-subtle bg-rail" aria-hidden="true" />
            <main className="flex-1 px-8 pt-6 pb-[72px] max-[960px]:px-3 max-[960px]:pt-4 max-[960px]:pb-12">
              <div className="mx-auto flex w-full max-w-reading flex-col gap-4">
                {stream.analyzingState && (
                  <AnalyzeProgress
                    key={stream.analyzingState.startedAt}
                    progress={stream.analyzingState}
                    onCancel={stream.cancelAnalysis}
                  />
                )}
                {stream.analyzeError && (
                  <Callout variant="danger" className="flex items-center justify-between gap-3" role="alert">
                    <span>
                      {stream.analyzeError.target
                        ? t('{0} 분석 실패. {1}', stream.analyzeError.target, t(stream.analyzeError.message))
                        : t(stream.analyzeError.message)}
                    </span>
                    <div className="inline-flex shrink-0 items-center gap-3">
                      <button
                        type="button"
                        className="cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-accent hover:underline"
                        onClick={stream.retryAnalysis}
                      >
                        {t('재시도')}
                      </button>
                      <button
                        type="button"
                        className="cursor-pointer border-0 bg-transparent p-0 text-xs font-medium text-ink-muted hover:underline"
                        onClick={() => {
                          stream.setAnalyzeError(null);
                          review.goHome();
                        }}
                      >
                        {t('홈으로')}
                      </button>
                    </div>
                  </Callout>
                )}
                {stream.cancelledTarget && !stream.analyzingState && (
                  <div className="flex items-center justify-between gap-3 text-sm text-ink-body">
                    <span role="status">{t('{0} 분석을 취소했어요.', stream.cancelledTarget)}</span>
                    <button
                      type="button"
                      className="cursor-pointer border-0 bg-transparent p-0 text-xs font-medium text-ink-muted hover:underline"
                      onClick={() => {
                        stream.setCancelledTarget(null);
                        review.goHome();
                      }}
                    >
                      {t('홈으로')}
                    </button>
                  </div>
                )}
                {stream.analyzingState && <ReviewPageSkeleton />}
                {settingsDialog}
              </div>
            </main>
          </div>
        </div>
      );
    }
    if (review.awaitingPrRoute) {
      return <AppBootSkeleton variant="review" ariaLabel={t('변경 내역을 불러오는 중입니다...')} />;
    }
    return homeView;
  }

  const activeGroup = review.activeGroup;
  const resolveHunks = (ids: string[]): DiffHunk[] =>
    ids.map((id) => session.hunks[id]).filter((h): h is DiffHunk => Boolean(h));

  const logicHunks = resolveHunks(activeGroup.logicHunkIds);
  const testHunks = resolveHunks(activeGroup.testHunkIds);
  const noiseHunks = resolveHunks(activeGroup.noiseHunkIds);

  const visibleLogicHunks = logicHunks.filter((h) => {
    if (review.selectedLayer !== 'all' && h.layer !== review.selectedLayer) return false;
    if (review.deltaOnly && !review.deltaHunkSet.has(h.id)) return false;
    return true;
  });
  const visibleNoiseHunks = review.deltaOnly
    ? noiseHunks.filter((h) => review.deltaHunkSet.has(h.id))
    : noiseHunks;
  const visibleTestHunks = review.deltaOnly
    ? testHunks.filter((h) => review.deltaHunkSet.has(h.id))
    : testHunks;

  const primaryHunks = activeGroup.kind === 'noise' ? visibleNoiseHunks : visibleLogicHunks;
  const isReanalyzing = stream.analyzingState?.mode === 'reanalyze' && !showingPreview;
  const fileHunkIds = isFileView ? new Set(activeGroup.logicHunkIds) : null;
  const relatedFeature = fileHunkIds
    ? session.groups.find((group) =>
        [...group.logicHunkIds, ...group.testHunkIds, ...group.noiseHunkIds].some((id) => fileHunkIds.has(id)),
      )
    : undefined;

  return (
    <ReviewWorkspaceProvider value={workspaceValue}>
      <div className="grid min-h-screen grid-cols-[var(--rail-width)_minmax(0,1fr)] bg-canvas max-[960px]:grid-cols-1">
        <SidebarRail />

        <div
          className="flex min-h-screen min-w-0 flex-col bg-canvas"
          inert={viewport.isMobileViewport && viewport.mobileRailOpen}
        >
          <TopBar />

          {!stream.analyzingState && session.aiFallbackReason && (
            <AiFallbackBanner
              key={session.id}
              reason={session.aiFallbackReason}
              onRetry={stream.retryAi}
              onChangeEngine={() => setActiveModal('settings')}
            />
          )}

          <main
            className="flex-1 px-8 pt-6 pb-[72px] max-[960px]:px-3 max-[960px]:pt-4 max-[960px]:pb-12"
            ref={readingScrollRef}
          >
            {stream.analyzingState && !showingPreview && (
              <AnalyzeProgress
                key={stream.analyzingState.startedAt}
                progress={stream.analyzingState}
                onCancel={stream.cancelAnalysis}
              />
            )}

            {isSwitching ? (
              <ReviewPageSkeleton />
            ) : (
              <div
                className={`mx-auto flex max-w-reading flex-col gap-4 transition-opacity duration-150 motion-reduce:duration-[1ms]${
                  isReanalyzing ? ' pointer-events-none opacity-50' : ''
                }`}
              >
                {(session.analysisPending || relatedFeature || reviewDetails.status === 'loading' || reviewDetails.status === 'error') && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border-subtle px-0.5 pb-2 text-xs text-ink-muted">
                    <div role="status" className="flex flex-wrap gap-x-4 gap-y-1">
                      {session.analysisPending && <span>{t('기능별 분석 중')}</span>}
                      {reviewDetails.status === 'loading' && <span>{t('기존 댓글 불러오는 중')}</span>}
                      {reviewDetails.status === 'error' && <span>{t(reviewDetails.error ?? '기존 댓글을 불러오지 못했어요.')}</span>}
                    </div>
                    {reviewDetails.status === 'error' && reviewDetails.canRetry && (
                      <button type="button" className="cursor-pointer text-accent hover:underline" onClick={reviewDetails.retryComments}>
                        {t('재시도')}
                      </button>
                    )}
                    {relatedFeature && (
                      <button
                        type="button"
                        className="cursor-pointer text-accent hover:underline"
                        onClick={() => review.selectGroup(relatedFeature.id)}
                      >
                        {t('기능별 보기')}
                      </button>
                    )}
                    {session.analysisPending && showingPreview && stream.analyzingState && (
                      <button type="button" className="ms-auto cursor-pointer text-ink-muted hover:text-ink-primary" onClick={stream.cancelAnalysis}>
                        {t('분석 취소')}
                      </button>
                    )}
                  </div>
                )}
                <WorkspaceBanners
                  prUpdate={prUpdate}
                  refreshBlocked={stream.refreshBlocked}
                  cancelledTarget={stream.cancelledTarget}
                  analyzeError={stream.analyzeError}
                  onRefreshLatest={() =>
                    void stream.reanalyze({
                      source: 'pr',
                      prRef: session.meta.prUrl,
                      refreshLatest: true,
                    })
                  }
                  onDismissUpdate={() => {
                    stream.setRefreshBlocked(false);
                    dismissPrUpdate();
                  }}
                  onDismissCancelled={() => stream.setCancelledTarget(null)}
                  onRetryAnalysis={stream.retryAnalysis}
                  onDismissError={() => stream.setAnalyzeError(null)}
                />

                {review.isOverviewActive ? (
                  <Suspense fallback={null}>
                    <PrOverview
                      key={session.id}
                      session={session}
                      prStatus={prStatusState.status}
                      statusLoading={prStatusState.loading}
                      onStatusChange={prStatusState.setStatus}
                      onStartReview={() => {
                        const first = session.groups[0] ?? review.fileGroups[0];
                        if (first) review.selectGroup(first.id);
                      }}
                      onOpenPrStatusDialog={() => setActiveModal('prStatus')}
                    />
                  </Suspense>
                ) : (
                  <>
                    <FeatureBrief
                      group={activeGroup}
                      logicHunks={logicHunks}
                      testCount={testHunks.length}
                      selectedLayer={review.selectedLayer}
                      onSelectLayer={review.setSelectedLayer}
                      onJumpToTests={() => {
                        review.setTestsOpen(true);
                        requestAnimationFrame(() => {
                          document
                            .getElementById('tests-drawer')
                            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        });
                      }}
                      allCollapsed={
                        primaryHunks.length > 0 &&
                        primaryHunks.every((h) => review.collapsedHunks.has(h.id))
                      }
                      onToggleCollapseAll={() =>
                        review.toggleCollapseHunks(primaryHunks.map((h) => h.id))
                      }
                    />

                    {primaryHunks.length > 0 ? (
                      primaryHunks.map((h) => <HunkCard key={h.id} hunk={h} />)
                    ) : (
                      <EmptyState>
                        {activeGroup.kind === 'noise'
                          ? review.deltaOnly
                            ? t('이전 리뷰 이후 새로 바뀐 노이즈 구간이 없어요.')
                            : t('분리된 노이즈 변경이 없어요.')
                          : review.deltaOnly
                            ? t('이전 리뷰 이후 이 기능에서 새로 바뀐 구간이 없어요.')
                            : t('이 계층에는 변경 구간이 없어요. 상단에서 전체를 선택해 확인해 주세요.')}
                      </EmptyState>
                    )}

                    {activeGroup.kind !== 'noise' && (
                      <CollapsibleDrawer
                        id="tests-drawer"
                        title={t('관련 테스트 변경 구간 {0}개', visibleTestHunks.length)}
                        hunks={visibleTestHunks}
                        open={review.testsOpen}
                        onToggle={() => review.setTestsOpen((v) => !v)}
                      />
                    )}
                  </>
                )}
              </div>
            )}
          </main>
        </div>

        {activeModal === 'source' && (
          <ModalErrorBoundary onReset={() => setActiveModal(null)}>
            <Suspense fallback={null}>
              <SourceDialog
                open
                session={session}
                envInfo={env.envInfo}
                onClose={() => setActiveModal(null)}
                onGoHome={review.goHome}
                onOpenSettings={() => setActiveModal('settings')}
                onApply={stream.reanalyze}
              />
            </Suspense>
          </ModalErrorBoundary>
        )}

        {settingsDialog}

        {activeModal === 'palette' && (
          <ModalErrorBoundary onReset={() => setActiveModal(null)}>
            <Suspense fallback={null}>
              <CommandPalette
                open
                session={navigationSession ?? session}
                onClose={() => setActiveModal(null)}
                onSelect={review.selectGroup}
              />
            </Suspense>
          </ModalErrorBoundary>
        )}

        {activeModal === 'submit' && (
          <ModalErrorBoundary onReset={() => setActiveModal(null)}>
            <Suspense fallback={null}>
              <ReviewSubmitDialog
                key={session.id}
                open
                session={session}
                comments={inlineComments.comments}
                onClose={() => setActiveModal(null)}
                onDeleteComment={inlineComments.deleteComment}
                onJumpToComment={review.jumpToComment}
                onSubmitted={() => {
                  inlineComments.clearComments();
                  void prStatusState.refresh();
                }}
              />
            </Suspense>
          </ModalErrorBoundary>
        )}

        {activeModal === 'prStatus' && (
          <ModalErrorBoundary onReset={() => setActiveModal(null)}>
            <Suspense fallback={null}>
              <PrStatusDialog
                open
                session={session}
                status={prStatusState.status}
                loading={prStatusState.loading}
                statusError={prStatusState.error}
                onRefresh={prStatusState.refresh}
                onStatusChange={prStatusState.setStatus}
                onClose={() => setActiveModal(null)}
              />
            </Suspense>
          </ModalErrorBoundary>
        )}
      </div>
    </ReviewWorkspaceProvider>
  );
}
