"""Build data/pages/<LEVEL>.json from the stories in tools/pages/<LEVEL>/pages_*.txt.

There are five shelves, A1 to C1, each with its own numbering (1–100).

Story format:
    # 12
    title: …
    topic: …
    context: one or two sentences in English that set the scene
    ---
    Story text. Paragraphs are separated by a blank line. **Bold** marks the important words.
    *Italics* are for notes, signs and letters inside the story.
    ---
    form = english                (the bolded form is the dictionary form)
    form > lemma = english        (the bolded form is inflected)

Checks (the build fails on these): every bolded word has a glossary line, every glossary line is used,
title/topic/context are there, numbers are unique.
Reported (no failure): stories outside the level's usual length, and repeated titles. (Kelly levels come
from web-text frequency, so everyday words like "mjölk" sit at B2 there; they are not flagged.)
Words found in the word bank are linked to it, so "Add to my words" uses the bank card.
Reading time uses a pace that fits each level.
Usage: python tools/build_pages.py            (all levels)
       python tools/build_pages.py A1         (one level)
"""
import glob
import json
import os
import re
import sys

LEVELS = ["A1", "A2", "B1", "B2", "C1"]
# words a minute for a reader at this level, and the usual length of a story
WPM = {"A1": 55, "A2": 65, "B1": 80, "B2": 100, "C1": 115}
LENGTH = {"A1": (130, 320), "A2": (220, 420), "B1": (320, 560), "B2": (450, 850), "C1": (550, 950)}
BOLD = re.compile(r"\*\*(.+?)\*\*")


def parse(path):
    text = open(path, encoding="utf-8").read()
    for block in re.split(r"^# (?=\d+\s*$)", text, flags=re.M)[1:]:
        head, body, gloss = (re.split(r"^---\s*$", block, flags=re.M) + ["", ""])[:3]
        lines = head.strip().splitlines()
        story = {"n": int(lines[0].strip())}
        for line in lines[1:]:
            k, _, v = line.partition(":")
            story[k.strip()] = v.strip()
        story["paras"] = [re.sub(r"\s+", " ", p).strip() for p in re.split(r"\n\s*\n", body.strip()) if p.strip()]
        story["gloss_lines"] = [g.strip() for g in gloss.strip().splitlines() if g.strip()]
        yield story


def load_bank():
    """lemma -> every word with that lemma: the word list first, then data/dict_extra.json"""
    bank = {}
    words = []
    for f in ("data/kelly.json", "data/words.json", "data/everyday.json", "data/phrasal.json", "data/slang.json"):
        words += json.load(open(f, encoding="utf-8"))
    try:
        words += json.load(open("data/dict_extra.json", encoding="utf-8"))["words"]
    except FileNotFoundError:
        pass
    for w in words:
        for k in {w["sv"].lower(), re.sub(r"^(en|ett|att) ", "", w["sv"].lower())}:
            bank.setdefault(k, []).append(w)
    return bank

ORDER = ["A1", "A2", "B1", "B2", "C1"]

def best(hits, level):
    """of several words with the same lemma, the word list's first, and the one nearest the shelf's level"""
    def score(w):
        lv = w.get("level") or "C1"
        d = abs(ORDER.index(lv if lv in ORDER else "C1") - ORDER.index(level))
        return (str(w["id"]).startswith("x-"), d)
    return sorted(hits, key=score)[0]


def build(level, bank):
    stories, problems, notes = [], [], []
    for path in sorted(glob.glob(f"tools/pages/{level}/pages_*.txt")):
        for s in parse(path):
            tag = f"{level} #{s['n']} {s.get('title', '')}"
            gloss = {}
            for g in s.pop("gloss_lines"):
                m = re.match(r"^(.+?)(?:\s*>\s*(.+?))?\s*=\s*(.+)$", g)
                if not m:
                    problems.append(f"{tag}: bad glossary line: {g}")
                    continue
                form, lemma, en = m.group(1).strip(), (m.group(2) or m.group(1)).strip(), m.group(3).strip()
                entry = {"f": form, "l": lemma, "en": en}
                hits = bank.get(lemma.lower())
                hit = best(hits, level) if hits else None
                if hit:
                    entry["id"] = hit["id"]
                    if hit.get("level"):
                        entry["lv"] = hit["level"]
                gloss[form.lower()] = entry
            bolds = [b.lower() for p in s["paras"] for b in BOLD.findall(p)]
            for b in bolds:
                if b not in gloss:
                    problems.append(f"{tag}: **{b}** has no glossary line")
            for k in gloss:
                if k not in bolds:
                    problems.append(f"{tag}: glossary '{k}' is never bolded")
            for k in ("title", "topic", "context"):
                if not s.get(k):
                    problems.append(f"{tag}: missing {k}")
            words = sum(len(re.findall(r"\w+", BOLD.sub(r"\1", p))) for p in s["paras"])
            lo, hi = LENGTH[level]
            if not lo <= words <= hi:
                notes.append(f"{tag}: {words} words (usual {lo}–{hi})")
            s.update(level=level, words=words, minutes=max(1, round(words / WPM[level])), gloss=gloss)
            stories.append(s)

    titles = [s.get("title", "").lower() for s in stories]
    for t in sorted({t for t in titles if titles.count(t) > 1}):
        notes.append(f"{level}: title used twice: {t}")
    stories.sort(key=lambda s: s["n"])
    ns = [s["n"] for s in stories]
    if len(set(ns)) != len(ns):
        problems.append(f"{level}: duplicate story numbers")
    if not stories:
        return problems, notes, None
    os.makedirs("data/pages", exist_ok=True)
    with open(f"data/pages/{level}.json", "w", encoding="utf-8") as f:
        json.dump(stories, f, ensure_ascii=False, separators=(",", ":"))
    lens = [s["words"] for s in stories]
    lv = {}
    for s in stories:
        for g in s["gloss"].values():
            k = g.get("lv", "–")
            lv[k] = lv.get(k, 0) + 1
    mix = ", ".join(f"{k} {lv[k]}" for k in LEVELS + ["–"] if k in lv)
    summary = (f"{level}: {len(stories)} stories, {min(lens)}–{max(lens)} words (avg {sum(lens) // len(lens)}), "
               f"{sum(lv.values())} bold words ({mix})")
    return problems, notes, summary


def main():
    bank = load_bank()
    levels = [a.upper() for a in sys.argv[1:]] or LEVELS
    problems_all = []
    for level in levels:
        problems, notes, summary = build(level, bank)
        if summary:
            print(summary)
        for n in notes:
            print("  note:", n)
        for p in problems:
            print("  PROBLEM:", p)
        problems_all += problems
    # the library's index: how many stories each shelf has
    counts = {}
    for level in LEVELS:
        path = f"data/pages/{level}.json"
        if os.path.exists(path):
            counts[level] = len(json.load(open(path, encoding="utf-8")))
    with open("data/pages/index.json", "w", encoding="utf-8") as f:
        json.dump(counts, f)
    if problems_all:
        sys.exit(1)


if __name__ == "__main__":
    main()
