// One model per worker. Ending the worker is the only reliable way to give the memory back.
export class Engine {
  constructor(onProgress) {
    this.w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    this.wait = new Map(); this.n = 0;
    this.w.onmessage = ({ data: d }) => {
      if (d.type === 'ready') return void (this.ready = true);
      if (d.type === 'progress') return onProgress?.(d);
      const p = this.wait.get(d.id); this.wait.delete(d.id);
      d.type === 'done' ? p?.ok(d) : p?.no(new Error(d.message));
    };
    this.w.onerror = (e) => this.fail(new Error(this.ready
      ? `The model stopped unexpectedly. The device may be out of memory.${e.message ? ' (' + e.message + ')' : ''}`
      : 'The speech library could not be loaded, so no model can start. Connect to the internet and reopen the app.'));
  }
  fail(err) { for (const p of this.wait.values()) p.no(err); this.wait.clear(); }
  send(msg) { return new Promise((ok, no) => { const id = ++this.n; this.wait.set(id, { ok, no }); this.w.postMessage({ ...msg, id }); }); }
  load(repo, v) { return this.send({ cmd: 'load', repo, device: v.device, dtype: v.dtype }); }
  run(pcm, lang) { return this.send({ cmd: 'run', pcm, lang }); }
  end(reason = 'Stopped') { this.w.terminate(); this.fail(new Error(reason)); }
}
