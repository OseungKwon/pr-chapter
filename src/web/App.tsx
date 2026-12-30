import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppSettings, DiffHunk, ThemeId, ViewMode } from '../shared/types';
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
import { SourceDialog } from './components/SourceDialog';
import { HomeWorkspace } from './components/HomeWorkspace';
import { SettingsDialog } from './components/SettingsDialog';
import { CommandPalette } from './components/CommandPalette';
import { ReviewSubmitDialog } from './components/ReviewSubmitDialog';
import { PrStatusDialog } from './components/PrStatusDialog';
import { OVERVIEW_GROUP_ID, PrOverview } from './components/PrOverview';
import { AnalyzeProgress } from './components/AnalyzeProgress';
import { AiFallbackBanner } from './components/AiFallbackBanner';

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

  const stream = useAnalyzeStream({
    session: review.session,
    settings: env.settings,
    hasActiveComments,
    onBeforeSwitch: handleBeforeSwitch,
    onSessionReady: review.applySession,
  });
  setAnalyzeErrorRef.current = stream.setAnalyzeError;

  const isSwitching = stream.analyzingState?.mode === 'switch';
  const switchingTargetLabel = isSwitching ? (stream.analyzingState?.targetLabel ?? null) : null;
  const { update: prUpdate, dismiss: dismissPrUpdate } = usePrHeadUpdate(
    review.session,
    Boolean(stream.analyzingState),
  );
  const prStatusState = usePrStatus(review.session, Boolean(stream.analyzingState));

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
    enabled: Boolean(review.session) && !isSwitching && !viewport.mobileRailOpen,
    modalOpen: activeModal !== null,
    session: review.session,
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
      selectGroup: review.selectGroup,
      comments: inlineComments.comments,
      addComment: inlineComments.addComment,
      updateComment: inlineComments.updateComment,
      deleteComment: inlineComments.deleteComment,
      deltaHunkSet: review.deltaHunkSet,
      deltaOnly: review.deltaOnly,
      toggleDeltaOnly: review.toggleDeltaOnly,
      collapsedHunks: review.collapsedHunks,
      toggleCollapseHunk: review.toggleCollapseHunk,
      expandContext: review.expandContext,
      switchingTargetLabel,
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
    review.isOverviewActive,
    review.selectGroup,
    review.deltaHunkSet,
    review.deltaOnly,
    review.toggleDeltaOnly,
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

  const settingsDialog = review.session ? (
    <SettingsDialog
      open={activeModal === 'settings'}
      session={review.session}
      settings={env.settings}
      envInfo={env.envInfo}
      envLoading={env.envLoading}
      envError={env.envError}
      onRefreshEnvironment={env.refreshEnvironment}
      onClose={() => setActiveModal(null)}
      onSave={handleSaveSettings}
    />
  ) : null;

  if (review.showHome) {
    return (
      <>
        <HomeWorkspace
          envInfo={env.envInfo}
          onOpenSettings={() => setActiveModal('settings')}
          onChangeCwd={env.changeCwd}
          onApply={async (payload) => {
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
          }}
        />
        {settingsDialog}
      </>
    );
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

  if (!review.activeGroup || !workspaceValue) {
    return (
      <>
        <HomeWorkspace
          envInfo={env.envInfo}
          onOpenSettings={() => setActiveModal('settings')}
          onChangeCwd={env.changeCwd}
          onApply={async (payload) => {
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
          }}
        />
        {settingsDialog}
      </>
    );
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
  const isReanalyzing = stream.analyzingState?.mode === 'reanalyze';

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
            {stream.analyzingState && (
              <AnalyzeProgress progress={stream.analyzingState} onCancel={stream.cancelAnalysis} />
            )}

            {isSwitching ? (
              <ReviewPageSkeleton />
            ) : (
              <div
                className={`mx-auto flex max-w-reading flex-col gap-4 transition-opacity duration-150 motion-reduce:duration-[1ms]${
                  isReanalyzing ? ' pointer-events-none opacity-50' : ''
                }`}
              >
                <WorkspaceBanners
                  session={session}
                  prUpdate={prUpdate}
                  refreshBlocked={stream.refreshBlocked}
                  deltaOnly={review.deltaOnly}
                  deltaCount={review.deltaHunkSet.size}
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
                  onShowAllDelta={() => review.setDeltaOnly(false)}
                  onMarkDeltaSeen={review.markDeltaSeen}
                  onDismissCancelled={() => stream.setCancelledTarget(null)}
                  onRetryAnalysis={stream.retryAnalysis}
                  onDismissError={() => stream.setAnalyzeError(null)}
                />

                {review.isOverviewActive ? (
                  <PrOverview
                    session={session}
                    prStatus={prStatusState.status}
                    statusLoading={prStatusState.loading}
                    onRefreshStatus={() => void prStatusState.refresh()}
                    onStatusChange={prStatusState.setStatus}
                    onStartReview={() => {
                      const first = session.groups[0];
                      if (first) review.selectGroup(first.id);
                    }}
                    onOpenPrStatusDialog={() => setActiveModal('prStatus')}
                  />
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
                            ? t('이전 리뷰 이후 새로 바뀐 노이즈 블록이 없어요.')
                            : t('분리된 노이즈 변경이 없어요.')
                          : review.deltaOnly
                            ? t('이전 리뷰 이후 이 기능에서 새로 바뀐 블록이 없어요.')
                            : t('이 계층에는 변경 블록이 없어요. 상단에서 전체를 선택해 확인해 주세요.')}
                      </EmptyState>
                    )}

                    {activeGroup.kind !== 'noise' && (
                      <CollapsibleDrawer
                        id="tests-drawer"
                        title={t('관련 테스트 {0}개 블록', visibleTestHunks.length)}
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

        <SourceDialog
          open={activeModal === 'source'}
          session={session}
          envInfo={env.envInfo}
          onClose={() => setActiveModal(null)}
          onGoHome={review.goHome}
          onOpenSettings={() => setActiveModal('settings')}
          onApply={stream.reanalyze}
        />

        {settingsDialog}

        <CommandPalette
          open={activeModal === 'palette'}
          session={session}
          onClose={() => setActiveModal(null)}
          onSelect={review.selectGroup}
        />

        <ReviewSubmitDialog
          open={activeModal === 'submit'}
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

        <PrStatusDialog
          open={activeModal === 'prStatus'}
          session={session}
          status={prStatusState.status}
          loading={prStatusState.loading}
          statusError={prStatusState.error}
          onRefresh={prStatusState.refresh}
          onStatusChange={prStatusState.setStatus}
          onClose={() => setActiveModal(null)}
        />
      </div>
    </ReviewWorkspaceProvider>
  );
}
