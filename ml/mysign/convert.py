"""Convert MySign FBX motion capture into MediaPipe-style landmarks.

Each MySign sample is an FBX file holding an SMPL-X skeleton animated at
120 fps. This script samples it at 30 fps and writes the points MediaPipe's
HolisticLandmarker reports from a camera:

- pose: 13 upper-body points (see POSE_NAMES)
- left_hand, right_hand: 21 points each, in MediaPipe hand order

Fingertips, eyes, ears and nose have no SMPL-X joint, so they are read
from the SMPL-X mesh inside each FBX. The mesh is used here only; it is
never written out or shipped.

Coordinates are in metres in Blender's world space: +Z is up, the signer
faces -Y, and the signer's left is +X.

Files are downloaded one at a time, converted, then deleted (unless
--keep-fbx), so the 150 GB dataset never has to fit on disk. Finished
samples are skipped on a rerun.

Usage:
    python ml/mysign/convert.py --out ml/data/mysign --workers 4
    python ml/mysign/convert.py --out ml/data/mysign --glosses ABOVE HAPPY
"""

from __future__ import annotations

import argparse
import csv
import io
import os
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ProcessPoolExecutor, as_completed
from multiprocessing import get_context
from pathlib import Path

import numpy as np

REPO = "https://huggingface.co/datasets/mysigner/MySign/resolve/main/"
FPS_OUT = 30
SMPLX_VERTEX_COUNT = 10475

# SMPL-X vertex ids for points with no joint (from the smplx package).
VERTS = {
    "nose": 9120, "reye": 9929, "leye": 9448, "rear": 616, "lear": 6,
    "lthumb": 5361, "lindex": 4933, "lmiddle": 5058, "lring": 5169, "lpinky": 5286,
    "rthumb": 8079, "rindex": 7669, "rmiddle": 7794, "rring": 7905, "rpinky": 8022,
}

POSE_NAMES = [
    "nose", "left_eye", "right_eye", "left_ear", "right_ear",
    "left_shoulder", "right_shoulder", "left_elbow", "right_elbow",
    "left_wrist", "right_wrist", "left_hip", "right_hip",
]
POSE_SOURCE = {  # pose name -> ("joint" | "vert", source name)
    "nose": ("vert", "nose"), "left_eye": ("vert", "leye"), "right_eye": ("vert", "reye"),
    "left_ear": ("vert", "lear"), "right_ear": ("vert", "rear"),
    **{n: ("joint", n) for n in POSE_NAMES[5:]},
}
FINGERS = ["thumb", "index", "middle", "ring", "pinky"]


def safe_name(text: str) -> str:
    return "".join(c if c.isalnum() else "_" for c in text).strip("_")


def download(url: str, dest: Path, retries: int = 4) -> None:
    for attempt in range(retries):
        try:
            tmp = dest.with_suffix(dest.suffix + ".part")
            with urllib.request.urlopen(url, timeout=120) as r, open(tmp, "wb") as f:
                while chunk := r.read(1 << 20):
                    f.write(chunk)
            tmp.rename(dest)
            return
        except OSError:
            if attempt == retries - 1:
                raise
            time.sleep(2 ** attempt)


def read_metadata(out: Path) -> list[dict]:
    path = out / "metadata.csv"
    if not path.exists():
        out.mkdir(parents=True, exist_ok=True)
        download(REPO + "metadata.csv", path)
    return list(csv.DictReader(io.open(path, encoding="utf-8")))


