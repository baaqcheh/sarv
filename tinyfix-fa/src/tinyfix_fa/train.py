"""Trains the wrong-word model: python -m tinyfix_fa.train --corpus artifacts/corpus --lexicon artifacts/lexicon --output runs/v1

Adapted from tinyfix-ar's train.py (MIT, see LICENSE-tinyfix-ar).
"""

import argparse
import json
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F

from tinyfix_fa.corpus import Corpus
from tinyfix_fa.lexicon import Lexicon
from tinyfix_fa.model import build_model, mask_empty
from tinyfix_fa.sampler import Sampler, SamplerOptions

FALSE_RATES = (0.002, 0.0005)


def pick_device() -> str:
    if torch.cuda.is_available():
        return "cuda"
    return "mps" if torch.backends.mps.is_available() else "cpu"


def corpus_rows(corpus: Corpus, lexicon: Lexicon) -> tuple[torch.Tensor, torch.Tensor]:
    lookup = lexicon.corpus_rows(corpus.types)
    return torch.from_numpy(lookup[np.asarray(corpus.train)].astype(np.int64)), torch.from_numpy(lookup[np.asarray(corpus.test)].astype(np.int64))


@torch.no_grad()
def evaluate_synthetic(model: torch.nn.Module, sampler: Sampler, batches: int, batch_size: int) -> dict:
    """Share of made-up slips caught and fixed, at thresholds that change 0.2% and 0.05% of clean words.

    Clean words include rare words seen only as an unknown class, which must be left alone too.
    """
    model.eval()
    margins, corrupted, right = [], [], []
    for _ in range(batches):
        batch = sampler.batch(batch_size, corrupt_rate=0.5, context_noise=False)
        scores = mask_empty(model(batch.left, batch.right, batch.candidates, batch.kinds), batch.candidates)
        best = scores[:, 1:].max(1)
        margins.append(best.values - scores[:, 0])
        corrupted.append(batch.is_corrupted)
        right.append(best.indices + 1 == batch.label)
    model.train()
    margin = torch.cat(margins).float().cpu()
    is_corrupted = torch.cat(corrupted).cpu()
    is_right = torch.cat(right).cpu()
    results = {"cases": len(margin), "corrupted": int(is_corrupted.sum()), "top1_on_corrupted": round(is_right[is_corrupted].float().mean().item(), 4)}
    clean = margin[~is_corrupted]
    for false_rate in FALSE_RATES:
        threshold = torch.quantile(clean[:1_000_000], 1 - false_rate).item()
        results[f"caught_at_false_{false_rate}"] = round(((margin[is_corrupted] >= threshold) & is_right[is_corrupted]).float().mean().item(), 4)
    return results


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--corpus", type=Path, required=True)
    parser.add_argument("--lexicon", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--embedding", type=int, default=64)
    parser.add_argument("--hidden", type=int, default=256, help="GRU state size")
    parser.add_argument("--architecture", choices=("gru", "transformer"), default="gru")
    parser.add_argument("--width", type=int, default=192, help="transformer width")
    parser.add_argument("--layers", type=int, default=4, help="transformer layers")
    parser.add_argument("--heads", type=int, default=4, help="transformer attention heads")
    parser.add_argument("--feed-forward", type=int, default=512, help="transformer feed-forward size")
    parser.add_argument("--warmup", type=float, default=0.1, help="share of steps spent warming up")
    parser.add_argument("--weight-decay", type=float, default=1e-6)
    parser.add_argument("--steps", type=int, default=120_000)
    parser.add_argument("--batch", type=int, default=4096)
    parser.add_argument("--learning-rate", type=float, default=2e-3)
    parser.add_argument("--corrupt-rate", type=float, default=0.5)
    parser.add_argument("--slip-share", type=float, default=0.5)
    parser.add_argument("--rare-share", type=float, default=0.15)
    parser.add_argument("--short-share", type=float, default=0.2)
    parser.add_argument("--context-noise", type=float, default=0.02)
    parser.add_argument("--casual-share", type=float, default=0.2, help="share of training positions drawn from casual documents")
    parser.add_argument("--bf16", action="store_true", help="train in bfloat16 autocast (weights stay float32)")
    parser.add_argument("--seed", type=int, default=0)
    args = parser.parse_args()
    torch.manual_seed(args.seed)
    device = pick_device()
    args.output.mkdir(parents=True, exist_ok=True)
    print(f"device={device} args={vars(args)}", flush=True)

    lexicon = Lexicon.load(args.lexicon)
    corpus = Corpus.load(args.corpus)
    train_rows, test_rows = corpus_rows(corpus, lexicon)
    casual_tokens = int((corpus.casual_spans[:, 1] - corpus.casual_spans[:, 0]).sum())
    print(
        f"train={len(train_rows):,} held_out={len(test_rows):,} casual_train={casual_tokens:,} "
        f"rare_share={(train_rows >= len(lexicon.words)).float().mean().item():.4f}",
        flush=True,
    )

    options = SamplerOptions(
        corrupt_rate=args.corrupt_rate,
        slip_share=args.slip_share,
        rare_share=args.rare_share,
        short_share=args.short_share,
        context_noise=args.context_noise,
        casual_share=args.casual_share,
    )
    train_sampler = Sampler(train_rows, lexicon, options, device, casual_spans=corpus.casual_spans)
    validation_sampler = Sampler(test_rows, lexicon, SamplerOptions(**{**options.__dict__, "rare_share": 0.0, "casual_share": 0.0}), device)

    config = {"vocabulary_size": len(lexicon.words), "embedding": args.embedding, "lexicon": str(args.lexicon.resolve())}
    if args.architecture == "transformer":
        config |= {"architecture": "transformer", "width": args.width, "layers": args.layers, "heads": args.heads, "feed_forward": args.feed_forward}
    else:
        config |= {"hidden": args.hidden}
    model = build_model(config).to(device)
    parameters = sum(parameter.numel() for parameter in model.parameters())
    print(f"parameters={parameters:,}", flush=True)
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.learning_rate, weight_decay=args.weight_decay)
    schedule = torch.optim.lr_scheduler.OneCycleLR(optimizer, max_lr=args.learning_rate, total_steps=args.steps, pct_start=args.warmup)

    started, running_loss = time.time(), 0.0
    report_every = max(args.steps // 100, 1)
    for step in range(1, args.steps + 1):
        batch = train_sampler.batch(args.batch)
        with torch.autocast(device, dtype=torch.bfloat16, enabled=args.bf16):
            scores = model(batch.left, batch.right, batch.candidates, batch.kinds)
        loss = F.cross_entropy(mask_empty(scores.float(), batch.candidates), batch.label)
        optimizer.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        optimizer.step()
        schedule.step()
        running_loss += loss.item()
        if step % report_every == 0:
            print(f"step {step}/{args.steps} loss={running_loss / report_every:.4f} elapsed={time.time() - started:.0f}s", flush=True)
            running_loss = 0.0
        if step % max(args.steps // 5, 1) == 0 and step < args.steps:
            print(f"validation step {step}: {evaluate_synthetic(model, validation_sampler, 40, args.batch)}", flush=True)
            torch.save(model.state_dict(), args.output / f"model-step{step}.pt")

    validation = evaluate_synthetic(model, validation_sampler, 150, args.batch)
    print(f"final validation: {validation}", flush=True)
    torch.save(model.state_dict(), args.output / "model.pt")
    (args.output / "config.json").write_text(json.dumps(config, indent=2))
    metrics = {"args": {key: str(value) for key, value in vars(args).items()}, "parameters": parameters, "validation": validation, "train_minutes": round((time.time() - started) / 60, 1)}
    (args.output / "metrics.json").write_text(json.dumps(metrics, indent=2))


if __name__ == "__main__":
    main()
