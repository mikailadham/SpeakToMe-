"""Export a trained model for the browser.

Writes public/models/bim/model.json (network shape, sign list with English
and Malay words, tensor index) and model.bin (float16 weights), plus
src/lib/signs/fixtures/mysign.json: landmarks, features and logits computed
here, which the TypeScript tests must reproduce.

    python ml/signs/export.py ml/data/runs/all/model.pt
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
from pathlib import Path

import numpy as np
import torch

sys.path.insert(0, str(Path(__file__).parent))
import augment as A  # noqa: E402
from augment import augment, plain  # noqa: E402
from dataset import load_samples  # noqa: E402
from features import (  # noqa: E402
    ACTIVE_BELOW_SHOULDERS, FEATURE_VERSION, FEATURES, FRAMES, MEDIAPIPE_POSE_INDEX, REST_BELOW_SHOULDERS,
    REST_EXTENT, REST_LOOKBACK_MS, REST_STILL_MS, active_frames, active_span, is_active, sequence_features,
)
from model import SignModel  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]


def read_words(path: Path) -> dict[str, dict[str, str]]:
    with open(path, encoding="utf-8", newline="") as f:
        return {row["gloss"]: {"en": row["en"], "ms": row["ms"]} for row in csv.DictReader(f)}


def fixture_case(name: str, view, model: SignModel, *, whole: bool = False) -> dict:
    """Landmarks rounded as JSON stores them, then features and logits from those.
    Keeps a few resting frames either side of the sign, so trimming is tested
    too, or the whole clip (for rests that only count once they've lasted)."""
    start, end = active_span(list(active_frames(view.pose, view.left, view.right, view.left_seen, view.right_seen)))
    keep = slice(0, len(view.pose)) if whole else slice(max(start - 3, 0), end + 4)
    r = lambda a: np.round(a[keep], 4)
    pose, left, right = r(view.pose), r(view.left), r(view.right)
    left_seen, right_seen = view.left_seen[keep], view.right_seen[keep]
    frames = [
        {
            "pose": pose[t].tolist(),
            "left": left[t].tolist() if left_seen[t] else None,
            "right": right[t].tolist() if right_seen[t] else None,
        }
        for t in range(len(pose))
    ]
    x = sequence_features(pose, left, right, left_seen, right_seen)
    with torch.no_grad():
        logits = model(torch.from_numpy(x)[None])[0].numpy()
    return {
        "name": name,
        "frames": frames,
        "features": np.round(x.astype(np.float64), 4).ravel().tolist(),
        "logits": np.round(logits.astype(np.float64), 4).tolist(),
    }


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("checkpoint", type=Path)
    p.add_argument("--data", type=Path, default=ROOT / "ml/data/mysign")
    p.add_argument("--words", type=Path, default=Path(__file__).parent / "vocab/glosses.csv")
    p.add_argument("--out", type=Path, default=ROOT / "public/models/bim")
    p.add_argument("--fixtures", type=Path, default=ROOT / "src/lib/signs/fixtures/mysign.json")
    args = p.parse_args()

    ckpt = torch.load(args.checkpoint, map_location="cpu", weights_only=False)
    config, glosses = ckpt["config"], ckpt["glosses"]
    model = SignModel(**config)
    # Round the weights to float16 first, so fixtures match what the browser loads.
    state = {k: v.half().float() for k, v in ckpt["model"].items()}
    model.load_state_dict(state)
    model.eval()

    words = read_words(args.words)
    missing = [g for g in glosses if g not in words]
    if missing:
        raise SystemExit(f"{len(missing)} signs have no words in {args.words}, e.g. {missing[:5]}")

    tensors, blobs, offset = [], [], 0
    for name, value in state.items():
        data = value.numpy().astype("<f2").ravel()
        tensors.append({"name": name, "shape": list(value.shape), "offset": offset})
        blobs.append(data.tobytes())
        offset += data.size
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "model.bin").write_bytes(b"".join(blobs))
    manifest = {
        "format": 1,
        "featureVersion": FEATURE_VERSION,
        "frames": FRAMES,
        "features": FEATURES,
        "activeBelowShoulders": ACTIVE_BELOW_SHOULDERS,
        "rest": {"belowShoulders": REST_BELOW_SHOULDERS, "stillMs": REST_STILL_MS, "extent": REST_EXTENT,
                 "lookbackMs": REST_LOOKBACK_MS},
        "mediapipePose": MEDIAPIPE_POSE_INDEX,
        "config": {k: v for k, v in config.items() if k != "dropout"},
        "layerNormEps": 1e-5,
        "weights": "model.bin",
        "dtype": "float16",
        "tensors": tensors,
        "signs": [{"gloss": g, **words[g]} for g in glosses],
        "source": "Trained on MySign (huggingface.co/datasets/mysigner/MySign), CC BY-NC-SA 4.0",
        "license": "CC BY-NC-SA 4.0",
    }
    (args.out / "model.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

    # Fixtures: one straight-on clip, and one with a random camera, mirroring,
    # dropped hand frames and noise, from the signer held out for testing if any.
    samples, _ = load_samples(args.data)
    test_signer = ckpt["args"].get("test_signer") or "Signer005"
    pool = [s for s in samples if s.signer == test_signer] or samples
    rng = np.random.default_rng(7)
    a, b = pool[0], pool[len(pool) // 2]
    cases = [fixture_case(f"{a.gloss} plain", plain(a.clip), model)]
    for _ in range(20):
        view = augment(b.clip, rng)
        if sequence_features(view.pose, view.left, view.right, view.left_seen, view.right_seen) is not None \
                and not (view.left_seen.all() and view.right_seen.all()):
            break
    cases.append(fixture_case(f"{b.gloss} augmented", view, model))
    # A seated signer whose hands rest on a table above the activity line, so
    # only rest detection keeps the rests out of the sign.
    c = pool[len(pool) // 3]
    for _ in range(200):
        clip = A.vary_signing(A.reshape_body(c.clip, rng), rng)
        view = A.tracking_noise(A.project(A.add_lowering(A.seated(clip, rng), rng, settle=True), rng), rng)
        seen = lambda hand, flags, t: hand[t] if flags[t] else None
        raised = [is_active(view.pose[t], seen(view.left, view.left_seen, t), seen(view.right, view.right_seen, t))
                  for t in range(len(view.pose))]
        active = active_frames(view.pose, view.left, view.right, view.left_seen, view.right_seen)
        if not (raised[0] and raised[-1]) or active[0] or active[-1] or not active.any():
            continue
        # One sign, as the app would cut it: no pause in it long enough to end a sign (0.4 s).
        longest = run = 0
        for a in active[np.flatnonzero(active)[0]:]:
            if a:
                longest, run = max(longest, run), 0
            else:
                run += 1
        if longest < 12:
            break
    else:
        raise SystemExit("No seated fixture with hands resting above the activity line")
    cases.append(fixture_case(f"{c.gloss} seated", view, model, whole=True))
    args.fixtures.parent.mkdir(parents=True, exist_ok=True)
    args.fixtures.write_text(json.dumps({"model": "public/models/bim/model.json", "cases": cases}) + "\n")

    size = (args.out / "model.bin").stat().st_size / 1e6
    print(f"Wrote {args.out}/model.json, model.bin ({size:.1f} MB), {len(glosses)} signs; fixtures {args.fixtures}")


if __name__ == "__main__":
    main()
