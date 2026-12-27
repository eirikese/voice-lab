import { LOCAL, custom, detectGpu, variant } from './models.js';
import { ONLINE, transcribeOnline, checkAccess } from './online.js';
import { score } from './wer.js';
import { Engine } from './engine.js';
import * as db from './db.js';
import * as au from './audio.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const view = $('#view'), dlg = $('#dlg');
const LANG = { auto: 'Norwegian or English, detect', no: 'Norwegian', en: 'English' };
const S = {
  mode: 'quick', lang: 'auto', quick: null, engine: 'auto', processing: true, refProvider: 'eleven', custom: [], onlyChecked: false,
  installs: {}, online: {}, // online[id] = { key, model, on }
};
let recs = [], gpu = { ok: false }, job = null, live = null, warm = null;
const downloads = {};

/* helpers */
const save = () => db.kvSet('settings', S);
const models = () => [...LOCAL, ...S.custom.map(custom)];
const vOf = (m) => variant(m, gpu, S.engine);
const inst = (m) => S.installs[m.id];
const ready = () => models().filter((m) => inst(m));
const enabled = () => ready().filter((m) => inst(m).on);
const provider = (id) => ONLINE.find((p) => p.id === id);
const onCfg = (p) => S.online[p.id] || {};
const onlineOn = () => ONLINE.filter((p) => onCfg(p).key && onCfg(p).on !== false);
const refProv = () => onlineOn().find((p) => p.id === S.refProvider) || onlineOn()[0];
const onKey = (p) => `on:${p.id}:${onCfg(p).model || p.models[0]}`;
const onName = (p) => `${p.name} (${onCfg(p).model || p.models[0]})`;
const secs = (ms) => (ms < 9950 ? (ms / 1000).toFixed(1) : Math.round(ms / 1000)) + ' s';
const clock = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const pct = (x) => (x * 100).toFixed(x < 0.0995 && x > 0 ? 1 : 0) + '%';
const mb = (n) => (n >= 1000 ? (n / 1000).toFixed(1) + ' GB' : Math.round(n) + ' MB');
const when = (t) => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const list = (a) => new Intl.ListFormat('en').format(a);
let toastT;
const toast = (t) => { $('#toast').textContent = t; clearTimeout(toastT); toastT = setTimeout(() => ($('#toast').textContent = ''), 4500); };
const wave = (p) => `<svg class="wave" viewBox="0 0 ${p.length * 4} 40" preserveAspectRatio="none" aria-hidden="true">${p.map((x, i) => `<rect x="${i * 4}" y="${20 - Math.max(1, x * 19)}" width="2.4" height="${Math.max(2, x * 38)}"/>`).join('')}</svg>`;
const opts = (o, sel) => Object.entries(o).map(([v, t]) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(t)}</option>`).join('');
const recById = (id) => recs.find((r) => r.id === id);
const explain = (e) => (/fetch|network|load failed/i.test(e.message) && !navigator.onLine ? 'You are offline, and part of this model is not stored on this device.' : e.message);

/* routing */
const [route, arg] = [() => location.hash.slice(1).split('/')[0] || 'record', () => location.hash.split('/')[1]];
function render() {
  if (live) return;
  const r = route(), y = scrollY, open = [...document.querySelectorAll('details[open][id]')].map((d) => d.id);
  const player = $('audio'), playing = player && !player.paused;
  if (playing && r === 'rec' && player.dataset.id === arg()) return renderScores(); // keep playback going
  document.querySelectorAll('nav a').forEach((a) => (a.hash.slice(1) === (r === 'rec' ? 'recordings' : r) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  view.innerHTML = ({ record: vRecord, recordings: vRecordings, rec: vRec, scores: vScores, models: vModels }[r] || vRecord)();
  open.forEach((id) => { const d = document.getElementById(id); if (d) d.open = true; });
  if (r === 'rec') attachAudio();
  if (r === 'record') drawIdle();
  if (r === 'models') showStorage();
  scrollTo(0, y);
}
addEventListener('hashchange', () => { render(); scrollTo(0, 0); });
addEventListener('online', render); addEventListener('offline', render);

/* Record */
const contenders = () => [...enabled().map((m) => ({ key: 'lo:' + m.id, name: m.name, m })), ...onlineOn().map((p) => ({ key: onKey(p), name: onName(p), p }))];
function vRecord() {
  const c = contenders(), all = [...ready().map((m) => ['lo:' + m.id, m.name]), ...onlineOn().map((p) => [onKey(p), onName(p) + ', online'])];
  if (!all.some(([k]) => k === S.quick)) S.quick = all[0]?.[0] || null;
  const setup = !all.length;
  return `<h1>Record</h1>
  <div class="seg" role="group" aria-label="What to do with the recording">
    <button data-a="mode" data-v="quick" aria-pressed="${S.mode === 'quick'}">Transcribe</button>
    <button data-a="mode" data-v="test" aria-pressed="${S.mode === 'test'}">Accuracy test</button></div>
  ${setup ? `<p>No speech model is on this device yet. Download one, and it works without internet from then on.</p><p><a class="btn" href="#models">Choose a model</a></p>`
    : S.mode === 'quick' ? `<label class="field">Model<select data-c="quick">${opts(Object.fromEntries(all), S.quick)}</select></label>`
      : `<p>${c.length ? `Runs ${esc(list(c.map((x) => x.name)))} on the same recording.` : 'Turn on at least one model in Models.'}</p>${refProv() ? '' : '<p class="soft">No online model is set up, so you type the correct text yourself.</p>'}`}
  <label class="field">Language<select data-c="lang">${opts(LANG, S.lang)}</select></label>
  <div class="stage"><canvas></canvas><time>0:00</time></div>
  <button class="recbtn" data-a="rec">Start recording</button>
  <div class="row" style="margin-top:1rem"><button data-a="import">Open audio file</button><button data-a="sample">Use sample clip</button></div>
  <input type="file" id="file" accept="audio/*,video/mp4,video/webm" hidden>`;
}
let levels = [];
function draw() {
  const c = $('.stage canvas'); if (!c) return;
  const w = (c.width = c.clientWidth * devicePixelRatio), h = (c.height = c.clientHeight * devicePixelRatio), g = c.getContext('2d');
  const step = 5 * devicePixelRatio, n = Math.floor(w / step), css = getComputedStyle(document.documentElement);
  g.fillStyle = css.getPropertyValue(live ? '--bar' : '--line');
  for (let i = 0; i < n; i++) {
    const v = levels[levels.length - n + i];
    const a = v === undefined ? 2 * devicePixelRatio : Math.max(2 * devicePixelRatio, Math.min(1, v * 1.8) * h * 0.6);
    g.fillRect(i * step, (live ? h * 0.65 : h / 2) - a / 2, step * 0.6, a);
  }
}
function drawIdle() { levels = []; draw(); }

async function toggleRec(btn) {
  if (live) {
    const r = live; btn.disabled = true;
    const blob = await r.stop(); live = null; document.body.classList.remove('recording');
    return addRecording(blob);
  }
  const r = new au.Recorder();
  try {
    await r.start(S.processing, (l, ms) => { levels.push(l); draw(); const t = $('.stage time'); if (t) t.textContent = clock(ms); });
  } catch (e) { return toast(e.name === 'NotAllowedError' ? 'Microphone access is blocked. Allow it in the browser settings for this site.' : 'No microphone found: ' + e.message); }
  live = r; levels = []; document.body.classList.add('recording'); btn.textContent = 'Stop recording';
  keepAwake();
}
async function addRecording(blob, name) {
  let pcm;
  try { pcm = await au.toPcm(blob); } catch { render(); return toast('This browser can\'t read that audio file.'); }
  if (pcm.length < 4800) { render(); return toast('That recording was too short. Record at least a third of a second.'); }
  const rec = { id: Date.now().toString(36), created: Date.now(), name: name || '', ms: (pcm.length / au.RATE) * 1000, wav: au.toWav(pcm), peaks: au.peaks(pcm), lang: S.lang, runs: {}, ref: null };
  await db.putRec(rec); recs.unshift(rec);
  location.hash = 'rec/' + rec.id;
  const c = S.mode === 'test' ? contenders() : resolve([S.quick]);
  if (c.length) runAll(rec, c, S.mode === 'test');
}

/* Running models */
const resolve = (keys) => [...ready().map((m) => ({ key: 'lo:' + m.id, name: m.name, m })), ...onlineOn().map((p) => ({ key: onKey(p), name: onName(p), p }))].filter((x) => keys.includes(x.key));
let lock;
async function keepAwake() { try { lock ||= await navigator.wakeLock?.request('screen'); lock?.addEventListener('release', () => (lock = null)); } catch { /* optional */ } }
const letSleep = () => { lock?.release().catch(() => {}); lock = null; };
function dropWarm() { warm?.eng.end(); warm = null; }

async function runAll(rec, targets, test) {
  if (job) return toast('Wait for the current run to finish.');
  job = { rec: rec.id, state: Object.fromEntries(targets.map((t) => [t.key, 'Waiting'])), stop: false };
  render(); keepAwake();
  const pcm = await au.fromWav(rec.wav);
  const one = async (t) => {
    const mine = job, put = (s) => { mine.state[t.key] = s; renderScores(); };
    let res;
    try {
      if (t.p) {
        put('Sending audio');
        const c = onCfg(t.p), t0 = performance.now();
        const text = await transcribeOnline(t.p, { key: c.key, model: c.model || t.p.models[0], wav: rec.wav, lang: rec.lang });
        res = { text, ms: performance.now() - t0 };
      } else {
        const v = inst(t.m);
        if (warm?.id !== t.m.id) {
          dropWarm(); put('Loading');
          const eng = new Engine(); warm = { id: t.m.id, eng };
          warm.loadMs = (await eng.load(t.m.repo, v)).ms;
        }
        put('Transcribing');
        const o = await warm.eng.run(pcm, rec.lang);
        res = { text: o.text, ms: o.ms, loadMs: warm.loadMs, lang: o.lang, device: v.device };
      }
    } catch (e) { if (t.m) dropWarm(); res = { error: mine.stop ? 'Stopped' : explain(e) }; }
    rec.runs[t.key] = { name: t.name, online: !!t.p, at: Date.now(), ...res };
    delete mine.state[t.key];
    setDraft(rec);
    await db.putRec(rec); renderScores();
  };
  const online = Promise.all(targets.filter((t) => t.p).map(one));
  for (const t of targets.filter((x) => x.m)) { if (job.stop) delete job.state[t.key]; else await one(t); }
  await online;
  if (test) dropWarm(); // give the memory back after a test, keep it ready for quick use
  job = null; letSleep(); render();
}
// The online text is the reference until a person has checked it.
function setDraft(rec) {
  if (rec.ref?.checked) return;
  const p = refProv(), hit = (p && rec.runs[onKey(p)]?.text !== undefined && onKey(p)) || Object.keys(rec.runs).find((k) => rec.runs[k].online && rec.runs[k].text);
  if (hit && rec.runs[hit].text) rec.ref = { text: rec.runs[hit].text, from: hit, checked: false };
}

/* Recordings */
const title = (r) => r.name || when(r.created);
function vRecordings() {
  if (!recs.length) return `<h1>Recordings</h1><p>Recordings and their results are kept on this device. Make one to start comparing models.</p><p><a class="btn" href="#record">Record</a></p>`;
  return `<h1>Recordings</h1><ul class="list">${recs.map((r) => {
    const n = Object.keys(r.runs).length, t = r.ref?.text || Object.values(r.runs).find((x) => x.text)?.text;
    return `<li><a class="item" href="#rec/${r.id}"><h3>${esc(title(r))}</h3><span class="soft small">${clock(r.ms)}</span>${wave(r.peaks)}<span class="clip soft">${esc(t || 'Not transcribed yet')}</span><span class="soft small">${n} ${n === 1 ? 'model' : 'models'}</span></a></li>`;
  }).join('')}</ul>
  <div class="row"><button data-a="csv">Export results (CSV)</button><button data-a="json">Export everything (JSON)</button></div>`;
}

let audioUrl;
function attachAudio() { const a = $('audio'), r = recById(arg()); if (!a || !r) return; URL.revokeObjectURL(audioUrl); a.src = audioUrl = URL.createObjectURL(r.wav); }
function vRec() {
  const r = recById(arg());
  if (!r) return '<h1>Recording not found</h1><p><a href="#recordings">See all recordings</a></p>';
  return `<h1>${esc(title(r))}</h1><p class="soft">${r.name ? when(r.created) + ', ' : ''}${secs(r.ms)}</p>${wave(r.peaks)}<audio controls data-id="${r.id}"></audio><div id="scores">${scoresHtml(r)}</div>
  <h2>This recording</h2>
  <label class="field">Language<select data-c="reclang">${opts(LANG, r.lang)}</select></label>
  <div class="row"><button data-a="rename">Rename</button><button data-a="wav">Save audio</button><button class="danger" data-a="delrec">Delete recording</button></div>`;
}
function renderScores() { const el = $('#scores'), r = recById(arg()); if (route() !== 'rec' || !el || !r) return; const open = [...el.querySelectorAll('details[open]')].map((d) => d.id); el.innerHTML = scoresHtml(r); open.forEach((id) => { const d = document.getElementById(id); if (d) d.open = true; }); }

const isDraftSource = (r, k) => r.ref && !r.ref.checked && r.ref.from === k;
function ranked(r) {
  return Object.entries(r.runs).map(([k, x]) => ({ k, ...x, s: r.ref && x.text !== undefined ? score(r.ref.text, x.text) : null }))
    .sort((a, b) => !!a.error - !!b.error || isDraftSource(r, b.k) - isDraftSource(r, a.k) || (a.s?.wer ?? 9) - (b.s?.wer ?? 9) || (a.ms || 0) - (b.ms || 0));
}
const diff = (ops) => ops.map((o) => (o.op === '=' ? esc(o.hyp) : (o.ref ? `<del>${esc(o.ref)}</del>` : '') + (o.hyp ? `<ins>${esc(o.hyp)}</ins>` : ''))).join(' ');

function scoresHtml(r) {
  const mine = job?.rec === r.id ? job.state : {}, rows = ranked(r).filter((x) => !(x.k in mine));
  const missing = contenders().filter((c) => (!r.runs[c.key] || r.runs[c.key].error) && !(c.key in mine));
  const ref = r.ref ? `<section class="ref"><div class="row between"><h3>Correct text</h3><span class="small ${r.ref.checked ? 'ok' : 'soft'}">${r.ref.checked ? 'Checked by you' : 'Online draft, not checked'}</span></div>
      <p class="text">${esc(r.ref.text)}</p>${r.ref.checked ? '' : '<p class="small soft">Until you check this against the audio, scores show agreement with the online model, not accuracy.</p>'}
      <button data-a="ref"${r.ref.checked ? '' : ' class="main"'}>${r.ref.checked ? 'Edit text' : 'Check and correct'}</button></section>`
    : `<section class="ref"><h3>Correct text</h3><p>Models can't be scored yet. Type what was said, or add an online model for a first draft.</p><button data-a="ref">Type the correct text</button></section>`;
  return `${ref}
  <h2>Models on this recording</h2>
  ${Object.entries(mine).map(([k, s]) => `<div class="score"><h3>${esc(resolve([k])[0]?.name || k)}</h3><p class="soft">${s}…</p><progress></progress></div>`).join('')}
  ${rows.map((x) => rowHtml(r, x)).join('') || (Object.keys(mine).length ? '' : '<p class="soft">No model has run on this recording.</p>')}
  <div class="row" style="margin-top:1rem">${job ? (job.rec === r.id ? '<button data-a="stop">Stop</button>' : '<span class="soft">Another recording is being processed.</span>')
    : `${missing.length ? `<button class="main" data-a="missing">Run ${missing.length === 1 ? esc(missing[0].name) : missing.length + ' more models'}</button>` : ''}${rows.length ? '<button data-a="again">Run all again</button>' : ''}`}</div>`;
}
function rowHtml(r, x) {
  const tag = x.online ? '<span class="tag">Online</span>' : '';
  if (x.error) return `<div class="score"><h3>${esc(x.name)} ${tag}</h3><p class="err">${esc(x.error)}</p></div>`;
  const src = isDraftSource(r, x.k), s = x.s, has = s?.wer != null && !src;
  const facts = [`${secs(x.ms)} to transcribe`, x.loadMs ? `${secs(x.loadMs)} to load` : '', x.device ? (x.device === 'webgpu' ? 'GPU' : 'CPU') : '', x.lang ? `heard as ${LANG[x.lang]}` : ''].filter(Boolean).join(', ');
  return `<div class="score"><div class="row between"><h3>${esc(x.name)} ${tag}</h3>${has ? `<span class="big">${pct(s.wer)}<span class="sr"> word errors</span></span>` : ''}</div>
    ${has ? `<div class="bar"><i style="width:${Math.min(100, s.wer * 100)}%"></i></div><p class="small">${s.errors} of ${s.n} words wrong${s.cer !== null ? `, ${pct(s.cer)} of letters` : ''}</p>` : src ? '<p class="small soft">The draft comes from this model, so it has no score until you check the text.</p>' : ''}
    <p class="small soft">${facts}</p>
    <details id="d-${esc(x.k)}"${s ? '' : ' open'}><summary>${has && s.errors ? 'See mistakes' : 'See text'}</summary><p class="diff">${has ? diff(s.ops) : esc(x.text || '(no speech found)')}</p></details></div>`;
}

