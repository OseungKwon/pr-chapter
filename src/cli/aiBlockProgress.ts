import type { AiBlockProgress } from '../shared/types.js';

// Observe complete objects in the root groups array. Final response validation stays independent.
export function trackAiBlocks(expectedIds: ReadonlySet<string>) {
  const seenIds = new Set<string>();
  const containers: string[] = [];
  let started = false;
  let finished = false;
  let inString = false;
  let escaped = false;
  let keyText: string | undefined;
  let rootKey: string | undefined;
  let previousToken = '';
  let inGroups = false;
  let groupText: string | undefined;

  function countGroup(text: string) {
    try {
      const group = JSON.parse(text) as { logicHunkIds?: unknown; testHunkIds?: unknown };
      for (const list of [group.logicHunkIds, group.testHunkIds]) {
        if (!Array.isArray(list)) continue;
        for (const id of list) {
          if (typeof id === 'string' && expectedIds.has(id)) seenIds.add(id);
        }
      }
    } catch {
      // An invalid group contributes no progress.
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
        if (escaped) {
          escaped = false;
        } else if (char === '\\') {
          escaped = true;
        } else if (char === '"') {
          inString = false;
          previousToken = '"';
          if (keyText !== undefined) {
            rootKey = keyText === '"groups"' ? 'groups' : undefined;
            keyText = undefined;
          }
        }
        continue;
      }

      if (char === '"') {
        inString = true;
        if (containers.length === 1 && (previousToken === '{' || previousToken === ',')) {
          keyText = '"';
        }
      } else if (char === '{' || char === '[') {
        if (char === '[' && containers.length === 1 && rootKey === 'groups' && previousToken === ':') {
          inGroups = true;
          rootKey = undefined;
        } else if (char === '{' && inGroups && containers.length === 2) {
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
        if (containers.length === 1) inGroups = false;
        if (containers.length === 0) finished = true;
      }
      if (char.trim()) previousToken = char;
    }

    // A full response delivered in one chunk goes straight to the existing validation stage.
    if (finished || previousCount === seenIds.size) return undefined;
    return { received: seenIds.size, total: expectedIds.size };
  };
}
