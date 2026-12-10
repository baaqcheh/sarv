"""Mine ezafe examples from HPLT documents that write the ezafe after silent ه.

Pass 1 counts, for each word ending in silent ه, how often it is written with
ۀ / هٔ anywhere (the words that can take a written ezafe at all).
Pass 2 keeps documents that mark the ezafe consistently, and writes one example
per occurrence of such a word followed by a Persian word:
  label (1 = ezafe written, 0 = not), prev word, word, next word.

Usage: python -I ezafe_mine.py out_dir shard.parquet...
"""
import collections, json, os, re, sys
import pyarrow.parquet as pq

out_dir, shards = sys.argv[1], sys.argv[2:]
TOKEN = re.compile(r"\S+")
WORD = re.compile(r"^[ء-غف-يپچژکگیٔۀ]+$")
FUNCTION = {"که", "چه", "نه", "به", "ه", "اه", "آه", "وه", "بله", "همه", "هیچکه"}


def norm(w: str) -> str:
    return w.replace("ي", "ی").replace("ك", "ک").replace("ى", "ی")


def split_marked(w: str):
    """(base, marked) for a word ending in silent ه, or None."""
    if w.endswith("ۀ"):
        return w[:-1] + "ه", True
    if w.endswith("هٔ"):
        return w[:-1], True
    if w.endswith("ه"):
        return w, False
    return None


def texts():
    for f in shards:
        for t in pq.read_table(f, columns=["text"]).column("text").to_pylist():
            yield norm(t)


marked = collections.Counter()
for t in texts():
    for w in TOKEN.findall(t):
        if WORD.match(w):
            s = split_marked(w)
            if s and s[1]:
                marked[s[0]] += 1
capable = {w for w, c in marked.items() if c >= 3 and w not in FUNCTION and len(w) >= 3}
print("words seen with a written ezafe:", len(capable), file=sys.stderr)

ex = open(os.path.join(out_dir, "ezafe-examples.tsv"), "w", encoding="utf-8")
docs = kept = pos = neg = 0
for t in texts():
    docs += 1
    toks = TOKEN.findall(t)
    cands = []
    m = u = 0
    for i, w in enumerate(toks[:-1]):
        if not WORD.match(w) or not WORD.match(toks[i + 1]):
            continue
        s = split_marked(w)
        if not s or s[0] not in capable:
            continue
        cands.append((i, s))
        if s[1]:
            m += 1
        else:
            u += 1
    # A writer who marks the ezafe: at least 5 marks, and the marked share
    # of candidates is at least a fifth (candidates include non-ezafe uses).
    if m < 5 or m < 0.2 * (m + u):
        continue
    kept += 1
    for i, (base, is_marked) in cands:
        prev = toks[i - 1] if i > 0 and WORD.match(toks[i - 1]) else "<s>"
        nxt = toks[i + 1]
        nb = split_marked(nxt)
        if nb and nb[1]:
            nxt = nb[0]
        ex.write(f"{int(is_marked)}\t{prev}\t{base}\t{nxt}\n")
        pos += is_marked
        neg += not is_marked
print(json.dumps({"docs": docs, "marking_docs": kept, "positive": pos, "negative": neg}), file=sys.stderr)
