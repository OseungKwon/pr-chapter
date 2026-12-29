import { useEffect } from 'react';
import type { FeatureGroup, ReviewSession } from '../../shared/types';

interface UseAppShortcutsOptions {
  enabled: boolean;
  modalOpen: boolean;
  session: ReviewSession | null;
  activeGroup: FeatureGroup | null;
  onTogglePalette: () => void;
  onOpenPalette: () => void;
  onSelectGroup: (groupId: string) => void;
  onToggleTests: () => void;
}

export function useAppShortcuts({
  enabled,
  modalOpen,
  session,
  activeGroup,
  onTogglePalette,
  onOpenPalette,
  onSelectGroup,
  onToggleTests,
}: UseAppShortcutsOptions) {
  useEffect(() => {
    if (!enabled || !session) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const isInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onTogglePalette();
        return;
      }

      if (modalOpen || isInput) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const idx = session.groups.findIndex((g) => g.id === activeGroup?.id);
      if (e.key === '/') {
        e.preventDefault();
        onOpenPalette();
      } else if (e.key === 'j' && idx >= 0 && idx < session.groups.length - 1) {
        e.preventDefault();
        onSelectGroup(session.groups[idx + 1].id);
      } else if (e.key === 'k' && idx > 0) {
        e.preventDefault();
        onSelectGroup(session.groups[idx - 1].id);
      } else if (e.key === 't') {
        e.preventDefault();
        onToggleTests();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    enabled,
    modalOpen,
    session,
    activeGroup,
    onTogglePalette,
    onOpenPalette,
    onSelectGroup,
    onToggleTests,
  ]);
}
