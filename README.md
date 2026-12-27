# Voice Lab

An installable web app for testing how well Whisper speech models work offline, in Norwegian and English.

App: https://eirikese.github.io/voice-lab/

- **Record**: transcribe with one model, or run an accuracy test on every model you have turned on.
- **Recordings**: play the audio, correct the reference text, and see each model's mistakes.
- **Scores**: word error rate per model across all recordings, with CSV export.
- **Models**: download local models once, or add your own key for an online model.

## How it works

Local models run in the browser with [Transformers.js](https://github.com/huggingface/transformers.js), on the GPU through WebGPU when there is one and otherwise on the CPU. Weights come from Hugging Face the first time and are then read from the browser's cache.

Recordings, results and API keys stay in the browser (IndexedDB). There is no server. Online models are called directly from the browser with your own key, and only when you turn them on.

Every model gets the same 16 kHz mono audio. Word error rate is (substituted + missing + added words) / words in the reference, ignoring case and punctuation. Numbers are compared as written, so "10" and "ti" count as different. Until you check the reference, it is the online model's draft, and scores show agreement with that model rather than accuracy.

Whisper uses one language per recording. With detection on, the app picks Norwegian or English from the first 30 seconds.

## Development

There is no build step. Serve the folder over HTTP and open it. Run the scoring tests with `node --test test/*.mjs`. When you change a file listed in `sw.js`, raise the number in `APP` so installed copies update.

## Third-party files

`vendor/` holds Transformers.js 4.3.2 (Apache 2.0) and ONNX Runtime Web (MIT). `fonts/` holds Bricolage Grotesque and Commissioner (SIL OFL). `sample/jfk.wav` is a public domain excerpt of John F. Kennedy's 1961 inaugural address.
