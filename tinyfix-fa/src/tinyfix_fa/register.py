"""Which documents are casual Persian, and which are explicit and stay out of training.

Casual (محاوره‌ای) text is found by its spoken forms: میخوام, میدونم, اینجوری, یه, دیگه.
A document is casual when at least CASUAL_MIN_HITS of its words are such forms and they make
up at least CASUAL_MIN_SHARE of it. One or two in formal prose (a quoted line) are not enough.

Explicit documents are dropped from the corpus, and explicit words are never suggested: a
writer who mistyped a word must not be offered a vulgar one in its place. Words marked
"suggest-only" in the list are never suggested but do not mark a document as explicit, because
they also appear in ordinary formal prose (امیال شهوانی, مرغ تخمی).
"""

import re
from pathlib import Path
from urllib.parse import urlparse

from tinyfix_fa.text import ZWNJ, is_persian_word, normalize

_CASUAL = """
میخوام میخوای میخواد میخوایم میخواین نمیخوام نمیخوای نمیخواد میدونم نمیدونم میدونی نمیدونی میدونه
میتونم نمیتونم میتونی میتونه نمیتونه میشه نمیشه میشن میکنه میکنن میگه میگن میگم میگی
میرم میره میرن بریم بگم بگی بگه کنین باشین اینجوری اونجوری همچین اون اونا اونجا اونم اینا اینو اونو
یه یکی‌شون دیگه آره نه‌خیر چیه کیه بهش ازش باهاش ازت باهات ازم هستش نیستش خونه
بیخیال حالا‌حالاها خیلیا همشون همش واسه واسم واست
"""
CASUAL_MARKERS = frozenset(
    {word for word in _CASUAL.split()} | {word.replace("می", "می" + ZWNJ, 1) for word in _CASUAL.split() if word.startswith(("می", "نمی"))}
)
CASUAL_MIN_HITS = 5
CASUAL_MIN_SHARE = 0.01

DATA = Path(__file__).parents[2] / "data"
NEVER_SUGGEST_FILE = DATA / "never-suggest.txt"
EXPLICIT_MIN_HITS = 3
EXPLICIT_MIN_SHARE = 0.003
# Matched anywhere in the host: long enough not to occur inside ordinary words.
_EXPLICIT_HOST_PARTS = ("shahvani", "porn", "jende")
# Matched only as a whole host label (sex.example.com, not sussex.ac.uk).
_EXPLICIT_HOST_LABELS = frozenset({"sex", "sexy", "xxx", "kir"})


def read_list(path: Path) -> tuple[frozenset[str], frozenset[str]]:
    """(all words, words that count toward explicit density). Entries are normalized like typed text."""
    words, explicit = set(), set()
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            entry, _, comment = line.partition("#")
            entry = normalize(entry.strip())
            if not entry:
                continue
            words.add(entry)
            if "suggest-only" not in comment:
                explicit.add(entry)
    return frozenset(words), frozenset(explicit)


NEVER_SUGGEST, EXPLICIT_WORDS = read_list(NEVER_SUGGEST_FILE)


def _hits(tokens: list[str], markers: frozenset[str]) -> tuple[int, int]:
    words = [token for token in tokens if is_persian_word(token)]
    return sum(word in markers for word in words), len(words)


def is_casual(tokens: list[str]) -> bool:
    hits, words = _hits(tokens, CASUAL_MARKERS)
    return hits >= CASUAL_MIN_HITS and hits >= CASUAL_MIN_SHARE * words


def is_explicit(tokens: list[str], url: str | None = None) -> bool:
    if url:
        host = urlparse(url).hostname or ""
        if any(part in host for part in _EXPLICIT_HOST_PARTS) or _EXPLICIT_HOST_LABELS & set(re.split(r"[.\-]", host)):
            return True
    hits, words = _hits(tokens, EXPLICIT_WORDS)
    return hits >= EXPLICIT_MIN_HITS and hits >= EXPLICIT_MIN_SHARE * words
