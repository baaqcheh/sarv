"""Exports a run for the browser: python -m tinyfix_fa.export --run runs/v1 --output bundle

Adapted from tinyfix-ar's export.py (MIT, see LICENSE-tinyfix-ar). The bundle holds the
quantized ONNX model and the lexicon as flat little-endian arrays. Candidates for a typed word
outside the vocabulary are found at run time from the suggestable words, as in Lexicon.candidates.
"""

import argparse
import json
from pathlib import Path

import numpy as np
import torch
from onnxruntime.quantization import QuantType, quantize_dynamic

from tinyfix_fa.benchmark import held_out_documents
from tinyfix_fa.corpus import Corpus
from tinyfix_fa.engine import INPUTS, Fixer, load_model, onnx_scorer
from tinyfix_fa.lexicon import _INFLECTION_SUFFIXES, _VOWEL_ENDINGS, GUARDED_MIN_ROW, MIN_INFLECTED_STEM, STEM_MAX_ROW, Lexicon
from tinyfix_fa.model import LEFT_WINDOW, RIGHT_WINDOW
from tinyfix_fa.text import PAD


def parity_inputs(fixer: Fixer, corpus: Corpus, documents: int = 200) -> dict[str, np.ndarray]:
    """Real model inputs from held-out documents, built exactly as the engine builds them."""
    batches = [inputs for *_, inputs in (fixer.inputs(tokens) for tokens in held_out_documents(corpus)[:documents]) if inputs]
    return {name: np.concatenate([batch[name] for batch in batches]) for name in INPUTS}


def margins(scores: np.ndarray, candidates: np.ndarray) -> np.ndarray:
    scores = np.where(candidates != PAD, scores, -1e4)
    return scores[:, 1:].max(1) - scores[:, 0]


def export_model(model: torch.nn.Module, fixer: Fixer, corpus: Corpus, output: Path) -> dict:
    float_path, quantized_path = output / "model-fp32.onnx", output / "model.onnx"
    width = fixer.lexicon.neighbors.shape[1] + 1
    example = tuple(torch.ones(2, size, dtype=torch.long) for size in (LEFT_WINDOW, RIGHT_WINDOW, width, width))
    torch.onnx.export(
        model.eval(),
        example,
        float_path,
        input_names=list(INPUTS),
        output_names=["scores"],
        dynamic_axes={name: {0: "batch"} for name in (*INPUTS, "scores")},
        opset_version=17,
        dynamo=False,
    )
    # Only weights are quantized: attention multiplies two activations, which stay float.
    quantize_dynamic(
        float_path, quantized_path, weight_type=QuantType.QUInt8, op_types_to_quantize=["MatMul", "Gather"], extra_options={"MatMulConstBOnly": True}
    )

    inputs = parity_inputs(fixer, corpus)
    reference = fixer.score(inputs)
    report = {"parity_cases": len(reference)}
    for path in (float_path, quantized_path):
        scores = onnx_scorer(path)(inputs)
        report[path.name] = {
            "mb": round(path.stat().st_size / 1e6, 2),
            "max_score_difference": round(float(np.abs(scores - reference).max()), 4),
            "pick_agreement": round(float((scores.argmax(1) == reference.argmax(1)).mean()), 4),
            "mean_margin_difference": round(float(np.abs(margins(scores, inputs["candidates"]) - margins(reference, inputs["candidates"])).mean()), 4),
        }
    float_path.unlink()
    return report


def export_lexicon(lexicon: Lexicon, output: Path) -> None:
    """Only the vocabulary rows ship: other typed words get their candidates at run time."""
    size = len(lexicon.words)
    (output / "vocab.txt").write_text("\n".join(lexicon.words) + "\n", encoding="utf-8")
    (output / "protected.txt").write_text("\n".join(lexicon.protected) + "\n", encoding="utf-8")
    lexicon.neighbors[:size].astype("<u4").tofile(output / "neighbors.u32")
    lexicon.neighbor_kinds[:size].astype("u1").tofile(output / "neighbor_kinds.u8")
    lexicon.suggestable.astype("u1").tofile(output / "suggestable.u8")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", type=Path, required=True)
    parser.add_argument("--corpus", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()

    model = load_model(args.run)
    fixer = Fixer.load(args.run)
    args.output.mkdir(parents=True, exist_ok=True)
    report = export_model(model, fixer, Corpus.load(args.corpus), args.output)
    export_lexicon(fixer.lexicon, args.output)
    lexicon_folder = Path(json.loads((args.run / "config.json").read_text())["lexicon"])
    thresholds = args.run / "thresholds.json"
    manifest = {
        "left_window": LEFT_WINDOW,
        "right_window": RIGHT_WINDOW,
        "candidates": fixer.lexicon.neighbors.shape[1] + 1,
        "vocabulary": len(fixer.lexicon.words),
        "kinds": json.loads((lexicon_folder / "kinds.json").read_text()),
        # The context is the sentence (text.sentence_window): these ids end one.
        "sentence_ends": sorted(fixer.lexicon.sentence_end_ids),
        "thresholds": json.loads(thresholds.read_text()) if thresholds.exists() else None,
        # For Lexicon.is_inflected, whose words use thresholds["inflected"]: the run-time port mirrors it.
        "inflections": {
            "suffixes": list(_INFLECTION_SUFFIXES),
            "vowel_endings": list(_VOWEL_ENDINGS),
            "min_stem_letters": MIN_INFLECTED_STEM,
            "stem_max_row": STEM_MAX_ROW,
            "guarded_min_row": GUARDED_MIN_ROW,
        },
        "export": report,
    }
    (args.output / "manifest.json").write_text(json.dumps(manifest, indent=2, allow_nan=False))
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
