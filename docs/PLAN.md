# Speak To Me: Plan

Speak To Me is a phone web app for face-to-face conversation between a hearing person and a Deaf signer. The camera reads signing in ASL or Malaysian Sign Language (Bahasa Isyarat Malaysia, BIM) and turns it into text and speech. The hearing person's speech appears as live captions for the signer.

## Expectations

- No system today reliably translates natural, continuous signing. Much of a sign language's grammar is carried by facial expression, body movement and the use of space, not only by hand shapes.
- Version 1 therefore recognizes fingerspelling and a fixed vocabulary of signs well. It shows how confident it is and always offers fallbacks: a phrase board and typing. It grows from there.
- The app is built with Deaf ASL and BIM signers, not only for them. They take part in design, testing and paid data collection.
- The app is a conversation aid, not an interpreter. In medical, legal and other high-stakes settings it says so and points to professional interpreters.

## Decisions so far

| Topic | Decision |
|---|---|
| Sign languages | ASL and BIM |
| Spoken and written languages | English and Bahasa Melayu (assumed, see open questions) |
| Platform | Phone web app, installable as a PWA |
| Framework | Astro 7 |
| Hosting | Railway |
| Direction | Two-way: signs to text and speech, speech to captions |

## Architecture

The camera video never leaves the phone. Hand tracking and sign recognition run in the browser, and the server stays thin. This keeps signers' video private, keeps latency low, and keeps Railway costs small.

### In the browser

1. **Camera.** `getUserMedia` with the front camera at about 640×480 and 30 fps. Camera and microphone access need HTTPS, which Railway's domain provides.
2. **Vision worker.** MediaPipe `HolisticLandmarker` from `@mediapipe/tasks-vision`, running in a Web Worker in `VIDEO` mode. Each frame yields hand, pose and face landmarks. Only the points the model uses are kept: both hands, upper-body pose, and lip and eyebrow points from the face.
3. **Normalization.** Landmarks are centred on the shoulders, scaled by shoulder width, and mirrored for left-handed signers so the dominant hand is always on the same side. The same normalization runs in the training pipeline, with shared test fixtures so the two can't drift apart.
4. **Sign model.** A small 1D-convolution and transformer network over landmark sequences. It is exported to ONNX, quantized to int8, and run with ONNX Runtime Web (WebGPU where available, WASM otherwise). Target size is under 10 MB per sign language.
5. **Decoder.** It detects where a sign starts and ends from hand motion and whether hands are in frame. It keeps the top few predictions, applies a confidence threshold and drops repeats. Fingerspelling mode uses a separate letter model with CTC decoding and a word list for corrections.
6. **Transcript.** Recognized signs appear at once as glosses (for example `ME STORE GO TOMORROW`). After a pause they can be replaced by a composed sentence (see `/api/compose`).
7. **Speech out.** `speechSynthesis` with English (`en-US`) and Malay (`ms-MY`) voices.
8. **Speech in.** The Web Speech API (`SpeechRecognition`, or `webkitSpeechRecognition` on Safari) with `en-US` or `ms-MY`. Where it is missing or the language is unsupported, audio goes to `/api/stt` instead.

### On the server (Astro 7 on Railway)

- `@astrojs/node` in `middleware` mode, mounted in a small custom Node server (`server.mjs`). This lets one process set response headers for every file, serve Astro, and later host WebSockets. Pages are prerendered; API routes are rendered on demand.
- `/api/compose` turns a gloss sequence into a natural English or Malay sentence, for example "I'm going to the store tomorrow." It calls Claude Haiku 5.5 (`claude-haiku-5-5`) for low latency. The raw glosses always stay visible, so a composed sentence never silently changes what was signed.
- `/api/stt` is the fallback speech-to-text route. The provider is chosen in Phase 0 based on Malay quality.
- `/api/health` is Railway's health check.
- `/ws` (Phase 4) relays messages between two phones in a shared room.
- Requests are rate-limited. Conversation content is not stored.

### Headers and static files

