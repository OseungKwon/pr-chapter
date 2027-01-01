import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DiffLine, HunkLayer, InlineCommentDraft, ReviewSession } from '../../shared/types';
import { buildSessionPath, OVERVIEW_GROUP_ID, parseRoute, syncBrowserUrl } from '../lib/routes';

interface UseReviewSessionOptions {
  onSyncComments: (session: ReviewSession) => void;
  onContextError: (message: string) => void;
}

export function useReviewSession({ onSyncComments, onContextError }: UseReviewSessionOptions) {
  const [session, setSession] = useState<ReviewSession | null>(null);
  const [loadError, setLoadError] = useState<{ message: string; status?: number } | null>(null);
  const [activeGroupId, setActiveGroupId] = useState<string>('');
  const [selectedLayer, setSelectedLayer] = useState<HunkLayer | 'all'>('all');
  const [testsOpen, setTestsOpen] = useState(false);
  const [deltaOnly, setDeltaOnly] = useState(false);
  const [collapsedHunks, setCollapsedHunks] = useState<Set<string>>(() => new Set());
  const [showHome, setShowHome] = useState(
    () => parseRoute(window.location.pathname, window.location.search).kind === 'home',
  );

  const applySession = useCallback(
    (next: ReviewSession) => {
      setSession(next);
      setActiveGroupId(next.groups[0]?.id ?? '');
      setSelectedLayer('all');
      setTestsOpen(false);
      setDeltaOnly(false);
      setCollapsedHunks(new Set());
      onSyncComments(next);
    },
    [onSyncComments],
  );

  useEffect(() => {
    if (!session) return;
    if (showHome) {
      syncBrowserUrl('/', 'replace');
      return;
    }
    syncBrowserUrl(buildSessionPath(session, activeGroupId || undefined), 'replace');
  }, [session, activeGroupId, showHome]);

  useEffect(() => {
    const onPopState = () => {
      const route = parseRoute(window.location.pathname, window.location.search);
      if (route.kind === 'home') {
        setShowHome(true);
        return;
      }
      setShowHome(false);
      if (route.kind === 'pr') {
        setActiveGroupId(route.groupId ?? OVERVIEW_GROUP_ID);
      } else if (route.kind === 'local') {
        setActiveGroupId(route.groupId ?? '');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/session')
      .then(async (res) => {
        if (!res.ok) {
          if (active) setLoadError({ message: '세션을 불러오지 못했어요 ({0})', status: res.status });
          return null;
        }
        return (await res.json()) as ReviewSession;
      })
      .then((data) => {
        if (!active || !data) return;
        const route = parseRoute(window.location.pathname, window.location.search);
        applySession(data);
        if (route.kind === 'home') {
          setShowHome(true);
          syncBrowserUrl('/', 'replace');
          return;
        }
        if ((route.kind === 'pr' || route.kind === 'local') && route.groupId) {
          setActiveGroupId(route.groupId);
        }
        syncBrowserUrl(
          buildSessionPath(
            data,
            route.kind === 'pr' || route.kind === 'local' ? route.groupId : undefined,
          ),
          'replace',
        );
      })
      .catch((err) => {
        if (active) {
          setLoadError({
            message: err instanceof Error ? err.message : '로컬 서버에 연결하지 못했어요.',
          });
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

  const deltaHunkSet = useMemo(
    () => new Set(session?.delta?.changedHunkIds ?? []),
    [session],
  );

  const selectGroup = useCallback(
    (id: string, hunkId?: string) => {
      setActiveGroupId(id);
      setSelectedLayer('all');
      if (hunkId && session) {
        const targetGroup = session.groups.find((g) => g.id === id);
        setTestsOpen(Boolean(targetGroup?.testHunkIds.includes(hunkId)));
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

  const toggleCollapseHunk = useCallback((hunkId: string) => {
    setCollapsedHunks((prev) => {
      const next = new Set(prev);
      if (next.has(hunkId)) next.delete(hunkId);
      else next.add(hunkId);
      return next;
    });
  }, []);

  const toggleCollapseHunks = useCallback((hunkIds: string[]) => {
    if (hunkIds.length === 0) return;
    setCollapsedHunks((prev) => {
      const allClosed = hunkIds.every((id) => prev.has(id));
      const next = new Set(prev);
      for (const id of hunkIds) {
        if (allClosed) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }, []);

  const expandContext = useCallback(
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

      const requestSessionId = session.id;
      const qs = new URLSearchParams({
        path: hunk.filePath,
        start: String(start),
        end: String(end),
      });
      try {
        const res = await fetch(`/api/file-context?${qs.toString()}`);
        if (!res.ok) {
          onContextError('주변 코드 컨텍스트를 불러오지 못했어요.');
          return;
        }
        const data = (await res.json()) as { lines: DiffLine[]; totalLines: number };
        if (!data.lines || data.lines.length === 0) {
          if (direction === 'down') {
            setSession((prev) => {
              if (!prev || prev.id !== requestSessionId) return prev;
              const target = prev.hunks[hunkId];
              if (!target || target.filePath !== hunk.filePath) return prev;
              return {
                ...prev,
                hunks: {
                  ...prev.hunks,
                  [hunkId]: { ...target, canExpandDown: false },
                },
              };
            });
          }
          return;
        }

        setSession((prev) => {
          if (!prev || prev.id !== requestSessionId) return prev;
          const target = prev.hunks[hunkId];
          if (!target || target.filePath !== hunk.filePath) return prev;
          const nextLines =
            direction === 'up' ? [...data.lines, ...target.lines] : [...target.lines, ...data.lines];
          const lastFetchedLine = data.lines[data.lines.length - 1]?.newLine ?? 0;
          const reachedEnd =
            direction === 'down' && (end >= data.totalLines || lastFetchedLine >= data.totalLines);
          return {
            ...prev,
            hunks: {
              ...prev.hunks,
              [hunkId]: {
                ...target,
                lines: nextLines,
                ...(direction === 'down'
                  ? { canExpandDown: reachedEnd ? false : target.canExpandDown }
                  : {}),
              },
            },
          };
        });
      } catch {
        onContextError('주변 코드 컨텍스트를 불러오지 못했어요.');
      }
    },
    [session, onContextError],
  );

  const markDeltaSeen = useCallback(async () => {
    const requestSessionId = session?.id;
    try {
      const res = await fetch('/api/delta/mark-seen', { method: 'POST' });
      if (!res.ok) return;
      const next = (await res.json()) as ReviewSession;
      setSession((prev) => (requestSessionId && prev?.id !== requestSessionId ? prev : next));
      setDeltaOnly(false);
    } catch {
      // ignore network failure
    }
  }, [session?.id]);

  const jumpToComment = useCallback(
    (comment: InlineCommentDraft) => {
      if (!session) return;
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
      setCollapsedHunks((prev) => {
        if (!prev.has(comment.hunkId)) return prev;
        const next = new Set(prev);
        next.delete(comment.hunkId);
        return next;
      });
      if (deltaOnly && !deltaHunkSet.has(comment.hunkId)) {
        setDeltaOnly(false);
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
          window.setTimeout(() => commentEl.classList.remove('is-focused-comment'), 1800);
          return;
        }
        if (attemptsLeft > 0) {
          requestAnimationFrame(() => focusTarget(attemptsLeft - 1));
          return;
        }
        target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      };

      requestAnimationFrame(() => focusTarget(6));
    },
    [session, deltaOnly, deltaHunkSet],
  );

  const goHome = useCallback(() => {
    syncBrowserUrl('/', 'push');
    setShowHome(true);
  }, []);

  const toggleDeltaOnly = useCallback(() => setDeltaOnly((v) => !v), []);

  return {
    session,
    loadError,
    activeGroupId,
    activeGroup,
    isOverviewActive,
    selectedLayer,
    setSelectedLayer,
    testsOpen,
    setTestsOpen,
    deltaOnly,
    setDeltaOnly,
    toggleDeltaOnly,
    deltaHunkSet,
    collapsedHunks,
    toggleCollapseHunk,
    toggleCollapseHunks,
    showHome,
    setShowHome,
    goHome,
    applySession,
    selectGroup,
    expandContext,
    markDeltaSeen,
    jumpToComment,
  };
}
