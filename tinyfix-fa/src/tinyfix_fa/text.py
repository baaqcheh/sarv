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


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFKC", text)
    text = _DIACRITICS.sub("", text).replace(_TATWEEL, "")
    return text.translate(_LOOKALIKES).translate(_DIGITS)


def tokenize(text: str) -> list[str]:
    """Persian words (with any ZWNJ inside them), numbers, Latin words and single punctuation marks."""
    tokens = []
    for raw in _TOKEN.findall(normalize(text)):
        if raw[0].isdigit():
            tokens.append(SPECIAL_TOKENS[NUMBER])
        elif raw[0].isascii() and raw[0].isalpha():
            tokens.append(SPECIAL_TOKENS[FOREIGN])
        else:
            tokens.append(raw)
    return tokens


def is_persian_word(token: str) -> bool:
    return PERSIAN_WORD.match(token) is not None
