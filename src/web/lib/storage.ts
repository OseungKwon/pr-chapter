import type { InlineCommentDraft, ThemeId, ViewMode } from '../../shared/types';

const THEME_KEY = 'pr-chapter:theme';
const VIEW_MODE_KEY = 'pr-chapter:view-mode';
const REVIEWED_PREFIX = 'pr-chapter:reviewed:';
const COMMENTS_PREFIX = 'pr-chapter:comments:';

export function loadSavedTheme(): ThemeId {
  try {
    const val = localStorage.getItem(THEME_KEY);
    if (
      val === 'one-dark' ||
      val === 'github-dimmed' ||
      val === 'github-dark' ||
      val === 'github-light' ||
      val === 'one-light'
    ) {
      return val;
    }
  } catch {
    // ignore storage errors
  }
  return 'one-dark';
}

export function saveTheme(theme: ThemeId): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // ignore
  }
}

export function loadViewMode(): ViewMode {
  try {
    const val = localStorage.getItem(VIEW_MODE_KEY);
    if (val === 'unified' || val === 'split') return val;
  } catch {
    // ignore
  }
  return 'unified';
}

export function saveViewMode(mode: ViewMode): void {
  try {
    localStorage.setItem(VIEW_MODE_KEY, mode);
  } catch {
    // ignore
  }
}

export function loadReviewedGroups(sessionKey: string): Set<string> {
  try {
    const raw = localStorage.getItem(`${REVIEWED_PREFIX}${sessionKey}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((x): x is string => typeof x === 'string'));
    }
  } catch {
    // ignore
  }
  return new Set();
}

export function saveReviewedGroups(sessionKey: string, ids: Set<string>): void {
  try {
    localStorage.setItem(`${REVIEWED_PREFIX}${sessionKey}`, JSON.stringify(Array.from(ids)));
  } catch {
    // ignore
  }
}

export function loadComments(diffHash: string): InlineCommentDraft[] {
  try {
    const raw = localStorage.getItem(`${COMMENTS_PREFIX}${diffHash}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (c): c is InlineCommentDraft =>
          Boolean(c) &&
          typeof c === 'object' &&
          typeof (c as InlineCommentDraft).id === 'string' &&
          typeof (c as InlineCommentDraft).body === 'string',
      );
    }
  } catch {
    // ignore
  }
  return [];
}

export function saveComments(diffHash: string, comments: InlineCommentDraft[]): void {
  try {
    localStorage.setItem(`${COMMENTS_PREFIX}${diffHash}`, JSON.stringify(comments));
  } catch {
    // ignore
  }
}
