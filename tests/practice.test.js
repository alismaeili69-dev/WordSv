import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exerciseFor, gapFor, checkAnswer } from '../src/practice.js';

test('first review is always recognition; stronger words get harder formats', () => {
  const ids = Array.from({ length: 200 }, (_, i) => 'kelly-' + i);
  assert.ok(ids.every((id) => exerciseFor(id, 0, '2026-11-20', { gap: true, listen: true }) === 'recognise'));
  const late = ids.map((id) => exerciseFor(id, 8, '2026-11-20', { gap: true, listen: true }));
  assert.ok(!late.includes('recognise'));
  for (const kind of ['gap', 'recall', 'listen']) assert.ok(late.includes(kind), kind);
  // formats that aren't possible are never chosen
  assert.ok(ids.every((id) => !['gap', 'listen'].includes(exerciseFor(id, 3, '2026-11-20', {}))));
  // stable within a day
  assert.equal(exerciseFor('kelly-5', 4, '2026-11-20', { gap: true }), exerciseFor('kelly-5', 4, '2026-11-20', { gap: true }));
});

test('gap-fill finds inflected forms and blanks the particle of phrasal verbs', () => {
  const w = { id: 'k1', sv: 'lägenhet', forms: 'en lägenhet, lägenheten, lägenheter', pos: 'noun',
    examples: [{ sv: 'Vi har hittat en lägenhet!', en: "We've found a flat!" }] };
  const g = gapFor(w, 'd');
  assert.equal(g.answer, 'lägenhet');
  assert.equal(g.before + '___' + g.after, 'Vi har hittat en ___!');
  const v = { id: 'k2', sv: 'skriva', forms: 'skriver, skrev, skrivit', pos: 'verb',
    examples: [{ sv: 'Avtalet skrevs under i december.', en: '' }] };
  assert.equal(gapFor(v, 'd').answer, 'skrevs');
  const pv = { id: 'pv-ge-upp', sv: 'ge upp', pos: 'phrasal verb', forms: 'ger upp, gav upp, gett upp',
    examples: [{ sv: 'Ge inte upp nu, du är nästan klar!', en: "Don't give up now!" }] };
  const p = gapFor(pv, 'd');
  assert.equal(p.answer, 'upp');
  assert.ok(p.phrasal);
  assert.equal(gapFor({ id: 'x', sv: 'bil', examples: [{ sv: 'Vi åkte buss hem.', en: '' }] }, 'd'), null);
});

test('typed answers: right, close (typo or missing dots), wrong', () => {
  assert.equal(checkAnswer('En lägenhet', ['lägenhet']), 'right');
  assert.equal(checkAnswer('lagenhet', ['lägenhet']), 'close');
  assert.equal(checkAnswer('lägenhett', ['lägenhet']), 'close');
  assert.equal(checkAnswer('hus', ['lägenhet']), 'wrong');
  assert.equal(checkAnswer('', ['lägenhet']), 'wrong');
  assert.equal(checkAnswer('upp!', ['upp']), 'right');
  assert.equal(checkAnswer('ut', ['upp']), 'wrong');
});
