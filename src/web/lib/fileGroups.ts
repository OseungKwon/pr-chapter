import type { DiffHunk, FeatureGroup } from '../../shared/types';

export const FILE_GROUP_PREFIX = 'file:';

export function buildFileGroups(hunks: Record<string, DiffHunk>): FeatureGroup[] {
  const groups = new Map<string, FeatureGroup>();
  for (const hunk of Object.values(hunks)) {
    let group = groups.get(hunk.filePath);
    if (!group) {
      group = {
        id: FILE_GROUP_PREFIX + hunk.filePath,
        title: hunk.filePath,
        summary: '',
        kind: 'feature',
        logicHunkIds: [],
        testHunkIds: [],
        noiseHunkIds: [],
      };
      groups.set(hunk.filePath, group);
    }
    group.logicHunkIds.push(hunk.id);
  }
  return [...groups.values()].sort((left, right) => left.title.localeCompare(right.title));
}
