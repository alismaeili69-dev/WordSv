// The hand-checked corrections in tools/content_fixes*.txt must be in the data files.
// If this fails after rebuilding the word bank, run: python3 tools/fix_content.py
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname;
const load = (f) => JSON.parse(readFileSync(root + 'data/' + f, 'utf8'));
const bank = ['kelly.json', 'words.json', 'phrasal.json', 'slang.json'].flatMap(load);
const byId = new Map(bank.map((w) => [w.id, w]));
const fixes = readdirSync(root + 'tools').filter((f) => /^content_fixes.*\.txt$/.test(f))
  .flatMap((f) => readFileSync(root + 'tools/' + f, 'utf8').split('\n'))
  .map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
  .map((l) => l.split(' | '));

test('every corrected translation, word class and note is in the data', () => {
  for (const [id, field, ...rest] of fixes) {
    if (!['en', 'pos', 'note'].includes(field)) continue;
    const w = byId.get(id);
    assert.ok(w, `no word ${id}`);
    assert.equal(w[field], rest.join(' | '), `${id} ${field}`);
  }
});

test('added examples are there and removed ones are gone', () => {
  for (const [id, field, ...rest] of fixes) {
    const w = byId.get(id);
    const value = rest.join(' | ');
    const sv = (w.examples || []).map((e) => e.sv);
    if (field === 'ex+') assert.ok(sv.includes(value.split(' = ')[0]), `${id} missing example: ${value}`);
    if (field === 'ex-') assert.ok(!sv.includes(value), `${id} still has: ${value}`);
  }
});

test('translations have no dictionary leftovers', () => {
  for (const w of bank) {
    assert.doesNotMatch(w.en, /\[US\]|\[|\]/, `${w.id} ${w.en}`);
    const g = w.en.toLowerCase().split(/\s*,\s*/);
    assert.equal(new Set(g).size, g.length, `${w.id} repeats a meaning: ${w.en}`);
  }
});
