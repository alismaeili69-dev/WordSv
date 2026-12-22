"""Merge duplicate cards in the word bank (the list is tools/merges.txt).

  python3 tools/dedupe_bank.py            # apply, after enrich_bank.py and fix_content.py
  python3 tools/dedupe_bank.py --report   # list remaining look-alikes, change nothing

The kept card gets the removed card's examples (alternating, so both senses show on the card),
its extra meanings and forms, its note if it has none, and the lower of the two levels.
data/aliases.json maps every removed id to the id it was merged into, so the app can move
progress over. Running it again changes nothing.
"""
import json, re, sys
from pathlib import Path
from fix_content import dump

ROOT = Path(__file__).resolve().parent.parent
FILES = [ROOT / f'data/{n}.json' for n in ('words', 'kelly', 'everyday', 'phrasal', 'slang')]
LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1']
SENTENCE = re.compile(r'[.!?…]["”»]?$')


def read_merges():
    out = []
    for line in (ROOT / 'tools/merges.txt').read_text(encoding='utf-8').splitlines():
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        head, *fields = [p.strip() for p in line.split(' | ')]
        old, new = [x.strip() for x in head.split('>')]
        sets = {}
        for f in fields:
            k, v = f.split('=', 1)
            sets[k.strip()] = v.strip()
        out.append((old, new, sets))
    return out


def checked_fixes():
    """Hand-checked fields from tools/content_fixes*.txt: a checked translation is not extended,
    and an example the checks took out does not come back with a merged card."""
    en, removed = set(), {}
    for f in sorted((ROOT / 'tools').glob('content_fixes*.txt')):
        for line in f.read_text(encoding='utf-8').splitlines():
            parts = line.strip().split(' | ')
            if len(parts) < 3 or line.startswith('#'):
                continue
            if parts[1] == 'en':
                en.add(parts[0])
            elif parts[1] == 'ex-':
                removed.setdefault(parts[0], set()).add(' | '.join(parts[2:]))
    return en, removed


def meaning_items(en):
    return [x.strip() for part in en.split(';') for x in re.split(r',(?![^(]*\))', part) if x.strip()]


def plain(s):
    return re.sub(r'\s*\(.*?\)\s*', ' ', s).strip().lower()


def merge_en(keep, extra):
    have = {plain(x) for x in meaning_items(keep)}
    add = [x for x in meaning_items(extra) if plain(x) and plain(x) not in have]
    return keep if not add else f"{keep}; {', '.join(add)}"


def merge_examples(a, b, cap=5, other_sense=False):
    """The kept card's informal/formal pair stays first (cards show the first two or three).
    When the removed card brings a sense of its own (a slang or phrasal-verb card), its first
    example goes second, so both senses show on the card."""
    key = lambda e: e['sv'].strip().lower().rstrip('.!?')
    whole = lambda e: bool(SENTENCE.search(e['sv'].strip()))
    if other_sense:
        lead = a[:1] + b[:1]
    else:
        lead = [e for e in a if e.get('r')] + [e for e in b if e.get('r')]
    rest = [e for e in a + b if e not in lead]
    rest = [e for e in rest if whole(e)] + [e for e in rest if not whole(e)]
    out, seen = [], set()
    for e in lead + rest:
        if key(e) not in seen:
            seen.add(key(e))
            out.append(e)
    return out[:cap]


def merge_forms(a, b):
    items = [x.strip() for x in (a or '').split(',') if x.strip()]
    for x in (b or '').split(','):
        x = x.strip()
        if x and x not in items and not x.startswith('en ') and not x.startswith('ett '):
            items.append(x)
    return ', '.join(items)


def main():
    data = {f: json.loads(f.read_text(encoding='utf-8')) for f in FILES}
    where = {w['id']: f for f in FILES for w in data[f]}
    byid = {w['id']: w for f in FILES for w in data[f]}
    aliases_path = ROOT / 'data/aliases.json'
    aliases = json.loads(aliases_path.read_text(encoding='utf-8')) if aliases_path.exists() else {}
    merged = 0
    checked_en, taken_out = checked_fixes()
    for old, new, sets in read_merges():
        keep = byid.get(new)
        if keep is None:
            sys.exit(f'{new} (kept for {old}) is not in the bank')
        gone = byid.get(old)
        if gone is not None:
            keep['examples'] = merge_examples(keep.get('examples', []), gone.get('examples', []),
                                              other_sense=bool(gone.get('pack')) and not keep.get('pack'))
            if new not in checked_en:
                keep['en'] = merge_en(keep['en'], gone['en'])
            keep['examples'] = [e for e in keep['examples'] if e['sv'] not in taken_out.get(new, ())]
            keep['forms'] = merge_forms(keep.get('forms', ''), gone.get('forms', ''))
            if not keep.get('note') and gone.get('note'):
                keep['note'] = gone['note']
            if LEVELS.index(gone['level']) < LEVELS.index(keep['level']):
                keep['level'] = gone['level']
            data[where[old]] = [w for w in data[where[old]] if w['id'] != old]
            del byid[old]
            merged += 1
        for k, v in sets.items():  # settings are applied every run, so they stay put
            keep[k] = True if k == 'core' else v
        aliases[old] = new
    # an alias of an alias points straight at the final card
    for k in list(aliases):
        seen = {k}
        while aliases[k] in aliases and aliases[k] not in seen:
            seen.add(aliases[k])
            aliases[k] = aliases[aliases[k]]
    for f in FILES:
        if json.loads(f.read_text(encoding='utf-8')) != data[f]:
            f.write_text(dump(str(f), data[f]), encoding='utf-8')
    text = json.dumps(dict(sorted(aliases.items())), ensure_ascii=False, indent=0) + '\n'
    if not aliases_path.exists() or aliases_path.read_text(encoding='utf-8') != text:
        aliases_path.write_text(text, encoding='utf-8')
    print(f'{merged} duplicate cards merged, {len(aliases)} aliases')


def report():
    words = [w for f in FILES for w in json.loads(f.read_text(encoding='utf-8'))]
    key = lambda s: re.sub(r'\s+(sig|sig på)$', '', re.sub(r'^(en|ett|att)\s+', '', s.lower().strip())).replace(' ', '')
    groups = {}
    for w in words:
        groups.setdefault(key(w['sv']), []).append(w)
    for k, v in sorted(groups.items()):
        if len(v) > 1:
            print(k + ': ' + ' | '.join(f"{w['id']} <{w.get('pos', '')}> {w['en'][:50]}" for w in v))


if __name__ == '__main__':
    report() if '--report' in sys.argv else main()
