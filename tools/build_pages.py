"""Build data/pages.json from the stories in tools/pages/pages_*.txt.

Story format:
    # 12
    title: …
    topic: …
    context: one or two sentences in English that set the scene
    ---
    Story text. Paragraphs are separated by a blank line. **Bold** marks the important words.
    ---
    form = english                (the bolded form is the dictionary form)
    form > lemma = english        (the bolded form is inflected)

Checks: every bolded word has a glossary line and every glossary line is used. Words found in the
Kelly bank are linked to it (so "Add to my words" uses the bank card with its examples and context).
Reading time assumes about 100 words a minute, a comfortable pace for a B2 reader.
Usage: python tools/build_pages.py
"""
import glob
import json
import re
import sys

WPM = 100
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
        story["file"] = path
        yield story


def main():
    bank = {}
    for f in ("data/kelly.json", "data/words.json", "data/phrasal.json", "data/slang.json"):
        for w in json.load(open(f, encoding="utf-8")):
            bank.setdefault(w["sv"].lower(), w)
            bank.setdefault(re.sub(r"^(en|ett|att) ", "", w["sv"].lower()), w)

    stories, problems = [], []
    for path in sorted(glob.glob("tools/pages/pages_*.txt")):
        for s in parse(path):
            gloss = {}
            for g in s.pop("gloss_lines"):
                m = re.match(r"^(.+?)(?:\s*>\s*(.+?))?\s*=\s*(.+)$", g)
                if not m:
                    problems.append(f"#{s['n']}: bad glossary line: {g}")
                    continue
                form, lemma, en = m.group(1).strip(), (m.group(2) or m.group(1)).strip(), m.group(3).strip()
                entry = {"f": form, "l": lemma, "en": en}
                hit = bank.get(lemma.lower())
                if hit:
                    entry["id"] = hit["id"]
                    if hit.get("level"):
                        entry["lv"] = hit["level"]
                gloss[form.lower()] = entry
            bolds = [b.lower() for p in s["paras"] for b in BOLD.findall(p)]
            for b in bolds:
                if b not in gloss:
                    problems.append(f"#{s['n']} {s.get('title')}: **{b}** has no glossary line")
            for k in gloss:
                if k not in bolds:
                    problems.append(f"#{s['n']} {s.get('title')}: glossary '{k}' is never bolded")
            for k in ("title", "topic", "context"):
                if not s.get(k):
                    problems.append(f"#{s['n']}: missing {k}")
            words = sum(len(re.findall(r"\w+", BOLD.sub(r"\1", p))) for p in s["paras"])
            s.update(words=words, minutes=max(1, round(words / WPM)), gloss=gloss)
            s.pop("file")
            stories.append(s)

    stories.sort(key=lambda s: s["n"])
    ns = [s["n"] for s in stories]
    if len(set(ns)) != len(ns):
        problems.append("duplicate story numbers")
    with open("data/pages.json", "w", encoding="utf-8") as f:
        json.dump(stories, f, ensure_ascii=False, separators=(",", ":"))
    lens = [s["words"] for s in stories]
    linked = sum(1 for s in stories for g in s["gloss"].values() if "id" in g)
    total = sum(len(s["gloss"]) for s in stories)
    print(f"{len(stories)} stories, {min(lens)}–{max(lens)} words (avg {sum(lens) // len(lens)}), "
          f"{total} glossary words ({linked} linked to the word bank)")
    for p in problems:
        print("  PROBLEM:", p)
    if problems:
        sys.exit(1)


if __name__ == "__main__":
    main()
