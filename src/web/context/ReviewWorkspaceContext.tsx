import { createContext, useContext, type RefObject } from 'react';
import type {
  FeatureGroup,
  InlineCommentDraft,
  ReviewSession,
  ThemeId,
  ViewMode,
} from '../../shared/types';
import type { AddCommentPayload } from '../hooks/useInlineComments';
import type { PendingPrCommit } from '../lib/usePrHeadUpdate';

export type WorkspaceModalId = 'source' | 'settings' | 'palette' | 'submit' | 'prStatus';

export interface ReviewWorkspaceContextValue {
  session: ReviewSession;
  theme: ThemeId;
  setTheme: (theme: ThemeId) => void;
  viewMode: ViewMode;
  effectiveViewMode: ViewMode;
  setViewMode: (mode: ViewMode) => void;
  activeGroupId: string;
  fileGroups: FeatureGroup[];
  selectGroup: (id: string, hunkId?: string) => void;
  comments: InlineCommentDraft[];
  addComment: (payload: AddCommentPayload) => void;
  updateComment: (id: string, body: string) => void;
  deleteComment: (id: string) => void;
  deltaHunkSet: Set<string>;
  deltaOnly: boolean;
  toggleDeltaOnly: () => void;
  showAllDelta: () => void;
  markDeltaSeen: () => void;
  collapsedHunks: Set<string>;
  toggleCollapseHunk: (hunkId: string) => void;
  expandContext: (hunkId: string, direction: 'up' | 'down') => Promise<void>;
  switchingTargetLabel: string | null;
  prState?: string;
  isAnalyzing: boolean;
  hasPendingPrUpdate: boolean;
  pendingPrUpdateMessage?: string;
  pendingPrCommits?: PendingPrCommit[];
  reanalyzeCurrent: () => void;
  isMobileViewport: boolean;
  mobileRailOpen: boolean;
  mobileRailTriggerRef: RefObject<HTMLButtonElement | null>;
  toggleMobileRail: () => void;
  closeMobileRail: () => void;
  openModal: (modal: WorkspaceModalId) => void;
  goHome: () => void;
}

const ReviewWorkspaceContext = createContext<ReviewWorkspaceContextValue | null>(null);

export const ReviewWorkspaceProvider = ReviewWorkspaceContext.Provider;

export function useReviewWorkspace(): ReviewWorkspaceContextValue {
  const ctx = useContext(ReviewWorkspaceContext);
  if (!ctx) {
    throw new Error('useReviewWorkspace must be used within ReviewWorkspaceProvider');
  }
  return ctx;
}
