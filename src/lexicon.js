// Looks up any word in a story: turns the word as written ("gick", "barnen", "skrivits") back into
// dictionary entries. The index is built from the word bank's own forms (present, past, plural…) plus
// forms made by regular Swedish endings, and a short list of irregular words.

const IRREGULAR = {
  // pronouns
  honom: 'han', hans: 'han', henne: 'hon', hennes: 'hon', mig: 'jag', mej: 'jag', dig: 'du', dej: 'du',
  oss: 'vi', vårt: 'vår', våra: 'vår', er: 'ni', ert: 'er', era: 'er', dem: 'de', dom: 'de', deras: 'de',
  mitt: 'min', mina: 'min', ditt: 'din', dina: 'din', sitt: 'sin', sina: 'sin', sej: 'sig',
  något: 'någon', några: 'någon', inget: 'ingen', inga: 'ingen', annat: 'annan', andra: 'annan',
  vilket: 'vilken', vilka: 'vilken', allt: 'all', alla: 'all', dessa: 'denna', detta: 'denna',
  // verbs that change a lot
  är: 'vara|verb', var: 'vara|verb', varit: 'vara|verb', vore: 'vara|verb',
  kan: 'kunna', kunde: 'kunna', kunnat: 'kunna', ska: 'skola|verb', skall: 'skola|verb', skulle: 'skola|verb',
  vill: 'vilja', ville: 'vilja', velat: 'vilja', måste: 'måste', bör: 'böra', borde: 'böra',
  får: 'få', fick: 'få', fått: 'få', blir: 'bli', blev: 'bli', blivit: 'bli', gör: 'göra', gjorde: 'göra', gjort: 'göra',
  säger: 'säga', sa: 'säga', sade: 'säga', sagt: 'säga', lägger: 'lägga', la: 'lägga', lade: 'lägga', lagt: 'lägga',
  har: 'ha', hade: 'ha', haft: 'ha', vet: 'veta', visste: 'veta', vetat: 'veta', tar: 'ta', tog: 'ta', tagit: 'ta',
  ser: 'se', såg: 'se', sett: 'se', går: 'gå', gick: 'gå', gått: 'gå', står: 'stå', stod: 'stå', stått: 'stå',
  dör: 'dö', dog: 'dö', dött: 'dö', ger: 'ge', gav: 'ge', gett: 'ge', sover: 'sova', sov: 'sova', sovit: 'sova',
  syns: 'synas', syntes: 'synas', synts: 'synas',
  själva: 'själv', självt: 'själv', sådana: 'sådan', sådant: 'sådan', stan: 'stad', värre: 'dålig', värst: 'dålig', värsta: 'dålig',
  // adjectives that change a lot
  större: 'stor', störst: 'stor', största: 'stor', bättre: 'bra', bäst: 'bra', bästa: 'bra',
  sämre: 'dålig', sämst: 'dålig', sämsta: 'dålig', mer: 'mycket', mera: 'mycket', mest: 'mycket', fler: 'många', flera: 'många', flest: 'många',
  mindre: 'liten', minst: 'liten', minsta: 'liten', lilla: 'liten', små: 'liten', litet: 'liten',
  äldre: 'gammal', äldst: 'gammal', äldsta: 'gammal', yngre: 'ung', yngst: 'ung', yngsta: 'ung',
  högre: 'hög', högst: 'hög', högsta: 'hög', längre: 'lång', längst: 'lång', längsta: 'lång',
  lägre: 'låg', lägst: 'låg', lägsta: 'låg', tyngre: 'tung', tyngst: 'tung', färre: 'få', färst: 'få',
  // nouns that change a lot
  män: 'man', männen: 'man', barnen: 'barn', ögonen: 'öga', öronen: 'öra', böcker: 'bok', böckerna: 'bok',
  fötter: 'fot', fötterna: 'fot', händer: 'hand', händerna: 'hand', länder: 'land', länderna: 'land',
  städer: 'stad', städerna: 'stad', nätter: 'natt', nätterna: 'natt', tänder: 'tand', tänderna: 'tand',
  döttrar: 'dotter', döttrarna: 'dotter', söner: 'son', sönerna: 'son', bröder: 'bror', bröderna: 'bror',
  systrar: 'syster', systrarna: 'syster', mödrar: 'mor', fäder: 'far', föräldrar: 'förälder', föräldrarna: 'förälder',
  möss: 'mus', gäss: 'gås', kor: 'ko', korna: 'ko', människor: 'människa', människorna: 'människa',
};

// a few everyday words the word list doesn't have
const EXTRA = [
  { id: 'x-finnas', sv: 'finnas', en: 'exist, be found; det finns = there is, there are', pos: 'verb', forms: 'finns, fanns, funnits', level: 'A1' },
  { id: 'x-annu', sv: 'ännu', en: 'yet, still; even (ännu bättre = even better)', pos: 'adverb', forms: '', level: 'A2' },
  { id: 'x-tv', sv: 'tv', en: 'TV, television', pos: 'noun', forms: 'en tv, tv:n, tv-apparater', level: 'A1' },
  { id: 'x-app', sv: 'app', en: 'app', pos: 'noun', forms: 'en app, appen, appar', level: 'A1' },
  { id: 'x-kilo', sv: 'kilo', en: 'kilo, kilogram', pos: 'noun', forms: 'ett kilo, kilot, kilo', level: 'A1' },
];
const ONLY = { finns: 'finnas', fanns: 'finnas', funnits: 'finnas' }; // not "finna" (find)

