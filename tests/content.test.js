// The hand-checked corrections in tools/content_fixes*.txt must be in the data files.
// If this fails after rebuilding the word bank, run: python3 tools/fix_content.py
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname;
const load = (f) => JSON.parse(readFileSync(root + 'data/' + f, 'utf8'));
const bank = ['kelly.json', 'words.json', 'everyday.json', 'phrasal.json', 'slang.json'].flatMap(load);
const byId = new Map(bank.map((w) => [w.id, w]));
const fixes = readdirSync(root + 'tools').filter((f) => /^content_fixes.*\.txt$/.test(f))
  .flatMap((f) => readFileSync(root + 'tools/' + f, 'utf8').split('\n'))
  .map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
  .map((l) => l.split(' | '))
  .map(([id, field, ...rest]) => (field === 'level' ? [id, field, rest.join(' | ').split('#')[0].trim()] : [id, field, ...rest]));
// cards merged into another card (tools/merges.txt), and fields a merge sets on the kept card
const aliases = load('aliases.json');
const mergeSets = new Set(readFileSync(root + 'tools/merges.txt', 'utf8').split('\n')
  .filter((l) => l.includes('>') && !l.trim().startsWith('#'))
  .flatMap((l) => { const [head, ...f] = l.split(' | '); const kept = head.split('>')[1].trim(); return f.map((x) => kept + ' ' + x.split('=')[0].trim()); }));
const skip = (id, field) => id in aliases || mergeSets.has(id + ' ' + field);

test('every corrected translation, word class and note is in the data', () => {
  for (const [id, field, ...rest] of fixes) {
    if (!['en', 'pos', 'note', 'level'].includes(field) || skip(id, field)) continue;
    const w = byId.get(id);
    assert.ok(w, `no word ${id}`);
    assert.equal(w[field], rest.join(' | '), `${id} ${field}`);
  }
});

test('added examples are there and removed ones are gone', () => {
  for (const [id, field, ...rest] of fixes) {
    if (skip(id, field)) continue;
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

test('merged duplicates are gone and every alias points at a card', () => {
  for (const [old, kept] of Object.entries(aliases)) {
    assert.ok(!byId.has(old), `${old} should have been merged into ${kept}`);
    assert.ok(byId.has(kept), `${old} points at ${kept}, which is not in the bank`);
  }
});
