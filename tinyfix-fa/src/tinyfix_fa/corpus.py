"""Clean Persian training text, tokenized once and cached as flat integer arrays.

python -m tinyfix_fa.corpus --output artifacts/corpus SOURCE.parquet SOURCE.txt ...

Parquet files are read from their "text" column; text files hold one document per blank-line
separated block. Every document becomes <s> followed by its tokens. Documents are split
between training and held-out sets by a hash of their text, so a rebuild keeps the split.

Explicit documents are dropped (see register.py). Casual documents are held out at a larger
share, into their own test set, so false alarms on casual writing can be measured; the casual
documents kept for training are listed as spans, so the sampler can draw from them more often.
"""

import argparse
import hashlib
import json
from collections import Counter
from collections.abc import Iterator
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from tinyfix_fa.register import is_casual, is_explicit
from tinyfix_fa.text import SPECIAL_TOKENS, START, is_persian_word, tokenize

MIN_DOCUMENT_TOKENS = 8
# Text in Arabic rather than Persian: words Persian does not use.
_ARABIC_ONLY = frozenset(["الذی", "التی", "هذا", "هذه", "ذلک", "إلی", "علی", "کان", "قال", "لم", "لا"])
MAX_ARABIC_SHARE = 0.02
CASUAL_HELD_OUT = 0.05


def documents(path: Path) -> Iterator[tuple[str, str | None]]:
    """(text, source url or None) for each document."""
    if path.suffix == ".parquet":
        import pyarrow.parquet as pq

        file = pq.ParquetFile(path)
        columns = ["text", "u"] if "u" in file.schema_arrow.names else ["text"]
        for batch in file.iter_batches(columns=columns, batch_size=2000):
            urls = batch.column(1).to_pylist() if len(columns) == 2 else [None] * batch.num_rows
            yield from ((text, url) for text, url in zip(batch.column(0).to_pylist(), urls, strict=True) if text)
    else:
        block: list[str] = []
        for line in path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                block.append(line)
            elif block:
                yield "\n".join(block), None
                block = []
        if block:
            yield "\n".join(block), None


def held_out(text: str, share: float) -> bool:
    digest = hashlib.blake2b(text.encode("utf-8"), digest_size=8).digest()
    return int.from_bytes(digest, "little") / 2**64 < share


def keep(tokens: list[str]) -> bool:
    words = [token for token in tokens if is_persian_word(token)]
    if len(words) < MIN_DOCUMENT_TOKENS:
        return False
    return sum(word in _ARABIC_ONLY for word in words) / len(words) <= MAX_ARABIC_SHARE


def _tokenize_file(job: tuple[str, float, float]) -> dict:
    """The file's documents sorted into training (with a casual flag), held-out and casual held-out."""
    path, share, casual_share = job
    result = {"train": [], "train_casual": [], "test": [], "casual_test": [], "dropped": 0, "explicit": 0}
    for text, url in documents(Path(path)):
        tokens = tokenize(text)
        if not keep(tokens):
            result["dropped"] += 1
        elif is_explicit(tokens, url):
            result["explicit"] += 1
        elif is_casual(tokens):
            if held_out(text, casual_share):
                result["casual_test"].append(tokens)
            else:
                result["train"].append(tokens)
                result["train_casual"].append(True)
        elif held_out(text, share):
            result["test"].append(tokens)
        else:
            result["train"].append(tokens)
            result["train_casual"].append(False)
    return result