/* Scores over all recordings */
function totals() {
  const use = recs.filter((r) => r.ref && (r.ref.checked || !S.onlyChecked)), by = {};
  for (const r of use) for (const x of ranked(r)) {
    if (!x.s || x.s.wer === null || isDraftSource(r, x.k)) continue;
    const t = (by[x.k] ||= { name: x.name, online: x.online, err: 0, n: 0, cErr: 0, cN: 0, clips: 0, ms: 0, audio: 0 });
    t.err += x.s.errors; t.n += x.s.n; t.clips++; t.ms += x.ms; t.audio += r.ms;
    if (x.s.cErr !== null) { t.cErr += x.s.cErr; t.cN += x.s.cN; }
  }
  return { use, rows: Object.values(by).sort((a, b) => a.err / a.n - b.err / b.n) };
}
function vScores() {
  const { use, rows } = totals(), un = use.filter((r) => !r.ref.checked).length, uneven = new Set(rows.map((r) => r.clips)).size > 1;
  return `<h1>Scores</h1><p>Share of words each model got wrong, across your recordings. Lower is better.</p>
  <label class="check"><input type="checkbox" data-c="onlyChecked"${S.onlyChecked ? ' checked' : ''}> Only count recordings I've checked</label>
  ${rows.length ? rows.map((t) => `<div class="score"><div class="row between"><h3>${esc(t.name)} ${t.online ? '<span class="tag">Online</span>' : ''}</h3><span class="big">${pct(t.err / t.n)}</span></div>
    <div class="bar"><i style="width:${Math.min(100, (t.err / t.n) * 100)}%"></i></div>
    <p class="small soft">${t.err} of ${t.n} words wrong${t.cN ? `, ${pct(t.cErr / t.cN)} of letters` : ''}. ${t.clips} ${t.clips === 1 ? 'recording' : 'recordings'}. ${(t.ms / t.audio).toFixed(2)} s per second of audio.</p></div>`).join('') : `<p class="soft">${S.onlyChecked ? 'No checked recordings yet. Open a recording and check its text.' : 'Run an accuracy test to see scores here.'}</p>`}
  ${un && rows.length ? `<p class="small">${un} of ${use.length} recordings use an unchecked online draft as the correct text.</p>` : ''}
  ${uneven ? '<p class="small">Some models have run on fewer recordings than others, so these scores are not directly comparable.</p>' : ''}
  ${rows.length ? '<button data-a="csv">Export results (CSV)</button>' : ''}`;
}

