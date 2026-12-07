"""Train the BIM sign classifier on converted MySign samples.

Hold out one signer to measure how well the model handles someone it has
never seen:
    python ml/signs/train.py --test-signer Signer005 --out ml/data/runs/heldout5

Train the model to ship on all five signers:
    python ml/signs/train.py --out ml/data/runs/all

Continue from a checkpoint at a lower learning rate, e.g. after improving
the augmentation:
    python ml/signs/train.py --init ml/data/runs/all/model.pt --epochs 40 --lr 5e-4 --out ml/data/runs/all2

With mixup on, train_top1 is measured against the larger part of each blend,
so it reads low; the held-out scores are the ones that matter.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import sys
import time
from pathlib import Path

import numpy as np
import torch
from torch import nn
from torch.utils.data import DataLoader

sys.path.insert(0, str(Path(__file__).parent))
from dataset import SignDataset, load_samples  # noqa: E402
from model import SignModel  # noqa: E402


def word_index(glosses: list[str]) -> torch.Tensor:
    """For each gloss, the index of the word the app shows for it. Variants of
    one sign (ANGRY(I), ANGRY(II)) share a word, and the app adds their scores."""
    path = Path(__file__).parent / "vocab/glosses.csv"
    words = {}
    if path.exists():
        with open(path, encoding="utf-8", newline="") as f:
            words = {row["gloss"]: row["en"] for row in csv.DictReader(f)}
    names = [words.get(g, g) for g in glosses]
    ids = {w: i for i, w in enumerate(dict.fromkeys(names))}
    return torch.tensor([ids[w] for w in names])


@torch.no_grad()
def evaluate(model: nn.Module, loader: DataLoader, words: torch.Tensor) -> dict[str, float]:
    """Top-1 and top-5 accuracy, by MySign label and by the word the app shows."""
    model.eval()
    hits = {"top1": 0, "top5": 0, "word top1": 0, "word top5": 0}
    total = 0
    for x, y in loader:
        logits = model(x)
        best = logits.topk(5, dim=1).indices
        hits["top1"] += (best[:, 0] == y).sum().item()
        hits["top5"] += (best == y[:, None]).any(dim=1).sum().item()
        p = torch.zeros(len(y), int(words.max()) + 1).index_add_(1, words, logits.softmax(1))
        best_words = p.topk(5, dim=1).indices
        hits["word top1"] += (best_words[:, 0] == words[y]).sum().item()
        hits["word top5"] += (best_words == words[y][:, None]).any(dim=1).sum().item()
        total += len(y)
    return {k: v / total for k, v in hits.items()}


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--data", type=Path, default=Path("ml/data/mysign"))
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--test-signer", help="hold this signer out for testing, e.g. Signer005")
    p.add_argument("--epochs", type=int, default=120)
    p.add_argument("--batch", type=int, default=64)
    p.add_argument("--lr", type=float, default=1e-3)
    p.add_argument("--dropout", type=float, default=0.3)
    p.add_argument("--mixup", type=float, default=0.4, help="mixup alpha; 0 turns it off")
    p.add_argument("--workers", type=int, default=3)
    p.add_argument("--init", type=Path, help="start from this checkpoint's weights (fine-tuning)")
    p.add_argument("--threads", type=int, help="PyTorch threads; leave cores free for the data workers")
    p.add_argument("--seed", type=int, default=0)
    args = p.parse_args()

    if args.threads:
        torch.set_num_threads(args.threads)
    torch.manual_seed(args.seed)
    np.random.seed(args.seed)
    samples, glosses = load_samples(args.data)
    train = [s for s in samples if s.signer != args.test_signer]
    test = [s for s in samples if s.signer == args.test_signer]
    print(f"{len(glosses)} signs, {len(train)} training samples, {len(test)} test samples", flush=True)

    train_set = SignDataset(train, train=True, seed=args.seed)
    loader = DataLoader(train_set, batch_size=args.batch, shuffle=True, num_workers=args.workers,
                        persistent_workers=args.workers > 0, drop_last=True)
    test_loaders = {}
    if test:
        test_loaders["straight-on camera"] = DataLoader(SignDataset(test, train=False), batch_size=256)
        test_loaders["random cameras"] = DataLoader(SignDataset(test, train=True, seed=999), batch_size=256)

    words = word_index(glosses)
    model = SignModel(len(glosses), dropout=args.dropout)
    if args.init:
        start = torch.load(args.init, map_location="cpu", weights_only=False)
        if start["glosses"] != glosses:
            raise SystemExit(f"{args.init} was trained on different signs")
        model.load_state_dict(start["model"])
    print(f"{sum(p.numel() for p in model.parameters()) / 1e6:.2f}M parameters", flush=True)
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=0.05)
    steps = args.epochs * len(loader)
    warmup = len(loader) * 3
    schedule = torch.optim.lr_scheduler.LambdaLR(
        optimizer, lambda s: min(1.0, (s + 1) / warmup) * 0.5 * (1 + math.cos(math.pi * min(s, steps) / steps))
    )
    loss_fn = nn.CrossEntropyLoss(label_smoothing=0.1)

    args.out.mkdir(parents=True, exist_ok=True)
    history = []
    for epoch in range(args.epochs):
        train_set.set_epoch(epoch)
        model.train()
        started, total_loss, correct, seen = time.time(), 0.0, 0, 0
        for x, y in loader:
            if args.mixup > 0:
                # Blend pairs of signs and their labels, so the model can't just memorize samples.
                lam = float(np.random.beta(args.mixup, args.mixup))
                perm = torch.randperm(len(y))
                logits = model(lam * x + (1 - lam) * x[perm])
                loss = lam * loss_fn(logits, y) + (1 - lam) * loss_fn(logits, y[perm])
            else:
                logits = model(x)
                loss = loss_fn(logits, y)
            optimizer.zero_grad()
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
            schedule.step()
            total_loss += loss.item() * len(y)
            correct += (logits.argmax(1) == y).sum().item()
            seen += len(y)
        row = {"epoch": epoch + 1, "loss": total_loss / seen, "train_top1": correct / seen,
               "seconds": round(time.time() - started, 1)}
        if test_loaders and ((epoch + 1) % 5 == 0 or epoch + 1 == args.epochs):
            for name, test_loader in test_loaders.items():
                for k, v in evaluate(model, test_loader, words).items():
                    row[f"{name} {k}"] = v
        history.append(row)
        print(json.dumps({k: round(v, 4) if isinstance(v, float) else v for k, v in row.items()}), flush=True)

    run_args = vars(args) | {"data": str(args.data), "out": str(args.out), "init": str(args.init) if args.init else None}
    torch.save({"model": model.state_dict(), "config": model.config, "glosses": glosses, "args": run_args},
               args.out / "model.pt")
    (args.out / "history.json").write_text(json.dumps(history, indent=1))
    print(f"Saved {args.out / 'model.pt'}")


if __name__ == "__main__":
    main()
