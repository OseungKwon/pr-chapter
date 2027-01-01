import type { AiBlockProgress } from '../shared/types.js';

export interface TrackAiBlocksOptions {
  /** Optional map from filePath to short hunk IDs belonging to that file (for `fileMap` responses). */
  fileToIds?: ReadonlyMap<string, readonly string[]>;
}

// Observe complete entries in root `groups`, `fileMap`, or `hunkOverrides`.
// Final response validation stays independent.
export function trackAiBlocks(
  expectedIds: ReadonlySet<string>,
  options: TrackAiBlocksOptions = {},
) {
  const { fileToIds } = options;
  const seenIds = new Set<string>();
  const containers: string[] = [];
  let started = false;
  let finished = false;
  let inString = false;
  let escaped = false;
  let keyText: string | undefined;
  let rootSection: 'groups' | 'fileMap' | 'hunkOverrides' | undefined;
  let pendingRootKey: 'groups' | 'fileMap' | 'hunkOverrides' | undefined;
  let previousToken = '';
  let groupText: string | undefined;

  // State for reading flat `"key": "value"` pairs inside root `fileMap` or `hunkOverrides`.
  let mapKeyText: string | undefined;
  let mapCurrentKey: string | undefined;
  let mapValText: string | undefined;

  function countGroup(text: string) {
    try {
      const group = JSON.parse(text) as {
        logicHunkIds?: unknown;
        testHunkIds?: unknown;
        hunkIds?: unknown;
      };
      for (const list of [group.logicHunkIds, group.testHunkIds, group.hunkIds]) {
        if (!Array.isArray(list)) continue;
        for (const id of list) {
          if (typeof id === 'string' && expectedIds.has(id)) seenIds.add(id);
        }
      }
    } catch {
      // An invalid group contributes no progress.
    }
  }

  function decodeJsonString(raw: string): string | undefined {
    try {
      const parsed: unknown = JSON.parse(raw);
      return typeof parsed === 'string' ? parsed : undefined;
    } catch {
      return undefined;
    }
  }

  function countMapEntry(section: 'fileMap' | 'hunkOverrides', rawKey: string, rawVal: string) {
    const key = decodeJsonString(rawKey);
    const val = decodeJsonString(rawVal);
    if (!key || !val) return;
    if (section === 'hunkOverrides') {
      if (expectedIds.has(key)) seenIds.add(key);
      return;
    }
    const ids = fileToIds?.get(key);
    if (!ids) return;
    for (const id of ids) {
      if (expectedIds.has(id)) seenIds.add(id);
    }
  }

  return (chunk: string): AiBlockProgress | undefined => {
    const previousCount = seenIds.size;
    for (const char of chunk) {
      if (finished) break;
      if (!started) {
        if (char !== '{') continue;
        started = true;
      }

      if (groupText !== undefined) groupText += char;
      if (inString) {
        if (keyText !== undefined) keyText += char;
        if (mapKeyText !== undefined) mapKeyText += char;
        if (mapValText !== undefined) mapValText += char;
        if (escaped) {
          escaped = false;
        } else if (char === '\\') {
          escaped = true;
        } else if (char === '"') {
          inString = false;
          previousToken = '"';
          if (keyText !== undefined) {
            if (keyText === '"groups"') pendingRootKey = 'groups';
            else if (keyText === '"fileMap"') pendingRootKey = 'fileMap';
            else if (keyText === '"hunkOverrides"') pendingRootKey = 'hunkOverrides';
            else pendingRootKey = undefined;
            keyText = undefined;
          } else if (mapKeyText !== undefined) {
            mapCurrentKey = mapKeyText;
            mapKeyText = undefined;
          } else if (mapValText !== undefined) {
            if (
              (rootSection === 'fileMap' || rootSection === 'hunkOverrides') &&
              mapCurrentKey !== undefined
            ) {
              countMapEntry(rootSection, mapCurrentKey, mapValText);
            }
            mapCurrentKey = undefined;
            mapValText = undefined;
          }
        }
        continue;
      }

      if (char === '"') {
        inString = true;
        if (containers.length === 1 && (previousToken === '{' || previousToken === ',')) {
          keyText = '"';
        } else if (
          (rootSection === 'fileMap' || rootSection === 'hunkOverrides') &&
          containers.length === 2
        ) {
          if (previousToken === '{' || previousToken === ',') {
            mapKeyText = '"';
          } else if (previousToken === ':' && mapCurrentKey !== undefined) {
            mapValText = '"';
          }
        }
      } else if (char === '{' || char === '[') {
        if (containers.length === 1 && previousToken === ':') {
          if (char === '[' && pendingRootKey === 'groups') {
            rootSection = 'groups';
            pendingRootKey = undefined;
          } else if (char === '{' && (pendingRootKey === 'fileMap' || pendingRootKey === 'hunkOverrides')) {
            rootSection = pendingRootKey;
            pendingRootKey = undefined;
          }
        } else if (char === '{' && rootSection === 'groups' && containers.length === 2) {
          groupText = '{';
        }
        containers.push(char);
      } else if (char === '}' || char === ']') {
        const opening = containers.pop();
        if ((char === '}' ? '{' : '[') !== opening) {
          finished = true;
          break;
        }
        if (groupText !== undefined && containers.length === 2) {
          countGroup(groupText);
          groupText = undefined;
        }
        if (containers.length === 1) {
          rootSection = undefined;
          mapCurrentKey = undefined;
          mapKeyText = undefined;
          mapValText = undefined;
        }
        if (containers.length === 0) finished = true;
      }
      if (char.trim()) previousToken = char;
    }

    // A full response delivered in one chunk goes straight to the existing validation stage.
    if (finished || previousCount === seenIds.size) return undefined;
    return { received: seenIds.size, total: expectedIds.size };
  };
}
