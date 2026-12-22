/* Piksel Senfoni — ses parmak izi
 * Bir sesi 53 sayılık bir özellik vektörüne çevirir: tını (MFCC), parlaklık, ritim, armoni (kroma).
 * Katalogdaki gerçek şarkılar da kullanıcının sesi de aynı kodla ölçülür. */
(() => {
'use strict';
const SR = 22050, N = 2048, HOP = 512, N_CHROMA = 4096;
const N_MEL = 40, N_MFCC = 13;

/* ---------- FFT (radix-2, önceden hesaplanmış katsayılar) ---------- */
function makeFft(n) {
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2), rev = new Uint32Array(n);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
  for (let i = 1; i < n; i++) rev[i] = (rev[i >> 1] >> 1) | (i & 1 ? n >> 1 : 0);
  const win = Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n));
  const re = new Float64Array(n), im = new Float64Array(n), pow = new Float64Array(n / 2);
  return (x, start) => {               // Hann pencereli güç spektrumu
    for (let i = 0; i < n; i++) { const j = start + i; re[rev[i]] = j < x.length ? x[j] * win[i] : 0; }
    im.fill(0);
    for (let len = 2; len <= n; len <<= 1) {
      const h = len >> 1, st = n / len;
      for (let i = 0; i < n; i += len) for (let k = 0; k < h; k++) {
        const c = cos[k * st], s = -sin[k * st], a = i + k, b = a + h;
        const tr = re[b] * c - im[b] * s, ti = re[b] * s + im[b] * c;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
    for (let k = 0; k < n / 2; k++) pow[k] = re[k] * re[k] + im[k] * im[k];
    return pow;
  };
}
const fftSpec = makeFft(N), fftChroma = makeFft(N_CHROMA);

/* ---------- mel süzgeç bankası ve DCT ---------- */
const mel = (f) => 2595 * Math.log10(1 + f / 700), melInv = (m) => 700 * (Math.pow(10, m / 2595) - 1);
const MEL = (() => {
  const lo = mel(40), hi = mel(10000);
  const pts = Array.from({ length: N_MEL + 2 }, (_, i) => melInv(lo + (hi - lo) * i / (N_MEL + 1)) * N / SR);
  return Array.from({ length: N_MEL }, (_, m) => {
    const [a, b, c] = pts.slice(m, m + 3), w = [];
    for (let k = Math.max(1, Math.floor(a)); k <= Math.ceil(c); k++) {
      const v = Math.max(0, Math.min((k - a) / (b - a), (c - k) / (c - b)));
      if (v > 0) w.push([k, v]);
    }
    return w.length ? w : [[Math.max(1, Math.round(b)), 1]];
  });
})();
const DCT = Array.from({ length: N_MFCC }, (_, i) =>
  Float64Array.from({ length: N_MEL }, (_, m) => Math.cos(Math.PI * (i + 1) * (m + 0.5) / N_MEL) * Math.sqrt(2 / N_MEL)));

/* Krumhansl-Kessler ton profilleri (majör ve minör) */
const KK_MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KK_MIN = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

const mean = (a) => { let s = 0; for (const v of a) s += v; return a.length ? s / a.length : 0; };
const std = (a) => { const m = mean(a); let s = 0; for (const v of a) s += (v - m) * (v - m); return a.length ? Math.sqrt(s / a.length) : 0; };
function pearson(a, b, shift) {
  const ma = mean(a), mb = mean(b);
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < 12; i++) { const x = a[(i + shift) % 12] - ma, y = b[i] - mb; ab += x * y; aa += x * x; bb += y * y; }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}

/* Vektörün düzeni: [grup, boyut sayısı] */
const GROUPS = [['tini', 2 * N_MFCC], ['parlaklik', 6], ['ritim', 6], ['armoni', 15]];
const DIM = GROUPS.reduce((s, g) => s + g[1], 0);

