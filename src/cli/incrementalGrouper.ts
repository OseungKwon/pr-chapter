import type { DiffHunk, FeatureGroup, Language, PrSourceMeta, ReviewSession } from '../shared/types.js';
import { computeHunkFingerprint } from './cacheStore.js';

const MAX_INCREMENTAL_HUNKS = 35;
const MAX_INCREMENTAL_RATIO = 0.55;

export interface IncrementalPlan {
  prevSession: ReviewSession;
  prevFeatureGroups: FeatureGroup[];
  unchangedByGroup: Map<string, DiffHunk[]>;
  changedHunks: DiffHunk[];
}

export function planIncrementalGrouping(
  prevSession: ReviewSession,
  nonNoiseHunks: DiffHunk[],
): IncrementalPlan | null {
  const prevFeatureGroups = prevSession.groups.filter((g) => g.kind === 'feature');
  if (prevFeatureGroups.length === 0 || nonNoiseHunks.length === 0) return null;

  const fingerprintToGroup = new Map<string, string>();
  for (const group of prevFeatureGroups) {
    for (const hunkId of [...group.logicHunkIds, ...group.testHunkIds]) {
      const prevHunk = prevSession.hunks[hunkId];
      if (!prevHunk) continue;
      fingerprintToGroup.set(computeHunkFingerprint(prevHunk), group.id);
    }
  }

  const unchangedByGroup = new Map<string, DiffHunk[]>();
  const changedHunks: DiffHunk[] = [];

  for (const hunk of nonNoiseHunks) {
    const matchedGroupId = fingerprintToGroup.get(computeHunkFingerprint(hunk));
    if (matchedGroupId) {
      const bucket = unchangedByGroup.get(matchedGroupId);
      if (bucket) bucket.push(hunk);
      else unchangedByGroup.set(matchedGroupId, [hunk]);
    } else {
      changedHunks.push(hunk);
    }
  }

  const unchangedCount = nonNoiseHunks.length - changedHunks.length;
  if (unchangedCount === 0 || changedHunks.length === 0) return null;
  if (changedHunks.length > MAX_INCREMENTAL_HUNKS) return null;
  if (changedHunks.length / nonNoiseHunks.length > MAX_INCREMENTAL_RATIO) return null;

  return {
    prevSession,
    prevFeatureGroups,
    unchangedByGroup,
    changedHunks,
  };
}

export function buildIncrementalPrompt(
  plan: IncrementalPlan,
  meta: PrSourceMeta,
  language: Language,
): { prompt: string; shortIdToReal: Map<string, string> } {
  const shortIdToReal = new Map<string, string>();
  const existingGroupSummary = plan.prevFeatureGroups.map((g) => ({
    id: g.id,
    title: g.title,
    summary: g.summary,
  }));

  const compactHunks = plan.changedHunks.map((h, idx) => {
    const shortId = `h${idx + 1}`;
    shortIdToReal.set(shortId, h.id);
    const preview = h.lines
      .filter((l) => l.type !== 'context')
      .slice(0, 12)
      .map((l) => `${l.type === 'add' ? '+' : '-'}${l.content}`)
      .join('\n');
    return {
      id: shortId,
      file: h.filePath,
      layer: h.layer,
      symbols: h.symbols,
      preview,
    };
  });

  const langRule =
    language === 'en'
      ? 'Write all titles, summaries, and symbolNotes in English.'
      : '모든 title, summary, symbolNotes는 한국어로 작성하고 diff hunk는 변경 구간이라고 표현하세요.';

  const prompt = [
    'You are incrementally updating an existing PR feature grouping after new commits.',
    'Keep existing group ids whenever a new/changed hunk belongs to an existing chapter.',
    'Only create a new group (with a short kebab-case id) when a hunk clearly introduces a new feature.',
    'Do not invoke any tools, shell commands, or file reads; output the JSON directly from the input below.',
    langRule,
    'Return ONLY a JSON object with this exact shape:',
    '{"groups":[{"id":"...","title":"...","summary":"...","hunkIds":["h1"]}],"symbolNotes":{"symbolName":"short description"}}',
    `PR: ${meta.title}`,
    `Existing groups:\n${JSON.stringify(existingGroupSummary)}`,
    `New or changed hunks to assign:\n${JSON.stringify(compactHunks)}`,
  ].join('\n\n');

  return { prompt, shortIdToReal };
}

export function mergeIncrementalGroups(
  plan: IncrementalPlan,
  extractedGroups: Array<{
    id?: string;
    title?: string;
    summary?: string;
    hunkIds?: string[];
  }>,
  shortIdToReal: Map<string, string>,
  language: Language,
): FeatureGroup[] {
  const changedById = new Map(plan.changedHunks.map((h) => [h.id, h]));
  const assignedChanged = new Set<string>();

  const mergedById = new Map<string, FeatureGroup>();
  for (const prev of plan.prevFeatureGroups) {
    const kept = plan.unchangedByGroup.get(prev.id) ?? [];
    mergedById.set(prev.id, {
      id: prev.id,
      kind: 'feature',
      title: prev.title,
      summary: prev.summary,
      logicHunkIds: kept.filter((h) => h.layer !== 'test').map((h) => h.id),
      testHunkIds: kept.filter((h) => h.layer === 'test').map((h) => h.id),
      noiseHunkIds: [],
    });
  }

  for (const raw of extractedGroups) {
    const rawId = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : undefined;
    const realIds: string[] = [];
    for (const shortId of raw.hunkIds ?? []) {
      const realId = shortIdToReal.get(shortId);
      if (realId && changedById.has(realId) && !assignedChanged.has(realId)) {
        assignedChanged.add(realId);
        realIds.push(realId);
      }
    }
    if (realIds.length === 0) continue;

    let target = rawId ? mergedById.get(rawId) : undefined;
    if (!target) {
      const newId = rawId ?? `feature-${mergedById.size + 1}`;
      target = {
        id: newId,
        kind: 'feature',
        title: (raw.title ?? '').trim() || (language === 'en' ? 'New changes' : '추가 변경'),
        summary: (raw.summary ?? '').trim(),
        logicHunkIds: [],
        testHunkIds: [],
        noiseHunkIds: [],
      };
      mergedById.set(newId, target);
    }

    for (const realId of realIds) {
      const hunk = changedById.get(realId)!;
      if (hunk.layer === 'test') {
        target.testHunkIds.push(realId);
      } else {
        target.logicHunkIds.push(realId);
      }
    }
  }

  if (assignedChanged.size === 0) return [];

  return Array.from(mergedById.values()).filter(
    (g) => g.logicHunkIds.length > 0 || g.testHunkIds.length > 0,
  );
}