/* Models */
const FAMILY = { nb: ['NB-Whisper', 'Whisper trained further on Norwegian by the National Library of Norway.'], openai: ['Whisper', 'OpenAI\'s multilingual models.'], custom: ['Added by you', ''] };
function vModels() {
  return `<h1>Models</h1><p>Each model is downloaded once and then runs on this device without internet. ${gpu.ok && S.engine !== 'cpu' ? 'This device can use its graphics chip, which is faster.' : 'Models run on this device\'s processor.'}</p>
  ${navigator.onLine ? '' : '<p class="err">You are offline. Downloaded models still work.</p>'}
  ${Object.entries(FAMILY).map(([f, [h, d]]) => { const ms = models().filter((m) => m.family === f); return ms.length ? `<h2>${h}</h2><p class="soft small">${d}</p><ul class="list">${ms.map(modelHtml).join('')}</ul>` : ''; }).join('')}
  <details id="add"><summary>Add another Whisper model</summary><label class="field">Hugging Face name<input type="text" id="repo" placeholder="onnx-community/whisper-medium-ONNX" autocapitalize="off" autocomplete="off"></label><p class="small soft">It must be in ONNX format for Transformers.js.</p><button data-a="addmodel">Add model</button></details>
  <h2>Online models</h2><p class="soft small">Audio is sent straight from this browser to the service you choose. Your key is stored only on this device. Use a key with a low spending limit.</p>
  <ul class="list">${ONLINE.map(onlineHtml).join('')}</ul>
  ${onlineOn().length > 1 ? `<label class="field">First draft of the correct text comes from<select data-c="refProvider">${opts(Object.fromEntries(onlineOn().map((p) => [p.id, onName(p)])), refProv().id)}</select></label>` : ''}
  <h2>This device</h2>
  <label class="field">Run models on<select data-c="engine"${gpu.ok ? '' : ' disabled'}>${opts({ auto: gpu.ok ? 'Graphics chip (faster)' : 'Processor (no usable graphics chip)', cpu: 'Processor (slower, more reliable)' }, S.engine)}</select></label>
  <p class="small soft">Applies to new downloads. Remove and download a model again to switch it.</p>
  <label class="check"><input type="checkbox" data-c="processing"${S.processing ? ' checked' : ''}> Let the microphone reduce noise and echo</label>
  <p id="storage" class="small soft"></p>`;
}
function modelHtml(m) {
  const i = inst(m), d = downloads[m.id], v = vOf(m);
  const size = i?.mb || v.mb;
  return `<li class="model" data-id="${esc(m.id)}"><div class="row between"><h3>${esc(m.name)}</h3><span class="soft small">${size ? mb(size) : 'Size unknown'}</span></div>
  ${d ? `<p class="small" data-dl>${d.error ? '' : dlText(d)}</p>${d.error ? `<p class="err small">${esc(d.error)}</p><button data-a="download">Try again</button>` : `<progress max="1"${d.total ? ` value="${d.loaded / d.total}"` : ''}></progress><button data-a="canceldl">Cancel</button>`}`
    : i ? `<div class="row between"><label class="check"><input type="checkbox" data-c="enable"${i.on ? ' checked' : ''}> Use in accuracy tests</label><button class="link" data-a="remove">Remove</button></div><p class="small ok">On this device, ${i.device === 'webgpu' ? 'uses GPU' : 'uses CPU'}${i.note ? '. ' + esc(i.note) : ''}</p>`
      : `${m.heavy ? '<p class="small soft">Large. Likely to run out of memory on a phone.</p>' : ''}<button data-a="download"${navigator.onLine ? '' : ' disabled'}>Download</button>`}</li>`;
}
const dlText = (d) => (d.total ? (d.loaded >= d.total ? 'Checking that it runs' : `${mb(d.loaded / 1e6)} of ${mb(d.total / 1e6)}`) : 'Starting download');
function onlineHtml(p) {
  const c = onCfg(p);
  return `<li class="model" data-id="${p.id}"><h3>${p.name}</h3><p class="small soft">${p.note}</p>
  ${c.key ? `<label class="field">Model<select data-c="onmodel">${opts(Object.fromEntries(p.models.map((x) => [x, x])), c.model || p.models[0])}</select></label>
    <div class="row between"><label class="check"><input type="checkbox" data-c="onenable"${c.on !== false ? ' checked' : ''}> Use in accuracy tests</label><button class="link" data-a="delkey">Remove key</button></div>`
    : `<label class="field">API key<input type="password" data-key autocomplete="off" autocapitalize="off" spellcheck="false"></label><div class="row"><button data-a="savekey">Save key</button><a href="${p.keys}" target="_blank" rel="noopener">Get a key</a></div>`}
  <button class="link" data-a="check">Check connection</button><p class="small" data-status role="status"></p></li>`;
}
async function showStorage() {
  const e = await navigator.storage?.estimate?.(), kept = await navigator.storage?.persisted?.(), el = $('#storage');
  if (el && e) el.textContent = `Using ${mb(e.usage / 1e6)} of about ${mb(e.quota / 1e6)} available. ${kept ? 'The browser will keep it.' : 'The browser may clear it if the device runs low. Installing the app to your home screen makes that less likely.'}`;
}

