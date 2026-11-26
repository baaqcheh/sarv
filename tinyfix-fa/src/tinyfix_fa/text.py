"""Persian normalization and word tokenization.

Normalization removes only what never changes which word was typed: diacritics, tatweel,
presentation forms, and Arabic-keyboard letters (ي ك ى) mapped to their Persian forms.
The zero-width non-joiner stays inside words (می‌خواهم, آن‌ها), because it is part of the
word as written. Hamza forms are kept as typed.
"""

import re
import unicodedata

PAD, UNK, NUMBER, START, FOREIGN = 0, 1, 2, 3, 4
SPECIAL_TOKENS = ["<pad>", "<unk>", "<num>", "<s>", "<lat>"]

ZWNJ = "‌"
PERSIAN_LETTERS = "ءآأؤإئابپتثجچحخدذرزژسشصضطظعغفقکگلمنوهیة"

_DIACRITICS = re.compile("[ؐ-ًؚ-ٰٟۖ-ۭ]")
_TATWEEL = "ـ"
_LOOKALIKES = str.maketrans({"ي": "ی", "ى": "ی", "ې": "ی", "ك": "ک", "ە": "ه", "ۀ": "ه", "ٱ": "ا", "‍": None, "­": None})
_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")

_WORD = rf"[{PERSIAN_LETTERS}]+(?:{ZWNJ}[{PERSIAN_LETTERS}]+)*"
_TOKEN = re.compile(rf"{_WORD}|[A-Za-z]+|\d+(?:[.,٫٬/]\d+)*|[^\s\w{ZWNJ}]")
PERSIAN_WORD = re.compile(rf"^{_WORD}$")
LATIN_WORD = re.compile(r"^[a-z]+$")
# Marks that end a sentence: the model's context stops at them (see sentence_window).
SENTENCE_ENDS = (".", "!", "?", "؟")


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFKC", text)
    text = _DIACRITICS.sub("", text).replace(_TATWEEL, "")
    return text.translate(_LOOKALIKES).translate(_DIGITS)


def tokenize(text: str) -> list[str]:
    """Persian words (with any ZWNJ inside them), numbers, Latin words (lowercased) and single punctuation marks.

    A Latin word is kept as written so common English words can have their own vocabulary rows;
    the lexicon reads any other Latin word as <lat>."""
    tokens = []
    for raw in _TOKEN.findall(normalize(text)):
        if raw[0].isdigit():
            tokens.append(SPECIAL_TOKENS[NUMBER])
        elif raw[0].isascii() and raw[0].isalpha():
            tokens.append(raw.lower())
        else:
            tokens.append(raw)
    return tokens


def is_latin_word(token: str) -> bool:
    return LATIN_WORD.match(token) is not None


def sentence_window(
    ids: list[int], position: int, left: int, right: int, ends: set[int], start: int, pad: int, visible: int | None = None
) -> tuple[list[int], list[int]]:
    """The words around `position` within its sentence: up to `left` before (a sentence start reads
    as <s>) and up to `right` after, through the mark that ends the sentence. Both are left-padded,
    and the right side is reversed so the nearest word comes last, as the model reads it. `visible`
    limits how many words after it can be seen (a writer still typing has none)."""
    before = [start, *ids][max(0, position + 1 - left) : position + 1]
    before = [start if token in ends else token for token in before]
    cut = max(index for index, token in enumerate(before) if token == start) if start in before else 0
    before = before[cut:]
    after = ids[position + 1 : position + 1 + min(right, right if visible is None else visible)]
    for index, token in enumerate(after):
        if token in ends:
            after = after[: index + 1]
            break
    return [pad] * (left - len(before)) + before, [pad] * (right - len(after)) + after[::-1]


def is_persian_word(token: str) -> bool:
    return PERSIAN_WORD.match(token) is not None
