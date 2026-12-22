import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildIndex, find, splitCompound, numberWord, withExtra, WORD_RE } from '../src/lexicon.js';

const load = (f) => JSON.parse(readFileSync(new URL(`../data/${f}.json`, import.meta.url), 'utf8'));
const bank = ['words', 'kelly', 'everyday', 'phrasal', 'slang'].flatMap(load);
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

test('every word in every story is in the dictionary', () => {
  const full = buildIndex(withExtra(bank, load('dict_extra')));
  const missing = new Set();
  for (const L of ['A1', 'A2', 'B1', 'B2', 'C1']) for (const s of load(`pages/${L}`)) {
    const text = s.paras.join(' ').replace(/\*/g, '') + ' ' + s.title;
    for (const m of text.matchAll(WORD_RE)) {
      if (/^[A-ZÅÄÖ]$/.test(m[0])) continue; // initials are not looked up
      if (!find(full, m[0]) && !numberWord(m[0])) missing.add(m[0]);
    }
  }
  assert.deepEqual([...missing].slice(0, 20), []);
});

test('numbers written as one word are read', () => {
  assert.equal(numberWord('trettioåtta').en, '38');
  assert.equal(numberWord('tjugofemte').en, '25th');
  assert.equal(numberWord('nittonhundrafemtio').en, '1950');
  assert.equal(numberWord('kanelbulle'), null);
});

test('every plain word in a story becomes pressable', async () => {
  const { wrapWords } = await import('../src/pages.js');
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const html = wrapWords('Hon tittade på tv:n med A. Zorn & Lucía.', esc);
  assert.equal((html.match(/<span class="tw">/g) || []).length, 7);
  assert.ok(html.includes('<span class="tw">tv:n</span>') && html.includes('<span class="tw">Lucía</span>'));
  assert.ok(html.includes(' A. ') && html.includes('&amp;'));
});