/* x: 22050 Hz mono örnekler → { v: Float64Array(DIM), bpm, key, minor, centroid } ya da ses yoksa null */
function extract(x) {
  if (x.length < SR) return null;
  const nF = Math.floor((x.length - N) / HOP) + 1;
  // sessiz kareler ayıklanır (en yüksek karenin 40 dB altı)
  const rms = new Float64Array(nF);
  for (let f = 0; f < nF; f++) {
    let e = 0; for (let i = f * HOP, z = i + N; i < z; i++) e += x[i] * x[i];
    rms[f] = Math.sqrt(e / N);
  }
  const peak = rms.reduce((a, b) => Math.max(a, b), 0);
  if (peak < 1e-3) return null;
  const active = Array.from(rms, (r) => r > peak * 0.01);

  // 1. geçiş: mel enerjileri ve spektral ölçüler
  const mels = [], cent = [], roll = [], flat = [], low = [], high = [];
  let maxMel = 0;
  for (let f = 0; f < nF; f++) {
    const p = fftSpec(x, f * HOP);
    const row = new Float64Array(N_MEL);
    for (let m = 0; m < N_MEL; m++) { let s = 0; for (const [k, w] of MEL[m]) s += p[k] * w; row[m] = s; if (s > maxMel) maxMel = s; }
    mels.push(row);
    if (!active[f]) continue;
    let tot = 1e-12, num = 0, lo = 0, hi = 0;
    for (let k = 2; k < N / 2; k++) { const v = p[k], hz = k * SR / N; tot += v; num += v * hz; if (hz < 200) lo += v; else if (hz > 3000) hi += v; }
    let acc = 0, r = 2; while (r < N / 2 - 1 && acc < 0.85 * tot) acc += p[r++];
    let lg = 0; for (let k = 2; k < N / 2; k++) lg += Math.log(p[k] + tot * 1e-9);
    cent.push(Math.log2(num / tot + 50)); roll.push(Math.log2(r * SR / N));
    flat.push(lg / (N / 2 - 2) - Math.log(tot / (N / 2 - 2)));
    low.push(lo / tot); high.push(Math.log10(hi / tot + 1e-4));
  }

  // 2. geçiş: log-mel, MFCC ve vuruş zarfı (spektral akı); taban en yüksek değerin 60 dB altı
  const cc = Array.from({ length: N_MFCC }, () => []);
  const flux = new Float64Array(nF);
  const floor = maxMel * 1e-6;
  let prev = null;
  for (let f = 0; f < nF; f++) {
    const lm = mels[f].map((v) => Math.log(v + floor));
    if (prev) { let s = 0; for (let m = 0; m < N_MEL; m++) s += Math.max(0, lm[m] - prev[m]); flux[f] = s / N_MEL; }
    prev = lm;
    if (active[f]) for (let i = 0; i < N_MFCC; i++) { let s = 0; for (let m = 0; m < N_MEL; m++) s += lm[m] * DCT[i][m]; cc[i].push(s); }
  }

  // ritim: vuruş zarfının özilintisi
  const fps = SR / HOP, half = Math.round(fps * 0.4);
  const on = flux.map((v, i) => {
    let s = 0, n = 0; for (let j = Math.max(0, i - half); j < Math.min(nF, i + half); j++) { s += flux[j]; n++; }
    return Math.max(0, v - s / n);
  });
  const ac = (lag) => { let s = 0; for (let i = lag; i < nF; i++) s += on[i] * on[i - lag]; return s / Math.max(1, nF - lag); };
  const r0 = ac(0) || 1e-9;
  let bpm = 0, best = -1, clarity = 0;
  for (let lag = Math.ceil(fps * 60 / 200); lag <= Math.min(nF - 1, Math.floor(fps * 60 / 50)); lag++) {
    const b = 60 * fps / lag, r = ac(lag) / r0, w = r * Math.exp(-0.5 * Math.pow(Math.log2(b / 115) / 0.9, 2));
    if (w > best) {
      best = w; clarity = r;
      const a = ac(lag - 1), c = ac(lag + 1), m = ac(lag), d = a - 2 * m + c;    // parabolik ara değerleme
      bpm = 60 * fps / (lag + (d ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / d)) : 0));
    }
  }
  const onMean = mean(on), onMax = on.reduce((a, b) => Math.max(a, b), 0);
  let hits = 0;
  for (let i = 1; i < nF - 1; i++) if (on[i] > on[i - 1] && on[i] >= on[i + 1] && on[i] > onMean + 0.15 * onMax) hits++;

  // armoni: 12 nota sınıfının enerjisi, bulunan tona göre döndürülür (şarkının tonundan bağımsız olsun diye)
  const chroma = new Float64Array(12), cf = [];
  let last = null;
  for (let s = 0; s + N_CHROMA <= x.length; s += N_CHROMA) {
    const p = fftChroma(x, s), c = new Float64Array(12);
    for (let k = Math.ceil(80 * N_CHROMA / SR); k < 2100 * N_CHROMA / SR; k++) {
      if (p[k] < p[k - 1] || p[k] < p[k + 1]) continue;                          // yalnızca tepe noktaları
      const m = Math.round(12 * Math.log2(k * SR / N_CHROMA / 440) + 69);
      c[((m % 12) + 12) % 12] += Math.sqrt(p[k]);
    }
    const t = c.reduce((a, b) => a + b, 0);
    if (t < 1e-6) continue;
    for (let i = 0; i < 12; i++) { c[i] /= t; chroma[i] += c[i]; }
    if (last) { let d = 0; for (let i = 0; i < 12; i++) d += Math.abs(c[i] - last[i]); cf.push(d); }
    last = c;
  }
  const ct = chroma.reduce((a, b) => a + b, 0) || 1;
  for (let i = 0; i < 12; i++) chroma[i] /= ct;
  let maj = -2, min = -2, kMaj = 0, kMin = 0;
  for (let k = 0; k < 12; k++) {
    const a = pearson(chroma, KK_MAJ, k), b = pearson(chroma, KK_MIN, k);
    if (a > maj) { maj = a; kMaj = k; }
    if (b > min) { min = b; kMin = k; }
  }
  const minor = min > maj, key = minor ? kMin : kMaj;
  let ent = 0; for (const c of chroma) if (c > 0) ent -= c * Math.log2(c);

  const act = Array.from(rms).filter((_, i) => active[i]);
  const v = Float64Array.from([
    ...cc.map(mean), ...cc.map(std),
    mean(cent), std(cent), mean(roll), mean(flat), mean(low), mean(high),
    Math.log2(bpm || 60), clarity, hits / (x.length / SR), mean(flux), onMean ? Math.log2(onMax / onMean) : 0, std(act) / (mean(act) || 1),
    ...Array.from({ length: 12 }, (_, i) => Math.sqrt(chroma[(i + key) % 12])), maj - min, ent, mean(cf),
  ]);
  return { v, bpm, key, minor, centroid: Math.pow(2, mean(cent)) - 50 };
}

/* AudioBuffer → 22050 Hz mono, en çok 30 saniye (ortadan) */
async function toMono(buf, maxSec = 30) {
  const dur = Math.min(maxSec, buf.duration), off = Math.max(0, (buf.duration - dur) / 2);
  const oc = new OfflineAudioContext(1, Math.max(1, Math.floor(dur * SR)), SR);
  const s = oc.createBufferSource();
  s.buffer = buf; s.connect(oc.destination); s.start(0, off);
  return (await oc.startRendering()).getChannelData(0);
}
const analyze = async (buf) => extract(await toMono(buf));

globalThis.PikselAnaliz = { SR, DIM, GROUPS, extract, toMono, analyze };
})();
