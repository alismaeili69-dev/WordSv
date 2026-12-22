// Re-picks the bold words in the Pages stories so that they fit each shelf's level.
//   node tools/pages_rebold.mjs            -> writes tools/pages/rebold_report.tsv, changes nothing
//   node tools/pages_rebold.mjs --write    -> rewrites the story files
// Existing bold words that fit the level stay (with their hand-written English). The rest are
// replaced by words of the shelf's level from the same story. English comes from, in order:
// tools/pages/rebold_en.txt (hand fixes), another story's glossary, the extra dictionary, the word list.
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { buildIndex, find, withExtra, WORD_RE } from '../src/lexicon.js';

const ROOT = new URL('..', import.meta.url).pathname;
const load = (f) => JSON.parse(readFileSync(ROOT + `data/${f}.json`, 'utf8'));
const bank = ['kelly', 'words', 'everyday', 'phrasal', 'slang'].flatMap(load);
const extra = load('dict_extra');
const idx = buildIndex(withExtra(bank, extra));
const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'];
const TARGET = { A1: 6, A2: 7, B1: 7, B2: 8, C1: 9 };
const WRITE = process.argv.includes('--write');

// words too common to be worth bolding, whatever their level
const COMMON = new Set(`vara ha göra säga komma gå se få ta kunna vilja skola bli finnas ge veta tycka tro måste böra
  stå sitta ligga titta fråga svara börja sluta heta bo leva lära sig hålla sätta ställa lägga hitta tänka känna
  stor liten bra ny gammal god dålig lång kort hög låg ung glad ledsen fin snäll vanlig viktig enkel svår lätt
  inte nu här där då så också bara mycket redan alltid aldrig ofta igen kanske lite mer mest väl hem hemma ut in upp ner
  dag år tid gång man kvinna barn hem människa sak del sätt fall vecka månad morgon kväll natt timme minut
  och eller men att som om när för med till från på i av ut över under efter före mellan utan hos vid
  jag du han hon den det vi ni de man sig sin min din vår er någon ingen all alla annan själv denna
  en ett två tre fyra fem sex sju åtta nio tio
  mamma pappa vän kompis hej tack ja nej okej`.split(/\s+/).filter(Boolean));
const CONTENT = /^(noun|verb|adjective|adverb|participle|particip|phrasal verb|expression|)$/;

const levelOf = (w) => (w && LEVELS.includes(w.level) ? w.level : w && w.level === 'C2' ? 'C1' : null);
const li = (l) => LEVELS.indexOf(l);

