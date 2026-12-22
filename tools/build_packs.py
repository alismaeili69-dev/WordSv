"""Build the hand-written word packs (tools/packs/*.tsv) into data/phrasal.json and data/slang.json,
and the everyday words (tools/packs/everyday.txt) into data/everyday.json.
Run tools/dedupe_bank.py afterwards: it merges duplicate cards again (tools/merges.txt).

Phrasal verbs: sv, en, level, forms, note, informal sv/en, second sv/en, second register (f|n)
Slang:         sv, en, level, type, note, example sv/en, second sv/en, second register (i|n)
"""
import json
import re
import unicodedata


def slug(s):
    s = unicodedata.normalize("NFKD", s.lower()).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def rows(path):
    for line in open(path, encoding="utf-8"):
        line = line.rstrip("\n")
        if not line or line.startswith("#"):
            continue
        cols = line.split("\t")
        if len(cols) != 10:
            raise SystemExit(f"{path}: expected 10 columns, got {len(cols)}: {line[:60]}")
        yield [c.strip() for c in cols]


def build_phrasal(paths):
    out, seen = [], set()
    for p in paths:
        for sv, en, level, forms, note, s1, e1, s2, e2, r2 in rows(p):
            wid = "pv-" + slug(sv)
            assert wid not in seen, sv
            seen.add(wid)
            out.append({"id": wid, "sv": sv, "en": en, "pos": "phrasal verb", "forms": forms, "level": level,
                        "note": note, "pack": "phrasal",
                        "examples": [{"sv": s1, "en": e1, "r": "i"}, {"sv": s2, "en": e2, "r": r2}],
                        "source": "wordsv"})
    return out


TYPES = {"everyday": "Everyday speech", "slang": "Slang", "youth": "Youth slang", "swear": "Swearing",
         "greeting": "Greeting", "filler": "Filler word"}


def build_slang(path):
    out, seen = [], set()
    for sv, en, level, typ, note, s1, e1, s2, e2, r2 in rows(path):
        assert typ in TYPES, typ
        wid = "sl-" + slug(sv) + ("-prefix" if sv.endswith("-") else "")
        assert wid not in seen, sv
        seen.add(wid)
        out.append({"id": wid, "sv": sv, "en": en, "pos": "expression", "forms": "", "level": level,
                    "note": note, "pack": "slang", "tag": typ,
                    "examples": [{"sv": s1, "en": e1, "r": "i"}, {"sv": s2, "en": e2, "r": r2}],
                    "source": "wordsv"})
    return out


def build_everyday(path):
    """Everyday words: sv | en | word class | level | forms | note | example sv | en | example sv | en"""
    out, seen = [], set()
    for line in open(path, encoding="utf-8"):
        line = line.rstrip("\n")
        if not line.strip() or line.startswith("#"):
            continue
        cols = [c.strip() for c in line.split(" | ")]
        if len(cols) != 10:
            raise SystemExit(f"{path}: expected 10 fields, got {len(cols)}: {line[:60]}")
        sv, en, pos, level, forms, note, s1, e1, s2, e2 = cols
        assert level in ("A1", "A2", "B1", "B2", "C1"), line
        wid = "ev-" + slug(sv)
        assert wid not in seen, sv
        seen.add(wid)
        w = {"id": wid, "sv": sv, "en": en, "pos": pos, "forms": forms, "level": level}
        if note:
            w["note"] = note
        w["examples"] = [{"sv": s1, "en": e1}, {"sv": s2, "en": e2}]
        w["source"] = "wordsv"
        out.append(w)
    return out


if __name__ == "__main__":
    ph = build_phrasal(["tools/packs/phrasal_1.tsv", "tools/packs/phrasal_2.tsv"])
    sl = build_slang("tools/packs/slang.tsv")
    ev = build_everyday("tools/packs/everyday.txt")
    for name, data in (("data/phrasal.json", ph), ("data/slang.json", sl), ("data/everyday.json", ev)):
        with open(name, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=0)
        print(name, len(data))