async function download(m) {
  if (job) return toast('Wait for the current run to finish.');
  if (Object.values(downloads).some((d) => !d.error)) return toast('One download at a time. Wait for the current one.');
  navigator.storage?.persist?.(); dropWarm(); keepAwake();
  const tryIt = async (v, note) => {
    const d = (downloads[m.id] = { loaded: 0, total: 0 });
    let last = 0;
    d.eng = new Engine((p) => {
      Object.assign(d, { loaded: p.loaded, total: Math.max(p.total, (v.mb || 0) * 1e6 * 0.97) });
      if (p.loaded >= p.total) d.loaded = Math.max(p.loaded, 0);
      if (Date.now() - last < 200) return; last = Date.now();
      const li = document.querySelector(`li[data-id="${CSS.escape(m.id)}"]`);
      if (li && $('progress', li)) { $('progress', li).value = Math.min(1, d.loaded / d.total); $('[data-dl]', li).textContent = dlText(d); }
    });
    render();
    const { notStored } = await d.eng.load(m.repo, v);
    if (notStored) note = `Needs internet: the speech engine could not be stored (${notStored})`;
    d.eng.end(); delete downloads[m.id];
    S.installs[m.id] = { ...v, mb: v.mb || d.loaded / 1e6, on: true, note };
    await save();
  };
  const v = vOf(m);
  try {
    try { await tryIt(v); }
    catch (e) {
      const d = downloads[m.id]; d?.eng?.end();
      if (d?.cancelled || v.device !== 'webgpu' || !navigator.onLine || /fetch|404|401|locate|speech library|speech engine/i.test(e.message)) throw e;
      await tryIt(variant(m, gpu, 'cpu'), 'The graphics chip could not run it');
    }
    toast(S.installs[m.id].note?.startsWith('Needs internet') ? `${m.name} works, but only with internet for now.` : `${m.name} is ready to use offline.`);
  } catch (e) {
    const d = downloads[m.id]; d?.eng?.end();
    if (d?.cancelled) delete downloads[m.id]; else downloads[m.id] = { error: explain(e) };
  }
  letSleep(); render();
}
async function removeModel(m) {
  dropWarm();
  const c = await caches.open('transformers-cache');
  for (const q of await c.keys()) if (decodeURIComponent(q.url).includes(`/${m.repo}/`)) await c.delete(q);
  delete S.installs[m.id];
  if (m.family === 'custom') S.custom = S.custom.filter((r) => r !== m.repo);
  await save(); render(); toast(`${m.name} removed.`);
}

