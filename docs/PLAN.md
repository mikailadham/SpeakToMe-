# Speak To Me: Plan

Speak To Me is a free, open-source, non-commercial phone web app for the Deaf and hearing communities. Anyone can contribute: see [CONTRIBUTING.md](../CONTRIBUTING.md). It does two things:

- **Talk:** face-to-face conversation between a hearing person and a Deaf signer. The camera reads signing in ASL or Malaysian Sign Language (Bahasa Isyarat Malaysia, BIM) and turns it into text and speech. The hearing person's speech appears as live captions for the signer.
- **Learn:** a 3D signing avatar, built with three.js, that teaches signs. Learners can practise in front of the camera and get feedback.

## Expectations

- No system today reliably translates natural, continuous signing. Much of a sign language's grammar is carried by facial expression, body movement and the use of space, not only by hand shapes.
- Version 1 of Talk therefore recognizes fingerspelling and a fixed vocabulary of signs well. It shows how confident it is and always offers fallbacks: a phrase board and typing. It grows from there.
- Signing avatars are often criticized by Deaf people as stiff and missing facial grammar. Learn uses motion captured from Deaf native signers, and Deaf reviewers check the animations before they ship.
- The app is built with Deaf ASL and BIM signers, not only for them. See [COMMUNITY.md](COMMUNITY.md).
- The app is a conversation aid, not an interpreter. In medical, legal and other high-stakes settings it says so and points to professional interpreters.

## Decisions

