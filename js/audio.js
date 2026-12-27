export const RATE = 16000;

// Every model, local or online, gets this same 16 kHz mono audio.
export async function toPcm(blob) {
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  try {
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(buf.duration * RATE)), RATE);
    const src = off.createBufferSource();
    src.buffer = buf; src.connect(off.destination); src.start();
    return (await off.startRendering()).getChannelData(0);
  } finally { ctx.close(); }
}

export function toWav(pcm) {
  const v = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); s(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  s(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 32767, true);
  return new Blob([v], { type: 'audio/wav' });
}

export async function fromWav(blob) {
  const i16 = new Int16Array((await blob.arrayBuffer()).slice(44));
  return Float32Array.from(i16, (x) => x / 32768);
}

export function peaks(pcm, n = 72) {
  const step = pcm.length / n, out = [];
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let j = Math.floor(i * step); j < Math.floor((i + 1) * step); j++) m = Math.max(m, Math.abs(pcm[j]));
    out.push(m);
  }
  const top = Math.max(...out, 0.02);
  return out.map((x) => +(x / top).toFixed(3));
}

export class Recorder {
  async start(processing, onLevel) {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: processing, noiseSuppression: processing, autoGainControl: processing },
    });
    const type = ['audio/webm;codecs=opus', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
    this.rec = new MediaRecorder(this.stream, { ...(type && { mimeType: type }), audioBitsPerSecond: 128000 });
    this.parts = [];
    this.rec.ondataavailable = (e) => e.data.size && this.parts.push(e.data);
    this.rec.start(1000);
    this.t0 = performance.now();
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    const an = this.ctx.createAnalyser(); an.fftSize = 1024;
    this.ctx.createMediaStreamSource(this.stream).connect(an);
    const b = new Float32Array(an.fftSize);
    this.timer = setInterval(() => {
      an.getFloatTimeDomainData(b);
      let m = 0; for (const x of b) m = Math.max(m, Math.abs(x));
      onLevel(m, performance.now() - this.t0);
    }, 60);
  }
  stop() {
    clearInterval(this.timer);
    return new Promise((ok) => {
      this.rec.onstop = () => {
        this.stream.getTracks().forEach((t) => t.stop()); this.ctx.close();
        ok(new Blob(this.parts, { type: this.rec.mimeType }));
      };
      this.rec.stop();
    });
  }
}
