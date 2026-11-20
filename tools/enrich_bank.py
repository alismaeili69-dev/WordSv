"""Enrich data/kelly.json with hand-written, register-labelled example pairs and merge the word packs.

- tools/examples/register_*.tsv: id, informal sv/en, formal sv/en. These go first in the word's examples,
  marked r: "i" (informal) and r: "f" (formal); the older examples follow, unlabelled.
- data/phrasal.json, data/slang.json: a pack word that is already in the Kelly bank (fika, lagom, kompis …)
  is merged into the Kelly entry (note, pack, tag, labelled examples) and dropped from the pack, so nobody
  learns the same word twice.

Safe to run again: it strips what an earlier run added first. Usage: python tools/enrich_bank.py
"""
import glob
import json
import re

KELLY, PACKS = "data/kelly.json", ["data/phrasal.json", "data/slang.json"]
# Same spelling but a different sense from the Kelly word: keep these as their own entries.
NO_MERGE = {"para", "lax", "fett", "grym", "bror", "hänga", "dra", "sticka", "spänn"}


def has_word(sentence, word):
    """Does the sentence contain the word in some form? (used to keep the gap-fill exercise honest)"""
    lemma = word["sv"].lower()
    forms = {f.strip().lower() for f in re.split(r"[,;]", word.get("forms", "")) if f.strip()}
    forms = {f.split(" ")[-1] for f in forms} | {lemma}
    tokens = re.findall(r"[\wåäöéü:-]+", sentence.lower())
    if " " in lemma:
        return lemma.split(" ")[0][:3] in sentence.lower()
    stem = lemma[: max(3, len(lemma) - 2)]
    return any(t in forms or t.startswith(stem) for t in tokens)


def main():
    kelly = json.load(open(KELLY, encoding="utf-8"))
    for w in kelly:  # undo an earlier run
        w["examples"] = [e for e in w["examples"] if "r" not in e]
        for k in ("note", "pack", "tag", "packNote"):
            w.pop(k, None)
    by_id = {w["id"]: w for w in kelly}

    added, missing = 0, []
    for path in sorted(glob.glob("tools/examples/register_*.tsv")):
        for line in open(path, encoding="utf-8"):
            if not line.strip() or line.startswith("#"):
                continue
            wid, isv, ien, fsv, fen = [c.strip() for c in line.rstrip("\n").split("\t")]
            w = by_id.get("kelly-" + wid)
            if not w:
                raise SystemExit(f"{path}: unknown id {wid}")
            for s in (isv, fsv):
                if not has_word(s, w):
                    missing.append(f"{w['sv']}: {s}")
            old = [e for e in w["examples"] if e["sv"] not in (isv, fsv)]
            w["examples"] = [{"sv": isv, "en": ien, "r": "i"}, {"sv": fsv, "en": fen, "r": "f"}] + old
            added += 1

    merged = []
    by_sv = {}
    for w in kelly:
        by_sv.setdefault(w["sv"].lower(), w)
    for path in PACKS:
        pack = json.load(open(path, encoding="utf-8"))
        keep = []
        for p in pack:
            k = by_sv.get(p["sv"].lower())
            if not k or p["sv"].lower() in NO_MERGE:
                keep.append(p)
                continue
            k["note"], k["pack"] = p["note"], p["pack"]
            if p.get("tag"):
                k["tag"] = p["tag"]
            if not any("r" in e for e in k["examples"]):
                k["examples"] = p["examples"] + [e for e in k["examples"] if e["sv"] not in {x["sv"] for x in p["examples"]}]
            merged.append(f"{p['sv']} -> {k['id']}")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(keep, f, ensure_ascii=False, indent=0)
        print(f"{path}: {len(keep)} words (merged {len(pack) - len(keep)} into the Kelly bank)")

    with open(KELLY, "w", encoding="utf-8") as f:
        json.dump(kelly, f, ensure_ascii=False, separators=(",", ":"))
    print(f"register pairs added to {added} words; merged pack words: {', '.join(merged)}")
    if missing:
        print(f"{len(missing)} sentences don't contain their word in a recognisable form (gap-fill will skip them):")
        for m in missing:
            print("  ", m)


if __name__ == "__main__":
    main()
