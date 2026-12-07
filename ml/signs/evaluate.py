"""Score a held-out-signer checkpoint, and show how far its confidence can be trusted.

    python ml/signs/evaluate.py ml/data/runs/heldout5/model.pt

Prints top-1 and top-5 accuracy on the held-out signer, by MySign label and
by the word the app shows, for a straight-on camera and for random cameras;
then, for random cameras, how often the top word is right above and below
each confidence level. The app marks a word "not sure" below UNSURE_BELOW in
src/components/Talk.svelte.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import torch
from torch.utils.data import DataLoader

sys.path.insert(0, str(Path(__file__).parent))
from dataset import SignDataset, load_samples  # noqa: E402
from model import SignModel  # noqa: E402
from train import evaluate, word_index  # noqa: E402


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("checkpoint", type=Path)
    p.add_argument("--data", type=Path, default=Path("ml/data/mysign"))
    p.add_argument("--views", type=int, default=3, help="random camera views per test sample")
    args = p.parse_args()

    ckpt = torch.load(args.checkpoint, map_location="cpu", weights_only=False)
    signer = ckpt["args"].get("test_signer")
    if not signer:
        raise SystemExit("This checkpoint was trained on every signer, so there is no one left to test on.")
    model = SignModel(**ckpt["config"])
    model.load_state_dict(ckpt["model"])
    model.eval()
    samples, glosses = load_samples(args.data)
    if glosses != ckpt["glosses"]:
        raise SystemExit("The converted data has different signs from the checkpoint.")
    test = [s for s in samples if s.signer == signer]
    words = word_index(glosses)

    results = {"signer": signer, "samples": len(test)}
    results["straight-on camera"] = evaluate(model, DataLoader(SignDataset(test, train=False), batch_size=256), words)
    views = [SignDataset(test, train=True, seed=1000 + v) for v in range(args.views)]
    results["random cameras"] = {
        k: float(np.mean([evaluate(model, DataLoader(d, batch_size=256), words)[k] for d in views]))
        for k in ("top1", "top5", "word top1", "word top5")
    }

    confidence, right = [], []
    with torch.no_grad():
        for d in views:
            for x, y in DataLoader(d, batch_size=256):
                p = torch.zeros(len(y), int(words.max()) + 1).index_add_(1, words, model(x).softmax(1))
                top = p.max(1)
                confidence += top.values.tolist()
                right += (top.indices == words[y]).tolist()
    confidence, right = np.array(confidence), np.array(right)
    results["by confidence"] = [
        {
            "at least": t,
            "share of signs": round(float((confidence >= t).mean()), 3),
            "right above": round(float(right[confidence >= t].mean()), 3) if (confidence >= t).any() else None,
            "right below": round(float(right[confidence < t].mean()), 3) if (confidence < t).any() else None,
        }
        for t in (0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8)
    ]
    print(json.dumps(results, indent=1))


if __name__ == "__main__":
    main()
