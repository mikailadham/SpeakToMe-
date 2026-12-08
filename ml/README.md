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
- **Clips start at rest but stop mid-sign.** Each recording starts with the arms down and ends before the hands come back down. Training trims the resting frames and adds a random lowering at the end, as the app sees it.
- **120 fps in the FBX files.** The converter samples them at 30 fps, close to a phone camera.
- **56 bones, three per finger, no fingertip bones.** Fingertips, eyes, ears and nose are read from the SMPL-X mesh in each file. The mesh is used during conversion only and never shipped.
- **No facial expressions.** The skeleton has a jaw and eyes but no expression data.
- **Numbers but no fingerspelling.** Signs for one to ten are included; the manual alphabet is not.

### License

MySign is licensed [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Anything derived from it, including converted landmarks, avatar clips and trained models, is shared under the same license with credit to its authors:

> Shen, Stefanov, Soon, Chong, Gopalai and Wong. *MySign: A High-Fidelity Motion-Capture Dataset for 3D Sign Generation in Bahasa Isyarat Malaysia.* NeurIPS 2026 Evaluations and Datasets Track.

## Sign recognition (BIM)

`ml/signs/` trains the classifier that reads BIM signs in Talk. It runs in the browser on the points MediaPipe tracks, so no video leaves the phone.

```sh
python3.13 -m venv .venv-train
.venv-train/bin/pip install -r ml/signs/requirements.txt --extra-index-url https://download.pytorch.org/whl/cpu

# Measure: train on four signers, test on the fifth, whom the model never sees
.venv-train/bin/python ml/signs/train.py --test-signer Signer005 --out ml/data/runs/heldout5

# Ship: train on all five, then export for the browser
.venv-train/bin/python ml/signs/train.py --out ml/data/runs/all
.venv-train/bin/python ml/signs/export.py ml/data/runs/all/model.pt

# Score a held-out run, with a table of how far its confidence can be trusted
.venv-train/bin/python ml/signs/evaluate.py ml/data/runs/heldout5/model.pt
```

Each run takes about 40 minutes on 4 CPU cores. The shipped model was trained for 120 epochs, then fine-tuned three times for 40 epochs at a learning rate of 5e-4 (`--init <checkpoint> --epochs 40 --lr 5e-4`, about 15 minutes each) as the tracking noise, the hand points and seated signing were added.

### How it works

| File | What it does |
|---|---|
| `features.py` | The model's input. Nine upper-body points and both hands, centred on the shoulders and scaled by shoulder width, plus each hand's shape relative to its wrist: 188 numbers per frame. A sign is the span from the first to the last frame with a hand raised into signing space and not resting, resampled to 32 frames. A hand is resting when it has stayed still (its palm centre within 0.2 shoulder widths) for 0.7 s or more, lower than 0.45 shoulder widths below the shoulders: hands on a table often sit above the 0.85 line that starts a sign. `src/lib/signs/features.ts` is the same code in TypeScript. |
| `augment.py` | Makes the clean motion capture look like a phone camera's output, differently every epoch: mirroring for left-handed signers, random body proportions (all MySign signers share one body), hands lowering at the end, seated signers (4 in 10 clips: the hands start and end resting on a table or in the lap, and a hand that isn't signing stays there, where MySign's signers stand with their arms hanging), uneven speed, the size, place and handshape of each signer's movements, a random camera (angle up to 30°, height, distance, lens, portrait or landscape, slight roll) with perspective projection, tracking error and frames where a hand is lost. The tracking error copies what MediaPipe does on Blender renders of MySign: points wander 2–5% of the shoulder width over a few frames, most at the fingertips. The hands are first moved to where MediaPipe puts its points, whose wrist and knuckles sit differently from SMPL-X's joints (`like_mediapipe`). |
| `dataset.py` | Loads the converted samples and applies the augmentation. |
| `model.py` | About a million weights: a per-frame projection, two temporal convolutions and two transformer layers. `src/lib/signs/model.ts` runs the same network in plain TypeScript, which saves the phone downloading a 15 MB inference runtime. |
| `train.py` | Trains with AdamW and label smoothing, and reports top-1 and top-5 accuracy on the held-out signer, for a straight-on camera and for random cameras. |
| `export.py` | Writes `public/models/bim/model.json` (network shape, signs with English and Malay words) and `model.bin` (float16 weights, about 2 MB), and test fixtures that check the TypeScript code gives the same numbers as Python. |
| `vocab/glosses.csv` | The English and Malay word to show and say for each MySign label. Variants of one sign, like `ANGRY(I)` and `ANGRY(II)`, share a word, and the app adds their scores together. |

In the app, `src/lib/signs/segmenter.ts` cuts the camera stream into signs with the same rule as training: a sign starts when a hand rises above 0.85 shoulder widths below the shoulders, and ends 0.4 s after the hands drop, or once they have come to rest on a table. It passes the frames of the sign and the 2 s before it to `sequenceFeatures()`, which trims them exactly as training does. So **signers sign one word at a time and rest their hands between signs**, by their sides, in their lap or on the table.

The **sign check** page (`/check`, `src/components/SignCheck.svelte`) is for testing on real phones: pick one of the test signs, make it, and see what was read. It can save a recording of the tracked points (no video) to send to the developers, which is the only real-camera data the project has so far. `src/lib/signs/testSigns.ts` lists the test signs: everyday signs the held-out model read right both from motion capture and through MediaPipe on rendered video.

### Testing end to end

`ml/mysign/render_video.py` renders MySign recordings with Blender into a video that Chrome can play as its camera, to check the whole chain from MediaPipe to the words shown:

```sh
.venv/bin/python ml/mysign/render_video.py --signer Signer005 --glosses NAME WORK DEAF --out /tmp/signs
chromium --use-fake-device-for-media-stream --use-file-for-fake-video-capture=/tmp/signs/signs.y4m http://localhost:4321/talk
```

The renders show the SMPL-X body, which has its own licence: keep them local.

### Results

Trained on Signer001 to Signer004 and tested on all 1,000 signs of Signer005, whom the model never saw (`evaluate.py`, December 2026). Scores are for the word the app shows:

| Camera | Right first time | Right word in the top 5 |
|---|---|---|
| Straight on | 34% | 56% |
| Random angle, distance and lens, with MediaPipe-like tracking error | 25% | 45% |
| The same, seated, with the hands resting on a table or in the lap between signs | 22% | 40% |

Chance is 0.1%. The model shipped in the app is trained the same way on all five signers. Training on one signer and testing on another gave 7%, and two signers 17%. More signers help a lot, so recordings of real signers are what will improve it most.

The model's confidence is a useful guide. When the top word gets at least 30%, which happens for 1 sign in 7, it is right 67% of the time; below that, 19%. The app marks words below 30% "not sure" and always offers the next four guesses.

**Checking the browser chain.** `render_video.py` renders held-out recordings with Blender, MediaPipe tracks the renders, and the points go through the same features and model. MediaPipe labels each hand by the signer's own side, as training assumes, and its body points work as well as the motion capture's. Its hand points did not, at first: its palm is about 20% shorter than the SMPL-X skeleton's, and its points wander more than the noise training simulated. Training now accounts for both (see `augment.py`). Even so, signs read from the renders score well below the same recordings read from motion capture, because MediaPipe often mistakes the palm for the back of the hand on the smooth grey render. Real hands, with nails and creases, should track better, but only real video can tell. That makes real phone video the most important next test.

### Known limits

- **Five recordings per sign, all motion capture.** Held-out accuracy is an upper bound on what real phone video will give. A test set of real phone video from Deaf BIM signers is the next step, before any accuracy is claimed to users.
- **Signs made low on the body** (for example BELT and FAT, at the waist) may never cross the line that starts a sign, so the app can miss them.
- **Holds.** A hand held still low in signing space for 0.7 s looks like a hand resting on a table, so a sign with a long low hold can be cut in two. About 4% of MySign signs have one.
- **The first sign after the camera starts** can be misread if the hands haven't been resting in view for about a second first.
- **One sign at a time.** Continuous signing needs a different model (Phase 7).
- **No facial expressions** in MySign, so signs that differ only by face can't be told apart.
- **The Malay and English words** in `vocab/glosses.csv` were drafted without a native signer. Some MySign labels are ambiguous (WATCH: look, or wristwatch?), and need checking by BIM signers.