| Topic | Decision |
|---|---|
| Purpose | Free, non-commercial and open source, for community use |
| Licenses | Code: MIT. Data, avatar clips and models derived from MySign: CC BY-NC-SA 4.0 |
| Sign languages | ASL and BIM |
| First training data | BIM: MySign. ASL: PopSign (MySign has no ASL) |
| Spoken and written languages | English and Bahasa Melayu |
| Platform | Phone web app, installable as a PWA. Native iOS and Android builds (Capacitor) add smart glasses support |
| Smart glasses | Meta camera glasses first, then captions on display glasses, then Android XR. See [Smart glasses](#smart-glasses) |
| Framework | Astro 7 with Svelte 5 islands |
| 3D | three.js through Threlte (`@threlte/core`, `@threlte/extras`) |
| Hosting | Railway |
| Direction | Two-way: signs to text and speech, speech to captions |

## Architecture

The camera video never leaves the phone. Hand tracking, sign recognition and avatar rendering all run in the browser, and the server stays thin. This keeps signers' video private, keeps latency low, and keeps Railway costs small.

### Talk, in the browser

1. **Camera.** `getUserMedia` with the front camera at about 640×480 and 30 fps. Camera and microphone access need HTTPS, which Railway's domain provides.
2. **Vision worker.** MediaPipe `HolisticLandmarker` from `@mediapipe/tasks-vision`, running in a Web Worker in `VIDEO` mode. Each frame yields hand, pose and face landmarks. Only the points the model uses are kept: both hands, upper-body pose, and lip and eyebrow points from the face.
3. **Normalization.** Landmarks are centred on the shoulders, scaled by shoulder width, and mirrored for left-handed signers so the dominant hand is always on the same side. The same normalization runs in the training pipeline, with shared test fixtures so the two can't drift apart.
4. **Sign model.** A small 1D-convolution and transformer network over landmark sequences, about a million weights stored as float16 (2 MB). It runs in plain TypeScript (`src/lib/signs/model.ts`), checked against PyTorch by shared fixtures: ONNX Runtime Web would add a 15 MB download for a network this small. Larger models later can move to ONNX Runtime Web with WebGPU.
5. **Decoder.** It detects where a sign starts and ends from hand motion and whether hands are in frame. It keeps the top few predictions, applies a confidence threshold and drops repeats. Fingerspelling mode uses a separate letter model with CTC decoding and a word list for corrections.
6. **Transcript.** Recognized signs appear at once as glosses (for example `ME STORE GO TOMORROW`). After a pause they can be replaced by a composed sentence (see `/api/compose`).
7. **Speech out.** `speechSynthesis` with English (`en-US`) and Malay (`ms-MY`) voices.
8. **Speech in.** The Web Speech API (`SpeechRecognition`, or `webkitSpeechRecognition` on Safari) with `en-US` or `ms-MY`. Where it is missing or the language is unsupported, audio goes to `/api/stt` instead.

### Learn, in the browser

- **Avatar.** A rigged humanoid in VRM format, loaded with `@pixiv/three-vrm` inside a Threlte scene. VRM avatars have full finger bones and facial expression blendshapes, both of which signing needs. The avatar is made for this project (for example in VRoid Studio), so its license is ours.
- **Sign clips.** Each sign is a short animation clip of bone rotations, loaded on demand. Clips come from motion capture of Deaf signers (see [Data and models](#data-and-models)), converted offline and retargeted to the avatar's skeleton.
- **Viewer controls.** Play, loop, slow motion (0.25× to 1×), orbit the camera, close-up on the hands, and a mirror toggle so the learner can copy the avatar like a reflection.
- **Practice.** The learner signs to the camera. The Talk recognizer checks the sign, and the learner's hand landmarks are drawn over a ghost of the reference so differences in handshape, position and movement are visible.
- **Lessons.** Signs grouped into topics (greetings, family, numbers, food, emergencies) in both BIM and ASL. Progress is stored on the device.
- **Islands.** The 3D view is a Svelte island with `client:only="svelte"`, since WebGL needs the browser. The rest of each Learn page is prerendered, so the dictionary pages load fast and can be found by search engines.

### On the server (Astro 7 on Railway)

- `@astrojs/node` in `middleware` mode, mounted in a small custom Node server (`server.mjs`). This lets one process set response headers for every file, serve Astro, and later host WebSockets. Pages are prerendered; API routes are rendered on demand.
- `/api/compose` turns a gloss sequence into a natural English or Malay sentence, for example "I'm going to the store tomorrow." It calls Claude Haiku 5.5 (`claude-haiku-5-5`) for low latency. The raw glosses always stay visible, so a composed sentence never silently changes what was signed.
- `/api/stt` is the fallback speech-to-text route. The provider is chosen in Phase 0 based on Malay quality.
- `/api/health` is Railway's health check.
- `/ws` (Phase 6) relays messages between two phones in a shared room.
- Requests are rate-limited. Conversation content is not stored.

### Headers and static files

Multi-threaded WASM (for MediaPipe, and ONNX Runtime Web if larger models need it) is faster with cross-origin isolation: `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. `server.mjs` sets both on every response. Because COEP blocks cross-origin files without the right headers, the MediaPipe WASM, the `.task` model, the sign models, the avatar and the sign clips are all self-hosted under `public/` rather than loaded from a CDN. These files carry a content hash in their name and long cache headers, and a service worker caches them, so recognition and saved lessons keep working on a weak connection.

## Repository layout

```
SpeakToMe-/
├─ astro.config.mjs
├─ server.mjs                 # Node entry: headers, Astro handler, later WebSockets
├─ railway.json               # build, start and health check settings
├─ capacitor.config.ts        # native iOS and Android builds, for smart glasses
├─ ios/, android/             # generated Capacitor projects
├─ plugins/glasses/           # native plugin: Meta toolkit, native MediaPipe, glasses display
├─ scripts/fetch-assets.mjs   # copies MediaPipe's WASM and downloads its model into public/
├─ src/
│  ├─ pages/
│  │  ├─ index.astro          # landing and language choice (English)
│  │  ├─ talk.astro           # conversation screen (English)
│  │  ├─ check.astro          # sign check: try signs, save a recording of tracked points
│  │  ├─ ms/                  # the same pages in Bahasa Melayu
│  │  ├─ learn/               # lesson list and one page per sign
│  │  └─ api/                 # health.ts; later compose.ts, stt.ts
│  ├─ components/             # Svelte islands
│  │  └─ avatar/              # Threlte scene, VRM loader, clip player
│  ├─ lib/
│  │  ├─ vision/              # camera, worker, landmark normalization
│  │  ├─ signs/               # features, sign boundaries, the classifier, sign check recordings
│  │  ├─ speech/              # speech-to-text and text-to-speech wrappers
│  │  ├─ avatar/              # clip format, retarget maps, practice comparison
│  │  └─ i18n/                # English and Malay strings
│  ├─ content/                # lesson and sign metadata (Astro content collections)
│  └─ middleware.ts
├─ public/
│  ├─ models/bim/             # sign model: model.json (signs, words, shapes) and model.bin
│  ├─ mediapipe/              # WASM files and holistic_landmarker.task
│  ├─ avatar/                 # the project's VRM avatar
│  ├─ signs/                  # compressed animation clips, one per sign
│  └─ manifest.webmanifest
├─ ml/                        # Python pipeline (see ml/README.md)
│  ├─ mysign/                 # MySign FBX to landmarks, and plots (done)
│  ├─ popsign/                # PopSign video to landmarks, same MediaPipe model as the app
│  ├─ signs/                  # features, augmentation, model, train.py, export.py (done for BIM)
│  ├─ avatar/                 # headless Blender scripts: FBX to clips, retargeting
│  └─ data/                   # downloads and generated data (gitignored)
├─ docs/
│  ├─ PLAN.md
│  └─ COMMUNITY.md
├─ CONTRIBUTING.md
└─ LICENSE                    # MIT, for the code
```

## Data and models

### Datasets for recognition (Talk)

| Dataset | Language | Contents | License |
|---|---|---|---|
| [Google Isolated Sign Language Recognition](https://www.kaggle.com/competitions/asl-signs) (Kaggle) | ASL | About 94,000 clips of 250 isolated signs, as MediaPipe landmarks | Check the competition data terms |
| [PopSign ASL v1.0](https://signdata.cc.gatech.edu/view/datasets/popsign_v1_0/) | ASL | 250 isolated signs filmed on phone selfie cameras | CC BY 4.0 |
| Google ASL Fingerspelling (Kaggle) | ASL | Fingerspelled phrases as MediaPipe landmarks | Check the competition data terms |
| [ASL Citizen](https://www.microsoft.com/en-us/research/project/asl-citizen/) (Microsoft) | ASL | 83,399 videos of 2,731 signs by 52 signers | Non-commercial research only |
| [BIM-SSD V1 and V2](https://pmc.ncbi.nlm.nih.gov/articles/PMC12915239/) | BIM | V1: 4,858 videos with gloss and translation. V2: continuous signing | Research use only |
| [BIM-SIGN Pose](https://zenodo.org/records/21631884) | BIM | MediaPipe Holistic poses for 117 glosses | Check the Zenodo record |
| [MyWSL2023](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10439288/) | BIM | 3,500 images of 10 static words | Check the paper |

### Datasets for the avatar (Learn)

| Dataset | Language | Contents | License |
|---|---|---|---|
| [MySign](https://huggingface.co/datasets/mysigner/MySign) | BIM | Motion capture of 1,000 glosses, 5,000 samples, by five Deaf native signers. FBX files on an SMPL-X skeleton | CC BY-NC-SA 4.0 |
| [3D-LEX v1.0](https://arxiv.org/abs/2409.01901) | ASL (and Sign Language of the Netherlands) | Motion capture of 1,000 ASL signs, about one recording per sign, with hand gloves and face tracking | CC BY 4.0 (check the download's own terms) |

### Licensing

- **Non-commercial is not the same as research.** Speak To Me is free and non-commercial, which fits PopSign, 3D-LEX and MySign. ASL Citizen and BIM-SSD are limited to research. They can be used for experiments, and before shipping a model trained on them we email the authors and ask for permission for a free community app.
- **MySign is share-alike.** Landmarks, avatar clips and models derived from MySign are published under CC BY-NC-SA 4.0 with credit to its authors. The app's code is MIT.
- **SMPL-X is separate.** Each MySign file includes an SMPL-X body mesh, which has its own restrictive license. We use it offline only, to locate fingertips and facial points, and retarget the motion onto our own VRM avatar. The SMPL-X mesh is never shipped.
- **Social media is not a dataset.** Videos from TikTok, YouTube or the BIM Sign Bank are not downloaded for training or animation without written permission from their owners.

### Notes

- **BIM has far less recognition data than ASL.** MySign gives a start (see the [training plan](#training-plan)). Beyond that: pretrain on ASL and fine-tune on BIM (BIM is historically related to ASL), and collect our own BIM data with Deaf signers who consent, ideally through a Deaf organization.
- **Landmark versions must match.** The Kaggle sets were extracted with an older MediaPipe Holistic. Before training on them, check that their landmark layout matches `HolisticLandmarker`'s output, or re-extract from video where video exists (PopSign, ASL Citizen).

### Collecting our own data

An in-app "Contribute" recorder shows a sign to perform, records landmarks only (never video), and uploads them with explicit consent. Contributors can see and delete what they gave.

### Models

- **Fingerspelling:** per-frame hand features, then a sequence model with CTC that outputs letters.
- **Isolated signs:** a window of about 30 to 60 frames, then a 1D-convolution and transformer classifier.
- **Shared backbone** across ASL and BIM, with one output head per language.

### Training plan

MySign comes first for BIM. MySign has no ASL, so ASL recognition starts from PopSign, which is real phone-camera video under CC BY 4.0.

**BIM from MySign.** The converter is done: `ml/mysign/convert.py` turns each recording into the same hand and body points MediaPipe reports from a camera (see [ml/README.md](../ml/README.md)). What the conversion showed:

- 5 Deaf signers × 1,000 signs, one recording each: five examples per sign.
- All five recordings are fitted to the same standard body, so body size never varies.
- Each clip starts with the arms resting and stops mid-sign, before the hands come down.
- No facial expressions and no fingerspelling alphabet (numbers one to ten are included).

The steps:

1. Convert all 5,000 recordings (about 75 minutes on 4 cores; the 150 GB download is streamed one file at a time).
2. Trim the resting frames at the start and end of each clip.
3. Make the clean motion capture look like a phone camera's output, with fresh random variations every epoch:
   - a virtual camera at random height, distance and angle (up to about 30° to the side), with points projected the way MediaPipe reports them. This includes an eye-level camera that moves with the head, like smart glasses worn by the person watching;
   - random arm, hand and finger lengths, since all five signers share one body;
   - MediaPipe-like noise and jitter, and frames where a hand goes missing;
   - signing speed from 0.8× to 1.25×;
   - mirroring, for left-handed signers.
4. Train the 1D-convolution and transformer classifier on all 1,000 signs.
5. Evaluate by holding out one signer at a time: train on four, test on the fifth, five times over.
6. Test on real phone video of Deaf BIM signers before claiming any accuracy.
7. Ship only signs that do well on real video, starting with the most useful ones.

With five examples per sign and no real camera data in training, the first model will do worse on real phones than in held-out testing. It is a starting point; recordings from the Contribute recorder improve it.

**ASL from PopSign.** 250 signs filmed by many signers on phone selfie cameras. It needs no camera simulation. Landmarks are extracted with the same `HolisticLandmarker` model the app uses.

**Learn clips.** MySign for BIM and 3D-LEX for ASL. 3D-LEX has about one recording per sign: enough for the avatar, too few for recognition.

**Fingerspelling.** ASL: the Google ASL Fingerspelling set (check its terms). BIM: needs its own recordings, once BIM signers confirm the handshapes.

### Avatar clip pipeline

1. A headless Blender script imports each MySign FBX file.
2. It retargets the motion from the SMPL-X skeleton to the VRM humanoid skeleton, fingers included.
3. It exports a compact clip: bone rotations at 30 fps, quantized. MySign has no facial expressions, so BIM clips start with a neutral face. Facial grammar needs another source later, such as face tracking of Deaf signers who consent.
4. A Deaf reviewer approves each clip before it ships. Rejected clips are listed with the reason.

### Evaluation

- Signer-independent splits: test signers never appear in training.
- Top-1 and top-5 accuracy, per sign and overall.
- Latency and frame rate on a mid-range Android phone and an iPhone, for both recognition and avatar rendering.
- Regular sessions with Deaf ASL and BIM testers in real conversations and lessons.

## Screens

### Talk

- **Table mode (default, one phone).** The phone stands between the two people with the screen and front camera facing the signer. The signer sees live captions of the hearing person's speech, plus what the app understood from their signing so they can correct it. The hearing person hears the translation spoken aloud.
- **Hold mode.** The hearing person points the rear camera at the signer and reads the translation, then taps to turn the screen toward the signer for captions.
- **Two-phone mode (Phase 6).** Each person uses their own phone, joined by scanning a QR code.
- **Always on screen:** confidence, tappable alternative guesses, undo, a phrase board of common phrases, and a keyboard.
- **Language pairs:** ASL with English, and BIM with Malay or English.

### Learn

- A dictionary you can search in English and Malay, and lessons grouped by topic.
- Each sign page has the avatar, the gloss, its meaning in English and Malay, and a Practice button.
- From Talk, tapping a recognized sign opens its Learn page, so hearing users can learn the signs they see.

### Both

- Large text, high contrast, adjustable font size, usable in bright light.
- Interface in English and Bahasa Melayu.

## Smart glasses

Glasses suit both people in a conversation. A hearing person wearing camera glasses sees the signer from their own point of view and hears the translation privately. A Deaf person wearing display glasses reads captions without looking down at a phone.

### What the glasses allow (December 2026)

- **Meta camera glasses** (Ray-Ban Meta, Oakley Meta). Meta's Wearables Device Access Toolkit 1.0 (rolling out from 30 September 2026) gives iOS and Android apps the glasses' camera stream, microphone, audio and motion sensors. Ray-Ban Meta Gen 3, Ray-Ban Meta Optics Gen 2, Oakley Meta HSTN and Oakley Meta Vanguard went on sale in Malaysia on 20 October 2026. Two things to confirm: the toolkit's FAQ lists Ray-Ban Meta Gen 1 and Gen 2 but not Gen 3, and its full capabilities are limited to countries Meta supports for AI glasses.
- **Meta Ray-Ban Display.** Two developer paths, both in developer preview: the same toolkit can draw text, images, lists and buttons on the lens, and "Web Apps" are plain HTML, CSS and JavaScript added by URL. Web Apps get Neural Band gestures, motion data, phone GPS and local storage; Meta's pages don't say whether they get the microphone, camera or network access. The Display was not part of the Malaysian launch.
- **Android XR glasses.** Apps run on the phone and reach the glasses' camera and display through Jetpack XR's "projected context", with Jetpack Compose Glimmer for display UI. Audio glasses were due in late 2026 and display glasses after.
- **Publishing.** Meta toolkit apps can be shared with up to 100 testers through release channels, and Web Apps through password-protected URLs. Public publishing is announced as "soon".

The toolkit is a native iOS and Android SDK, so a web page can't use it. Glasses support therefore needs a native app.

### How it fits

The web app is wrapped with **Capacitor** into iOS and Android apps, so the same Svelte code runs on the web, in the native apps and on the glasses path. A native plugin (`plugins/glasses/`) does the work only native code can:

1. **Camera.** It receives the glasses' video stream through Meta's toolkit.
2. **Landmarks.** It runs MediaPipe's `HolisticLandmarker` natively on each frame, with the same `.task` model as the browser, and passes only the landmarks to the web code. Landmarks are tiny, so the bridge stays fast and video never enters the web layer.
3. **Recognition.** The existing recognizer and decoder take the landmarks exactly as they do from the phone camera, so there is one sign model for every camera source. Shared test fixtures check that native and browser MediaPipe produce the same landmarks.
4. **Sound.** Spoken translations play through the glasses' open-ear speakers, so only the wearer hears them.
5. **Listening.** The glasses' microphone feeds speech-to-text for captions.
6. **Display.** On Ray-Ban Display, captions and recognized signs go to the lens through the toolkit's display components. A Web App at `/glasses` is tried too, which would need no native code if Web Apps can open a network connection.

### Conversations with glasses

- **Hearing person in camera glasses, Deaf person with a phone.** The glasses watch the signer and speak the translation into the wearer's ear. The phone, on a stand facing the signer, shows captions of the wearer's speech.
- **Deaf person in display glasses.** Captions of the hearing person appear on the lens. The glasses' own camera faces away from the wearer, so their signing is read by the phone on a stand, or by the other person's camera glasses in two-phone mode.
- **Both in glasses.** Each pair of glasses joins the same two-phone room (Phase 6) through its paired phone.

Meta's Ray-Ban Display already has built-in live captions. Speak To Me adds Malay captions (if Meta's don't cover Malay), the signer's recognized signs in the same transcript, and sign-to-speech for the hearing person.

### Things that differ from a phone

- **Viewpoint.** The camera sits at eye level and moves with the head. The training plan's camera simulation includes this viewpoint, and the test set needs real glasses footage.
- **Frame rate and quality.** Glasses stream lower resolution than a phone. Earlier reports put it at 720p and up to 30 fps; to be measured.
- **Battery and heat.** Streaming video drains glasses quickly. Recognition runs only while the wearer has Talk open, with a clear start and stop.
- **Consent.** Meta's glasses show a capture light, but the signer should still be asked before the camera is used. Video is processed on the phone and never stored.

## Deploying on Railway

- **Build** with `npm run build`. **Start** with `node server.mjs`, which loads Astro's handler from `dist/server/entry.mjs`.
- **Listen on `0.0.0.0` and `process.env.PORT`.** Railway returns 502 errors otherwise.
- **`railway.json`** holds the build and start commands and the `/api/health` health check.
- **Environment variables:** `ANTHROPIC_API_KEY` for `/api/compose`, and the speech-to-text provider's key if `/api/stt` needs one.
- **HTTPS:** Railway's `*.up.railway.app` domain is HTTPS, which the camera and microphone need. Testing on a real phone during development also needs HTTPS, through a Railway preview deploy or a tunnel.
- **Large files:** if the sign clips and models grow past what is comfortable in Git, move them to object storage behind the same domain so cross-origin isolation still works.

## Phases

The app track (Phases 1 and 6), the machine learning track (Phases 2 to 5) and the [glasses track](#glasses-track) can run side by side, with different contributors on each.

### Phase 0: Spikes (remove the biggest unknowns first)

- **Built:** Astro 7 with Svelte, the Node adapter and `server.mjs`, with cross-origin isolation headers, `railway.json` and a health check. Tested locally.
- **Done:** deployed to Railway; hand tracking works over HTTPS on a phone.
- **Built:** MediaPipe Holistic draws hand and body landmarks over the camera, on the main thread for now. **To do:** measure frame rate on a mid-range Android phone and an iPhone (goal: at least 20 fps), and move tracking into a Web Worker if typing or captions stutter.
- Test the Web Speech API with `en-US` and `ms-MY` on Android Chrome and iOS Safari. Malay support on iOS Safari is unconfirmed, so if it fails, choose the `/api/stt` provider.
- Avatar spike: retarget one MySign recording to a VRM avatar and play it in Threlte on a phone. Check that the fingers are accurate.
- **Done:** MySign conversion. `ml/mysign/convert.py` reads the FBX files and writes MediaPipe-style landmarks for all 5,000 recordings.
- Contact the Deaf organizations and creators in [COMMUNITY.md](COMMUNITY.md).

**Done when:** a deployed page draws landmarks over the live camera, shows live captions, and plays one BIM sign on the avatar.

### Phase 1: Talk shell (useful before any recognition)

- **Built:** conversation screen with live captions (Web Speech API, restarting itself after pauses and paused while the app speaks), type-to-reply and 16 quick phrases spoken aloud (falling back to an Indonesian voice for Malay), a transcript, adjustable caption size, and the interface in English and Bahasa Melayu.
- **Built:** web app manifest and icons, so the app can be added to the home screen.
- **To do:** a service worker for an offline app shell.
- **To do:** a native Malay speaker reviews the interface text and phrases.

**Done when:** a Deaf person and a hearing person can hold a conversation with captions and typing.

### Phase 2: MySign pipeline and Learn (BIM)

- **Built:** all 5,000 MySign recordings converted to landmarks (about 80 minutes on 4 cores, no failures).
- Avatar clip pipeline for all 1,000 signs, with Deaf review.
- Dictionary, sign pages and topic lessons in BIM.

**Done when:** at least 100 reviewed BIM signs are live with lessons.

### Phase 3: BIM sign recognition from MySign

- **Built:** camera simulation and augmentation (`ml/signs/augment.py`), and training on all 1,000 signs, following the [training plan](#training-plan).
- **Built:** held-out-signer evaluation (results in [ml/README.md](../ml/README.md#results)). **To do:** a real phone-video test set recorded with Deaf BIM signers.
- **Built:** export for the browser, sign boundary detection, and the confidence and alternatives UI in Talk, with English and Malay words for every sign. **To do:** BIM signers check the words in `ml/signs/vocab/glosses.csv`.
- **Built:** seated signers: training puts the hands on a table or in the lap between signs, and the app tells hands resting on a table from hands signing. The Sign check page (`/check`) tests the best-known signs on a real phone and saves the tracked points, with no video, for the developers. **To do:** use those recordings to measure and close the gap between motion capture and real cameras.
- **To do:** measure on mid-range phones; if tracking is too slow for signs, move it into a Web Worker.
- Practice mode in Learn, using the same recognizer.
- The consent-based Contribute recorder, so real recordings can improve the model.

**Done when:** accuracy on real phone video is measured, and Deaf testers have used it in real conversations.

### Phase 4: ASL

- ASL recognition from PopSign (250 signs), sharing the backbone with BIM.
- ASL Learn clips from 3D-LEX, if its format suits.

**Done when:** ASL accuracy on unseen signers is measured and ASL lessons are live.

### Phase 5: Fingerspelling

- ASL letter model with CTC decoding and word suggestions.
- BIM fingerspelling. Sources disagree on how closely BIM's manual alphabet follows ASL's, and MySign doesn't include it, so this needs BIM signers to confirm handshapes and record examples.

**Done when:** letter accuracy on unseen signers is measured.

### Phase 6: Sentences and two phones

- `/api/compose` for natural English and Malay sentences, with glosses always visible.
- Two-phone rooms over WebSockets.
- Vocabulary growth from collected data.

### Phase 7: Continuous signing (research track)

- Sequence models over continuous landmark streams, using BIM-SSD V2 for research experiments.
- Stays behind a feature flag until it beats the isolated-sign pipeline in real tests.

### Glasses track

Runs alongside the other phases. Each step needs the phase named in brackets.

1. **Native shell (after Phase 1).** Capacitor iOS and Android builds of the web app, with Talk working the same as in the browser.
2. **Camera glasses spike (after Phase 1).** Stream Ray-Ban Meta video through Meta's toolkit, run native MediaPipe, and pass landmarks to the web code. Measure frame rate, delay and battery drain, and play spoken output through the glasses.
3. **Signs from glasses (after Phase 3).** Recognize BIM signs from the glasses camera, test with Deaf signers, and add real glasses footage to the test set.
4. **Captions on display glasses (after Phase 1, once a Ray-Ban Display is available).** Show captions and recognized signs on the lens through the toolkit, and test whether a `/glasses` Web App can do the same.
5. **Testers.** Share builds with up to 100 testers through Meta's release channels until public publishing opens.
6. **Android XR (when display glasses ship).** The same plugin approach through Jetpack XR's projected context.

**Done when:** a hearing person wearing Ray-Ban Meta glasses hears BIM signs spoken in their ear during a real conversation with a Deaf tester.

## Risks

| Risk | Response |
|---|---|
| Only five recordings per BIM sign, all on one body shape | Camera simulation, body-proportion augmentation, ASL pretraining, and real recordings from the Contribute recorder |
| Motion capture is cleaner than phone video, so test scores flatter the model | Judge accuracy only on real phone video of Deaf signers |
| Accuracy drops across signers, lighting, skin tones and camera angles | Signer-independent evaluation and diverse data collection |
| Avatar signs look wrong or stiff, and MySign has no facial expressions | Motion capture from Deaf signers, retargeting checks, Deaf review before release, facial data added later |
| Dataset licenses | Ask research-only dataset authors for permission; keep license notes per dataset |
| No Deaf collaborators yet | Outreach in Phase 0 (see COMMUNITY.md); don't ship Talk or Learn without Deaf testing |
| Phone performance and battery | Worker thread, lower resolution, adaptive frame rate, quantized models and clips |
| A wrong translation causes harm | Show confidence and raw glosses, and a clear "not an interpreter" notice |
| Privacy | Video stays on the device; contributions are opt-in and landmarks only |
| Glasses SDKs change fast, and public publishing isn't open yet | Keep the phone web app the main product and glasses an add-on; isolate glasses code in one plugin |
| Glasses features vary by country and model | Confirm Malaysian support and Ray-Ban Meta Gen 3 support before buying hardware for testing |
| People are uneasy about being filmed by glasses | Ask before using the camera, rely on the glasses' capture light, never store video |

## Open questions

1. Is there a budget to pay Deaf testers and reviewers for their time? If not, what can be offered instead (credit, vouchers, a say in the project's direction)?
2. Who will record the first real phone-video BIM test set? Until Deaf signers join, real-world accuracy can't be measured.
3. Which glasses will be used for testing? Ray-Ban Meta Gen 3 is sold in Malaysia from RM2,119. A Ray-Ban Display, for captions, isn't sold in Malaysia yet.
4. Is a Mac available? Building the iOS app needs Xcode, which only runs on macOS. The Android build works on any computer.