@dataclass
class Corpus:
    """Token ids into `types`, documents back to back, each starting with <s>.

    counts are over the training documents. casual_spans are [start, end) offsets of the casual
    training documents in `train`; casual_test holds the casual held-out documents.
    """

    types: list[str]
    train: np.ndarray
    test: np.ndarray
    counts: np.ndarray
    casual_test: np.ndarray = field(default_factory=lambda: np.zeros(0, dtype=np.int32))
    casual_spans: np.ndarray = field(default_factory=lambda: np.zeros((0, 2), dtype=np.int64))
    # The source file of each casual held-out document, as an index into `sources`.
    casual_test_sources: np.ndarray = field(default_factory=lambda: np.zeros(0, dtype=np.int32))
    sources: list[str] = field(default_factory=list)

    def save(self, folder: Path) -> None:
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "types.txt").write_text("\n".join(self.types) + "\n", encoding="utf-8")
        np.save(folder / "train.npy", self.train)
        np.save(folder / "test.npy", self.test)
        np.save(folder / "counts.npy", self.counts)
        np.save(folder / "casual_test.npy", self.casual_test)
        np.save(folder / "casual_spans.npy", self.casual_spans)
        np.save(folder / "casual_test_sources.npy", self.casual_test_sources)
        (folder / "sources.txt").write_text("".join(source + "\n" for source in self.sources), encoding="utf-8")

    @classmethod
    def load(cls, folder: Path) -> "Corpus":
        types = (folder / "types.txt").read_text(encoding="utf-8").split("\n")[:-1]
        corpus = cls(types, np.load(folder / "train.npy", mmap_mode="r"), np.load(folder / "test.npy", mmap_mode="r"), np.load(folder / "counts.npy"))
        if (folder / "casual_test.npy").exists():
            corpus.casual_test = np.load(folder / "casual_test.npy", mmap_mode="r")
            corpus.casual_spans = np.load(folder / "casual_spans.npy")
        if (folder / "casual_test_sources.npy").exists():
            corpus.casual_test_sources = np.load(folder / "casual_test_sources.npy")
            corpus.sources = (folder / "sources.txt").read_text(encoding="utf-8").splitlines()
        return corpus


def build(paths: list[Path], share: float, workers: int, casual_share: float = CASUAL_HELD_OUT) -> tuple[Corpus, dict]:
    ids: dict[str, int] = {token: index for index, token in enumerate(SPECIAL_TOKENS)}
    counts: Counter = Counter()
    train_parts, test_parts, casual_parts, casual_spans, casual_sources = [], [], [], [], []
    offset = 0
    report = {"documents": 0, "casual_documents": 0, "held_out_documents": 0, "casual_held_out_documents": 0, "dropped": 0, "explicit_dropped": 0}

    def encode(document: list[str]) -> np.ndarray:
        return np.fromiter((START, *(ids.setdefault(token, len(ids)) for token in document)), dtype=np.int32)

    with ProcessPoolExecutor(workers) as pool:
        for source, part in enumerate(pool.map(_tokenize_file, [(str(path), share, casual_share) for path in paths])):
            report["dropped"] += part["dropped"]
            report["explicit_dropped"] += part["explicit"]
            for document, casual in zip(part["train"], part["train_casual"], strict=True):
                encoded = encode(document)
                if casual:
                    casual_spans.append((offset, offset + len(encoded)))
                train_parts.append(encoded)
                offset += len(encoded)
                counts.update(document)
            test_parts.extend(encode(document) for document in part["test"])
            casual_parts.extend(encode(document) for document in part["casual_test"])
            casual_sources.extend([source] * len(part["casual_test"]))
            report["documents"] += len(part["train"])
            report["casual_documents"] += sum(part["train_casual"])
            report["held_out_documents"] += len(part["test"])
            report["casual_held_out_documents"] += len(part["casual_test"])
    types = [""] * len(ids)
    for token, index in ids.items():
        types[index] = token
    count_array = np.zeros(len(types), dtype=np.int64)
    for token, count in counts.items():
        count_array[ids[token]] = count
    corpus = Corpus(
        types,
        np.concatenate(train_parts),
        np.concatenate(test_parts),
        count_array,
        np.concatenate(casual_parts) if casual_parts else np.zeros(0, dtype=np.int32),
        np.array(casual_spans, dtype=np.int64).reshape(-1, 2),
        np.array(casual_sources, dtype=np.int32),
        [path.name for path in paths],
    )
    report |= {
        "train_tokens": int(len(corpus.train)),
        "casual_train_tokens": int((corpus.casual_spans[:, 1] - corpus.casual_spans[:, 0]).sum()),
        "test_tokens": int(len(corpus.test)),
        "casual_test_tokens": int(len(corpus.casual_test)),
        "types": len(types),
    }
    return corpus, report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--held-out", type=float, default=0.01)
    parser.add_argument("--casual-held-out", type=float, default=CASUAL_HELD_OUT)
    parser.add_argument("--workers", type=int, default=8)
    parser.add_argument("paths", type=Path, nargs="+")
    args = parser.parse_args()
    corpus, report = build(args.paths, args.held_out, args.workers, args.casual_held_out)
    corpus.save(args.output)
    report["sources"] = [path.name for path in args.paths]
    (args.output / "report.json").write_text(json.dumps(report, indent=2))
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
