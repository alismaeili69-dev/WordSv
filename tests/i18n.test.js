import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { t, tp, setLang, getLang, locale, SV } from '../src/i18n.js';
import { BADGES } from '../src/badges.js';

const src = Object.fromEntries(readdirSync('src').filter((f) => f.endsWith('.js') && f !== 'i18n.js')
  .map((f) => [f, readFileSync(`src/${f}`, 'utf8')]));

// a quoted JS string: '…', "…" or `…` without ${}
const LIT = String.raw`(?:'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|\x60(?:\\.|[^\x60\\$])*\x60)`;
const unquote = (s) => s.slice(1, -1).replace(/\\(.)/g, '$1');

function keysInCalls() {
  const keys = new Map();
  const note = (k, where) => { if (!keys.has(k)) keys.set(k, where); };
  for (const [f, code] of Object.entries(src)) {
    for (const m of code.matchAll(new RegExp(String.raw`(?<![\w.$])t\(\s*(${LIT})`, 'g'))) note(unquote(m[1]), f);
    for (const m of code.matchAll(new RegExp(String.raw`(?<![\w.$])tp\([^,()]+(?:\([^)]*\))?,\s*(${LIT}),\s*(${LIT})`, 'g'))) {
      note(unquote(m[1]), f); note(unquote(m[2]), f);
    }
  }
  return keys;
}

// texts passed to t() through a lookup table: every string value of these tables
function tableValues(file, name) {
  const m = src[file].match(new RegExp(String.raw`const ${name} = ([\[{][\s\S]*?[\]}]);\n`));
  assert.ok(m, `${file}: table ${name} not found`);
  const body = m[1];
  const vals = body.startsWith('[') ? [...body.matchAll(new RegExp(LIT, 'g'))].map((x) => x[0])
    : [...body.matchAll(new RegExp(String.raw`:\s*(${LIT})`, 'g'))].map((x) => x[1]);
  return vals.map(unquote);
}

test('every text shown through t() or tp() has a Swedish version', () => {
  const missing = [...keysInCalls()].filter(([k]) => !Object.hasOwn(SV, k)).map(([k, f]) => `${f}: ${k}`);
  assert.deepEqual(missing, []);
});

test('texts from lookup tables have Swedish versions too', () => {
  const tables = [['app.js', 'LEVEL_INFO'], ['app.js', 'TAGS'], ['app.js', 'REG'], ['app.js', 'PACKS'], ['app.js', 'EX_LABEL'],
    ['app.js', 'MONTHS'], ['pages.js', 'ABOUT'], ['pages.js', 'POS']];
  const missing = [];
  for (const [f, name] of tables) for (const v of tableValues(f, name)) if (!Object.hasOwn(SV, v)) missing.push(`${name}: ${v}`);
  for (const b of BADGES) if (!Object.hasOwn(SV, b.desc)) missing.push(`badge ${b.id}: ${b.desc}`);
  assert.deepEqual(missing, []);
});

test('every word class in the data has a Swedish name', () => {
  const pos = new Set();
  const walk = (x) => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === 'object') { if (typeof x.pos === 'string' && x.pos) pos.add(x.pos); Object.values(x).forEach(walk); }
  };
  for (const f of readdirSync('data').filter((f) => f.endsWith('.json'))) walk(JSON.parse(readFileSync(`data/${f}`, 'utf8')));
  for (const f of readdirSync('data/pages').filter((f) => f.endsWith('.json'))) walk(JSON.parse(readFileSync(`data/pages/${f}`, 'utf8')));
  const POS = { 'aux verb': 'verb', 'phrasal verb': 'particle verb', particip: 'participle', conj: 'conjunction' };
  const missing = [...pos].filter((p) => !Object.hasOwn(SV, p) && !Object.hasOwn(SV, POS[p] || ''));
  assert.deepEqual(missing, []);
});

test('Swedish texts keep the same {placeholders} as the English ones', () => {
  const ph = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
  const wrong = Object.entries(SV).filter(([en, sv]) => ph(en.split('|')[0]) !== ph(sv)).map(([en]) => en);
  assert.deepEqual(wrong, []);
});

test('Swedish texts use Swedish quotes and no unbroken English', () => {
  const bad = Object.entries(SV).filter(([, sv]) => /[“]/.test(sv)).map(([en]) => en);
  assert.deepEqual(bad, [], 'Swedish uses ”…”, not “…”');
});

test('t() switches language, fills in values and drops key notes', () => {
  setLang('en');
  assert.equal(getLang(), 'en');
  assert.equal(locale(), 'en-GB');
  assert.equal(t('{n} words', { n: 5 }), '5 words');
  assert.equal(t('Learned|memory'), 'Learned');
  assert.equal(t('A text nobody translated'), 'A text nobody translated');
  assert.equal(tp(1, '{n} day in a row', '{n} days in a row'), '1 day in a row');
  setLang('sv');
  assert.equal(locale(), 'sv-SE');
  assert.equal(t('{n} words', { n: 5 }), '5 ord');
  assert.equal(t('Undo'), 'Ångra');
  assert.equal(t('A text nobody translated'), 'A text nobody translated');
  assert.equal(t(42), 42);
  setLang('xx');
  assert.equal(getLang(), 'en', 'anything else falls back to English');
});

test('the newest language choice wins when devices sync', async () => {
  const { mergeStates } = await import('../src/merge.js');
  const blank = (settings) => ({ progress: {}, deleted: {}, skipped: [], skipPos: {}, custom: [], log: {}, badges: {}, settings });
  const phone = blank({ levels: ['A1'], lang: 'sv', t: 200 });
  const laptop = blank({ levels: ['A1'], lang: 'en', t: 100 });
  assert.equal(mergeStates(phone, laptop).settings.lang, 'sv');
  assert.equal(mergeStates(laptop, phone).settings.lang, 'sv');
});
