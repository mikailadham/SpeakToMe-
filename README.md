# Speak To Me

A free, open-source phone web app for the Deaf and hearing communities.

- **Talk:** reads ASL and Malaysian Sign Language (BIM) through the camera and turns them into text and speech, and turns spoken English or Malay into live captions.
- **Learn:** a 3D avatar, animated from motion capture of Deaf signers, teaches signs and checks your practice through the camera.
- **Smart glasses (planned):** Meta camera glasses read signs and speak them in your ear, and display glasses show captions on the lens.

Built with Astro 7, Svelte and three.js (Threlte), and deployed on Railway. Recognition runs entirely in the browser, so camera video never leaves the phone.

## Status

The first version of **Talk** works:

- Live captions of speech, in Bahasa Melayu or English
- Typed replies and quick phrases spoken aloud
- **BIM sign reading, early version:** sign one word at a time and the app shows the word, with other guesses to pick from, then says the words aloud. It knows the 1,000 signs in [MySign](https://huggingface.co/datasets/mysigner/MySign) and has only been trained on motion capture. Tested on a signer it never saw, its first guess was right about 1 time in 3, and the right word was among its five guesses about half the time ([details](ml/README.md#sign-recognition-bim)). Real phone video will do worse: the **Sign check** page (`/check`) tries the signs it knows best and saves a recording of the tracked points, with no video, to send to the developers. ASL comes later.
- The camera with hand and body tracking drawn on top
- Interface in English (`/`) and Bahasa Melayu (`/ms/`)

The training pipeline is in [`ml/`](ml/README.md): it turns the MySign BIM motion-capture dataset into the same hand and body points the app reads from the camera, and trains the sign classifier on them.

## Run it locally

You need Node.js 22.12 or newer.

```sh
npm install
npm run dev          # http://localhost:4321
```

`npm run dev` and `npm run build` first fetch MediaPipe's runtime and its 14 MB hand-tracking model into `public/mediapipe/`.

| Command | What it does |
|---|---|
| `npm test` | Unit tests |
| `npm run check` | Type checks |
| `npm run build` then `npm start` | Production build and server, as on Railway |

Browsers only allow the camera and microphone on `localhost` or over HTTPS. To try it on a phone, deploy it or use an HTTPS tunnel.

Captions use the browser's speech recognition: Chrome on Android and desktop, and Safari on iPhone. Firefox doesn't support it yet; the app says so.

## Deploy on Railway

1. In Railway, create a project from this GitHub repository.
2. Railway reads [`railway.json`](railway.json): it builds with `npm run build`, starts with `npm start`, and checks `/api/health`.
3. In the service's settings, under Networking, generate a domain. Railway serves it over HTTPS, which the camera and microphone need.

No environment variables are needed yet.

## Documents

- [docs/PLAN.md](docs/PLAN.md): architecture, data, training plan and roadmap
- [docs/COMMUNITY.md](docs/COMMUNITY.md): working with Deaf signers and organizations
- [ml/README.md](ml/README.md): the machine learning pipeline
- [CONTRIBUTING.md](CONTRIBUTING.md): how to help

## License

Code is [MIT](LICENSE). Data, avatar clips and models derived from MySign, including the sign model in [`public/models/bim/`](public/models/bim/), are [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), as MySign requires.