const WORD = /[a-zåäöéüæøA-ZÅÄÖÉÜÆØ]+(?:[-'][a-zåäöéüæøA-ZÅÄÖÉÜÆØ]+)*/g;
export const WORD_RE = WORD;

const clean = (s) => String(s || '').toLowerCase().replace(/\(.*?\)/g, '').replace(/[.:;!?]+$/g, '').trim();
const noArticle = (s) => s.replace(/^(also:|en|ett)\s+/, '');

// forms written in the bank, e.g. "en kvinna, kvinnan, kvinnor" or "-en, -ar" or "la(de) ner"
function written(w) {
  const base = clean(w.sv);
  const out = [];
  String(w.forms || '').split(/[,/]/).forEach((raw) => {
    let f = raw.trim().toLowerCase();
    if (!f || /no change|\+ clause|adj\./.test(f)) return;
    const paren = f.match(/^(.*)\((\w+)\)(.*)$/); // la(de) ner -> la ner, lade ner
    if (paren) { out.push(clean(paren[1] + paren[3]), clean(paren[1] + paren[2] + paren[3])); return; }
    f = noArticle(clean(f));
    if (f.startsWith('-')) f = base.replace(/a$/, '') + f.slice(1);
    if (f) out.push(f);
  });
  return out;
}

const gen = (f) => (/[sxz]$/.test(f) ? [] : [f + 's']);

// more forms made with regular endings
function made(w, forms) {
  const base = clean(w.sv);
  const out = [];
  const pos = String(w.pos || '');
  if (base.includes(' ')) {
    // particle verbs and phrases: inflect the first word ("ge upp" -> forms already written; add -s passive)
    return out;
  }
  if (pos === 'noun') {
    const article = (String(w.forms || '').trim().match(/^(en|ett)\s/) || [])[1];
    const vowel = /[aeiouyåäö]$/.test(base);
    if (!forms.some((f) => f !== base && f.startsWith(base.slice(0, -1)))) {
      // only the base form is listed: add the regular definite forms
      if (article !== 'ett') out.push(vowel ? base + 'n' : base + 'en');
      if (article !== 'en') out.push(vowel ? base + 't' : base + 'et');
    }
    const rest = forms[0] === base ? forms.slice(1) : forms; // "ett år, året, år"
    const [def, plural] = rest;
    [base, ...forms].forEach((f) => out.push(...gen(f)));
    if (plural) {
      let dp;
      if (plural === base) dp = /are$/.test(base) ? base.slice(0, -1) + 'na' : base + 'en'; // lärarna, åren, barnen
      else if (/r$/.test(plural)) dp = plural + 'na';
      else if (/en$/.test(plural)) dp = plural + 'a';
      else if (/n$/.test(plural)) dp = plural + 'en';
      else dp = plural + 'en';
      out.push(dp, ...gen(dp));
    }
    if (!plural && def) out.push(def);
  } else if (pos === 'verb' || pos === 'aux verb') {
    let [pres, past, sup] = forms;
    const inf = base;
    if (!pres && /a$/.test(inf) && !/s$/.test(inf)) {
      // no forms listed: add the regular ones of both main groups (tala/talar/talade, läsa/läser/läste)
      const st = inf.slice(0, -1);
      out.push(inf + 'r', inf + 'de', inf + 't', st + 'er', st + 'de', st + 'te', st + 't');
      [pres, past, sup] = [inf + 'r', inf + 'de', inf + 't'];
    } else if (!pres && /as$/.test(inf)) {
      const st = inf.slice(0, -1); // andas -> andades, andats
      out.push(st + 'des', st + 'ts', inf.slice(0, -2) + 's');
    } else if (!pres && /[^a]$/.test(inf)) {
      out.push(inf + 'r', inf + 'dde', inf + 'tt'); // bo -> bor, bodde, bott
    }
    out.push(inf + 's');
    if (/a$/.test(inf)) out.push(inf + 'nde'); else out.push(inf + 'ende');
    if (pres) {
      if (/er$/.test(pres)) { const stem = pres.slice(0, -2); out.push(stem, stem + 's', stem + 'es'); }
      else if (/a$/.test(inf) && /r$/.test(pres) && !/ar$/.test(pres)) out.push(pres + 's'); // gör -> görs
    }
    if (past) out.push(past + 's');
    if (sup) {
      out.push(sup + 's');
      if (/at$/.test(sup)) { const st = sup.slice(0, -1); out.push(st + 'd', st + 'de'); }
      else if (/it$/.test(sup)) { const st = sup.slice(0, -2); out.push(st + 'en', st + 'et', st + 'na'); }
      else if (/t$/.test(sup)) {
        if (past && /de$/.test(past)) { const st = past.slice(0, -2); out.push(st + 'd', st + 'da'); }
        else out.push(sup + 'a');
      }
    }
  } else if (pos === 'adjective' || pos === 'particip') {
    out.push(base + 'are', base + 'ast', base + 'aste', base + 'a', base + 't');
    if (base.length >= 5 && /e[lnr]$/.test(base)) { const st = base.slice(0, -2) + base.slice(-1); out.push(st + 'a', st + 'are', st + 'ast', st + 'aste'); } // vacker -> vackra, vackrare
  }
  return out;
}

// form -> [entry, …]
export function buildIndex(words) {
  const idx = new Map();
  const put = (form, w) => {
    if (!form) return;
    const list = idx.get(form);
    if (!list) idx.set(form, [w]);
    else if (!list.includes(w)) list.push(w);
  };
  const byLemma = new Map();
  for (const w of [...EXTRA, ...words]) {
    if (!w || !w.sv || w.deleted || w.note === true || w.wordId) continue; // skip your own sentence notes
    const base = clean(w.sv);
    const forms = written(w);
    put(base, w);
    forms.forEach((f) => put(f, w));
    made(w, forms).forEach((f) => put(f, w));
    if (!byLemma.has(base)) byLemma.set(base, []);
    byLemma.get(base).push(w);
  }
  // irregular forms go first in the list: "var" is mostly "was"
  for (const [form, value] of Object.entries(IRREGULAR)) {
    const [lemma, pos] = value.split('|');
    const ws = (byLemma.get(lemma) || []).filter((w) => !pos || String(w.pos).includes(pos));
    if (!ws.length) continue;
    idx.set(form, [...ws, ...(idx.get(form) || []).filter((w) => !ws.includes(w))]);
  }
  for (const [form, lemma] of Object.entries(ONLY)) idx.set(form, byLemma.get(lemma) || []);
  return idx;
}

// the word as written, or a regular guess at it: "kvinnornas" -> "kvinnorna"
const ENDINGS = [
  // ending, what to put back, which kinds of words take it
  ['arnas', '', 'noun'], ['ornas', 'a', 'noun'], ['ernas', '', 'noun'], ['arna', '', 'noun'], ['orna', 'a', 'noun'], ['erna', '', 'noun'],
  ['ierna', 'ia', 'noun'], ['ier', 'ia', 'noun'], ['ens', '', 'noun'], ['ets', '', 'noun'], ['en', '', 'noun'], ['et', '', 'noun'], ['ar', '', 'noun'], ['or', 'a', 'noun'], ['er', '', 'noun'],
  ['ades', 'a', 'verb'], ['ade', 'a', 'verb'], ['at', 'a', 'verb'], ['ar', 'a', 'verb'], ['as', 'a', 'verb'], ['er', 'a', 'verb'], ['te', 'a', 'verb'], ['de', 'a', 'verb'],
  ['are', '', 'adjective'], ['aste', '', 'adjective'], ['ast', '', 'adjective'], ['a', '', 'adjective'], ['t', '', 'adjective'],
  ['a', '', 'pronoun'], ['t', '', 'pronoun'], ['n', '', 'noun'], ['t', '', 'noun'], ['s', '', ''],
];
export function find(idx, token) {
  const t = token.toLowerCase();
  if (idx.has(t)) return idx.get(t);
  for (const [end, back, pos] of ENDINGS) {
    if (!t.endsWith(end) || t.length - end.length < 3) continue;
    const hits = (idx.get(t.slice(0, -end.length) + back) || []).filter((w) => !pos || String(w.pos).includes(pos));
    if (hits.length) return hits;
  }
  return null;
}

// a compound like "skogsbrand": the longest known end, and a known start (with or without a linking s/e)
const CONTENT = /^(noun|adjective|numeral|particip)$/;
export function splitCompound(idx, token) {
  if (/^[A-ZÅÄÖ]/.test(token)) return null; // names: Fredrik is not fred + rik
  const t = token.toLowerCase();
  if (t.length < 6) return null;
  for (let i = 3; i <= t.length - 3; i++) {
    const tail = t.slice(i);
    // the last part carries the meaning: a noun, adjective or number, or a verb in its dictionary form
    const tailWords = (find(idx, tail) || []).filter((w) => CONTENT.test(w.pos) || (/verb/.test(w.pos) && clean(w.sv) === tail));
    if (!tailWords.length) continue;
    const head = t.slice(0, i);
    // the first part, as it is, without a linking s, or with -a for -u/-o (gatu-, kvinno-)
    for (const h of [head, head.replace(/s$/, ''), head.replace(/[uo]$/, 'a'), head + 'a']) {
      const headWords = h.length >= 3 && (idx.get(h) || []).filter((w) => CONTENT.test(w.pos) || /verb/.test(w.pos));
      if (headWords && headWords.length) return { headWords, tailWords, split: [head, tail] };
    }
  }
  return null;
}
