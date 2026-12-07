"""Render MySign samples into a video, to test sign reading end to end.

Blender renders the SMPL-X body from each FBX, seen from the front like a
phone on a table, with rest frames between signs. Chrome can play the
.y4m as a fake camera:

    python ml/mysign/render_video.py --signer Signer005 --glosses NAME WORK "LOVE(I)" --out /tmp/signs
    chromium --use-fake-device-for-media-stream \\
             --use-file-for-fake-video-capture=/tmp/signs/signs.y4m

The video stays local: the SMPL-X body model has its own licence, so
renders of it are not for sharing.
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
import tempfile
import urllib.parse
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from convert import REPO, download, read_metadata  # noqa: E402

WIDTH, HEIGHT, FPS = 640, 480, 30
REST_FRAMES = 20


def setup_scene(bpy, shoulders_mid, distance: float):
    scene = bpy.context.scene
    from mathutils import Vector

    cam_data = bpy.data.cameras.new("phone")
    cam_data.sensor_fit = "VERTICAL"
    cam_data.angle_y = 1.0  # about 57 degrees, like a phone's front camera
    cam = bpy.data.objects.new("phone", cam_data)
    scene.collection.objects.link(cam)
    target = Vector(shoulders_mid) - Vector((0, 0, 0.15))
    cam.location = target + Vector((0, -distance, 0.05))
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam

    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3.0
    sun.rotation_euler = (0.9, 0.2, -0.4)
    scene.collection.objects.link(sun)

    world = bpy.data.worlds.new("room")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.6, 0.62, 0.65, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.8
    scene.world = world

    skin = bpy.data.materials.new("skin")
    skin.use_nodes = True
    bsdf = skin.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (0.72, 0.47, 0.34, 1)
        bsdf.inputs["Roughness"].default_value = 0.6
    for obj in scene.objects:
        if obj.type == "MESH":
            obj.data.materials.clear()
            obj.data.materials.append(skin)

    scene.render.resolution_x, scene.render.resolution_y = WIDTH, HEIGHT
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 8
    scene.cycles.use_denoising = False
    scene.render.film_transparent = False


def render_clip(fbx: Path, frames_dir: Path, start_index: int, distance: float) -> int:
    import bpy

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(fbx))
    scene = bpy.context.scene
    arm = next(o for o in scene.objects if o.type == "ARMATURE")
    f0, f1 = (int(x) for x in arm.animation_data.action.frame_range)
    scene.frame_set(f0)
    bones = arm.pose.bones
    mid = (arm.matrix_world @ bones["left_shoulder"].head + arm.matrix_world @ bones["right_shoulder"].head) / 2
    setup_scene(bpy, mid, distance)

    step = round(scene.render.fps / FPS)
    index = start_index

    def shot(frame: int) -> Path:
        nonlocal index
        scene.frame_set(frame)
        path = frames_dir / f"{index:06d}.png"
        scene.render.filepath = str(path)
        bpy.ops.render.render(write_still=True)
        index += 1
        return path

    rest = shot(f0)
    for _ in range(REST_FRAMES - 1):  # stand still before the sign
        shutil.copy(rest, frames_dir / f"{index:06d}.png")
        index += 1
    for frame in range(f0 + step, f1 + 1, step):
        shot(frame)
    for _ in range(REST_FRAMES):  # the clips stop mid-sign: drop the hands back to rest
        shutil.copy(rest, frames_dir / f"{index:06d}.png")
        index += 1
    return index


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--data", type=Path, default=Path("ml/data/mysign"), help="where metadata.csv is")
    p.add_argument("--signer", default="Signer005")
    p.add_argument("--glosses", nargs="+", required=True)
    p.add_argument("--distance", type=float, default=1.3, help="camera distance in metres")
    p.add_argument("--out", type=Path, required=True)
    args = p.parse_args()

    rows = {r["gloss"]: r for r in read_metadata(args.data) if r["signer_id"] == args.signer}
    missing = [g for g in args.glosses if g not in rows]
    if missing:
        raise SystemExit(f"Not in MySign for {args.signer}: {missing}")
    frames_dir = args.out / "frames"
    shutil.rmtree(frames_dir, ignore_errors=True)
    frames_dir.mkdir(parents=True)
    index = 0
    with tempfile.TemporaryDirectory() as tmp:
        for gloss in args.glosses:
            fbx = Path(tmp) / "clip.fbx"
            download(REPO + urllib.parse.quote(rows[gloss]["file_name"]), fbx)
            start = index
            index = render_clip(fbx, frames_dir, index, args.distance)
            print(f"{gloss}: frames {start}-{index - 1}", flush=True)
            fbx.unlink()
    for name, extra in (("signs.y4m", ["-pix_fmt", "yuv420p"]), ("signs.mp4", ["-pix_fmt", "yuv420p", "-crf", "23"])):
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", str(frames_dir / "%06d.png"),
                        *extra, str(args.out / name)], check=True)
    print(f"Wrote {args.out / 'signs.y4m'} and signs.mp4 ({index} frames)")


if __name__ == "__main__":
    main()
