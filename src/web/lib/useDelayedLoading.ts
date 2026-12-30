import { useEffect, useState } from 'react';

/**
 * Delays showing a loading skeleton so fast local/cached responses
 * never briefly flash a skeleton before painting real content.
 */
export function useDelayedLoading(loading: boolean, delayMs = 150): boolean {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!loading) {
      setVisible(false);
      return;
    }
    const timer = window.setTimeout(() => setVisible(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [loading, delayMs]);

  return loading && visible;
}
