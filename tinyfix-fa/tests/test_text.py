from tinyfix_fa.text import FOREIGN, NUMBER, SPECIAL_TOKENS, ZWNJ, is_persian_word, normalize, tokenize


def test_keeps_zwnj_inside_words():
    assert tokenize(f"آن{ZWNJ}ها می{ZWNJ}خواهند") == [f"آن{ZWNJ}ها", f"می{ZWNJ}خواهند"]


def test_maps_arabic_keyboard_letters():
    assert normalize("كتاب علي") == "کتاب علی"


def test_numbers_latin_and_punctuation():
    assert tokenize("سال ۱۴۰۳ با GPT، خوب.") == ["سال", SPECIAL_TOKENS[NUMBER], "با", SPECIAL_TOKENS[FOREIGN], "،", "خوب", "."]


def test_persian_letters():
    assert is_persian_word("پژوهشگاه") and is_persian_word(f"می{ZWNJ}روم") and not is_persian_word(f"{ZWNJ}رو")
