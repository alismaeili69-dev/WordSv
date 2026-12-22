// Looks for likely grammar slips in the Pages stories: en/ett with the wrong noun, possessives
// (min/mitt) and den/det här that don't agree, adjectives without the -t after "ett", and words
// written twice in a row. Prints one line per finding; nothing is changed.
//   node tools/pages_proofread.mjs [LEVEL]
//   node tools/pages_proofread.mjs --examples     (the example sentences in the word bank instead)
import { readFileSync } from 'node:fs';
import { buildIndex, withExtra, WORD_RE } from '../src/lexicon.js';

const ROOT = new URL('..', import.meta.url).pathname;
const load = (f) => JSON.parse(readFileSync(ROOT + `data/${f}.json`, 'utf8'));
const bank = ['kelly', 'words', 'everyday', 'phrasal', 'slang'].flatMap(load);
const extra = load('dict_extra');
const all = withExtra(bank, extra);
const idx = buildIndex(all);

// the gender of each noun, for its indefinite (en bil) and definite (bilen) singular
const gender = new Map(); // form -> Set('en'|'ett')
const put = (f, g) => { if (!f) return; const s = gender.get(f) || new Set(); s.add(g); gender.set(f, s); };
for (const w of all) {
  if (w.pos !== 'noun') continue;
  const m = String(w.forms || '').trim().match(/^(en|ett)\s+([^,]+)/);
  const g = w.g || (m && m[1]);
  if (!g) continue;
  const base = w.sv.toLowerCase().replace(/^(en|ett)\s+/, '');
  put(base, g);
  const def = String(w.forms || '').split(',').map((x) => x.trim().toLowerCase())[1];
  if (def && !def.includes(' ')) put('#' + def, g); // definite form
}
const isAdj = (t) => (idx.get(t) || []).some((w) => /adjective|particip/.test(w.pos));
const isNounOnly = (t) => { const ws = idx.get(t) || []; return ws.length && ws.every((w) => w.pos === 'noun'); };

const level = process.argv[2];
const out = [];
// every text to check: [label, text]
const texts = level === '--examples'
  ? bank.flatMap((w) => (w.examples || []).map((e) => [w.id, e.sv]))
  : (level ? [level] : ['A1', 'A2', 'B1', 'B2', 'C1']).flatMap((L) => load(`pages/${L}`).flatMap((s) => s.paras.map((p) => [`${L}-${s.n}`, p])));
{
  {
    texts.forEach(([label, para]) => {
      const text = para.replace(/\*/g, '');
      const toks = [...text.matchAll(WORD_RE)].map((m) => ({ t: m[0], low: m[0].toLowerCase(), i: m.index }));
      const flag = (k, why) => {
        const a = toks[k].i;
        out.push(`${label}\t${why}\t…${text.slice(Math.max(0, a - 30), a + 45).replace(/\n/g, ' ')}…`);
      };
      for (let k = 0; k < toks.length - 1; k++) {
        const a = toks[k].low, b = toks[k + 1].low, c = toks[k + 2]?.low;
        const between = text.slice(toks[k].i + toks[k].t.length, toks[k + 1].i);
        if (!/^\s+$/.test(between)) continue; // only words right next to each other
        // en/ett + noun
        if ((a === 'en' || a === 'ett') && gender.has(b) && !gender.get(b).has(a) && isNounOnly(b)) flag(k, `${a} ${b}: ${b} is ${[...gender.get(b)].join('/')}`);
        // en/ett + adjective + noun
        if ((a === 'en' || a === 'ett') && c && isAdj(b) && gender.has(c) && isNounOnly(c)) {
          const g = [...gender.get(c)];
          if (g.length === 1 && g[0] !== a) flag(k, `${a} ${b} ${c}: ${c} is ${g[0]}`);
          else if (a === 'ett' && g[0] === 'ett' && !/(t|a|e|s|ö|å)$/.test(b) && isAdj(b + 't')) flag(k, `ett ${b} ${c}: adjective needs -t?`);
        }
        // possessives
        const POSS = { min: 'en', din: 'en', sin: 'en', mitt: 'ett', ditt: 'ett', sitt: 'ett', vår: 'en', vårt: 'ett' };
        if (POSS[a] && gender.has(b) && isNounOnly(b) && !gender.get(b).has(POSS[a])) flag(k, `${a} ${b}: ${b} is ${[...gender.get(b)].join('/')}`);
        // den här / det här + definite noun
        if ((a === 'den' || a === 'det') && b === 'här' && c && gender.has('#' + c)) {
          const g = gender.get('#' + c);
          if (!g.has(a === 'den' ? 'en' : 'ett')) flag(k, `${a} här ${c}: ${c} is ${[...g].join('/')}`);
        }
        // the same word twice
        if (a === b && !['så', 'nej', 'ja', 'mer', 'om', 'tick', 'ha', 'he', 'hm', 'mm', 'pling', 'bla', 'hej', 'aj', 'oj', 'nä', 'jo', 'tack', 'muy', 'mycket', 'länge', 'igen', 'långt', 'fort', 'bra', 'dunk', 'knack', 'pip', 'tjo', 'högre', 'snabbare', 'stilla', 'tyst', 'kom', 'gå', 'vänta', 'titta', 'sakta', 'lugnt'].includes(a)) flag(k, `"${a} ${a}" twice`);
      }
      if (/ {2,}/.test(para)) out.push(`${label}\tdouble space\t${para.slice(0, 60)}`);
      if (/[a-zåäö][.!?][A-ZÅÄÖ]/.test(text)) out.push(`${label}\tno space after full stop\t${text.match(/.{0,20}[a-zåäö][.!?][A-ZÅÄÖ].{0,10}/)?.[0]}`);
    });
  }
}
console.log(out.join('\n'));
console.error(out.length, 'findings');
