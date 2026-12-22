import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { moveAliased } from '../src/aliases.js';
import { mergeStates } from '../src/merge.js';

const aliases = { 'kelly-1010': 'kelly-505', 'kelly-1316': 'kelly-358', 'sl-dra': 'kelly-325' };
const blank = () => ({ progress: {}, deleted: {}, skipped: [], skipPos: {}, custom: [] });

test('progress on a merged card moves to the card it was merged into', () => {
  const s = blank();
  s.progress['kelly-1010'] = { stage: 4, reviews: 6, added: '2026-10-01', t: 1 };
  assert.equal(moveAliased(s, aliases, 99), true);
  assert.deepEqual(Object.keys(s.progress), ['kelly-505']);
  assert.equal(s.progress['kelly-505'].stage, 4);
  assert.equal(s.deleted['kelly-1010'], 99);
  assert.equal(moveAliased(s, aliases, 100), false, 'running again changes nothing');
});

test('when both cards were added, the stronger one is kept with the earliest added date', () => {
  const s = blank();
  s.progress['kelly-358'] = { stage: 2, reviews: 3, added: '2026-11-01', t: 1 };
  s.progress['kelly-1316'] = { stage: 6, reviews: 9, added: '2026-09-15', t: 1 };
  moveAliased(s, aliases, 5);
  assert.equal(s.progress['kelly-358'].stage, 6);
  assert.equal(s.progress['kelly-358'].added, '2026-09-15');
  assert.ok(!s.progress['kelly-1316']);
});

test('skipped words, skip positions and your own sentences follow too', () => {
  const s = blank();
  s.skipped = ['sl-dra', 'kelly-1'];
  s.skipPos = { 'sl-dra': 12 };
  s.custom = [{ id: 'custom-n1', note: true, wordId: 'sl-dra', sv: 'Jag drar nu.' }];
  moveAliased(s, aliases, 7);
  assert.deepEqual(s.skipped, ['kelly-325', 'kelly-1']);
  assert.deepEqual(s.skipPos, { 'kelly-325': 12 });
  assert.equal(s.custom[0].wordId, 'kelly-325');
});

test('another device that still has the old card drops it after syncing', () => {
  const here = blank(); here.progress['kelly-1010'] = { stage: 3, t: 10, added: '2026-10-01' };
  moveAliased(here, aliases, 20);
  const there = { progress: { 'kelly-1010': { stage: 3, t: 10 } } };
  const m = mergeStates(here, there);
  assert.ok(!m.progress['kelly-1010']);
  assert.equal(m.progress['kelly-505'].stage, 3);
});

test('the shipped alias list only points at cards that exist', () => {
  const root = new URL('..', import.meta.url).pathname;
  const list = JSON.parse(readFileSync(root + 'data/aliases.json', 'utf8'));
  const ids = new Set(['kelly', 'words', 'everyday', 'phrasal', 'slang'].flatMap((f) => JSON.parse(readFileSync(root + `data/${f}.json`, 'utf8'))).map((w) => w.id));
  for (const [old, kept] of Object.entries(list)) { assert.ok(!ids.has(old), old); assert.ok(ids.has(kept), kept); }
});
