"""Apply hand-checked corrections (tools/content_fixes*.txt) to the word bank. Run it last, after
build_kelly.py and enrich_bank.py. Safe to run again: every change is checked before it is made.

Line format:  id | en | new translation
              id | pos | new word class
              id | note | new usage note
              id | ex- | Swedish example to remove (exact text)
              id | ex+ | Swedish example = English translation   (added at the front, in file order)
              id | exen | Swedish example = new English translation (fix the English of an example)
Usage: python3 tools/fix_content.py
"""
import difflib
import glob
import json
import re
import sys
from pathlib import Path

FILES = ['data/kelly.json', 'data/words.json', 'data/everyday.json', 'data/phrasal.json', 'data/slang.json']


ALIASES = json.loads((Path(__file__).resolve().parent.parent / 'data/aliases.json').read_text(encoding='utf-8')) if (Path(__file__).resolve().parent.parent / 'data/aliases.json').exists() else {}

def load_fixes():
    fixes = []
    for path in sorted(glob.glob('tools/content_fixes*.txt')):
        for n, line in enumerate(open(path, encoding='utf-8'), 1):
            line = line.strip()
            if not line or line.startswith('#'):
                continue
            parts = [p.strip() for p in line.split(' | ', 2)]
            if len(parts) != 3:
                sys.exit(f'{path}:{n}: expected "id | field | value"')
            if parts[1] == 'level':  # "kelly-1 | level | A1  # andra": the comment is for people
                parts[2] = parts[2].split('#')[0].strip()
                if parts[2] not in ('A1', 'A2', 'B1', 'B2', 'C1'):
                    sys.exit(f'{path}:{n}: level must be A1–C1')
            fixes.append((path, n, *parts))
    return fixes


def similar(a, b):
    """theatre/theater, catalogue/catalog, colour/color: the same word spelled the US way"""
    return difflib.SequenceMatcher(None, a.lower(), b.lower()).ratio() >= 0.7


def tidy(en):
    """Clean dictionary leftovers in a translation: US spellings, [brackets], repeated meanings."""
    glosses = [g.strip() for g in re.split(r'[,;]', re.sub(r'\([^)]*\[US\]\)', '', en)) if g.strip()]
    def us(m):
        word = m.group(1).strip()
        return '' if any(similar(word, g) for g in glosses) else f'(US: {word})'
    en = re.sub(r'\(([^()\[]+?) \[US\]\)', us, en)
    en = re.sub(r'\[([^\]]*)\]?', r'(\1)', en)  # [of hair] -> (of hair)
    out, seen = [], set()
    for part in re.split(r'(;\s*)', en):
        if re.fullmatch(r';\s*', part):
            out.append('; ')
            continue
        items = []
        for g in re.split(r',(?!\d)', part):  # keep 1,000 together
            g = re.sub(r'\s+', ' ', g).strip()
            key = g  # god and God are different words
            if g and key not in seen:
                seen.add(key)
                items.append(g)
        out.append(', '.join(items))
    en = ''.join(out)
    en = re.sub(r'(;\s*)+$', '', re.sub(r'^(;\s*)+', '', en))
    en = re.sub(r'(;\s*){2,}', '; ', en)
    return re.sub(r'\s+\(US: ', ' (US: ', en).replace(' ,', ',').strip(' ,;')


def main():
    data = {f: json.load(open(f, encoding='utf-8')) for f in FILES}
    byid = {w['id']: w for f in FILES for w in data[f]}
    changed = 0
    for f in FILES:
        for w in data[f]:
            t = tidy(w.get('en', ''))
            if t != w.get('en'):
                w['en'] = t
                changed += 1
    adds = {}  # id -> examples to put first, in file order
    for path, n, wid, field, value in load_fixes():
        w = byid.get(wid)
        if not w and wid in ALIASES:
            continue  # merged into another card by dedupe_bank.py
        if not w:
            sys.exit(f'{path}:{n}: no word with id {wid}')
        exs = w.setdefault('examples', [])
        if field in ('en', 'pos', 'note', 'level'):
            if w.get(field) != value:
                w[field] = value
                changed += 1
        elif field == 'ex-':
            keep = [e for e in exs if e['sv'] != value]
            if len(keep) != len(exs):
                w['examples'] = keep
                changed += 1
        elif field in ('ex+', 'exen'):
            sv, sep, en = value.partition(' = ')
            if not sep:
                sys.exit(f'{path}:{n}: example needs "Swedish = English"')
            if field == 'exen':
                for e in exs:
                    if e['sv'] == sv and e.get('en') != en:
                        e['en'] = en
                        changed += 1
            else:
                adds.setdefault(wid, []).append({'sv': sv, 'en': en})
        else:
            sys.exit(f'{path}:{n}: unknown field {field}')
    for wid, new in adds.items():
        w = byid[wid]
        have = {e['sv'] for e in w['examples']}
        fresh = [e for e in new if e['sv'] not in have]
        if fresh:
            # labelled informal/formal pairs stay first; new examples go right after them
            lead = [e for e in w['examples'] if e.get('r')]
            rest = [e for e in w['examples'] if not e.get('r')]
            w['examples'] = lead + fresh + rest
            changed += len(fresh)
    for f in FILES:
        if json.load(open(f, encoding='utf-8')) != data[f]:
            open(f, 'w', encoding='utf-8').write(dump(f, data[f]))
    print(f'{changed} changes applied')


def dump(f, words):
    # keep each file's own layout, so diffs stay small
    if f.endswith('kelly.json'):
        return json.dumps(words, ensure_ascii=False, separators=(',', ':'))
    if f.endswith('words.json'):
        return '[\n' + ',\n'.join('  ' + json.dumps(w, ensure_ascii=False, separators=(',', ':')) for w in words) + '\n]\n'
    return json.dumps(words, ensure_ascii=False, indent=0)


if __name__ == '__main__':
    main()
