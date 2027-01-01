import { useCallback, useEffect, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import type { ExistingPrComment, ReviewSession } from '../../shared/types';

interface CommentLoadState {
  id: string;
  status: 'loading' | 'ready' | 'error';
  error?: string;
  canRetry?: boolean;
}

export function preserveReadingPosition(reader: HTMLElement | null, update: () => void) {
  const focus = document.activeElement;
  const bounds = reader?.getBoundingClientRect();
  const editor = focus instanceof HTMLElement && focus.matches('input, textarea') && reader?.contains(focus)
    ? focus
    : undefined;
  let anchor: Element | undefined = editor;
  if (!anchor && bounds) {
    const x = bounds.left + bounds.width / 2;
    for (let y = Math.max(bounds.top, 64); y < Math.min(bounds.bottom, window.innerHeight); y += 24) {
      const match = document.elementFromPoint(x, y)?.closest('.diff-row');
      if (match && reader?.contains(match)) {
        anchor = match;
        break;
      }
    }
  }
  if (!anchor) {
    update();
    return;
  }
  const before = anchor.getBoundingClientRect().top;
  flushSync(update);
  if (!anchor.isConnected) return;
  const offset = anchor.getBoundingClientRect().top - before;
  if (Math.abs(offset) >= 1) window.scrollBy({ top: offset, behavior: 'instant' });
}

export function useReviewDetails(
  session: ReviewSession | null,
  enabled: boolean,
  readerRef: RefObject<HTMLDivElement | null>,
  setExistingComments: (id: string, comments: ExistingPrComment[]) => void,
) {
  const id = session?.id;
  const hasDiff = Boolean(session?.coverage.totalHunks);
  const isPr = session?.meta.kind === 'github-pr' && Boolean(session.meta.prNumber);
  const prUrl = session?.meta.prUrl;
  const [commentState, setCommentState] = useState<CommentLoadState>();
  const [retry, setRetry] = useState(0);
  const retryComments = useCallback(() => setRetry((value) => value + 1), []);

  useEffect(() => {
    if (!id || !hasDiff || !enabled) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ session: id });
    void fetch(`/api/session/callers?${query}`, { signal: controller.signal }).catch(() => {});
    return () => controller.abort();
  }, [id, hasDiff, enabled]);

  useEffect(() => {
    if (!id || !isPr || !enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    const query = new URLSearchParams({ session: id });
    if (prUrl && /^https:\/\/github\.com\//i.test(prUrl)) query.set('pr', prUrl);
    setCommentState({ id, status: 'loading' });
    fetch(`/api/session/comments?${query}`, { signal })
      .then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => null) as { error?: string } | null;
          if (!signal.aborted) {
            preserveReadingPosition(readerRef.current, () => setCommentState({
              id, status: 'error', error: body?.error, canRetry: res.status !== 409 && res.status !== 400,
            }));
          }
          return;
        }
        const { comments } = await res.json() as { comments: ExistingPrComment[] };
        if (signal.aborted) return;
        preserveReadingPosition(readerRef.current, () => {
          setExistingComments(id, comments);
          setCommentState({ id, status: 'ready' });
        });
      })
      .catch(() => {
        if (!signal.aborted) {
          preserveReadingPosition(readerRef.current, () => setCommentState({ id, status: 'error', canRetry: true }));
        }
      });
    return () => controller.abort();
  }, [id, isPr, prUrl, enabled, readerRef, setExistingComments, retry]);

  const current = commentState?.id === id ? commentState : undefined;
  return {
    status: isPr && enabled ? (current?.status ?? 'loading') : undefined,
    error: current?.error,
    canRetry: current?.canRetry,
    retryComments,
  };
}
