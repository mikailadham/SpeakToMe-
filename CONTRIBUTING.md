# Contributing to Speak To Me

Thank you for helping. Speak To Me is a free, open-source app for conversation between Deaf and hearing people, and for learning sign language. It covers ASL and Malaysian Sign Language (BIM).

## Ways to help

- **Deaf signers (ASL or BIM).** Your knowledge is the most valuable contribution. Tell us what is useful, test early versions, check whether the avatar signs correctly, or record signs for training. See [docs/COMMUNITY.md](docs/COMMUNITY.md). On questions about signing, Deaf contributors have the final say.
- **Web developers.** The app is built with Astro 7, Svelte 5 and three.js (Threlte), and runs on Railway.
- **Machine learning.** Landmark pipelines, sign recognition models and avatar animation. Start with [ml/README.md](ml/README.md).
- **Translators.** The interface is in English and Bahasa Melayu.
- **Accessibility and design.** Readability, contrast, and layouts that work in real conversations.

Read [docs/PLAN.md](docs/PLAN.md) for the architecture and roadmap before starting something large, and open an issue first so work isn't duplicated.

## Getting started

- **Web app:** see [Run it locally](README.md#run-it-locally). Before opening a pull request, run `npm test`, `npm run check` and `npm run build`.
- **Machine learning:** see [ml/README.md](ml/README.md).
- **Interface text:** all English and Malay strings are in [`src/lib/i18n/index.ts`](src/lib/i18n/index.ts), and the quick phrases in [`src/lib/conversation.ts`](src/lib/conversation.ts). Native Malay speakers are especially welcome to review them.
- **Sign words:** the English and Malay word shown and spoken for each BIM sign is in [`ml/signs/vocab/glosses.csv`](ml/signs/vocab/glosses.csv). BIM signers can tell us where a word doesn't match what the sign means. After changing it, rerun `ml/signs/export.py` so the app picks it up.

## Licenses

| What | License |
|---|---|
| Code | [MIT](LICENSE) |
| Data, avatar clips and models derived from MySign | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), as MySign requires |
| Other datasets | Their own licenses; see [docs/PLAN.md](docs/PLAN.md#datasets-for-recognition-talk) |

By contributing, you agree that your code is released under the MIT license and your data contributions under CC BY-NC-SA 4.0.

## Ground rules

- **Never add data you don't have the rights to.** Don't download videos from TikTok, YouTube, the BIM Sign Bank or elsewhere to train models or make animations without written permission. Pull requests with such data will be closed.
- **Camera video stays on the user's device.** Don't add code that uploads or stores video.
- **Consent for every recording.** Sign recordings come only from people who agreed, store landmarks only, and can be deleted on request.
- **Respectful language.** Say "Deaf" or "Deaf and hard of hearing", not "deaf and mute" or "deaf-mute". In Malay, "Pekak" or "orang Pekak".
- **Be kind.** Disagree about ideas, not people. Harassment of any kind is not tolerated.

## Pull requests

- Keep each pull request to one change, and explain what it does and why.
- Add tests for anything that transforms landmarks. The browser and the training pipeline must process landmarks identically.
- Never commit datasets, training checkpoints or secrets. `ml/data/` is gitignored for this reason. The one exception is the browser model in `public/models/`: change it only through `ml/signs/export.py`, which also updates the test fixtures that check it.
