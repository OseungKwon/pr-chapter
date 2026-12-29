import assert from 'node:assert/strict';
import { test } from 'node:test';
import { trackAiBlocks } from '../src/cli/aiBlockProgress.js';

test('counts unique known IDs only in complete groups across stdout chunks', () => {
  const track = trackAiBlocks(new Set(['hunk-1', 'hunk-2', 'hunk-3']));
  const group = JSON.stringify({
    title: 'Quotes " and braces { } inside a title',
    logicHunkIds: ['hunk-1', 'unknown'],
    testHunkIds: ['hunk-1', 'hunk-2'],
  });
  assert.equal(track('```json\n{"groups":[' + group.slice(0, -1)), undefined);
  assert.deepEqual(track('},'), { received: 2, total: 3 });
  assert.equal(track('{"logicHunkIds":["hunk-2"],"testHunkIds":[]},'), undefined);
  assert.deepEqual(track('{"logicHunkIds":["hunk-3"]}'), { received: 3, total: 3 });
  assert.equal(track('],"symbolNotes":{}}\n```'), undefined);
});

test('ignores nested lookalikes and notes', () => {
  const track = trackAiBlocks(new Set(['hunk-1']));
  assert.equal(track('{"metadata":{"groups":[{"logicHunkIds":["hunk-1"]}]}'), undefined);
  assert.equal(track(',"groups":[{"summary":"hunk-1","metadata":{"testHunkIds":["hunk-1"]}}]'), undefined);
  assert.equal(track(',"symbolNotes":{"hunk-1":"note"}}'), undefined);
});

test('a buffered response does not emit a streaming progress update', () => {
  const track = trackAiBlocks(new Set(['hunk-1']));
  assert.equal(track('{"groups":[{"logicHunkIds":["hunk-1"],"testHunkIds":[]}]}'), undefined);
  assert.equal(track('{"groups":[{"logicHunkIds":["hunk-1"]}'), undefined);
});
