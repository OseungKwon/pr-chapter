import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AnalyzeProgressEvent,
  AppSettings,
  ReviewSession,
} from '../../shared/types';
import type { AnalyzeProgressState } from '../components/AnalyzeProgress';
import { useLanguage } from '../lib/i18n';

export interface ReanalyzePayload {
  source: 'current' | 'pr' | 'git';
  prRef?: string;
  headSha?: string;
  base?: string;
  engine?: 'auto' | 'agy' | 'claude' | 'gemini' | 'codex' | 'none';
  model?: string;
  reasoningEffort?: AppSettings['reasoningEffort'];
  noCache?: boolean;
  refreshLatest?: boolean;
}

interface UseAnalyzeStreamOptions {
  session: ReviewSession | null;
  settings: AppSettings;
  hasActiveComments: () => boolean;
  onBeforeSwitch: () => void;
  onSessionReady: (session: ReviewSession, routePrRef?: string) => void;
}

export function useAnalyzeStream({
  session,
  settings,
  hasActiveComments,
  onBeforeSwitch,
  onSessionReady,
}: UseAnalyzeStreamOptions) {
  const { language, t } = useLanguage();
  const [analyzingState, setAnalyzingState] = useState<AnalyzeProgressState | null>(null);
  const [analyzeError, setAnalyzeError] = useState<{ message: string; target?: string } | null>(null);
  const [cancelledTarget, setCancelledTarget] = useState<string | null>(null);
  const [refreshBlocked, setRefreshBlocked] = useState(false);

  const analyzeRequestRef = useRef<AbortController | null>(null);
  const lastAnalyzeRef = useRef<{ payload: ReanalyzePayload; navigationSignal?: AbortSignal } | null>(null);

  useEffect(() => () => analyzeRequestRef.current?.abort(), []);

  const reanalyze = useCallback(
    async (payload: ReanalyzePayload, navigationSignal?: AbortSignal) => {
      if (payload.refreshLatest && hasActiveComments()) {
        setRefreshBlocked(true);
        return;
      }
      setRefreshBlocked(false);

      const resolvedPayload: ReanalyzePayload = {
        source: payload.source,
        prRef: payload.prRef,
        headSha: payload.headSha,
        base: payload.base,
        engine: payload.engine ?? (navigationSignal ? undefined : settings.defaultEngine),
        model: payload.model ?? (navigationSignal ? undefined : settings.model),
        reasoningEffort: payload.reasoningEffort ?? (navigationSignal ? undefined : settings.reasoningEffort),
        noCache: payload.noCache ?? (navigationSignal ? undefined : !settings.useCache),
        refreshLatest: payload.refreshLatest,
      };
      lastAnalyzeRef.current = { payload: resolvedPayload, navigationSignal };
      setAnalyzeError(null);
      setCancelledTarget(null);

      let mode: 'switch' | 'reanalyze' = 'reanalyze';
      let targetLabel = session?.meta.title ?? t('현재 변경 내역');

      if (payload.source === 'pr') {
        const ref = (payload.prRef ?? '').trim();
        const numMatch = ref.match(/^#?(\d+)$/);
        const urlMatch = ref.match(/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/i);
        const prNumber = numMatch?.[1] ?? urlMatch?.[2] ?? ref.match(/\/pull\/(\d+)\/?(?:[?#].*)?$/)?.[1];
        const isSamePr =
          session?.meta.kind === 'github-pr' &&
          Boolean(prNumber) &&
          String(session.meta.prNumber) === prNumber &&
          (!urlMatch || !session.meta.prUrl || session.meta.prUrl.toLowerCase().includes(`/${urlMatch[1].toLowerCase()}/pull/${prNumber}`));
        mode = isSamePr ? 'reanalyze' : 'switch';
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
      const signal = navigationSignal ? AbortSignal.any([request.signal, navigationSignal]) : request.signal;

      if (mode === 'switch') {
        window.scrollTo({ top: 0, behavior: 'instant' });
        onBeforeSwitch();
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
        const { refreshLatest: _, ...bodyPayload } = resolvedPayload;
        const res = await fetch('/api/reanalyze/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...bodyPayload,
            language,
            refreshCache: payload.source === 'current',
          }),
          signal,
        });
        if (!res.ok || !res.body) {
          throw new Error('재분석 스트림에 연결하지 못했어요.');
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let finalSession: ReviewSession | null = null;

        while (true) {
          const { value, done } = await reader.read();
          if (signal.aborted) return;
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split('\n\n');
          buffer = parts.pop() ?? '';

          for (const rawEvent of parts) {
            const line = rawEvent.split('\n').find((l) => l.startsWith('data:'));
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
                  completedStages: stageChanged
                    ? [...prev.completedStages, prev.stage]
                    : prev.completedStages,
                  stageStartedAt: stageChanged ? receivedAt : prev.stageStartedAt,
                  label:
                    evt.label === undefined
                      ? stageChanged
                        ? undefined
                        : prev.label
                      : { message: evt.label, values: evt.labelValues },
                  detail:
                    evt.detail === undefined
                      ? stageChanged
                        ? undefined
                        : prev.detail
                      : { message: evt.detail, values: evt.detailValues },
                  receivedBytes,
                  aiBlocks: stage === 'ai' ? (evt.aiBlocks ?? prev.aiBlocks) : undefined,
                  firstOutputAt:
                    stage === 'ai' && receivedBytes > 0
                      ? (prev.firstOutputAt ?? receivedAt)
                      : undefined,
                  logs: nextLogs,
                };
              });
            } else if (evt.type === 'done' && evt.session) {
              finalSession = evt.session;
            } else if (evt.type === 'error') {
              throw new Error(evt.error ?? '재분석에 실패했어요.');
            }
          }
        }

        if (signal.aborted) return;
        if (!finalSession) {
          throw new Error('분석 결과를 받지 못했어요.');
        }
        setAnalyzingState((prev) => prev ? {
          ...prev,
          stage: 'validate',
          completedStages: ['fetch', 'parse', 'cache', 'ai', 'validate'],
          completed: true,
        } : prev);
        await new Promise((resolve) => window.setTimeout(resolve, 320));
        if (signal.aborted) return;
        onSessionReady(finalSession, navigationSignal ? payload.prRef : undefined);
      } catch (err) {
        if (!signal.aborted) {
          const message = err instanceof Error ? err.message : '재분석에 실패했어요.';
          setAnalyzeError({ message, target: targetLabel });
        }
      } finally {
        request.abort();
        if (analyzeRequestRef.current === request) {
          analyzeRequestRef.current = null;
          setAnalyzingState(null);
        }
      }
    },
    [hasActiveComments, language, onBeforeSwitch, onSessionReady, session, settings, t],
  );

  const cancelAnalysis = useCallback(() => {
    const request = analyzeRequestRef.current;
    if (!request || !analyzingState) return;
    analyzeRequestRef.current = null;
    request.abort();
    setCancelledTarget(analyzingState.targetLabel);
    setAnalyzingState(null);
  }, [analyzingState]);

  const retryAnalysis = useCallback(() => {
    const lastRequest = lastAnalyzeRef.current;
    if (lastRequest) void reanalyze(lastRequest.payload, lastRequest.navigationSignal);
  }, [reanalyze]);

  const retryAi = useCallback(() => {
    const prev = lastAnalyzeRef.current?.payload;
    void reanalyze({
      source: 'current',
      engine: prev?.engine ?? settings.defaultEngine,
      model: prev?.model ?? settings.model,
      reasoningEffort: prev?.reasoningEffort ?? settings.reasoningEffort,
    });
  }, [reanalyze, settings]);

  return {
    analyzingState,
    analyzeError,
    setAnalyzeError,
    cancelledTarget,
    setCancelledTarget,
    refreshBlocked,
    setRefreshBlocked,
    reanalyze,
    cancelAnalysis,
    retryAnalysis,
    retryAi,
  };
}
