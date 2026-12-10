"""Train a small logistic model: does this word ending in silent ه take a
written ezafe before the next word?  Exports the weights Barg needs as JSON.

Usage: python -I ezafe_train.py examples.tsv out.json [min_weight]

Barg ships the output as src/data/ezafe-model.json (min_weight 0.25).
"""
import collections, json, math, random, sys

import numpy as np
from sklearn.linear_model import LogisticRegression
from scipy.sparse import csr_matrix

random.seed(7)
rows = [l.rstrip("\n").split("\t") for l in open(sys.argv[1], encoding="utf-8")]
rows = [r for r in rows if len(r) == 4]
print("examples", len(rows), "positive", sum(r[0] == "1" for r in rows), file=sys.stderr)

VERBISH = {"است", "بود", "شد", "شده", "کرد", "کند", "کرده", "باشد", "نیست", "هست", "شود", "دارد",
           "داشت", "گرفت", "رفت", "آمد", "گفت", "دهد", "داد", "کنند", "کردند", "شدند", "بودند", "هستند",
           "نمود", "گردید", "میشود", "میکند", "میباشد", "خواهد", "بوده", "دارند", "داده", "گرفته"}
FUNCTION = {"و", "در", "به", "از", "که", "را", "با", "تا", "برای", "یا", "این", "آن", "هم", "نیز",
            "اما", "ولی", "چون", "اگر", "بر", "بی", "پس", "همه", "هر", "چه", "یک"}


def features(prev, base, nxt):
    f = [f"w={base}", f"n={nxt}", f"p={prev}", f"wn={base}|{nxt}", f"pw={prev}|{base}"]
    if nxt in VERBISH or nxt.startswith("می") or nxt.startswith("نمی"):
        f.append("n:verb")
    if nxt in FUNCTION:
        f.append("n:function")
    if prev in FUNCTION:
        f.append(f"p:function")
    f.append("bias")
    return f


# Keep features seen at least 3 times.
counts = collections.Counter(x for r in rows for x in features(r[1], r[2], r[3]))
vocab = {x: i for i, x in enumerate(x for x, c in counts.items() if c >= 3)}
print("features", len(vocab), file=sys.stderr)


def matrix(rs):
    data, ind, ptr = [], [], [0]
    for r in rs:
        idx = sorted({vocab[x] for x in features(r[1], r[2], r[3]) if x in vocab})
        ind += idx
        data += [1.0] * len(idx)
        ptr.append(len(ind))
    return csr_matrix((data, ind, ptr), shape=(len(rs), len(vocab)))


random.shuffle(rows)
cut = int(len(rows) * 0.9)
train, test = rows[:cut], rows[cut:]
model = LogisticRegression(C=1.0, max_iter=2000, fit_intercept=False)
model.fit(matrix(train), np.array([int(r[0]) for r in train]))
p = model.predict_proba(matrix(test))[:, 1]
y = np.array([int(r[0]) for r in test])
for t in (0.5, 0.6, 0.7, 0.8, 0.85, 0.9, 0.95):
    sel = p >= t
    prec = (y[sel] == 1).mean() if sel.any() else float("nan")
    rec = (sel & (y == 1)).sum() / max(1, (y == 1).sum())
    print(f"threshold {t}: precision {prec:.3f} recall {rec:.3f} flagged {sel.sum()}", file=sys.stderr)

# Export weights that matter.
coef = model.coef_[0]
MIN = float(sys.argv[3]) if len(sys.argv) > 3 else 0.05
# Every word feature is kept: Barg only judges the words listed here.
weights = {x: round(float(coef[i]), 2) for x, i in vocab.items()
           if x.startswith("w=") or (abs(coef[i]) >= MIN and (counts[x] >= 5 or x.startswith(("n:", "p:", "bias"))))}
# Score the held-out examples with the exported weights alone.
def prob(r):
    z = sum(weights.get(x, 0.0) for x in features(r[1], r[2], r[3]))
    return 1 / (1 + math.exp(-z))
q = np.array([prob(r) for r in test])
for t in (0.8, 0.85, 0.9):
    sel = q >= t
    print(f"pruned {t}: precision {(y[sel] == 1).mean():.3f} recall {(sel & (y == 1)).sum() / (y == 1).sum():.3f}", file=sys.stderr)
for prev, base, nxt in [("<s>", "خانه", "ما"), ("<s>", "درباره", "این"), ("به", "مدرسه", "رفتم"),
                        ("به", "وسیله", "پلیس"), ("در", "نتیجه", "این"), ("این", "مقاله", "را"),
                        ("<s>", "نامه", "شما"), ("در", "زمینه", "اقتصاد"), ("یک", "خانه", "بزرگ"),
                        ("<s>", "مدرسه", "ما"), ("<s>", "دانشکده", "فنی"), ("در", "نتیجه", "تصمیم")]:
    print(prev, base, nxt, round(prob(["", prev, base, nxt]), 2), file=sys.stderr)
json.dump({"weights": weights,
           "verbish": sorted(VERBISH), "function": sorted(FUNCTION)},
          open(sys.argv[2], "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print("exported", len(weights), "weights", file=sys.stderr)
