// Mixed practice: which exercise a review card uses, the sentence gap-fill, and checking typed answers.
//
// Why: retrieval works best when the format varies and gets harder as a word gets stronger.
// New words are recognised (Swedish -> meaning); then they are retrieved from a sentence (gap-fill),
// produced from the meaning (English -> Swedish) and recognised by ear. Typed answers get feedback
// straight away, which is what makes retrieval practice pay off.

import { dayShuffleKey } from './srs.js';

export const EXERCISES = ['recognise', 'gap', 'recall', 'listen'];

// weights per stage band: [recognise, gap, recall, listen]
const WEIGHTS = [
  { upTo: 0, w: [100, 0, 0, 0] },  // first review: build the form-meaning link first
  { upTo: 2, w: [40, 40, 0, 20] },
  { upTo: 5, w: [10, 35, 35, 20] },
  { upTo: 99, w: [0, 40, 45, 15] },
];

/** Pick the exercise for a card, stable for the whole day. `can` says which formats are possible. */
export function exerciseFor(id, stage, day, can = {}) {
  const band = WEIGHTS.find((b) => stage <= b.upTo).w.slice();
  if (!can.gap) band[1] = 0;
  if (!can.listen) band[3] = 0;
  const total = band.reduce((a, b) => a + b, 0);
  if (!total) return 'recognise';
  let r = dayShuffleKey(day, id + '#ex') % total;
  for (let i = 0; i < band.length; i++) {
    if (r < band[i]) return EXERCISES[i];
    r -= band[i];
  }
  return 'recognise';
}

const norm = (s) => String(s || '').toLowerCase().normalize('NFC');
const TOKEN = /[\p{L}\p{N}:'-]+/gu;

function formsOf(w) {
  const out = new Set([norm(w.sv)]);
  for (const f of String(w.forms || '').split(/[,;]/)) {
    const t = norm(f).replace(/\(.*?\)/g, '').trim();
    if (t) out.add(t.split(/\s+/).pop());
  }
  return out;
}

/**
 * Find the word in one of its example sentences and blank it out.
 * Phrasal verbs blank the particle ("Ge inte ___ nu!") because the particle carries the meaning.
 * Returns { before, answer, after, en, phrasal } or null when no sentence contains the word.
 */
export function gapFor(w, day = '') {
  const exs = (w.examples || []).filter((e) => e.sv && e.sv.split(' ').length >= 3);
  if (!exs.length) return null;
  const start = dayShuffleKey(day, w.id + '#gap') % exs.length;
  const lemma = norm(w.sv);
  const isPhrasal = w.pos === 'phrasal verb' || w.pos === 'particle verb';
  for (let k = 0; k < exs.length; k++) {
    const ex = exs[(start + k) % exs.length];
    const s = ex.sv;
    let hit = null;
    if (isPhrasal) {
      const particle = lemma.split(/\s+/)[1];
      for (const m of s.matchAll(TOKEN)) if (norm(m[0]) === particle) { hit = m; break; }
    } else if (lemma.includes(' ')) {
      const i = norm(s).indexOf(lemma);
      if (i >= 0) hit = { 0: s.slice(i, i + lemma.length), index: i };
    } else {
      const forms = formsOf(w);
      const stem = lemma.slice(0, Math.max(3, lemma.length - 2));
      for (const m of s.matchAll(TOKEN)) {
        const t = norm(m[0]);
        const viaForm = [...forms].some((f) => f.length >= 3 && t.startsWith(f) && t.length <= f.length + 3); // skrev -> skrevs
        if (forms.has(t) || viaForm || (t.startsWith(stem) && t.length <= lemma.length + 5)) { hit = m; break; }
      }
    }
    if (hit) {
      return {
        before: s.slice(0, hit.index), answer: hit[0], after: s.slice(hit.index + hit[0].length),
        en: ex.en || '', phrasal: isPhrasal,
      };
    }
  }
  return null;
}

function clean(s) {
  return norm(s).replace(/[.,!?;:"“”()]/g, ' ').replace(/^\s*(en|ett|att)\s+/, '').replace(/\s+/g, ' ').trim();
}
const fold = (s) => s.replace(/[åä]/g, 'a').replace(/ö/g, 'o').replace(/é/g, 'e');

export function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[a.length][b.length];
}

/**
 * Compare a typed answer with the accepted answers.
 * 'right' - matches (ignoring case, punctuation and an article like "en", "ett", "att")
 * 'close' - a small typo, or å/ä/ö typed without dots
 * 'wrong' - anything else, including an empty answer
 */
export function checkAnswer(typed, answers) {
  const t = clean(typed);
  if (!t) return 'wrong';
  const list = answers.map(clean).filter(Boolean);
  if (list.includes(t)) return 'right';
  for (const a of list) {
    if (fold(a) === fold(t)) return 'close';
    const max = a.length <= 4 ? 0 : a.length <= 7 ? 1 : 2;
    if (distance(a, t) <= max) return 'close';
  }
  return 'wrong';
}