def extract(fbx_path: Path) -> dict[str, np.ndarray]:
    """Read one FBX with Blender and return landmark arrays of shape (T, N, 3)."""
    import bpy  # imported here so worker processes load it themselves

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(fbx_path))
    scene = bpy.context.scene
    arm = next(o for o in scene.objects if o.type == "ARMATURE")
    mesh = next(o for o in scene.objects if o.type == "MESH")
    if len(mesh.data.vertices) != SMPLX_VERTEX_COUNT:
        raise ValueError(f"expected an SMPL-X mesh, got {len(mesh.data.vertices)} vertices")

    f0, f1 = (int(x) for x in arm.animation_data.action.frame_range)
    step = scene.render.fps / FPS_OUT
    times = np.arange(f0, f1 + 1e-6, step)

    pose = np.zeros((len(times), len(POSE_NAMES), 3), np.float32)
    hands = {s: np.zeros((len(times), 21, 3), np.float32) for s in ("left", "right")}
    for t, frame in enumerate(times):
        scene.frame_set(int(round(frame)))
        depsgraph = bpy.context.evaluated_depsgraph_get()
        joints = {pb.name: np.array(arm.matrix_world @ pb.head) for pb in arm.pose.bones}
        evaluated = mesh.evaluated_get(depsgraph).data.vertices
        verts = {k: np.array(mesh.matrix_world @ evaluated[i].co) for k, i in VERTS.items()}

        for n, name in enumerate(POSE_NAMES):
            kind, src = POSE_SOURCE[name]
            pose[t, n] = joints[src] if kind == "joint" else verts[src]
        for side in ("left", "right"):
            points = [joints[f"{side}_wrist"]]
            for finger in FINGERS:
                points += [joints[f"{side}_{finger}{i}"] for i in (1, 2, 3)]
                points.append(verts[f"{side[0]}{finger}"])
            hands[side][t] = points

    return {"pose": pose, "left_hand": hands["left"], "right_hand": hands["right"]}


def convert_one(row: dict, out: Path, keep_fbx: bool) -> tuple[str, str]:
    target = out / "landmarks" / row["signer_id"] / f"{safe_name(row['gloss'])}.npz"
    if target.exists():
        return row["file_name"], "skipped"
    fbx = out / "fbx" / row["file_name"]
    fbx.parent.mkdir(parents=True, exist_ok=True)
    if not fbx.exists():
        download(REPO + urllib.parse.quote(row["file_name"]), fbx)
    try:
        arrays = extract(fbx)
        target.parent.mkdir(parents=True, exist_ok=True)
        np.savez_compressed(
            target, **arrays, fps=FPS_OUT, gloss=row["gloss"],
            signer_id=row["signer_id"], file_name=row["file_name"],
        )
    finally:
        if not keep_fbx:
            fbx.unlink(missing_ok=True)
    return row["file_name"], f"{len(arrays['pose'])} frames"


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--out", type=Path, default=Path("ml/data/mysign"))
    p.add_argument("--signers", nargs="*", help="e.g. Signer001 Signer002")
    p.add_argument("--glosses", nargs="*", help="gloss labels as in metadata.csv")
    p.add_argument("--limit", type=int, help="convert at most this many files")
    p.add_argument("--workers", type=int, default=max(1, (os.cpu_count() or 2) - 1))
    p.add_argument("--keep-fbx", action="store_true", help="keep downloaded FBX files")
    args = p.parse_args()

    rows = read_metadata(args.out)
    if args.signers:
        rows = [r for r in rows if r["signer_id"] in set(args.signers)]
    if args.glosses:
        wanted = {g.upper() for g in args.glosses}
        rows = [r for r in rows if r["gloss"] in wanted]
    rows = rows[: args.limit] if args.limit else rows
    print(f"Converting {len(rows)} files with {args.workers} workers", flush=True)

    failed = 0
    started = time.time()
    with ProcessPoolExecutor(args.workers, mp_context=get_context("spawn")) as pool:
        jobs = {pool.submit(convert_one, r, args.out, args.keep_fbx): r for r in rows}
        for done, job in enumerate(as_completed(jobs), 1):
            try:
                name, status = job.result()
            except Exception as e:  # keep going; report at the end
                failed += 1
                name, status = jobs[job]["file_name"], f"FAILED: {e}"
            print(f"[{done}/{len(rows)}] {name}: {status}", flush=True)

    print(f"Finished in {time.time() - started:.0f}s, {failed} failed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
