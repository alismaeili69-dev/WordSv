"""Bold glossary words that a story forgot to bold (first match in the text, whole word, any case).

Usage: python tools/pages_autobold.py B1        (all files of a level)
Prints what it changed, and any glossary word it could not find in the text.
"""
import glob
import re
import sys


def fix_block(block):
    parts = re.split(r"^---\s*$", block, flags=re.M)
    if len(parts) < 3:
        return block, [], []
    head, body, gloss = parts[0], parts[1], "---".join(parts[2:])
    done, missing = [], []
    for line in gloss.strip().splitlines():
        m = re.match(r"^(.+?)(?:\s*>\s*(.+?))?\s*=\s*(.+)$", line.strip())
        if not m:
            continue
        form = m.group(1).strip()
        if f"**{form.lower()}**" in body.lower():
            continue
        pat = re.compile(r"(?<![\w*])(" + re.escape(form) + r")(?![\w*])", re.I)
        hit = pat.search(body)
        if hit:
            body = body[:hit.start()] + f"**{hit.group(1)}**" + body[hit.end():]
            done.append(form)
        else:
            missing.append(form)
    return head + "---" + body + "---" + gloss, done, missing


def main():
    level = sys.argv[1].upper()
    for path in sorted(glob.glob(f"tools/pages/{level}/pages_*.txt")):
        text = open(path, encoding="utf-8").read()
        chunks = re.split(r"(?=^# \d+\s*$)", text, flags=re.M)
        out = []
        for c in chunks:
            if not c.startswith("# "):
                out.append(c)
                continue
            n = c.split("\n", 1)[0][2:].strip()
            fixed, done, missing = fix_block(c)
            out.append(fixed)
            if done:
                print(f"{level} #{n}: bolded {', '.join(done)}")
            if missing:
                print(f"{level} #{n}: NOT IN TEXT {', '.join(missing)}")
        new = "".join(out)
        if new != text:
            open(path, "w", encoding="utf-8").write(new)


if __name__ == "__main__":
    main()
