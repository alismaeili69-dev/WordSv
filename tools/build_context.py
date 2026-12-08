"""Build data/context.json: extra context for every word in the bank, from Folkets lexikon.

For each word (matched on lemma and word class) it keeps:
  d  - definition in simple Swedish            de - its English translation, when Folkets has one
  n  - usage note in English (informal, formal, figurative, offensive, ...)
  s  - a few close synonyms
  i  - idioms and set phrases, [sv, en]
  c  - common compounds, [sv, en]
  pv - for verbs: particle verbs built on it, [sv, en]   (ge -> ge upp, ge bort, ge efter ...)

Usage:
  python tools/build_context.py path/to/folkets_sv_en_public.xml data/context.json data/kelly.json [data/packs/*.json ...]
"""
import html
import json
import re
import sys
import xml.etree.ElementTree as ET

CLASS = {"noun": "nn", "verb": "vb", "adjective": "jj", "adverb": "ab", "preposition": "pp", "interjection": "in",
         "pronoun": "pn", "conjunction": "sn", "particle": "ab", "determiner": "pn", "numeral": "rg",
         "particle verb": "vb", "phrase": "", "expression": ""}

NOTES = {  # Folkets usage labels (Swedish) -> a short note in English
    "vardagligt": "Informal, everyday speech.",
    "högtidligt": "Formal and solemn; mostly in writing or speeches.",
    "något högtidligt": "Somewhat formal.",
    "formellt": "Formal; mostly in writing and official language.",
    "nedsättande": "Derogatory: can hurt or offend.",
    "ofta nedsättande": "Often derogatory.",
    "något nedsättande": "A little derogatory.",
    "kan uppfattas som stötande": "Can be taken as offensive.",
    "svordom": "Swear word.",
    "ålderdomligt": "Old-fashioned.",
    "något ålderdomligt": "A little old-fashioned.",
    "även bildligt": "Also used figuratively.",
    "mest bildligt": "Mostly used figuratively.",
    "ofta bildligt": "Often used figuratively.",
    "bildligt": "Figurative.",
    "i fraser": "Mostly in set phrases.",
    "mest i fraser": "Mostly in set phrases.",
    "i uttryck": "Mostly in set expressions.",
    "i vissa fraser": "Only in certain phrases.",
    "allmänt förstärkande": "Also used just to add emphasis.",
    "även allmänt förstärkande": "Also used just to add emphasis.",
    "barnord": "A children's word.",
    "litterärt": "Literary.",
    "engelska": "English loanword.",
    "historiskt": "Historical.",
    "dialektalt": "Dialect.",
    "tekniskt": "Technical.",
    "negativt": "Has a negative ring to it.",
}
PARTICLES = {"upp", "ner", "ned", "ut", "in", "av", "på", "om", "till", "bort", "fram", "tillbaka", "igen", "med", "efter",
             "över", "under", "ihop", "isär", "undan", "kvar", "förbi", "loss", "sönder", "åt", "emot", "iväg", "fast", "ifrån"}


def clean(s):
    s = html.unescape(html.unescape(s or "")).strip()
    s = s.replace("&quot;", '"')
    return re.sub(r"\s+", " ", s)


def tr(el):
    t = el.find("translation")
    return clean(t.get("value")) if t is not None else ""


def load(path):
    idx, verbs = {}, {}
    for w in ET.parse(path).getroot().iter("word"):
        v = clean(w.get("value")).replace("|", "")
        idx.setdefault(v.lower(), []).append(w)
        parts = v.split(" ")
        if w.get("class") == "vb" and len(parts) == 2 and parts[1] in PARTICLES:
            verbs.setdefault(parts[0].lower(), []).append(w)
    return idx, verbs


ALSO = {"conjunction": {"sn", "kn"}, "conj": {"sn", "kn"}, "determiner": {"pn", "dt"}, "pronoun": {"pn", "hp"},
        "adjective": {"jj", "pc"}, "particle": {"ab", "pl"}}
STOPW = {"to", "a", "an", "the", "be", "one", "oneself", "something", "someone", "sb", "sth"}


