# Speak To Me

A free, open-source phone web app for the Deaf and hearing communities.

- **Talk:** reads ASL and Malaysian Sign Language (BIM) through the camera and turns them into text and speech, and turns spoken English or Malay into live captions.
- **Learn:** a 3D avatar, animated from motion capture of Deaf signers, teaches signs and checks your practice through the camera.
- **Smart glasses (planned):** Meta camera glasses read signs and speak them in your ear, and display glasses show captions on the lens.

Built with Astro 7, Svelte and three.js (Threlte), and deployed on Railway. Recognition runs entirely in the browser, so camera video never leaves the phone.

## Status

Planning, with the first piece of the training pipeline working: [`ml/mysign/convert.py`](ml/mysign/convert.py) turns the [MySign](https://huggingface.co/datasets/mysigner/MySign) BIM motion-capture dataset into the same hand and body points the app will read from the camera.

## Documents

- [docs/PLAN.md](docs/PLAN.md): architecture, data, training plan and roadmap
- [docs/COMMUNITY.md](docs/COMMUNITY.md): working with Deaf signers and organizations
- [ml/README.md](ml/README.md): the machine learning pipeline
- [CONTRIBUTING.md](CONTRIBUTING.md): how to help

## License

Code is [MIT](LICENSE). Data, avatar clips and models derived from MySign are [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), as MySign requires.
