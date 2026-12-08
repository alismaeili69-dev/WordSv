"""Index Folkets lexikon (sv-en XML) as JSON: lemma -> list of senses.

Each sense: {c: word class, t: [translations], cm: comment, ex: [[sv, en]], id: [[sv, en]], d: definition, inf: [inflections], u: usage}
Usage: python3 tools/check/folkets_index.py folkets_sv_en_public.xml /tmp/folkets.json
"""
import json, sys, xml.etree.ElementTree as ET
from collections import defaultdict

src, out = sys.argv[1], sys.argv[2]
idx = defaultdict(list)
for _, w in ET.iterparse(src):
    if w.tag != 'word':
        continue
    lemma = (w.get('value') or '').strip()
    if not lemma:
        w.clear(); continue
    s = {'c': w.get('class', ''), 't': [t.get('value') for t in w.findall('translation') if t.get('value')],
         'cm': w.get('comment', ''), 'u': w.get('usage', ''), 'ex': [], 'id': [], 'd': '', 'inf': []}
    for e in w.findall('example'):
        t = e.find('translation')
        s['ex'].append([e.get('value'), t.get('value') if t is not None else ''])
    for e in w.findall('idiom'):
        t = e.find('translation')
        s['id'].append([e.get('value'), t.get('value') if t is not None else ''])
    d = w.find('definition')
    if d is not None:
        s['d'] = d.get('value', '')
    for p in w.findall('paradigm'):
        s['inf'] += [i.get('value') for i in p.findall('inflection') if i.get('value')]
    idx[lemma].append(s)
    w.clear()
json.dump(idx, open(out, 'w'), ensure_ascii=False)
print(len(idx), 'lemmas', sum(len(v) for v in idx.values()), 'senses')
