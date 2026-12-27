// Local model catalogue. Sizes are MB of the weight files for each engine.
const fp32q4 = { encoder_model: 'fp32', decoder_model_merged: 'q4' };
const q8q4 = { encoder_model: 'q8', decoder_model_merged: 'q4' };
const f16 = { encoder_model: 'q4f16', decoder_model_merged: 'q4f16' };
const same = (dtype, mb) => ({ gpu: { dtype, mb }, cpu: { dtype, mb } });

export const LOCAL = [
  { id: 'w-tiny', name: 'Whisper Tiny', family: 'openai', repo: 'onnx-community/whisper-tiny', gpu: { dtype: fp32q4, mb: 120 }, cpu: { dtype: 'q8', mb: 41 } },
  { id: 'w-base', name: 'Whisper Base', family: 'openai', repo: 'onnx-community/whisper-base', gpu: { dtype: fp32q4, mb: 206 }, cpu: { dtype: 'q8', mb: 77 } },
  { id: 'w-small', name: 'Whisper Small', family: 'openai', repo: 'onnx-community/whisper-small', gpu: { dtype: fp32q4, mb: 586 }, cpu: { dtype: 'q8', mb: 249 } },
  { id: 'w-turbo', name: 'Whisper Large v3 Turbo', family: 'openai', repo: 'onnx-community/whisper-large-v3-turbo', gpuF16: { dtype: f16, mb: 564 }, ...same('q4', 759), heavy: true },
  { id: 'nb-tiny', name: 'NB-Whisper Tiny', family: 'nb', repo: 'PierreMesure/nb-whisper-tiny-ONNX', gpu: { dtype: fp32q4, mb: 120 }, cpu: { dtype: q8q4, mb: 97 } },
  { id: 'nb-base', name: 'NB-Whisper Base', family: 'nb', repo: 'onnx-community/nb-whisper-base-ONNX', gpu: { dtype: fp32q4, mb: 206 }, cpu: { dtype: q8q4, mb: 147 } },
  { id: 'nb-small', name: 'NB-Whisper Small', family: 'nb', repo: 'onnx-community/nb-whisper-small-ONNX', gpu: { dtype: fp32q4, mb: 586 }, cpu: { dtype: q8q4, mb: 325 } },
  { id: 'nb-medium', name: 'NB-Whisper Medium', family: 'nb', repo: 'Hjertelig/nb-whisper-medium-ONNX', ...same('q4', 712), heavy: true },
  { id: 'nb-large', name: 'NB-Whisper Large', family: 'nb', repo: 'svonava/nb-whisper-large-onnx', gpuF16: { dtype: f16, mb: 972 }, cpu: { dtype: { encoder_model: 'uint8', decoder_model_merged: 'q4' }, mb: 1416 }, heavy: true },
];

export const custom = (repo) => ({
  id: 'hf:' + repo, name: repo.split('/').pop(), family: 'custom', repo,
  gpu: { dtype: fp32q4, mb: 0 }, cpu: { dtype: 'q8', mb: 0 },
});

let gpuInfo;
export async function detectGpu() {
  if (gpuInfo) return gpuInfo;
  try {
    const a = await navigator.gpu?.requestAdapter();
    gpuInfo = a ? { ok: true, f16: a.features.has('shader-f16') } : { ok: false };
  } catch { gpuInfo = { ok: false }; }
  return gpuInfo;
}

// Which files this device should fetch for a model.
export function variant(m, gpu, engine = 'auto') {
  if (engine !== 'cpu' && gpu.ok) {
    if (gpu.f16 && m.gpuF16) return { device: 'webgpu', ...m.gpuF16 };
    if (m.gpu) return { device: 'webgpu', ...m.gpu };
  }
  return { device: 'wasm', ...m.cpu };
}