def words_of(text):
    return {w[:-1] if len(w) > 4 and w.endswith("s") else w
            for w in re.findall(r"[a-z']+", re.sub(r"\(.*?\)", " ", (text or "").lower())) if w not in STOPW}


# where the dictionary lists the rarer sense first under the same English word, name the sense to use
PREFER = {"kelly-922": "företag som lånar ut pengar", "kelly-2205": "uppfattning om"}


def pick(idx, lemma, pos, en="", wid=""):
    """The Folkets entry for this word: same word class, and the one whose translations share most with
    the app's English (its first meaning counts most), so lag = law and lag = team each get their own."""
    cands = idx.get(lemma.lower()) or idx.get(re.sub(r"\s*\(.*?\)", "", lemma).strip().lower()) or []
    if not cands:
        return None
    for w in cands:
        d = w.find("definition")
        if wid in PREFER and d is not None and clean(d.get("value")).startswith(PREFER[wid]):
            return w
    want = ALSO.get(pos) or ({CLASS[pos]} if CLASS.get(pos) else set())
    first = words_of(re.split(r"[;,]", en)[0]) if en else set()
    allw = words_of(en)
    def score(item):
        i, w = item
        ts = set().union(set(), *[words_of(clean(t.get("value"))) for t in w.findall("translation")])
        hit = bool(ts & first)
        # same class first; then an entry that has the app's first meaning, the earliest one in the
        # dictionary (usually the commonest); failing that, the one sharing most of the other meanings
        return (w.get("class") in want, hit, 0 if hit else len(ts & allw), -i)
    return max(enumerate(cands), key=score)[1]


def entry(w, word, verbs):
    out = {}
    d = w.find("definition")
    if d is not None and clean(d.get("value")):
        out["d"] = clean(d.get("value"))
        if tr(d):
            out["de"] = tr(d)
    notes = []
    comment = clean(w.get("comment"))
    if comment in NOTES:
        notes.append(NOTES[comment])
    for t in w.findall("translation"):
        c = clean(t.get("comment"))
        note = c[0].upper() + c[1:] + ("" if c.endswith(".") else ".") if c else ""
        if c and note not in notes and len(c) < 90:
            notes.append(note)
            break
    if notes:
        out["n"] = " ".join(notes)
    own = word["sv"].lower()
    syn = sorted(((float(s.get("level") or 0), clean(s.get("value"))) for s in w.findall("synonym")), reverse=True)
    syn = [s for lvl, s in syn if lvl >= 3.5 and s.lower() != own][:4]
    if syn:
        out["s"] = syn
    idioms = []
    for i in w.findall("idiom"):
        sv, en = clean(i.get("value")), tr(i)
        if sv and en and len(sv) < 110:
            idioms.append([sv, en])
    if idioms:
        out["i"] = idioms[:3]
    comps = []
    for c in w.findall("compound"):
        sv, en = clean(c.get("value")).replace("|", ""), tr(c)
        if sv and en:
            comps.append([sv, en])
    if comps:
        out["c"] = comps[:3]
    if word.get("pos") == "verb":
        pv, seen = [], set()
        for v in verbs.get(own, []):
            sv = clean(v.get("value"))
            ts = [clean(t.get("value")) for t in v.findall("translation")][:2]
            if sv not in seen and ts:
                seen.add(sv)
                pv.append([sv, ", ".join(ts)])
        if pv:
            out["pv"] = pv[:6]
    return out


def main(folkets, out_path, *banks):
    idx, verbs = load(folkets)
    ctx, words = {}, 0
    for bank in banks:
        for word in json.load(open(bank, encoding="utf-8")):
            words += 1
            if word.get("pack") == "slang":  # Folkets would give the standard sense (fett = fat); the pack has its own notes
                continue
            w = pick(idx, word["sv"], word.get("pos", ""), word.get("en", ""), word["id"])
            if w is None:
                continue
            e = entry(w, word, verbs)
            if e:
                ctx[word["id"]] = e
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(ctx, f, ensure_ascii=False, separators=(",", ":"))
    print(f"context for {len(ctx)} of {words} words -> {out_path}")


if __name__ == "__main__":
    main(*sys.argv[1:])
