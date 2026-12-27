import { env, pipeline, Tensor } from '../vendor/transformers.min.js';

env.allowLocalModels = false;   // models come from Hugging Face once, then from the browser cache
env.useWasmCache = false;       // the service worker already keeps the runtime
const base = new URL('../vendor/', import.meta.url).href;
let asr, model;
postMessage({ type: 'ready' }); // the library loaded, so a later failure has another cause

onmessage = async ({ data: m }) => {
  try {
    if (m.cmd === 'load') {
      const v = m.device === 'webgpu' || !m.noAsyncify ? 'ort-wasm-simd-threaded.asyncify' : 'ort-wasm-simd-threaded';
      env.backends.onnx.wasm.wasmPaths = { mjs: `${base}${v}.mjs`, wasm: `${base}${v}.wasm` };
      env.backends.onnx.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)) : 1;
      const t = performance.now(), files = {};
      asr = await pipeline('automatic-speech-recognition', m.repo, {
        device: m.device, dtype: m.dtype,
        progress_callback: (p) => {
          if (p.status !== 'progress') return;
          files[p.file] = [p.loaded, p.total];
          const s = Object.values(files).reduce((a, x) => [a[0] + x[0], a[1] + x[1]], [0, 0]);
          postMessage({ type: 'progress', loaded: s[0], total: s[1] });
        },
      });
      model = asr.model;
      if (m.device === 'webgpu') await asr(new Float32Array(16000), { language: 'en', max_new_tokens: 2 }); // compile shaders
      postMessage({ type: 'done', id: m.id, ms: performance.now() - t, threads: env.backends.onnx.wasm.numThreads });
    } else {
      const t = performance.now();
      const lang = m.lang === 'auto' ? await detect(m.pcm) : m.lang;
      const long = m.pcm.length > 30 * 16000;
      const out = await asr(m.pcm, { language: lang, task: 'transcribe', return_timestamps: long, ...(long && { chunk_length_s: 30, stride_length_s: 5 }) });
      postMessage({ type: 'done', id: m.id, text: out.text.trim(), lang, ms: performance.now() - t });
    }
  } catch (e) { postMessage({ type: 'error', id: m.id, message: String(e?.message || e) }); }
};

// The library has no language detection, so compare the first-step scores for Norwegian and English.
async function detect(pcm) {
  const g = model.generation_config, ids = g.lang_to_id;
  if (!ids) return undefined;
  const { input_features } = await asr.processor(pcm.subarray(0, 30 * 16000));
  const { logits } = await model({ input_features, decoder_input_ids: new Tensor('int64', [BigInt(g.decoder_start_token_id)], [1, 1]) });
  const at = (l) => logits.data[ids[`<|${l}|>`]] ?? -Infinity;
  return Math.max(at('no'), at('nn')) >= at('en') ? 'no' : 'en';
}
