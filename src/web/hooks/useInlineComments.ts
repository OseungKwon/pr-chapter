import { useCallback, useState } from 'react';
import type { CommentSide, InlineCommentDraft, ReviewSession } from '../../shared/types';
import { loadComments, saveComments } from '../lib/storage';

export interface AddCommentPayload {
  hunkId: string;
  filePath: string;
  side: CommentSide;
  line: number;
  startSide?: CommentSide;
  startLine?: number;
  body: string;
}

export function useInlineComments(session: ReviewSession | null) {
  const [comments, setComments] = useState<InlineCommentDraft[]>([]);

  const syncForSession = useCallback((next: ReviewSession) => {
    setComments(loadComments(next.diffHash || next.id));
  }, []);

  const persistComments = useCallback(
    (updater: (prev: InlineCommentDraft[]) => InlineCommentDraft[]) => {
      if (!session) return;
      const key = session.diffHash || session.id;
      setComments((prev) => {
        const next = updater(prev);
        saveComments(key, next);
        return next;
      });
    },
    [session],
  );

  const addComment = useCallback(
    (payload: AddCommentPayload) => {
      persistComments((prev) => [
        ...prev,
        {
          id: `c-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          hunkId: payload.hunkId,
          filePath: payload.filePath,
          side: payload.side,
          line: payload.line,
          startSide: payload.startSide,
          startLine: payload.startLine,
          body: payload.body,
          createdAt: new Date().toISOString(),
        },
      ]);
    },
    [persistComments],
  );

  const updateComment = useCallback(
    (id: string, body: string) => {
      persistComments((prev) => prev.map((c) => (c.id === id ? { ...c, body } : c)));
    },
    [persistComments],
  );

  const deleteComment = useCallback(
    (id: string) => {
      persistComments((prev) => prev.filter((c) => c.id !== id));
    },
    [persistComments],
  );

  const clearComments = useCallback(() => {
    persistComments(() => []);
  }, [persistComments]);

  return {
    comments,
    syncForSession,
    addComment,
    updateComment,
    deleteComment,
    clearComments,
  };
}
