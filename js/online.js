// Direct browser calls with the person's own key. No server in between.
const form = (o) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) if (x !== undefined) f.append(k, x, ...(x instanceof Blob ? ['recording.wav'] : []));
  return f;
};
const bearer = (k) => ({ Authorization: 'Bearer ' + k });
const oneLang = (l) => (l === 'auto' ? undefined : l);

export const ONLINE = [
  {
    id: 'eleven', name: 'ElevenLabs Scribe', url: 'https://api.elevenlabs.io/v1/speech-to-text',
    keys: 'https://elevenlabs.io/app/settings/api-keys', models: ['scribe_v3', 'scribe_v2'],
    note: 'Among the most accurate services in late-2026 rankings. Version 3 takes a hint that Norwegian and English are mixed.',
    head: (k) => ({ 'xi-api-key': k }),
    body: (file, model, lang, plain) => ({
      model_id: model, file, tag_audio_events: 'false',
      ...(!plain && (lang !== 'auto' ? { language_code: lang } : model === 'scribe_v3' ? { language_code: 'no', secondary_language_codes: ['en'] } : {})),
    }),
  },
  {
    id: 'openai', name: 'OpenAI', url: 'https://api.openai.com/v1/audio/transcriptions',
    keys: 'https://platform.openai.com/api-keys', models: ['gpt-transcribe', 'whisper-1'],
    note: 'whisper-1 is the original Whisper Large v2, run online.', head: bearer,
    body: (file, model, lang, plain) => ({
      model, file,
      ...(!plain && (model === 'gpt-transcribe' ? { 'languages[]': lang === 'auto' ? ['no', 'en'] : [lang] } : { language: oneLang(lang) })),
    }),
  },
  {
    id: 'groq', name: 'Groq', url: 'https://api.groq.com/openai/v1/audio/transcriptions',
    keys: 'https://console.groq.com/keys', models: ['whisper-large-v3', 'whisper-large-v3-turbo'],
    note: 'Runs the full-size Whisper models online. Has a free tier.', head: bearer,
    body: (file, model, lang, plain) => ({ model, file, ...(!plain && { language: oneLang(lang) }) }),
  },
];

async function call(p, key, body) {
  let r;
  try { r = await fetch(p.url, { method: 'POST', headers: key ? p.head(key) : {}, body: form(body) }); }
  catch { throw new Error(navigator.onLine ? `${p.name} could not be reached. It may be blocking calls from web pages.` : 'You are offline.'); }
  const text = await r.text();
  let j = {}; try { j = JSON.parse(text); } catch { /* plain text */ }
  if (!r.ok) {
    const d = j.error?.message || j.detail?.message || (typeof j.detail === 'string' && j.detail) || text.slice(0, 200);
    throw Object.assign(new Error(`${p.name} answered ${r.status}: ${d}`), { status: r.status });
  }
  return j.text ?? text;
}

export async function transcribeOnline(p, { key, model, wav, lang }) {
  try { return await call(p, key, p.body(wav, model, lang)); }
  catch (e) {
    if (e.status !== 400 && e.status !== 422) throw e;
    return call(p, key, p.body(wav, model, lang, true)); // retry without language hints
  }
}

// Sends a request with no audio. Any readable answer means the browser can talk to the service.
export async function checkAccess(p, key) {
  try { await call(p, key, { [p.id === 'eleven' ? 'model_id' : 'model']: p.models[0] }); return { ok: true, key: true }; }
  catch (e) { return { ok: !!e.status, key: !!key && e.status !== 401 && e.status !== 403, message: e.message }; }
}
