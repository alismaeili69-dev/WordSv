#!/usr/bin/env python3
"""Builds data/dict_extra.json: words in the Pages stories that the main word list doesn't have.

Source: tools/dict/*.txt, one word per line:
    lemma | part of speech | level | English | other forms
A noun can carry its article ("en kastrull", "ett staket"); it is kept as the word's gender.
Lines whose lemma (and part of speech) is already in the word list only add forms to that word.
"""
import json, re, sys, glob, unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
POS = {'n': 'noun', 'v': 'verb', 'adj': 'adjective', 'adv': 'adverb', 'prep': 'preposition', 'pron': 'pronoun',
       'conj': 'conjunction', 'interj': 'interjection', 'num': 'numeral', 'phr': 'phrase', 'name': 'name',
       'place': 'place', 'part': 'participle', 'abbr': 'abbreviation', 'pv': 'phrasal verb', 'x': 'expression'}
LEVELS = {'A1', 'A2', 'B1', 'B2', 'C1', 'C2'}

def slug(s):
    s = unicodedata.normalize('NFKD', s.lower()).encode('ascii', 'ignore').decode()
    return re.sub(r'[^a-z0-9]+', '-', s).strip('-')

def main():
    bank = []
    for f in ['kelly', 'words', 'everyday', 'phrasal', 'slang']:
        bank += json.loads((ROOT / f'data/{f}.json').read_text())
    bank_by = {}
    for w in bank:
        bank_by.setdefault(w['sv'].lower(), []).append(w)
    entries, links, seen, problems = [], {}, {}, []
    for path in sorted(glob.glob(str(ROOT / 'tools/dict/*.txt'))):
        for no, raw in enumerate(Path(path).read_text().splitlines(), 1):
            line = raw.strip()
            if not line or line.startswith('#'):
                continue
            # names, many per line: "@m Adam Albin", "@f Agnes Alma", "@s Andersson", "@x Bamse = a teddy-bear character"
            if line.startswith('@'):
                kind, _, rest = line[1:].partition(' ')
                label = {'m': "a man's name", 'f': "a woman's name", 's': 'a surname', 'u': "a first name"}.get(kind)
                if kind == 'x':
                    name, _, en = rest.partition('=')
                    names, label = [name.strip()], en.strip()
                else:
                    names = rest.split()
                for name in names:
                    key = (name.lower(), 'name')
                    if key in seen or name.lower() in bank_by:
                        continue
                    e = {'id': 'x-' + slug(name) + '-name', 'sv': name, 'en': label, 'pos': 'name', 'level': '', 'forms': []}
                    seen[key] = e
                    entries.append(e)
                continue
            parts = [p.strip() for p in line.split('|')]
            if len(parts) < 4:
                problems.append(f'{Path(path).name}:{no}: needs at least lemma | pos | level | English: {line}')
                continue
            lemma, pos, level, en = parts[:4]
            forms = [f.strip().lower() for f in (parts[4] if len(parts) > 4 else '').split(',') if f.strip()]
            g = None
            m = re.match(r'^(en|ett)\s+(.+)$', lemma)
            if m and pos in ('n', 'noun', ''):
                g, lemma = m.group(1), m.group(2)
                pos = pos or 'n'
            pos = POS.get(pos, pos)
            if level and level not in LEVELS:
                problems.append(f'{Path(path).name}:{no}: level {level!r}')
            key = lemma.lower()
            # already in the word list: only add the forms
            hits = [w for w in bank_by.get(key, []) if not pos or not w.get('pos') or pos in w['pos'] or w['pos'] in pos]
            if hits:
                for w in hits:
                    links.setdefault(w['id'], set()).update(forms)
                continue
            if not en:
                problems.append(f'{Path(path).name}:{no}: no English for {lemma}')
                continue
            k = (key, pos)
            if k in seen:  # the same word twice: merge forms, later lines win for the rest
                e = seen[k]
                e['forms'] = sorted(set(e['forms']) | set(forms))
                if en: e['en'] = en
                if level: e['level'] = level
                if g: e['g'] = g
                continue
            e = {'id': 'x-' + slug(lemma) + ('-' + slug(pos) if pos else ''), 'sv': lemma, 'en': en, 'pos': pos,
                 'level': level or 'C1', 'forms': forms}
            if g: e['g'] = g
            seen[k] = e
            entries.append(e)
    ids = {}
    for e in entries:
        while e['id'] in ids:
            e['id'] += '-2'
        ids[e['id']] = e
        e['forms'] = ', '.join(e['forms'])
    out = {'words': entries, 'forms': {k: sorted(v) for k, v in links.items() if v}}
    (ROOT / 'data/dict_extra.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')))
    for p in problems:
        print('!', p)
    print(f'{len(entries)} new words, extra forms for {len(out["forms"])} words in the word list')
    return 1 if problems else 0

if __name__ == '__main__':
    sys.exit(main())
