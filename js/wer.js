// Word and character error rates against a reference text.
export const clean = (s) => s.normalize('NFKC').replace(/\[[^\]]*\]|\([^)]*\)|<\|[^>]*\|>/g, ' ');
const key = (w) => w.toLowerCase().replace(/['’`´]/g, '');

export function words(text) {
  return (clean(text).match(/[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) || []).map((w) => ({ w, k: key(w) }));
}

// ops: = same, s substituted, d missing from hypothesis, i added by hypothesis
export function align(refText, hypText) {
  const r = words(refText), h = words(hypText), W = h.length + 1;
  const d = new Uint32Array((r.length + 1) * W);
  for (let j = 1; j < W; j++) d[j] = j;
  for (let i = 1; i <= r.length; i++) {
    d[i * W] = i;
    for (let j = 1; j < W; j++) {
      d[i * W + j] = Math.min(d[(i - 1) * W + j - 1] + (r[i - 1].k === h[j - 1].k ? 0 : 1), d[(i - 1) * W + j] + 1, d[i * W + j - 1] + 1);
    }
  }
  const ops = [];
  let i = r.length, j = h.length;
  while (i || j) {
    const c = d[i * W + j];
    if (i && j && c === d[(i - 1) * W + j - 1] + (r[i - 1].k === h[j - 1].k ? 0 : 1)) {
      i--; j--;
      ops.push(r[i].k === h[j].k ? { op: '=', ref: r[i].w, hyp: h[j].w } : { op: 's', ref: r[i].w, hyp: h[j].w });
    } else if (i && c === d[(i - 1) * W + j] + 1) ops.push({ op: 'd', ref: r[--i].w });
    else ops.push({ op: 'i', hyp: h[--j].w });
  }
  ops.reverse();
  return { ops, errors: d[d.length - 1], n: r.length };
}

function charDistance(a, b) {
  let p = new Uint32Array(b.length + 1).map((_, i) => i), q = new Uint32Array(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    q[0] = i;
    for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1), p[j] + 1, q[j - 1] + 1);
    [p, q] = [q, p];
  }
  return p[b.length];
}

export function score(refText, hypText) {
  const a = align(refText, hypText);
  const flat = (t) => words(t).map((x) => x.k).join('');
  const rc = flat(refText), hc = flat(hypText);
  const cErr = rc.length < 12000 ? charDistance(rc, hc) : null;
  return { ...a, wer: a.n ? a.errors / a.n : null, cErr, cN: rc.length, cer: a.n && cErr !== null ? cErr / rc.length : null };
}
