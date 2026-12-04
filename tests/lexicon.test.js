import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildIndex, find, splitCompound, WORD_RE } from '../src/lexicon.js';

const load = (f) => JSON.parse(readFileSync(new URL(`../data/${f}.json`, import.meta.url), 'utf8'));
const bank = ['words', 'kelly', 'phrasal', 'slang'].flatMap(load);
const idx = buildIndex(bank);
const lemmas = (w) => (find(idx, w) || []).map((x) => x.sv);

test('inflected forms lead back to the dictionary word', () => {
  const cases = {
    gick: 'gå', barnen: 'barn', kvinnorna: 'kvinna', åren: 'år', lärarna: 'lärare', skrevs: 'skriva',
    skrivits: 'skriva', förklarades: 'förklara', vackrare: 'vacker', större: 'stor', henne: 'hon',
    skolans: 'skola', historier: 'historia', köpt: 'köpa', hörde: 'höra', sov: 'sova', finns: 'finnas',
  };
  for (const [form, lemma] of Object.entries(cases)) assert.ok(lemmas(form).includes(lemma), `${form} -> ${lemma}, got ${lemmas(form)}`);
});

test('"var" is "was" first, and "finns" is not "find"', () => {
  assert.equal(lemmas('var')[0], 'vara');
  assert.deepEqual(lemmas('finns'), ['finnas']);
});

test('particle verbs are found from their forms', () => {
  assert.ok(lemmas('gav upp').includes('ge upp'));
});

test('your own sentence notes are not dictionary words', () => {
  const i = buildIndex([{ id: 'custom-n1', note: true, wordId: 'kelly-1', sv: 'Jag åt glass', en: '' }, { id: 'custom-w', sv: 'fika', en: 'coffee break', pos: '' }]);
  assert.equal(find(i, 'jag åt glass'), null);
  assert.equal(find(i, 'fika')[0].id, 'custom-w');
});

test('compounds split into known parts, names do not', () => {
  assert.deepEqual(splitCompound(idx, 'köksbordet').split, ['köks', 'bordet']);
  assert.equal(splitCompound(idx, 'Fredrik'), null);
  assert.equal(splitCompound(idx, 'kollade'), null);
});

test('most words in the stories are found', () => {
  let total = 0, hit = 0;
  for (const s of load('pages/A1')) for (const p of s.paras) {
    for (const m of p.replace(/\*\*(.+?)\*\*/g, '').replace(/\*/g, '').matchAll(WORD_RE)) {
      if (/^[A-ZÅÄÖ]/.test(m[0]) && !find(idx, m[0])) continue; // names
      total++;
      if (find(idx, m[0]) || splitCompound(idx, m[0])) hit++;
    }
  }
  assert.ok(hit / total > 0.97, `found ${((100 * hit) / total).toFixed(1)}%`);
});
