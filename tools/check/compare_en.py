"""Compare the app's English translations with Folkets lexikon.

Writes a TSV of words whose translation shares nothing with Folkets (same headword and word class),
and words Folkets doesn't have. Usage: python3 tools/check/compare_en.py /tmp/folkets.json out.tsv
"""
import html, json, re, sys

F = json.load(open(sys.argv[1]))
OUT = sys.argv[2]
POS = {'noun': {'nn'}, 'verb': {'vb'}, 'adjective': {'jj', 'pc'}, 'adverb': {'ab'}, 'preposition': {'pp'},
       'pronoun': {'pn', 'hp', 'dt'}, 'determiner': {'dt', 'pn'}, 'conjunction': {'kn', 'sn'}, 'subjunction': {'sn', 'kn'},
       'interjection': {'in', 'ie'}, 'numeral': {'rg', 'ro'}, 'participle': {'pc', 'jj'}, 'particle': {'ab', 'pl', 'ie'},
       'particle verb': {'vb'}, 'phrasal verb': {'vb'}, 'proper noun': {'pm'}, 'abbreviation': {'abbrev'}}
STOP = {'to', 'a', 'an', 'the', 'be', 'of', 'one', "one's", 'oneself', 'something', 'someone', 'somebody', 'sth', 'sb', 'etc'}

def glosses(s):
    s = html.unescape(s or '').lower()
    s = re.sub(r'\([^)]*\)|\[[^\]]*\]', ' ', s)
    return [g.strip() for g in re.split(r'[,;/]| or ', s) if g.strip()]

def stem(w):
    for suf in ('ing', 'ed', 'es', 's', 'ly'):
        if len(w) > len(suf) + 2 and w.endswith(suf):
            return w[: -len(suf)]
    return w

def words(g):
    return {stem(w) for w in re.findall(r"[a-z']+", g) if w not in STOP}

def match(ours, theirs):
    for a in ours:
        wa = words(a)
        for b in theirs:
            wb = words(b)
            if a == b or (wa and wb and (wa <= wb or wb <= wa)):
                return True
    return False

def senses(sv, pos):
    cands = F.get(sv) or F.get(sv.lower()) or []
    want = POS.get((pos or '').lower())
    same = [s for s in cands if not want or s['c'] in want]
    return same or cands

rows, stats = [], {'match': 0, 'differs': 0, 'missing': 0}
for f in ['words', 'kelly', 'everyday', 'phrasal', 'slang']:
    for w in json.load(open(f'data/{f}.json')):
        ss = senses(w['sv'], w.get('pos'))
        theirs = [g for s in ss for t in s['t'] for g in glosses(t)]
        if not ss:
            stats['missing'] += 1
            rows.append([f, w['id'], w['sv'], w.get('pos', ''), w.get('level', ''), w['en'], 'MISSING', ''])
            continue
        if match(glosses(w['en']), theirs):
            stats['match'] += 1
            continue
        stats['differs'] += 1
        rows.append([f, w['id'], w['sv'], w.get('pos', ''), w.get('level', ''), w['en'], 'DIFFERS',
                     ' | '.join(f"{s['c']}: {', '.join(html.unescape(t) for t in s['t'])}" + (f" ({s['d']})" if s['d'] else '') for s in ss)])
with open(OUT, 'w') as o:
    o.write('file\tid\tsv\tpos\tlevel\tours\tstatus\tfolkets\n')
    for r in rows:
        o.write('\t'.join(x.replace('\t', ' ') for x in r) + '\n')
print(stats)
