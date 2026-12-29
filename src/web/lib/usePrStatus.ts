import { useCallback, useEffect, useRef, useState } from 'react';
import type { PrStatusInfo, ReviewSession } from '../../shared/types';

const PR_STATUS_INTERVAL_MS = 60_000;
const FOCUS_THROTTLE_MS = 10_000;

export interface UsePrStatusResult {
  status: PrStatusInfo | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  setStatus: (next: PrStatusInfo | null) => void;
}

export function usePrStatus(
  session: ReviewSession | null,
  analyzing: boolean,
): UsePrStatusResult {
  const sessionId = session?.id;
  const prNumber = session?.meta.prNumber;
  const prUrl = session?.meta.prUrl;
  const canCheck = session?.meta.kind === 'github-pr' && Boolean(prNumber);

  const [status, setStatus] = useState<PrStatusInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlightRef = useRef(false);
  const lastFetchedAtRef = useRef(0);
  const activeSessionRef = useRef<string | undefined>(undefined);

  const fetchStatus = useCallback(
    async (options?: { force?: boolean; silent?: boolean }) => {
      if (!canCheck || !sessionId || inFlightRef.current) return;
      const now = Date.now();
      if (!options?.force && now - lastFetchedAtRef.current < FOCUS_THROTTLE_MS) {
        return;
      }

      const targetSession = sessionId;
      inFlightRef.current = true;
      if (!options?.silent) {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await fetch('/api/pr/status');
        const data = (await res.json()) as PrStatusInfo & { error?: string };
        if (!res.ok) {
          throw new Error(data.error ?? 'PR 상태를 불러오지 못했어요.');
        }
        if (activeSessionRef.current === targetSession) {
          setStatus(data);
          lastFetchedAtRef.current = Date.now();
        }
      } catch (err) {
        if (activeSessionRef.current === targetSession && !options?.silent) {
          setError(err instanceof Error ? err.message : 'PR 상태 조회 실패');
        }
      } finally {
        inFlightRef.current = false;
        if (activeSessionRef.current === targetSession) {
          setLoading(false);
        }
      }
    },
    [canCheck, sessionId],
  );

  useEffect(() => {
    activeSessionRef.current = sessionId;
    if (!canCheck || !sessionId || analyzing) {
      if (!canCheck) {
        setStatus(null);
        setError(null);
        setLoading(false);
      }
      return;
    }

    setStatus(null);
    setError(null);
    lastFetchedAtRef.current = 0;
    void fetchStatus({ force: true });

    const onVisibleCheck = () => {
      if (document.visibilityState === 'visible') {
        void fetchStatus({ silent: true });
      }
    };

    const timer = window.setInterval(onVisibleCheck, PR_STATUS_INTERVAL_MS);
    window.addEventListener('focus', onVisibleCheck);
    document.addEventListener('visibilitychange', onVisibleCheck);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onVisibleCheck);
      document.removeEventListener('visibilitychange', onVisibleCheck);
    };
  }, [canCheck, sessionId, prNumber, prUrl, analyzing, fetchStatus]);

  const refresh = useCallback(() => fetchStatus({ force: true }), [fetchStatus]);

  return { status, loading, error, refresh, setStatus };
}
