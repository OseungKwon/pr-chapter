import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DiffLine, HunkLayer, InlineCommentDraft, ReviewSession } from '../../shared/types';
import { buildSessionPath, matchesPrRoute, OVERVIEW_GROUP_ID, parseRoute, syncBrowserUrl, type PrRoute } from '../lib/routes';
import { buildFileGroups, FILE_GROUP_PREFIX } from '../lib/fileGroups';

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
  const [pendingPrRoute, setPendingPrRoute] = useState<PrRoute | null>(null);
  const [routePreviewId, setRoutePreviewId] = useState<string>();
  const pendingPrRouteRef = useRef<PrRoute | null>(null);
  const setPrRoute = useCallback((route: PrRoute | null) => {
    pendingPrRouteRef.current = route;
    setPendingPrRoute(route);
    setRoutePreviewId(undefined);
  }, []);

  const applySession = useCallback(
    (next: ReviewSession, groupId?: string) => {
      const defaultGroup = next.groups[0]?.id ?? buildFileGroups(next.hunks)[0]?.id ?? '';
      const requestedGroupExists = groupId === OVERVIEW_GROUP_ID
        || next.groups.some((group) => group.id === groupId)
        || (groupId?.startsWith(FILE_GROUP_PREFIX) && Object.values(next.hunks)
          .some((hunk) => FILE_GROUP_PREFIX + hunk.filePath === groupId));
      setSession(next);
      setActiveGroupId(requestedGroupExists ? (groupId ?? defaultGroup) : defaultGroup);
      setSelectedLayer('all');
      setTestsOpen(false);
      setDeltaOnly(false);
      setCollapsedHunks(new Set());
      onSyncComments(next);
    },
    [onSyncComments],
  );

  const finishPreview = useCallback((next: ReviewSession) => {
    setSession((current) => {
      if (current?.id !== next.id || !current.analysisPending) return current;
      const hunks = Object.fromEntries(Object.entries(next.hunks).map(([id, hunk]) => {
        const visible = current.hunks[id];
        return [id, visible ? { ...hunk, lines: visible.lines, canExpandDown: visible.canExpandDown } : hunk];
      }));
      return { ...next, hunks, existingComments: current.existingComments ?? next.existingComments };
    });
  }, []);

  const shownPreviewRef = useRef<string | undefined>(undefined);
  const applyAnalyzedSession = useCallback((next: ReviewSession, routePrRef?: string) => {
    const route = pendingPrRouteRef.current;
    if (route?.prRef !== routePrRef) return;
    if (next.analysisPending) {
      if (route?.groupId && !route.groupId.startsWith(FILE_GROUP_PREFIX)) return;
      shownPreviewRef.current = next.id;
      if (route) setRoutePreviewId(next.id);
      applySession(next, route?.groupId);
      return;
    }
    if (route) setPrRoute(null);
    if (shownPreviewRef.current === next.id) {
      shownPreviewRef.current = undefined;
      finishPreview(next);
    } else {
      applySession(next, route ? (route.groupId ?? OVERVIEW_GROUP_ID) : undefined);
    }
  }, [applySession, finishPreview, setPrRoute]);

  const setExistingComments = useCallback((id: string, comments: NonNullable<ReviewSession['existingComments']>) => {
    setSession((current) => current?.id === id ? { ...current, existingComments: comments } : current);
  }, []);

  const completePolledPreview = useCallback((next: ReviewSession) => {
    if (shownPreviewRef.current === next.id) {
      shownPreviewRef.current = undefined;
      if (pendingPrRouteRef.current) setPrRoute(null);
    }
    finishPreview(next);
  }, [finishPreview, setPrRoute]);

  useEffect(() => {
    if (!session || pendingPrRoute) return;
    if (showHome) {
      syncBrowserUrl('/', 'replace');
      return;
    }
    syncBrowserUrl(buildSessionPath(session, activeGroupId || undefined), 'replace');
  }, [session, activeGroupId, showHome, pendingPrRoute]);

  useEffect(() => {
    const onPopState = () => {
      const route = parseRoute(window.location.pathname, window.location.search);
      setPrRoute(route.kind === 'pr' && session && !matchesPrRoute(session, route) ? route : null);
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
  }, [session, setPrRoute]);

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
        const needsPr = route.kind === 'pr' && !matchesPrRoute(data, route);
        setPrRoute(needsPr ? route : null);
        setShowHome(route.kind === 'home');
        applySession(data, route.kind === 'pr' && !needsPr
          ? (route.groupId ?? (data.analysisPending ? undefined : OVERVIEW_GROUP_ID))
          : route.kind === 'local' ? route.groupId : undefined);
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
  }, [applySession, setPrRoute]);

  const isOverviewActive = activeGroupId === OVERVIEW_GROUP_ID;

  const sessionHunks = session?.hunks;
  const fileGroups = useMemo(() => sessionHunks ? buildFileGroups(sessionHunks) : [], [sessionHunks]);
  const activeGroup = useMemo(() => {
    if (!session) return null;
    return fileGroups.find((group) => group.id === activeGroupId)
      ?? session.groups.find((group) => group.id === activeGroupId)
      ?? session.groups[0] ?? fileGroups[0] ?? null;
  }, [session, activeGroupId, fileGroups]);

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
        session: requestSessionId,
        path: hunk.filePath,
        start: String(start),
        end: String(end),
      });
      try {
        const res = await fetch(`/api/file-context?${qs.toString()}`);
        if (!res.ok) {
          const data = await res.json().catch(() => null) as { error?: string } | null;
          onContextError(data?.error ?? '주변 코드 컨텍스트를 불러오지 못했어요.');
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
    if (!requestSessionId) return;
    try {
      const query = new URLSearchParams({ session: requestSessionId });
      const res = await fetch(`/api/delta/mark-seen?${query}`, { method: 'POST' });
      if (!res.ok) {
        const data = await res.json().catch(() => null) as { error?: string } | null;
        onContextError(data?.error ?? '기준점 저장에 실패했어요.');
        return;
      }
      const next = (await res.json()) as ReviewSession;
      setSession((prev) => prev?.id === requestSessionId ? { ...prev, delta: next.delta } : prev);
      setDeltaOnly(false);
    } catch {
      // ignore network failure
    }
  }, [session?.id, onContextError]);

  const jumpToComment = useCallback(
    (comment: InlineCommentDraft) => {
      if (!session) return;
      const ownerGroup = (activeGroupId.startsWith(FILE_GROUP_PREFIX) ? fileGroups : session.groups).find(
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
    [session, activeGroupId, fileGroups, deltaOnly, deltaHunkSet],
  );

  const goHome = useCallback(() => {
    setPrRoute(null);
    syncBrowserUrl('/', 'push');
    setShowHome(true);
  }, [setPrRoute]);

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
    applyAnalyzedSession,
    completePolledPreview,
    setExistingComments,
    pendingPrRoute,
    awaitingPrRoute: Boolean(pendingPrRoute && (!routePreviewId || routePreviewId !== session?.id)),
    fileGroups,
    selectGroup,
    expandContext,
    markDeltaSeen,
    jumpToComment,
  };
}
