// Which common Swedish words can't be learned in WordSv? Reads a frequency list ("word count" per
// line, e.g. hermitdave/FrequencyWords sv_50k.txt from OpenSubtitles) and prints the most frequent
// forms that no learnable card covers (the Pages-only dictionary doesn't count).
//   node tools/check/missing_common.mjs path/to/sv_50k.txt [top=8000]
import { readFileSync } from 'node:fs';
import { buildIndex, find } from '../../src/lexicon.js';

const [file, topArg] = process.argv.slice(2);
const top = Number(topArg || 8000);
const root = new URL('../../', import.meta.url).pathname;
const bank = ['words', 'kelly', 'everyday', 'phrasal', 'slang'].flatMap((f) => JSON.parse(readFileSync(root + `data/${f}.json`, 'utf8')));
const idx = buildIndex(bank);
const lines = readFileSync(file, 'utf8').split('\n').slice(0, top);
let rank = 0;
for (const line of lines) {
  rank++;
  const [form, n] = line.trim().split(/\s+/);
  if (!form || !/^\p{Ll}[\p{Ll}-]*$/u.test(form)) continue;
  const hits = (find(idx, form) || []).filter((w) => !String(w.id).startsWith('x-'));
  if (!hits.length) console.log(rank + '\t' + form + '\t' + n);
}
