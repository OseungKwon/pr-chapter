import type { DiffHunk, FeedbackCheckItem, PrReviewThread } from '../shared/types.js';

const LINE_PROXIMITY = 15;

/**
 * Rule-based re-review matcher that compares unresolved review threads against
 * newly changed delta hunks without spending LLM tokens.
 */
export function matchThreadsAgainstDelta(
  threads: PrReviewThread[],
  deltaHunks: DiffHunk[],
): FeedbackCheckItem[] {
  const hunksByFile = new Map<string, DiffHunk[]>();
  for (const h of deltaHunks) {
    const list = hunksByFile.get(h.filePath) ?? [];
    list.push(h);
    hunksByFile.set(h.filePath, list);
  }

  return threads
    .filter((t) => !t.isResolved)
    .map((thread) => {
      const firstComment = thread.comments[0];
      const targetLine = thread.line ?? 0;
      const candidates = hunksByFile.get(thread.path) ?? [];
      const matched = candidates.find((h) => {
        if (targetLine <= 0) return true;
        const start = h.newStart - LINE_PROXIMITY;
        const end = h.newStart + Math.max(h.newLines, 1) + LINE_PROXIMITY;
        return targetLine >= start && targetLine <= end;
      });

      return {
        threadId: thread.id,
        filePath: thread.path,
        line: targetLine,
        commentAuthor: firstComment?.author ?? '',
        commentBody: firstComment?.body ?? '',
        commentCreatedAt: firstComment?.createdAt ?? '',
        status: matched ? 'addressed' : 'unchanged',
        deltaHunkId: matched?.id,
      };
    });
}
