import { useEffect, useRef, useState } from 'react';
import type { ReviewSession } from '../../shared/types';

const PR_HEAD_INTERVAL_MS = 45_000;
const FOCUS_THROTTLE_MS = 10_000;

export interface PendingPrCommit {
  sha: string;
  message: string;
}

export function usePrHeadUpdate(session: ReviewSession | null, analyzing: boolean) {
  const sessionId = session?.id;
  const headSha = session?.headSha;
  const canCheck = session?.meta.kind === 'github-pr' && Boolean(session.meta.prUrl);
  const [remote, setRemote] = useState<{
    sessionId: string;
    sha: string;
    latestMessage?: string;
    newCommits?: PendingPrCommit[];
  } | null>(null);
  const [dismissed, setDismissed] = useState<{ sessionId: string; sha: string } | null>(null);
  const lastCheckedAtRef = useRef(0);

  useEffect(() => {
    if (!sessionId || !headSha || !canCheck || analyzing) return;
    const request = new AbortController();
    let checking = false;

    const check = async (force = false) => {
      if (document.visibilityState !== 'visible' || checking) return;
      const now = Date.now();
      if (!force && now - lastCheckedAtRef.current < FOCUS_THROTTLE_MS) return;
      lastCheckedAtRef.current = now;
      checking = true;
      try {
        const params = new URLSearchParams({ session: sessionId });
        const response = await fetch(`/api/pr/head?${params}`, { signal: request.signal });
        if (response.status !== 200) return;
        const head = (await response.json()) as {
          headSha: string;
          latestMessage?: string;
          newCommits?: PendingPrCommit[];
        };
        if (!request.signal.aborted) {
          setRemote({
            sessionId,
            sha: head.headSha,
            latestMessage: head.latestMessage,
            newCommits: head.newCommits,
          });
        }
      } catch {
        // A failed background check leaves the open review and notification in place.
      } finally {
        checking = false;
      }
    };

    const onFocusOrVisible = () => {
      void check(false);
    };

    lastCheckedAtRef.current = 0;
    void check(true);
    const timer = window.setInterval(() => void check(true), PR_HEAD_INTERVAL_MS);
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      request.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [sessionId, headSha, canCheck, analyzing]);

  const pendingUpdate =
    remote && canCheck && !analyzing && remote.sessionId === sessionId && remote.sha !== headSha
      ? remote
      : null;
  const update =
    pendingUpdate &&
    !(pendingUpdate.sessionId === dismissed?.sessionId && pendingUpdate.sha === dismissed.sha)
      ? pendingUpdate
      : null;
  return { update, pendingUpdate, dismiss: () => setDismissed(update) };
}
