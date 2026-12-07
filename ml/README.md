# Speak To Me: machine learning

This folder holds the Python pipeline that turns sign language datasets into training data, trains the sign recognizers, and exports them for the browser.

## Setup

`bpy` (Blender as a Python module) 5.3 needs Python 3.13.

```sh
python3.13 -m venv .venv
.venv/bin/pip install -r ml/requirements.txt
```

Downloaded and generated data goes in `ml/data/`, which is gitignored.

## MySign (BIM)

[MySign](https://huggingface.co/datasets/mysigner/MySign) is motion capture of 1,000 BIM signs, each performed once by five Deaf native signers. It is the starting dataset for both BIM recognition and the Learn avatar.

### Convert to landmarks

```sh
# Everything: about 5,000 files, 150 GB downloaded one at a time, ~75 minutes on 4 cores
.venv/bin/python ml/mysign/convert.py --out ml/data/mysign --workers 4

# A few signs, to try it out
.venv/bin/python ml/mysign/convert.py --out ml/data/mysign --glosses ABOVE HAPPY

# Look at one
.venv/bin/python ml/mysign/plot.py ml/data/mysign/landmarks/Signer001/HAPPY.npz happy.png
```

The converter downloads each FBX file, converts it, and deletes it, so the full dataset never has to fit on disk. Finished samples are skipped on a rerun.

### Output

One `.npz` file per sample at `ml/data/mysign/landmarks/<signer>/<GLOSS>.npz`, about 50 KB each:

| Key | Shape | Contents |
|---|---|---|
| `pose` | (T, 13, 3) | Upper body in this order: nose, left eye, right eye, left ear, right ear, left and right shoulder, elbow, wrist, hip |
| `left_hand`, `right_hand` | (T, 21, 3) | MediaPipe hand order: wrist, then thumb, index, middle, ring and pinky with four points each, ending at the tip |
| `fps` | scalar | 30 |
| `gloss`, `signer_id`, `file_name` | strings | From `metadata.csv` |

Coordinates are in metres: +Z is up, the signer faces -Y, and the signer's left is +X. "Left" and "right" are always the signer's own.

### What we learned about the data

- **5 signers × 1,000 signs, one recording each.** That is only five examples per sign, so evaluation holds out one whole signer at a time.
- **All signers share one body.** Every recording is fitted to the same standard male SMPL-X body (shoulders about 37 cm), so body size and proportions must be varied artificially during training.
- **Rest pose at both ends.** Clips start and end with the arms down. Training trims these idle frames.
- **120 fps in the FBX files.** The converter samples them at 30 fps, close to a phone camera.
- **56 bones, three per finger, no fingertip bones.** Fingertips, eyes, ears and nose are read from the SMPL-X mesh in each file. The mesh is used during conversion only and never shipped.
- **No facial expressions.** The skeleton has a jaw and eyes but no expression data.
- **Numbers but no fingerspelling.** Signs for one to ten are included; the manual alphabet is not.

### License

MySign is licensed [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Anything derived from it, including converted landmarks, avatar clips and trained models, is shared under the same license with credit to its authors:

> Shen, Stefanov, Soon, Chong, Gopalai and Wong. *MySign: A High-Fidelity Motion-Capture Dataset for 3D Sign Generation in Bahasa Isyarat Malaysia.* NeurIPS 2026 Evaluations and Datasets Track.

## Next steps

See [the training plan](../docs/PLAN.md#training-plan) for how the recognizer will be trained from these landmarks.
