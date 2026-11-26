from tinyfix_fa.text import NUMBER, SPECIAL_TOKENS, ZWNJ, is_persian_word, normalize, sentence_window, tokenize


def test_keeps_zwnj_inside_words():
    assert tokenize(f"آن{ZWNJ}ها می{ZWNJ}خواهند") == [f"آن{ZWNJ}ها", f"می{ZWNJ}خواهند"]


def test_maps_arabic_keyboard_letters():
    assert normalize("كتاب علي") == "کتاب علی"


def test_numbers_latin_and_punctuation():
    assert tokenize("سال ۱۴۰۳ با GPT، خوب.") == ["سال", SPECIAL_TOKENS[NUMBER], "با", "gpt", "،", "خوب", "."]


def test_sentence_window_stops_at_sentence_marks():
    # ids: 10 11 . 12 13 [14] 15 . 16 ; "." is 9, <s> is 3, pad 0
    ids = [10, 11, 9, 12, 13, 14, 15, 9, 16]
    left, right = sentence_window(ids, 5, left=6, right=4, ends={9}, start=3, pad=0)
    assert left == [0, 0, 0, 3, 12, 13]
    assert right == [0, 0, 9, 15]
    left, _ = sentence_window(ids, 1, left=6, right=4, ends={9}, start=3, pad=0)
    assert left == [0, 0, 0, 0, 3, 10]


def test_persian_letters():
    assert is_persian_word("پژوهشگاه") and is_persian_word(f"می{ZWNJ}روم") and not is_persian_word(f"{ZWNJ}رو")
