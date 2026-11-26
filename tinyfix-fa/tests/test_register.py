import numpy as np

from tinyfix_fa.model import LEFT_WINDOW, RIGHT_WINDOW
from tinyfix_fa.register import is_casual, is_explicit
from tinyfix_fa.sampler import span_positions
from tinyfix_fa.text import tokenize


def test_casual_needs_several_spoken_forms():
    assert is_casual(tokenize("من میخوام برم خونه ولی نمیدونم اون کجاست، یه کم دیگه صبر کن"))
    assert not is_casual(tokenize("دولت امروز اعلام کرد که بودجه سال آینده افزایش می‌یابد و اون هم مهم است"))


def test_formal_text_with_one_spoken_form_is_not_casual():
    text = " ".join(["این گزارش درباره اقتصاد کشور است و نتایج آن منتشر شد"] * 20) + " یه"
    assert not is_casual(tokenize(text))


def test_explicit_by_host_or_density():
    assert is_explicit(tokenize("متن عادی"), "http://www.shahvani.com/x")
    assert not is_explicit(tokenize("هیچ کس نیامد و کسی چیزی نگفت"), "http://example.ir/")


def test_span_positions_cover_spans_and_respect_window():
    w = LEFT_WINDOW
    length = 4 * w + 40
    spans = np.array([[0, w + 10], [w + 30, w + 40], [w + 35, w + 50], [length - 5, length]])
    positions = set(span_positions(spans, length).tolist())
    assert w + 5 in positions and w + 45 in positions
    assert w + 20 not in positions and w + 50 not in positions
    assert all(LEFT_WINDOW < p < length - RIGHT_WINDOW - 1 for p in positions)


def test_formal_first_person_is_not_casual():
    text = "فکر می‌کنم این کار درست است. احساس می‌کنم باید بروم. کار می‌کنم و زندگی می‌کنم. سعی می‌کنم. چه می‌کنی؟ کجاست؟ در بهت فرو رفت."
    assert not is_casual(tokenize(text))


def test_ordinary_words_do_not_mark_a_document_explicit():
    assert not is_explicit(tokenize("او هیچ کسو ندید. کسو نداشت. کسو صدا زد."))
    assert not is_explicit(tokenize("قیمت مرغ تخمی بالا رفت. مرغداران تخمی و گله‌های تخمی زیان دیدند."))
    assert not is_explicit(tokenize("امیال شهوانی و قوای شهوانی در اخلاق ناصری؛ نفس شهوانی."))


def test_host_labels_not_substrings():
    for url in ("https://kiraye.ir/x", "https://www.sussex.ac.uk/", "https://bakiran.com/"):
        assert not is_explicit([], url)
    assert is_explicit([], "https://sex.example.com/")


def test_never_suggest_is_normalized():
    from tinyfix_fa.register import NEVER_SUGGEST
    from tinyfix_fa.text import normalize

    assert all(normalize(word) == word for word in NEVER_SUGGEST)
    assert "تخمی" in NEVER_SUGGEST and "کسو" not in NEVER_SUGGEST