/* Dialogs and export */
function ask(html, onOk) {
  dlg.innerHTML = `<form method="dialog">${html}</form>`; dlg.returnValue = '';
  dlg.onclose = () => { if (dlg.returnValue === 'ok') onOk(new FormData($('form', dlg))); };
  dlg.showModal();
}
const buttons = (t, cls = 'main') => `<div class="row" style="margin-top:1rem"><button class="${cls}" value="ok">${t}</button><button value="">Cancel</button></div>`;
function download_(name, data, type) { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type })), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); }
function csv() {
  const q = (x) => { let s = String(x ?? ''); if (/^[=+\-@]/.test(s) && isNaN(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
  const rows = [['recording', 'recorded_at', 'audio_seconds', 'reference_checked', 'model', 'online', 'language', 'device', 'word_error_rate', 'word_errors', 'reference_words', 'character_error_rate', 'transcribe_seconds', 'load_seconds', 'error', 'text', 'reference']];
  for (const r of recs) for (const x of ranked(r)) { const s = isDraftSource(r, x.k) ? null : x.s; rows.push([title(r), new Date(r.created).toISOString(), (r.ms / 1000).toFixed(2), !!r.ref?.checked, x.name, !!x.online, x.lang || r.lang, x.device, s?.wer?.toFixed(4), s?.errors, s?.n, s?.cer?.toFixed(4), x.ms && (x.ms / 1000).toFixed(2), x.loadMs && (x.loadMs / 1000).toFixed(2), x.error, x.text, r.ref?.text]); }
  download_('voice-lab-results.csv', '\ufeff' + rows.map((r) => r.map(q).join(',')).join('\n'), 'text/csv');
}

/* Events */
const A = {
  mode: (b) => { S.mode = b.dataset.v; save(); render(); },
  rec: toggleRec,
  import: () => $('#file').click(),
  sample: async () => addRecording(await (await fetch('sample/jfk.wav')).blob(), 'Sample: Kennedy, 1961'),
  ref: () => {
    const r = recById(arg());
    ask(`<h2 style="margin-top:0">Correct text</h2><p class="soft">Listen and write exactly what was said. Capital letters and punctuation don't count.</p><audio controls src="${audioUrl}"></audio><label class="field">What was said<textarea name="t">${esc(r.ref?.text || '')}</textarea></label>${buttons('Save as correct')}`,
      async (f) => { const text = f.get('t').trim(); r.ref = text ? { text, checked: true } : null; setDraft(r); await db.putRec(r); render(); });
  },
  missing: () => { const r = recById(arg()); runAll(r, contenders().filter((c) => !r.runs[c.key] || r.runs[c.key].error), true); },
  again: () => runAll(recById(arg()), contenders(), true),
  stop: () => { if (job) { job.stop = true; dropWarm(); } },
  rename: () => { const r = recById(arg()); ask(`<label class="field">Name<input type="text" name="n" value="${esc(r.name)}"></label>${buttons('Save name')}`, async (f) => { r.name = f.get('n').trim(); await db.putRec(r); render(); }); },
  wav: () => { const r = recById(arg()); download_(`voice-lab-${new Date(r.created).toISOString().slice(0, 16).replace(/[:T]/g, '-')}.wav`, r.wav); },
  delrec: () => { const r = recById(arg()); if (job?.rec === r.id) return toast('Stop the run first.'); ask(`<h2 style="margin-top:0">Delete this recording?</h2><p>The audio and all its results are removed from this device. This can't be undone.</p>${buttons('Delete recording', 'danger')}`, async () => { await db.delRec(r.id); recs = recs.filter((x) => x !== r); location.hash = 'recordings'; }); },
  csv,
  json: () => download_('voice-lab.json', JSON.stringify(recs.map(({ wav, peaks, ...r }) => r), null, 2), 'application/json'),
  download: (b, id) => download(models().find((m) => m.id === id)),
  canceldl: (b, id) => { const d = downloads[id]; if (d) { d.cancelled = true; d.eng.end(); } },
  remove: (b, id) => { const m = models().find((x) => x.id === id); if (job) return toast('Wait for the current run to finish.'); ask(`<h2 style="margin-top:0">Remove ${esc(m.name)}?</h2><p>You need internet to download it again. Results it already produced are kept.</p>${buttons('Remove model', 'danger')}`, () => removeModel(m)); },
  addmodel: () => { const r = $('#repo').value.trim().replace(/^https:\/\/huggingface\.co\//, '').replace(/\/$/, ''); if (!/^[\w.-]+\/[\w.-]+$/.test(r)) return toast('Write it as owner/model.'); if (!models().some((m) => m.repo === r)) S.custom.push(r); save(); render(); },
  savekey: (b, id) => { const k = $('[data-key]', b.closest('li')).value.trim(); if (!k) return toast('Paste a key first.'); S.online[id] = { ...S.online[id], key: k, on: true }; save(); render(); toast('Key saved on this device.'); },
  delkey: (b, id) => { delete S.online[id]; save(); render(); toast('Key removed.'); },
  check: async (b, id) => {
    const out = $('[data-status]', b.closest('li')), p = provider(id), k = onCfg(p).key; out.textContent = 'Checking…'; out.className = 'small';
    const r = await checkAccess(p, k);
    out.className = 'small ' + (r.ok && (r.key || !k) ? 'ok' : 'err');
    out.textContent = !r.ok ? r.message : !k ? `${p.name} accepts calls from this browser. Add a key to use it.` : r.key ? 'Connected, and the key was accepted.' : r.message;
  },
};
document.addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (b) A[b.dataset.a](b, b.closest('li')?.dataset.id); });
document.addEventListener('change', async (e) => {
  const t = e.target, id = t.closest('li')?.dataset.id;
  if (t.id === 'file') { if (t.files[0]) addRecording(t.files[0], t.files[0].name); return; }
  switch (t.dataset.c) {
    case 'quick': case 'lang': case 'engine': case 'refProvider': S[t.dataset.c] = t.value; break;
    case 'processing': case 'onlyChecked': S[t.dataset.c] = t.checked; break;
    case 'enable': S.installs[id].on = t.checked; break;
    case 'onenable': S.online[id].on = t.checked; break;
    case 'onmodel': S.online[id].model = t.value; break;
    case 'reclang': { const r = recById(arg()); r.lang = t.value; await db.putRec(r); return; }
    default: return;
  }
  await save(); if (t.dataset.c !== 'lang') render();
});

/* Start */
(async () => {
  Object.assign(S, await db.kvGet('settings'));
  recs = (await db.getAll()).sort((a, b) => b.created - a.created);
  gpu = await detectGpu();
  render();
  if ('serviceWorker' in navigator) {
    await navigator.serviceWorker.register('sw.js');
    await navigator.serviceWorker.ready;
    // One reload puts the page under the service worker, which unlocks multi-threaded models.
    const go = () => { if (!crossOriginIsolated && !sessionStorage.coi && !live && !job && !Object.keys(downloads).length) { sessionStorage.coi = 1; location.reload(); } };
    navigator.serviceWorker.controller ? go() : navigator.serviceWorker.addEventListener('controllerchange', go);
  }
})();
