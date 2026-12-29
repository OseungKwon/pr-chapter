import { useCallback, useEffect, useRef, useState } from 'react';

export function useViewport() {
  const [isMobileViewport, setIsMobileViewport] = useState(
    () => typeof window !== 'undefined' && window.innerWidth <= 960,
  );
  const [mobileRailOpen, setMobileRailOpen] = useState(false);
  const mobileRailTriggerRef = useRef<HTMLButtonElement>(null);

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

  const closeMobileRail = useCallback(() => {
    setMobileRailOpen(false);
    requestAnimationFrame(() => {
      if (!document.querySelector('dialog[open]')) {
        mobileRailTriggerRef.current?.focus({ preventScroll: true });
      }
    });
  }, []);

  const toggleMobileRail = useCallback(() => {
    setMobileRailOpen((v) => !v);
  }, []);

  return {
    isMobileViewport,
    mobileRailOpen,
    setMobileRailOpen,
    mobileRailTriggerRef,
    closeMobileRail,
    toggleMobileRail,
  };
}