// English already written for a word in some story's glossary (the hand-picked sense)
const glossEn = new Map();
for (const L of LEVELS) for (const s of load(`pages/${L}`)) for (const g of Object.values(s.gloss)) {
  const k = g.l.toLowerCase();
  if (!glossEn.has(k)) glossEn.set(k, g.en);
}
const fixes = new Map();
const FIXFILE = ROOT + 'tools/pages/rebold_en.txt';
if (existsSync(FIXFILE)) for (const line of readFileSync(FIXFILE, 'utf8').split('\n')) {
  const m = line.match(/^([^#=|]+?)\s*=\s*(.*)$/);
  if (m) fixes.set(m[1].trim().toLowerCase(), m[2].trim());
}
const BLOCK = new Set([...fixes].filter(([, en]) => en === '-').map(([k]) => k)); // "word = -" never bold

function cleanEn(en) {
  // the word list's English often lists many senses: keep the first two
  let e = String(en).replace(/\[[^\]]*\]/g, '').replace(/\((?:[^()]*)\)/g, '').replace(/[()]/g, '').replace(/\s+/g, ' ').trim();
  const parts = e.split(/\s*[;,]\s*/).filter(Boolean);
  return parts.slice(0, 2).join(', ');
}
function englishFor(w) {
  const k = w.sv.toLowerCase();
  if (fixes.has(k)) return fixes.get(k);
  if (glossEn.has(k)) return glossEn.get(k);
  if (String(w.id).startsWith('x-')) return w.en;
  return cleanEn(w.en);
}

// ---- reading and writing the story files ----
function parseFile(text) {
  const blocks = text.split(/^# (?=\d+\s*$)/m);
  return { pre: blocks[0], stories: blocks.slice(1).map((b) => {
    const [head, body, gloss] = (b.split(/^---\s*$/m).concat(['', ''])).slice(0, 3);
    return { head, body, gloss };
  }) };
}
const serialize = (f) => f.pre + f.stories.map((s) => `${s.head}---${s.body}---\n${s.gloss.trim()}\n\n`).join('').replace(/\n+$/, '\n').replace(/^/, '').split(/(?=^\d+\s*$)/m).join('# ');

function glossLines(text) {
  return text.trim().split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = l.match(/^(.+?)(?:\s*>\s*(.+?))?\s*=\s*(.+)$/);
    return m ? { form: m[1].trim(), lemma: (m[2] || m[1]).trim(), en: m[3].trim() } : null;
  }).filter(Boolean);
}

const report = [];
const stats = Object.fromEntries(LEVELS.map((L) => [L, { kept: 0, added: 0, dropped: 0, total: 0 }]));

for (const L of LEVELS) {
  const dir = ROOT + `tools/pages/${L}/`;
  for (const file of readdirSync(dir).filter((f) => /^pages_\d+\.txt$/.test(f)).sort()) {
    const parsed = parseFile(readFileSync(dir + file, 'utf8'));
    for (const st of parsed.stories) {
      const n = st.head.match(/^(\d+)/)[1];
      const plain = st.body.replace(/\*\*(.+?)\*\*/gs, '$1');
      const old = glossLines(st.gloss);
      const want = new Set([L]);
      const fits = (lv) => lv && want.has(lv);

      // the old bold words: keep the ones at the shelf's level, and on B2/C1 the idioms
      const keep = [];
      const usedLemma = new Set();
      for (const g of old) {
        const ws = find(idx, g.lemma) || find(idx, g.form) || [];
        const w = ws[0];
        const lv = levelOf(w);
        const multi = g.lemma.includes(' ');
        const ok = !BLOCK.has(g.lemma.toLowerCase()) && (multi ? li(L) >= 3 : fits(lv));
        if (ok && keep.length < TARGET[L]) { keep.push(g); usedLemma.add(g.lemma.toLowerCase()); stats[L].kept++; }
        else { stats[L].dropped++; report.push([L, n, 'drop', g.form, g.lemma, lv || '?', g.en].join('\t')); }
      }

      // candidates from the text, at the shelf's level first, then one level up
      const inPhrase = new Set(keep.filter((g) => /\s/.test(g.form)).flatMap((g) => g.form.toLowerCase().split(/\s+/)));
      const cands = new Map();
      let pos = 0;
      for (const m of plain.matchAll(WORD_RE)) {
        pos++;
        const form = m[0];
        if (/^[A-ZÅÄÖ]/.test(form) && m.index > 0 && !/[.!?–:”"]\s*$/.test(plain.slice(Math.max(0, m.index - 3), m.index))) continue; // names
        const before = plain[m.index - 1];
        if (before === '*' || plain[m.index + form.length] === '*') continue; // in italics: can't be bolded
        if (inPhrase.has(form.toLowerCase())) continue; // part of a bold expression already
        const ws = (find(idx, form) || []).filter((w) => CONTENT.test(w.pos || '') && !w.sv.includes(' '));
        const w = ws[0];
        if (!w) continue;
        const lemma = w.sv.toLowerCase();
        if (COMMON.has(lemma) || BLOCK.has(lemma) || usedLemma.has(lemma) || w.pos === 'name') continue;
        const lv = levelOf(w);
        if (!lv) continue;
        const c = cands.get(lemma);
        if (c) c.count++;
        else cands.set(lemma, { w, form: form.toLowerCase() === lemma ? lemma : form, lv, count: 1, pos });
      }
      const rank = (c) => {
        const d = li(c.lv) - li(L);
        const levelScore = d === 0 ? 0 : d === 1 ? 1 : d === -1 ? 2 : 9;
        const kind = /noun|verb|adjective/.test(c.w.pos) ? 0 : 1;
        return [levelScore, kind, -c.count, c.pos];
      };
      const sorted = [...cands.values()].filter((c) => rank(c)[0] < 9).sort((a, b) => {
        const ra = rank(a), rb = rank(b);
        for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] - rb[i];
        return 0;
      });
      const added = [];
      for (const c of sorted) {
        if (keep.length + added.length >= TARGET[L]) break;
        // only the shelf's own level, unless the story has too few such words
        if (c.lv !== L && sorted.filter((x) => x.lv === L).length + keep.length >= TARGET[L] - 1) continue;
        const form = c.form.toLowerCase();
        const lemma = c.w.sv;
        added.push({ form: c.form, lemma, en: englishFor(c.w), lv: c.lv });
        usedLemma.add(lemma.toLowerCase());
        stats[L].added++;
        report.push([L, n, 'add', c.form, lemma, c.lv, englishFor(c.w)].join('\t'));
      }
      const all = [...keep, ...added];
      stats[L].total += all.length;
      // order by first appearance in the text
      const at = (g) => { const i = plain.toLowerCase().search(new RegExp(`(?<![\\p{L}*])${g.form.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}*])`, 'u')); return i < 0 ? 1e9 : i; };
      all.sort((a, b) => at(a) - at(b));
      st.body = plain;
      st.gloss = all.map((g) => (g.form.toLowerCase() === g.lemma.toLowerCase() ? `${g.form} = ${g.en}` : `${g.form} > ${g.lemma} = ${g.en}`)).join('\n');
    }
    if (WRITE) {
      const out = parsed.pre + parsed.stories.map((s) => `# ${s.head}---${s.body.replace(/\n*$/, '\n')}---\n${s.gloss}\n`).join('\n');
      writeFileSync(dir + file, out);
    }
  }
}
writeFileSync(ROOT + 'tools/pages/rebold_report.tsv', report.join('\n') + '\n');
for (const L of LEVELS) console.log(L, JSON.stringify(stats[L]), 'avg', (stats[L].total / 100).toFixed(1));