Multi-threaded WASM in ONNX Runtime Web is faster with cross-origin isolation: `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. `server.mjs` sets both on every response. Because COEP blocks cross-origin files without the right headers, the MediaPipe WASM, the `.task` model and the ONNX models are self-hosted under `public/` rather than loaded from a CDN. Model files carry a content hash in their name and long cache headers, and a service worker caches them, so recognition keeps working on a weak connection after the first load.

## Repository layout

```
SpeakToMe-/
├─ astro.config.mjs
├─ server.mjs                 # Node entry: headers, Astro handler, later WebSockets
├─ railway.json               # build, start and health check settings
├─ src/
│  ├─ pages/
│  │  ├─ index.astro          # landing and language choice
│  │  ├─ talk.astro           # conversation screen
│  │  └─ api/                 # compose.ts, stt.ts, health.ts
│  ├─ components/             # UI islands
│  ├─ lib/
│  │  ├─ vision/              # camera, worker, landmark normalization
│  │  ├─ recognition/         # ONNX runner, sign boundaries, decoders
│  │  ├─ speech/              # speech-to-text and text-to-speech wrappers
│  │  └─ i18n/                # English and Malay strings
│  └─ middleware.ts
├─ public/
│  ├─ models/                 # versioned *.onnx files and vocabularies
│  ├─ mediapipe/              # WASM files and holistic_landmarker.task
│  └─ manifest.webmanifest
├─ ml/                        # Python training pipeline
│  ├─ datasets/               # download scripts and license notes (data is gitignored)
│  ├─ extract_landmarks.py    # same MediaPipe model as the web app
│  ├─ train.py
│  ├─ export_onnx.py
│  └─ configs/                # asl_fingerspell, asl_isolated, bim_isolated
└─ docs/PLAN.md
```

## Data and models

### Datasets

| Dataset | Language | Contents | License |
|---|---|---|---|
| [Google Isolated Sign Language Recognition](https://www.kaggle.com/competitions/asl-signs) (Kaggle) | ASL | About 94,000 clips of 250 isolated signs, as MediaPipe landmarks | Check the competition data terms |
| [PopSign ASL v1.0](https://signdata.cc.gatech.edu/view/datasets/popsign_v1_0/) | ASL | 250 isolated signs filmed on phone selfie cameras | CC BY 4.0 |
| Google ASL Fingerspelling (Kaggle) | ASL | Fingerspelled phrases as MediaPipe landmarks | Check the competition data terms |
| [ASL Citizen](https://www.microsoft.com/en-us/research/project/asl-citizen/) (Microsoft) | ASL | 83,399 videos of 2,731 signs by 52 signers | Non-commercial research only |
| [BIM-SSD V1 and V2](https://pmc.ncbi.nlm.nih.gov/articles/PMC12915239/) | BIM | V1: 4,858 videos with gloss and translation. V2: continuous signing | Research use only |
| [BIM-SIGN Pose](https://zenodo.org/records/21631884) | BIM | MediaPipe Holistic poses for 117 glosses | Check the Zenodo record |
| [MyWSL2023](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10439288/) | BIM | 3,500 images of 10 static words | Check the paper |

- **BIM has far less data than ASL.** Two answers: pretrain on ASL and fine-tune on BIM (BIM is historically related to ASL), and collect our own BIM data with Deaf signers, paid and with consent, ideally through a Deaf organization such as the Malaysian Federation of the Deaf.
- **Licenses decide what can ship.** If Speak To Me will ever earn money, the research-only and non-commercial datasets can be used for experiments but not for the shipped models.
- **Landmark versions must match.** The Kaggle sets were extracted with an older MediaPipe Holistic. Before training on them, check that their landmark layout matches `HolisticLandmarker`'s output, or re-extract from video where video exists (PopSign, ASL Citizen).

### Collecting our own data

An in-app "Contribute" recorder shows a sign to perform, records landmarks only (never video), and uploads them with explicit consent. The same recorder grows both vocabularies over time.

### Models

- **Fingerspelling:** per-frame hand features, then a sequence model with CTC that outputs letters.
- **Isolated signs:** a window of about 30 to 60 frames, then a 1D-convolution and transformer classifier.
- **Shared backbone** across ASL and BIM, with one output head per language.

### Evaluation

- Signer-independent splits: test signers never appear in training.
- Top-1 and top-5 accuracy, per sign and overall.
- Latency and frame rate on a mid-range Android phone and an iPhone.
- Regular sessions with Deaf ASL and BIM testers in real conversations.

## Conversation screen

- **Table mode (default, one phone).** The phone stands between the two people with the screen and front camera facing the signer. The signer sees live captions of the hearing person's speech, plus what the app understood from their signing so they can correct it. The hearing person hears the translation spoken aloud.
- **Hold mode.** The hearing person points the rear camera at the signer and reads the translation, then taps to turn the screen toward the signer for captions.
- **Two-phone mode (Phase 4).** Each person uses their own phone, joined by scanning a QR code.
- **Always on screen:** confidence, tappable alternative guesses, undo, a phrase board of common phrases, and a keyboard.
- **Readability:** large text, high contrast, adjustable font size, usable in bright light.
- **Language pairs:** ASL with English, and BIM with Malay or English.

## Deploying on Railway

- **Build** with `npm run build`. **Start** with `node server.mjs`, which loads Astro's handler from `dist/server/entry.mjs`.
- **Listen on `0.0.0.0` and `process.env.PORT`.** Railway returns 502 errors otherwise.
- **`railway.json`** holds the build and start commands and the `/api/health` health check.
- **Environment variables:** `ANTHROPIC_API_KEY` for `/api/compose`, and the speech-to-text provider's key if `/api/stt` needs one.
- **HTTPS:** Railway's `*.up.railway.app` domain is HTTPS, which the camera and microphone need. Testing on a real phone during development also needs HTTPS, through a Railway preview deploy or a tunnel.

## Phases

### Phase 0: Spikes (remove the biggest unknowns first)

- Deploy Astro 7 with the Node adapter and `server.mjs` to Railway, and confirm the camera works over HTTPS on a phone.
- Run MediaPipe Holistic in a worker and measure frame rate on a mid-range Android phone and an iPhone. The goal is at least 20 fps.
- Test the Web Speech API with `en-US` and `ms-MY` on Android Chrome and iOS Safari. Malay support on iOS Safari is unconfirmed, so if it fails, choose the `/api/stt` provider.
- Read every dataset license and decide whether the app is commercial.
- Contact Deaf ASL and BIM signers and organizations.

**Done when:** a deployed page draws landmarks over the live camera and shows live captions.

### Phase 1: Conversation shell (useful before any recognition)

- Conversation screen with speech-to-captions, type-to-reply with spoken output, and an English and Malay phrase board.
- PWA install and an offline app shell.

**Done when:** a Deaf person and a hearing person can hold a conversation with captions and typing.

### Phase 2: Fingerspelling

- ASL letter model with CTC decoding and word suggestions.
- BIM fingerspelling. Sources disagree on how closely BIM's manual alphabet follows ASL's, so confirm each handshape with BIM signers before reusing the ASL model.

**Done when:** letter accuracy on unseen signers is measured and meets the target set in Phase 0.

### Phase 3: Isolated signs

- ASL model for 250 signs (Google ISLR and PopSign).
- BIM model pretrained on ASL and fine-tuned on BIM-SIGN Pose plus collected data. Start with about 100 high-value conversational signs: greetings, yes and no, help, thank you, pain, toilet, hospital, numbers, time, family, food.
- Sign boundary detection and the confidence and alternatives UI.
- The consent-based Contribute recorder.

**Done when:** top-5 accuracy on unseen signers is measured, and Deaf testers have used it in real conversations.

### Phase 4: Sentences and two phones

- `/api/compose` for natural English and Malay sentences, with glosses always visible.
- Two-phone rooms over WebSockets.
- Vocabulary growth from collected data.

### Phase 5: Continuous signing (research track)

- Sequence models over continuous landmark streams, using BIM-SSD V2 for research experiments.
- Stays behind a feature flag until it beats the isolated-sign pipeline in real tests.

## Risks

| Risk | Response |
|---|---|
| Accuracy drops across signers, lighting, skin tones and camera angles | Signer-independent evaluation and diverse data collection |
| Too little BIM data | Transfer from ASL and our own collection |
| Dataset licenses | Decide commercial status in Phase 0 |
| Phone performance and battery | Worker thread, lower resolution, adaptive frame rate, quantized models |
| A wrong translation causes harm | Show confidence and raw glosses, and a clear "not an interpreter" notice |
| Privacy | Video stays on the device; contributions are opt-in and landmarks only |

## Open questions

1. Will Speak To Me be free and non-commercial, or commercial? This decides which datasets the shipped models can use.
2. Should captions and speech cover both English and Bahasa Melayu? The plan assumes yes.
3. Are there Deaf ASL or BIM signers who can co-design and test?
4. Which UI framework for the islands: Svelte or React? The plan works with either.
