/* Piksel Senfoni — resim ⇄ müzik dönüştürücü
 * Tüm işlem tarayıcıda yapılır: Canvas (görüntü), Web Audio API (ses sentezi),
 * kendi FFT ve Goertzel uygulamamız (frekans analizi). Sunucu gerekmez. */
(() => {
'use strict';

/* ================================================================
 * 0. Yardımcılar
 * ================================================================ */
const $ = (id) => document.getElementById(id);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const rootCss = getComputedStyle(document.documentElement);
const tok = (name) => rootCss.getPropertyValue(name).trim();
const COLOR = {
  paper: tok('--color-paper'), paper2: tok('--color-paper-2'), paper3: tok('--color-paper-3'),
  ink: tok('--color-ink'), accent: tok('--color-accent'), accent2: tok('--color-accent-2'), rule: tok('--color-rule'),
};
// Boş pikseller için koyu zemin (RGB olarak; PNG ve geri dönüşümde de kullanılır)
const EMPTY_RGB = [26, 14, 34];

function setStatus(el, msg, kind) {
  el.textContent = msg || '';
  el.classList.toggle('is-error', kind === 'error');
  el.classList.toggle('is-ok', kind === 'ok');
}
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

/* ---------- renk uzayı ---------- */
function rgb2hsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
  }
  return { h, s: mx ? d / mx : 0, v: mx };
}
function hsv2rgb(h, s, v) {
  h = ((h % 360) + 360) % 360;
  const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
  let r, g, b;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}
const cellFromRgb = (r, g, b) => ({ r, g, b, ...rgb2hsv(r, g, b) });
const cellFromHsv = (h, s, v) => cellFromRgb(...hsv2rgb(h, s, v));
const angDiff = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

/* ---------- müzik teorisi ---------- */
const NOTE_TR = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
const SCALES = {
  pent: [0, 2, 4, 7, 9],
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  hicaz: [0, 1, 4, 5, 7, 8, 10],
  chrom: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};
const pc = (m) => ((m % 12) + 12) % 12;
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const noteName = (m) => NOTE_TR[pc(m)] + (Math.floor(m / 12) - 1);
function scaleNotes(scale, lo, hi) {
  const out = [];
  for (let m = lo; m <= hi; m++) if (SCALES[scale].includes(pc(m))) out.push(m);
  return out;
}
function quantize(midi, scale) {
  const set = SCALES[scale];
  for (let d = 0; d < 12; d++) {
    if (set.includes(pc(midi - d))) return midi - d;
    if (set.includes(pc(midi + d))) return midi + d;
  }
  return midi;
}
/* Tarama modunda satır → nota: alt satır pes, üst satır tiz, ortası ≈ Fa#4 */
function rowNotes(rows, scale) {
  const all = scaleNotes(scale, 24, 120);
  let mid = all.findIndex((m) => m >= 66);
  let start = clamp(mid - Math.floor(rows / 2), 0, Math.max(0, all.length - rows));
  const out = new Array(rows);
  for (let r = 0; r < rows; r++) out[r] = all[start + (rows - 1 - r)];
  return out;
}

/* ================================================================
 * 1. Sekmeler (durum adres çubuğunda: #resim, #muzik, #nasil)
 * ================================================================ */
const TABS = ['resim', 'muzik', 'nasil'];
function showTab() {
  let h = location.hash.slice(1);
  if (!TABS.includes(h)) h = 'resim';
  for (const t of TABS) {
    $('panel-' + t).hidden = t !== h;
    $('tab-' + t).setAttribute('aria-selected', String(t === h));
  }
  if (h !== 'resim') stopPlayback();
  if (h !== 'muzik') stopSound();
  PikselOneri.stopPreview();
  requestAnimationFrame(() => { drawImage(); drawPipeline(); drawAudio(); });
}
window.addEventListener('hashchange', showTab);

/* ================================================================
 * 2. Canvas'a piksel ızgarası çizme
 * ================================================================ */
function sizeCanvas(cv) {
  const r = cv.getBoundingClientRect();
  const d = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(r.width * d)), h = Math.max(1, Math.round(r.height * d));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  return { W: w, H: h, d };
}
function fitRect(W, H, aspect) {
  let w = W, h = W / aspect;
  if (h > H) { h = H; w = H * aspect; }
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}
/* grid: rows × cols dizisi; hücre {r,g,b} ya da null (boş) */
function drawGrid(cv, grid, cols, rows, aspect, overlay) {
  const ctx = cv.getContext('2d');
  const { W, H, d } = sizeCanvas(cv);
  ctx.fillStyle = COLOR.paper2;
  ctx.fillRect(0, 0, W, H);
  if (!grid) return null;
  const pad = 12 * d;
  const R = fitRect(W - pad * 2, H - pad * 2, aspect);
  R.x += pad; R.y += pad;
  const cw = R.w / cols, ch = R.h / rows;
  const gap = Math.min(cw, ch) >= 7 * d ? Math.max(1, Math.round(d)) : 0;
  ctx.fillStyle = COLOR.paper;
  ctx.fillRect(R.x, R.y, R.w, R.h);
  for (let r = 0; r < rows; r++) {
    const y0 = Math.round(R.y + r * ch), y1 = Math.round(R.y + (r + 1) * ch);
    for (let c = 0; c < cols; c++) {
      const cell = grid[r][c];
      const x0 = Math.round(R.x + c * cw), x1 = Math.round(R.x + (c + 1) * cw);
      const rgb = cell ? [cell.r, cell.g, cell.b] : EMPTY_RGB;
      ctx.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
      ctx.fillRect(x0 + gap, y0 + gap, x1 - x0 - gap, y1 - y0 - gap);
    }
  }
  const geo = { R, cw, ch, d, gap };
  if (overlay) overlay(ctx, geo);
  return geo;
}
/* ızgarayı tam piksel boyutunda bir canvas'a basar (PNG ve geri dönüşüm için) */
function gridToCanvas(grid, cols, rows, scale) {
  const cv = document.createElement('canvas');
  cv.width = cols * scale; cv.height = rows * scale;
  const ctx = cv.getContext('2d');
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const cell = grid[r][c];
    const rgb = cell ? [cell.r, cell.g, cell.b] : EMPTY_RGB;
    ctx.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
    ctx.fillRect(c * scale, r * scale, scale, scale);
  }
  return cv;
}

/* ================================================================
 * 3. RESİM → MÜZİK
 * ================================================================ */
const IM = {
  source: null, aspect: 16 / 9, grid: null, cols: 0, rows: 0, colAvg: [],
  buffer: null, step: 0.25, events: [], meta: null, playCol: -1, token: 0,
};
const imgUi = {
  stage: $('imgStage'), canvas: $('imgCanvas'), busy: $('imgBusy'), status: $('imgStatus'),
  play: $('playBtn'), stop: $('stopBtn'), wav: $('wavBtn'), toImage: $('toImageBtn'),
  bpm: $('bpm'), cols: $('cols'), poly: $('poly'), scale: $('scaleSel'), wave: $('waveSel'),
};
const imgMatch = new PikselOneri.Panel($('imgMatch')), audMatch = new PikselOneri.Panel($('audMatch'));
document.addEventListener('piksel:onizleme', () => { stopPlayback(); stopSound(); });
const imgMode = () => document.querySelector('input[name="imgMode"]:checked').value;

/* Alan ortalamasıyla pikselleştirme: her hücre, kapsadığı tüm piksellerin ortalamasıdır */
function pixelate(src, cols) {
  const sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height;
  const k = Math.min(1, 480 / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k));
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.imageSmoothingEnabled = false;
  cx.drawImage(src, 0, 0, w, h);
  const data = cx.getImageData(0, 0, w, h).data;
  const rows = clamp(Math.round(cols * h / w), 6, 36);
  const grid = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    const y0 = Math.floor(r * h / rows), y1 = Math.max(y0 + 1, Math.floor((r + 1) * h / rows));
    for (let c = 0; c < cols; c++) {
      const x0 = Math.floor(c * w / cols), x1 = Math.max(x0 + 1, Math.floor((c + 1) * w / cols));
      let sr = 0, sg = 0, sb = 0, n = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = (y * w + x) * 4, a = data[i + 3] / 255;
        sr += data[i] * a; sg += data[i + 1] * a; sb += data[i + 2] * a; n++;
      }
      row.push(cellFromRgb(Math.round(sr / n), Math.round(sg / n), Math.round(sb / n)));
    }
    grid.push(row);
  }
  return { grid, cols, rows, aspect: w / h };
}

function columnAverages(grid, cols, rows) {
  const out = [];
  for (let c = 0; c < cols; c++) {
    let r = 0, g = 0, b = 0, x = 0, y = 0, wsum = 0, s = 0, v = 0;
    for (let k = 0; k < rows; k++) {
      const p = grid[k][c];
      r += p.r; g += p.g; b += p.b; s += p.s; v += p.v;
      const w = p.s * p.v;
      x += Math.cos(p.h * Math.PI / 180) * w; y += Math.sin(p.h * Math.PI / 180) * w; wsum += w;
    }
    let h = Math.atan2(y, x) * 180 / Math.PI; if (h < 0) h += 360;
    out.push({ r: r / rows, g: g / rows, b: b / rows, h, s: s / rows, v: v / rows, chroma: wsum / rows });
  }
  return out;
}

const WAVE_GAIN = { sine: 1, triangle: 0.9, square: 0.42, sawtooth: 0.5 };

/* Bir notayı çevrimdışı ses bağlamına yerleştirir (ADSR zarfı ile) */
function voice(oc, dest, { t, dur, freq, amp, wave, cutoff, pan }) {
  const osc = oc.createOscillator();
  osc.type = wave; osc.frequency.value = freq;
  const g = oc.createGain();
  const att = 0.012, rel = 0.09;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(amp, t + att);
  g.gain.setTargetAtTime(amp * 0.7, t + att, dur * 0.35);
  g.gain.setValueAtTime(amp * 0.7, t + Math.max(att, dur - 0.01));
  g.gain.linearRampToValueAtTime(0, t + dur + rel);
  let node = osc;
  if (cutoff) {
    const f = oc.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = cutoff; f.Q.value = 0.7;
    node.connect(f); node = f;
  }
  node.connect(g);
  if (pan !== undefined && oc.createStereoPanner) {
    const p = oc.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(dest);
  } else g.connect(dest);
  osc.start(t); osc.stop(t + dur + rel + 0.02);
}

/* --- Yöntem 1: Tarama (spektral sentez) --- */
async function renderScan(opt) {
  const { grid, cols, rows } = IM;
  const step = 30 / opt.bpm, sr = 44100;
  const oc = new OfflineAudioContext(2, Math.ceil((cols * step + 1) * sr), sr);
  const comp = oc.createDynamicsCompressor(); comp.connect(oc.destination);
  const notes = rowNotes(rows, opt.scale);
  const events = [];
  const wg = WAVE_GAIN[opt.wave];
  for (let c = 0; c < cols; c++) {
    const cells = [];
    for (let r = 0; r < rows; r++) if (grid[r][c].v >= 0.15) cells.push({ r, p: grid[r][c] });
    cells.sort((a, b) => b.p.v - a.p.v);
    const chosen = cells.slice(0, opt.poly);
    const n = Math.max(1, chosen.length);
    const ev = { col: c, notes: [] };
    for (const { r, p } of chosen) {
      const midi = notes[r];
      voice(oc, comp, {
        t: c * step, dur: step * 0.92, freq: mtof(midi), wave: opt.wave,
        amp: Math.pow(p.v, 1.6) * 0.3 * wg / Math.sqrt(n),
        cutoff: 300 + p.s * 5000,
        pan: p.s < 0.1 ? 0 : (p.h / 180 - 1) * 0.7,
      });
      ev.notes.push({ midi, row: r });
    }
    events.push(ev);
  }
  const buffer = await oc.startRendering();
  const meta = {
    mode: 'scan', cols, rows, step, rowMidi: notes,
    V: grid.map((row) => row.map((p) => (p.v >= 0.15 ? p.v : 0))),
    grid,
  };
  return { buffer, events, step, meta };
}

/* --- Yöntem 2: Renk-melodi (HSV → nota) --- */
async function renderMelody(opt) {
  const { cols, rows } = IM;
  const avg = IM.colAvg;
  const step = 30 / opt.bpm, sr = 44100;
  const oc = new OfflineAudioContext(2, Math.ceil((cols * step + 1.2) * sr), sr);
  const comp = oc.createDynamicsCompressor(); comp.connect(oc.destination);
  const wg = WAVE_GAIN[opt.wave];
  const gray = scaleNotes(opt.scale, 48, 84);
  const events = [];
  const colMidi = [];
  for (let c = 0; c < cols; c++) {
    const a = avg[c];
    let midi;
    if (a.s >= 0.12) {
      const oct = 3 + Math.min(2, Math.floor(a.v * 3));
      midi = quantize(12 * (oct + 1) + Math.round(a.h / 30) % 12, opt.scale);
    } else {
      // gri sütun: renk tonu yok, nota parlaklıktan seçilir
      midi = gray[clamp(Math.round(a.v * (gray.length - 1)), 0, gray.length - 1)];
    }
    colMidi.push(midi);
    events.push({ col: c, notes: [{ midi }] });
  }
  // aynı notalar art arda gelirse bağla (legato)
  for (let c = 0; c < cols;) {
    let e = c + 1;
    while (e < cols && colMidi[e] === colMidi[c]) e++;
    const a = avg[c];
    const amp = (0.35 + 0.65 * Math.max(a.s, 0.15)) * 0.32 * wg * (0.4 + 0.6 * a.v);
    voice(oc, comp, { t: c * step, dur: (e - c) * step * 0.95, freq: mtof(colMidi[c]), wave: opt.wave, amp, cutoff: 900 + a.v * 6000, pan: 0 });
    voice(oc, comp, { t: c * step, dur: (e - c) * step * 0.95, freq: mtof(colMidi[c] + 12), wave: 'sine', amp: amp * 0.18, pan: 0 });
    c = e;
  }
  // bas: 8 sütunluk blokların baskın tonu
  for (let b = 0; b < cols; b += 8) {
    let x = 0, y = 0;
    for (let c = b; c < Math.min(cols, b + 8); c++) {
      const w = avg[c].chroma + 1e-4;
      x += Math.cos(avg[c].h * Math.PI / 180) * w; y += Math.sin(avg[c].h * Math.PI / 180) * w;
    }
    let h = Math.atan2(y, x) * 180 / Math.PI; if (h < 0) h += 360;
    const midi = quantize(36 + Math.round(h / 30) % 12, opt.scale);
    const len = Math.min(8, cols - b);
    voice(oc, comp, { t: b * step, dur: len * step * 0.98, freq: mtof(midi), wave: 'triangle', amp: 0.2, pan: 0 });
    for (let c = b; c < b + len; c++) events[c].bass = midi;
  }
  const buffer = await oc.startRendering();
  const meta = { mode: 'melody', cols, rows, step, colHue: avg.map((a) => a.h), colSat: avg.map((a) => a.s), grid: IM.grid };
  return { buffer, events, step, meta };
}

function imgOptions() {
  return {
    bpm: +imgUi.bpm.value, poly: +imgUi.poly.value, scale: imgUi.scale.value, wave: imgUi.wave.value, mode: imgMode(),
  };
}

/* Resmin havasından ses ayarı seçer: parlaklık ve sıcaklık gamı, kenar yoğunluğu tempoyu ve dalga biçimini belirler */
function styleFromImage(grid, cols, rows) {
  let v = 0, s = 0, warm = 0, wsum = 0, edge = 0, n = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const p = grid[r][c], w = p.s * p.v;
    v += p.v; s += p.s; warm += Math.cos((p.h - 30) * Math.PI / 180) * w; wsum += w;   // 30° (turuncu) en sıcak ton
    if (c + 1 < cols) { edge += Math.abs(p.v - grid[r][c + 1].v); n++; }
    if (r + 1 < rows) { edge += Math.abs(p.v - grid[r + 1][c].v); n++; }
  }
  v /= rows * cols; s /= rows * cols; warm = wsum > 1e-3 ? warm / wsum : 0; edge /= Math.max(1, n);
  const busy = clamp(edge / 0.16, 0, 1);
  let scale;
  if (v < 0.4) scale = warm > 0.3 && s > 0.35 ? 'hicaz' : 'minor';
  else if (s < 0.15) scale = 'minor';
  else scale = warm > 0 ? 'major' : 'pent';
  const bpm = clamp(Math.round((70 + 75 * busy + 35 * s * v) / 5) * 5, 60, 180);
  const wave = busy > 0.7 ? 'square' : busy > 0.45 ? 'sawtooth' : v > 0.6 && busy < 0.2 ? 'sine' : 'triangle';
  const poly = clamp(Math.round(3 + 4 * v), 3, 7);
  const words = [v < 0.4 ? 'koyu' : v > 0.62 ? 'aydınlık' : 'orta parlaklıkta', s < 0.15 ? 'soluk' : warm > 0.1 ? 'sıcak renkli' : warm < -0.1 ? 'soğuk renkli' : 'karışık renkli', busy > 0.6 ? 'hareketli' : busy < 0.3 ? 'sakin' : 'dengeli'];
  return { scale, bpm, wave, poly, words };
}
function applyAutoStyle() {
  if (!$('autoStyle').checked || !IM.grid) return;
  const st = styleFromImage(IM.grid, IM.cols, IM.rows);
  imgUi.scale.value = st.scale; imgUi.wave.value = st.wave;
  imgUi.bpm.value = st.bpm; $('bpmOut').textContent = st.bpm;
  imgUi.poly.value = st.poly; $('polyOut').textContent = st.poly;
  $('autoHint').textContent = `Bu resim ${st.words.join(', ')}; gam, tempo ve dalga biçimi buna göre seçildi.`;
}
function manualStyle() {
  if (!$('autoStyle').checked) return;
  $('autoStyle').checked = false;
  $('autoHint').textContent = AUTO_OFF;
}
const AUTO_OFF = 'Ayarları sen seçiyorsun. İşaretlersen resmin renklerine göre seçilir.';

async function rebuildAudio() {
  if (!IM.grid) return;
  stopPlayback();
  const myToken = ++IM.token;
  imgUi.busy.hidden = false;
  [imgUi.play, imgUi.wav, imgUi.toImage].forEach((b) => (b.disabled = true));
  try {
    const opt = imgOptions();
    const res = opt.mode === 'scan' ? await renderScan(opt) : await renderMelody(opt);
    if (myToken !== IM.token) return;
    Object.assign(IM, { buffer: res.buffer, events: res.events, step: res.step, meta: res.meta });
    [imgUi.play, imgUi.wav, imgUi.toImage].forEach((b) => (b.disabled = false));
    setStatus(imgUi.status, `${IM.cols} × ${IM.rows} piksel, ${res.buffer.duration.toFixed(1)} saniyelik ses hazır.`, 'ok');
    updateReadout(-1);
    imgMatch.show(IM.buffer, { source: 'sentez', bpm: opt.bpm });
  } catch (err) {
    console.error(err);
    if (myToken === IM.token) setStatus(imgUi.status, 'Ses üretilemedi. Tarayıcın Web Audio API desteklemiyor olabilir.', 'error');
  } finally {
    if (myToken === IM.token) imgUi.busy.hidden = true;
  }
}
const rebuildSoon = debounce(rebuildAudio, 220);

function setImageSource(src, label) {
  IM.source = src;
  repixelate();
  imgUi.stage.classList.add('is-filled');
  setStatus(imgUi.status, label || 'Resim yüklendi.');
}
function repixelate() {
  if (!IM.source) return;
  const p = pixelate(IM.source, +imgUi.cols.value);
  Object.assign(IM, p, { colAvg: columnAverages(p.grid, p.cols, p.rows), playCol: -1 });
  drawImage();
  drawPipeline();
  applyAutoStyle();
  rebuildAudio();
}

/* Görüntü işleme adımlarını gösterir: orijinal ve H, S, V kanalları */
function drawPipeline() {
  if (!IM.grid || $('panel-resim').hidden) return;
  $('pipeline').hidden = false;
  const fitDraw = (cv, src) => {
    const { W, H } = sizeCanvas(cv);
    const ctx = cv.getContext('2d');
    ctx.fillStyle = COLOR.paper; ctx.fillRect(0, 0, W, H);
    const sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height;
    const R = fitRect(W, H, sw / sh);
    ctx.imageSmoothingEnabled = src === IM.source;
    ctx.drawImage(src, R.x, R.y, R.w, R.h);
  };
  fitDraw($('pipeOrig'), IM.source);
  const chan = (fn) => IM.grid.map((row) => row.map(fn));
  const maps = {
    pipeH: chan((p) => p.s < 0.08 ? cellFromRgb(40, 40, 40) : cellFromHsv(p.h, 1, 1)),
    pipeS: chan((p) => { const g = Math.round(p.s * 255); return cellFromRgb(g, g, g); }),
    pipeV: chan((p) => { const g = Math.round(p.v * 255); return cellFromRgb(g, g, g); }),
  };
  for (const id in maps) fitDraw($(id), gridToCanvas(maps[id], IM.cols, IM.rows, 1));
}

function drawImage() {
  if ($('panel-resim').hidden) return;
  drawGrid(imgUi.canvas, IM.grid, IM.cols, IM.rows, IM.aspect, (ctx, g) => {
    const c = IM.playCol;
    if (c < 0 || c >= IM.cols) return;
    const { R, cw, ch, d } = g;
    // çalan sütun dışındakileri karart, imleci ember ile çiz
    ctx.fillStyle = COLOR.paper;
    ctx.globalAlpha = 0.45;
    ctx.fillRect(R.x, R.y, c * cw, R.h);
    ctx.fillRect(R.x + (c + 1) * cw, R.y, R.w - (c + 1) * cw, R.h);
    ctx.globalAlpha = 1;
    ctx.lineWidth = 3 * d;
    ctx.strokeStyle = COLOR.accent;
    ctx.strokeRect(R.x + c * cw - 1.5 * d, R.y - 1.5 * d, cw + 3 * d, R.h + 3 * d);
    const ev = IM.events[c];
    if (ev && IM.meta && IM.meta.mode === 'scan') {
      ctx.lineWidth = 2 * d;
      ctx.strokeStyle = COLOR.accent2;
      for (const n of ev.notes) ctx.strokeRect(R.x + c * cw + d, R.y + n.row * ch + d, cw - 2 * d, ch - 2 * d);
    }
  });
}

function updateReadout(col) {
  const total = IM.cols || 0;
  const pad = (n) => String(n).padStart(2, '0');
  $('roStep').innerHTML = `${pad(col < 0 ? 0 : col + 1)}<span class="figure__sep">/</span>${pad(total)}`;
  const ev = IM.events[col];
  if (!ev || !ev.notes.length) {
    $('roNote').textContent = col < 0 ? 'Sessiz' : 'Es';
    $('roHz').innerHTML = `0<span class="figure__unit">Hz</span>`;
  } else {
    const names = ev.notes.slice(0, 3).map((n) => noteName(n.midi));
    const more = ev.notes.length > 3 ? ` +${ev.notes.length - 3}` : '';
    $('roNote').textContent = names.join(', ') + more + (ev.bass ? `, bas ${noteName(ev.bass)}` : '');
    $('roHz').innerHTML = `${Math.round(mtof(ev.notes[0].midi))}<span class="figure__unit">Hz</span>`;
  }
  const a = IM.colAvg[col];
  const sw = $('roSwatch');
  if (a) {
    sw.style.background = `rgb(${a.r | 0},${a.g | 0},${a.b | 0})`;
    $('roHsv').textContent = `Ton ${Math.round(a.h)}°, doygunluk ${a.s.toFixed(2)}, parlaklık ${a.v.toFixed(2)}`;
  } else {
    sw.style.background = '';
    $('roHsv').textContent = 'Ton 0°, doygunluk 0, parlaklık 0';
  }
}

/* ---------- çalma ---------- */
let actx = null, playSrc = null, playStart = 0, playOffset = 0, rafId = 0;
function audioCtx() {
  if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
  if (actx.state === 'suspended') actx.resume();
  return actx;
}
function play(fromCol = 0) {
  if (!IM.buffer) return;
  stopPlayback();
  PikselOneri.stopPreview();
  const ctx = audioCtx();
  const src = ctx.createBufferSource();
  src.buffer = IM.buffer;
  src.connect(ctx.destination);
  playOffset = fromCol * IM.step;
  src.start(0, playOffset);
  playStart = ctx.currentTime;
  playSrc = src;
  imgUi.stop.disabled = false;
  imgUi.play.textContent = 'Baştan çal';
  src.onended = () => { if (playSrc === src) stopPlayback(); };
  const tick = () => {
    const t = ctx.currentTime - playStart + playOffset;
    const col = Math.floor(t / IM.step);
    if (col !== IM.playCol) {
      IM.playCol = col < IM.cols ? col : -1;
      drawImage();
      updateReadout(IM.playCol);
    }
    rafId = requestAnimationFrame(tick);
  };
  tick();
}
function stopPlayback() {
  cancelAnimationFrame(rafId);
  if (playSrc) { const s = playSrc; playSrc = null; try { s.stop(); } catch (_) {} }
  imgUi.stop.disabled = true;
  imgUi.play.textContent = 'Çal';
  if (IM.playCol !== -1) { IM.playCol = -1; drawImage(); updateReadout(-1); }
}

/* ---------- WAV kodlama (16 bit PCM) ---------- */
function encodeWav(buf) {
  const ch = buf.numberOfChannels, sr = buf.sampleRate, n = buf.length;
  const ab = new ArrayBuffer(44 + n * ch * 2), dv = new DataView(ab);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, ch, true);
  dv.setUint32(24, sr, true); dv.setUint32(28, sr * ch * 2, true); dv.setUint16(32, ch * 2, true); dv.setUint16(34, 16, true);
  str(36, 'data'); dv.setUint32(40, n * ch * 2, true);
  const chans = []; for (let c = 0; c < ch; c++) chans.push(buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) {
    const s = clamp(chans[c][i], -1, 1);
    dv.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2;
  }
  return new Blob([ab], { type: 'audio/wav' });
}

/* ---------- örnek resim: piksel gün batımı ---------- */
function sampleImage() {
  const w = 64, h = 36;
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');
  const put = (x, y, hsv) => { const [r, g, b] = hsv2rgb(...hsv); ctx.fillStyle = `rgb(${r},${g},${b})`; ctx.fillRect(x, y, 1, 1); };
  const horizon = 23, sunX = 44, sunY = 15;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const ridge = 19 + Math.round(2.2 * Math.sin(x * 0.21) + 1.6 * Math.sin(x * 0.53 + 1) + (x < 26 ? -2 : 1.5));
    if (y < horizon) {
      const band = Math.floor(y / 3) * 3 / horizon;            // 3 satırlık şeritler: piksel sanatı bantlaması
      let hsv = [275 - band * 250, 0.7 + band * 0.2, 0.32 + band * 0.68];
      if (Math.hypot(x - sunX, (y - sunY) * 1.1) < 6.5) hsv = [48, 0.75, 1];
      else if (Math.hypot(x - sunX, (y - sunY) * 1.1) < 8) hsv = [35, 0.85, 1];
      if (y >= ridge) hsv = [195 + (x % 7 === 0 ? 10 : 0), 0.65, 0.22 + (y - ridge) * 0.02];
      if (y < 9 && (x * 7 + y * 13) % 41 === 0) hsv = [60, 0.1, 1];   // yıldızlar
      put(x, y, hsv);
    } else {
      const d = y - horizon;
      let hsv = [218, 0.8, 0.55 - d * 0.03];
      if (Math.abs(x - sunX) < 6 - d * 0.35 && (y + x) % 3 !== 0) hsv = [30, 0.85, 0.95 - d * 0.04];
      if (x > 6 && x < 20 && d > 4 && d < 8) hsv = [120, 0.55, 0.45];   // kıyı otları
      put(x, y, hsv);
    }
  }
  return cv;
}

/* ---------- olaylar: resim sekmesi ---------- */
function loadImageFile(file) {
  if (!file) return;
  markSample($('imgSamples'), null);
  if (!file.type.startsWith('image/')) { setStatus(imgUi.status, 'Bu dosya bir resim değil. jpg, png ya da webp seç.', 'error'); return; }
  const url = URL.createObjectURL(file);
  const im = new Image();
  im.onload = () => setImageSource(im, `"${file.name}" yüklendi.`);
  im.onerror = () => setStatus(imgUi.status, 'Bu dosya resim olarak açılamadı. Başka bir dosya dene.', 'error');
  im.src = url;
}
$('imgFile').addEventListener('change', (e) => loadImageFile(e.target.files[0]));
/* Hazır örnekler: tıklanan örnek işaretlenir, bilgisayardan dosya seçilince işaret kalkar */
function markSample(box, btn) { box.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === btn))); }
function sampleButton(box, name, onClick) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'sample'; b.setAttribute('aria-pressed', 'false');
  b.append(Object.assign(document.createElement('span'), { textContent: name }));
  b.addEventListener('click', () => { markSample(box, b); onClick(); });
  box.append(b);
  return b;
}
for (const { ad, src } of [{ ad: 'Gün batımı', src: sampleImage().toDataURL() }, ...PikselOrnek.resimler]) {
  const im = new Image();
  im.alt = ''; im.src = src;
  sampleButton($('imgSamples'), ad, async () => { await im.decode(); setImageSource(im, `Örnek yüklendi: ${ad}.`); }).prepend(im);
}
setupDrop(imgUi.stage, $('imgDrop'), loadImageFile);

imgUi.play.addEventListener('click', () => play(0));
imgUi.stop.addEventListener('click', stopPlayback);
imgUi.canvas.addEventListener('click', (e) => {
  if (!IM.buffer) return;
  const r = imgUi.canvas.getBoundingClientRect(), d = window.devicePixelRatio || 1;
  const pad = 12 * d;
  const R = fitRect(imgUi.canvas.width - pad * 2, imgUi.canvas.height - pad * 2, IM.aspect);
  const x = (e.clientX - r.left) * d - pad - R.x;
  const col = Math.floor(x / (R.w / IM.cols));
  if (col >= 0 && col < IM.cols) play(col);
});
imgUi.wav.addEventListener('click', () => IM.buffer && download(encodeWav(IM.buffer), `piksel-senfoni-${imgMode()}.wav`));
imgUi.toImage.addEventListener('click', () => {
  if (!IM.buffer) return;
  stopPlayback();
  loadAudioBuffer(IM.buffer, { meta: IM.meta, label: 'Resimden üretilen ses yüklendi. Döngü görünümü açık.' });
  location.hash = '#muzik';
});

const MODE_HINT = {
  scan: 'Sütunlar soldan sağa okunur. Satır yüksekliği notayı, parlaklık ses şiddetini belirler.',
  melody: 'Her sütunun ortalama rengi tek bir notadır: renk tonu nota adını, parlaklık oktavı seçer.',
};
document.querySelectorAll('input[name="imgMode"]').forEach((el) => el.addEventListener('change', () => {
  $('modeHint').textContent = MODE_HINT[imgMode()];
  $('polyField').hidden = imgMode() !== 'scan';
  rebuildAudio();
}));
[imgUi.scale, imgUi.wave].forEach((el) => el.addEventListener('change', () => { manualStyle(); rebuildAudio(); }));
$('autoStyle').addEventListener('change', () => {
  if ($('autoStyle').checked) { applyAutoStyle(); rebuildAudio(); } else $('autoHint').textContent = AUTO_OFF;
});
imgUi.bpm.addEventListener('input', () => { $('bpmOut').textContent = imgUi.bpm.value; manualStyle(); rebuildSoon(); });
imgUi.poly.addEventListener('input', () => { $('polyOut').textContent = imgUi.poly.value; manualStyle(); rebuildSoon(); });
const repixSoon = debounce(repixelate, 200);
imgUi.cols.addEventListener('input', () => { $('colsOut').textContent = imgUi.cols.value; repixSoon(); });

/* ================================================================
 * 4. MÜZİK → RESİM
 * ================================================================ */
const AU = { buffer: null, frames: null, cols: 96, rows: 40, grid: null, meta: null, live: false, recon: null, token: 0 };
const audUi = {
  stage: $('audStage'), canvas: $('audCanvas'), busy: $('audBusy'), status: $('audStatus'),
  cols: $('aCols'), rows: $('aRows'), png: $('pngBtn'), toMusic: $('toMusicBtn'), mic: $('micBtn'),
  compare: $('compare'), orig: $('origCanvas'),
};
const audMode = () => document.querySelector('input[name="audMode"]:checked').value;

/* ---------- FFT (radix-2, yerinde) ---------- */
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
      }
    }
  }
}
const N_FFT = 4096;
const HANN = Float32Array.from({ length: N_FFT }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N_FFT - 1)));

function bandEdges(rows, sr, n) {
  const fmin = 60, fmax = Math.min(8000, sr / 2 - 1);
  const edges = [];
  for (let i = 0; i <= rows; i++) {
    const f = fmin * Math.pow(fmax / fmin, i / rows);
    edges.push(Math.round(f * n / sr));
  }
  return edges;
}
/* Bir genlik spektrumundan sütun özelliklerini çıkarır */
function spectrumFeatures(mags, sr, n, rows, edges, rms) {
  const bands = new Float32Array(rows);
  for (let b = 0; b < rows; b++) {
    const k0 = edges[b], k1 = Math.max(k0 + 1, edges[b + 1]);
    let m = 0;
    for (let k = k0; k < k1 && k < mags.length; k++) if (mags[k] > m) m = mags[k];
    bands[b] = 20 * Math.log10(m + 1e-9);
  }
  const chroma = new Float32Array(12);
  let num = 0, den = 0, hf = 0, tot = 0;
  for (let k = 1; k < mags.length; k++) {
    const f = k * sr / n, m = mags[k], p = m * m;
    num += f * m; den += m; tot += p;
    if (f > 5000) hf += p;
    if (f >= 55 && f <= 2000) chroma[pc(Math.round(12 * Math.log2(f / 440) + 69))] += p;
  }
  return { bands, chroma, centroid: den ? num / den : 0, hf: tot ? hf / tot : 0, rms };
}

function monoOf(buf) {
  if (buf.numberOfChannels === 1) return buf.getChannelData(0);
  const out = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) out[i] += d[i] / buf.numberOfChannels;
  }
  return out;
}

/* Kısa zamanlı Fourier dönüşümü: her piksel sütunu için bir pencere */
function analyzeBuffer(buf, cols, rows) {
  const x = monoOf(buf), sr = buf.sampleRate, len = x.length;
  const edges = bandEdges(rows, sr, N_FFT);
  const re = new Float64Array(N_FFT), im = new Float64Array(N_FFT), mags = new Float32Array(N_FFT / 2);
  const frames = [];
  for (let c = 0; c < cols; c++) {
    const center = Math.floor((c + 0.5) / cols * len), start = center - N_FFT / 2;
    for (let i = 0; i < N_FFT; i++) {
      const j = start + i;
      re[i] = j >= 0 && j < len ? x[j] * HANN[i] : 0; im[i] = 0;
    }
    fft(re, im);
    for (let k = 0; k < N_FFT / 2; k++) mags[k] = Math.hypot(re[k], im[k]) / (N_FFT / 4);
    const s0 = Math.floor(c / cols * len), s1 = Math.floor((c + 1) / cols * len);
    const hop = Math.max(1, Math.floor((s1 - s0) / 2048));
    let e = 0, cnt = 0;
    for (let i = s0; i < s1; i += hop) { e += x[i] * x[i]; cnt++; }
    frames.push(spectrumFeatures(mags, sr, N_FFT, rows, edges, Math.sqrt(e / Math.max(1, cnt))));
  }
  return frames;
}

/* Özellikleri 0–1 aralığına normalleştirir */
function normalizeFrames(frames, live) {
  let maxDb = -Infinity, maxRms = 0, minRms = Infinity;
  for (const f of frames) if (f) {
    for (const v of f.bands) if (v > maxDb) maxDb = v;
    if (f.rms > maxRms) maxRms = f.rms;
    if (f.rms < minRms) minRms = f.rms;
  }
  if (live) { maxDb = Math.max(maxDb, -48); maxRms = Math.max(maxRms, 0.03); minRms = 0; }
  const range = 70;
  return frames.map((f) => f && {
    bands: Array.from(f.bands, (v) => clamp((v - (maxDb - range)) / range, 0, 1)),
    energy: maxRms ? (live ? f.rms / maxRms : 0.2 + 0.8 * (f.rms - minRms) / (maxRms - minRms + 1e-9)) : 0,
    cent: clamp(Math.log(Math.max(f.centroid, 100) / 100) / Math.log(60), 0, 1),
    hf: f.hf, chroma: f.chroma,
  });
}

/* --- Görünüm 1: spektrogram --- */
function gridSpectrogram(nf, cols, rows) {
  const grid = [];
  for (let r = 0; r < rows; r++) {
    const row = [], b = rows - 1 - r;            // alt satır = pes frekans
    const hue = 280 * b / Math.max(1, rows - 1);
    for (let c = 0; c < cols; c++) {
      const f = nf[c];
      const v = f ? f.bands[b] : 0;
      row.push(v < 0.05 ? null : cellFromHsv(hue, 0.85, Math.pow(v, 1.1)));
    }
    grid.push(row);
  }
  return grid;
}

/* --- Görünüm 2: piksel manzara --- */
function gridLandscape(nf, cols, rows) {
  const horizon = Math.round(rows * 0.62);
  const gch = new Float32Array(12);
  for (const f of nf) if (f) for (let i = 0; i < 12; i++) gch[i] += f.chroma[i];
  const skyHue = gch.indexOf(Math.max(...gch)) * 30;
  const hash = (a) => { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) % 1000; };
  const grid = Array.from({ length: rows }, () => new Array(cols));
  for (let c = 0; c < cols; c++) {
    const f = nf[c];
    let hue = skyHue, sat = 0.6, height = 0;
    if (f) {
      const tot = f.chroma.reduce((a, b) => a + b, 0);
      if (tot > 1e-9) hue = f.chroma.indexOf(Math.max(...f.chroma)) * 30;
      sat = 0.45 + 0.5 * f.cent;
      height = Math.round(Math.pow(f.energy, 0.8) * (horizon - 2));
    }
    for (let r = 0; r < rows; r++) {
      let cell;
      if (r < horizon) {
        if (height && r >= horizon - height) {
          const t = (horizon - r) / height;
          cell = r === horizon - height ? cellFromHsv(hue, sat * 0.5, 1) : cellFromHsv(hue, sat, 0.42 + 0.5 * t);
        } else {
          let v = 0.1 + 0.2 * (r / horizon);
          if (r > horizon * 0.45 && (r + c) % 2 === 0) v += 0.05;   // dither
          cell = cellFromHsv(skyHue + 200, 0.55, v);
          if (f && r < horizon * 0.55 && hash(c * 131 + r * 17) < 5 + f.hf * 300) cell = cellFromHsv(55, 0.15, 0.95);
        }
      } else {
        const m = r - horizon;
        let v = 0.07 + ((r + c) % 2) * 0.03;
        cell = cellFromHsv(skyHue + 200, 0.5, v);
        if (height && m < height) {
          const t = (m + 1) / height;
          if (m % 2 === 0) cell = cellFromHsv(hue, sat * 0.85, (0.42 + 0.5 * (1 - t)) * 0.5);
        }
      }
      grid[r][c] = cell;
    }
  }
  return grid;
}

/* --- Görünüm 3: döngü (geri ölçüm) — Goertzel ile belirli frekanslarda güç --- */
function goertzel(x, s0, s1, freq, sr) {
  const w = 2 * Math.PI * freq / sr, coef = 2 * Math.cos(w);
  let q1 = 0, q2 = 0;
  const n = s1 - s0;
  for (let i = 0; i < n; i++) {
    const win = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1));
    const q0 = coef * q1 - q2 + x[s0 + i] * win;
    q2 = q1; q1 = q0;
  }
  return Math.sqrt(Math.max(0, q1 * q1 + q2 * q2 - coef * q1 * q2)) / n;
}
function reconstruct(buf, meta) {
  const sr = buf.sampleRate;
  const L = buf.getChannelData(0), Rch = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
  const { cols, rows, step } = meta;
  const win = (c) => [Math.floor((c * step + 0.02) * sr), Math.floor((c * step + step * 0.8) * sr)];
  if (meta.mode === 'scan') {
    const amp = [], pan = [];
    let maxA = 0;
    for (let r = 0; r < rows; r++) {
      amp.push(new Float32Array(cols)); pan.push(new Float32Array(cols));
      const f = mtof(meta.rowMidi[r]);
      for (let c = 0; c < cols; c++) {
        const [s0, s1] = win(c);
        const a = goertzel(L, s0, s1, f, sr), b = goertzel(Rch, s0, s1, f, sr);
        const m = Math.hypot(a, b);
        amp[r][c] = m; if (m > maxA) maxA = m;
        pan[r][c] = Math.atan2(b, a) * 4 / Math.PI - 1;   // eşit güçlü pan'ın tersi
      }
    }
    const grid = [], V = [];
    for (let r = 0; r < rows; r++) {
      const row = [], vr = [];
      for (let c = 0; c < cols; c++) {
        let v = maxA ? Math.pow(amp[r][c] / maxA, 1 / 1.6) : 0;
        if (v < 0.12) v = 0;
        const hue = ((pan[r][c] / 0.7 + 1) * 180 + 360) % 360;
        const sat = Math.abs(pan[r][c]) < 0.02 ? 0.05 : 0.75;
        vr.push(v);
        row.push(v ? cellFromHsv(hue, sat, v) : null);
      }
      grid.push(row); V.push(vr);
    }
    // Pearson korelasyonu: orijinal parlaklık ızgarası ile geri kurulan ızgara
    const a = meta.V.flat(), b = V.flat();
    const ma = a.reduce((s, x) => s + x, 0) / a.length, mb = b.reduce((s, x) => s + x, 0) / b.length;
    let sab = 0, saa = 0, sbb = 0;
    for (let i = 0; i < a.length; i++) { const da = a[i] - ma, db = b[i] - mb; sab += da * db; saa += da * da; sbb += db * db; }
    const corr = saa && sbb ? sab / Math.sqrt(saa * sbb) : 0;
    return { grid, cols, rows, score: Math.max(0, corr), scoreLabel: 'Parlaklık benzerliği' };
  }
  // melodi: her sütunda en güçlü notayı bul
  const x = monoOf(buf);
  const grid = Array.from({ length: rows }, () => new Array(cols));
  let sum = 0, cnt = 0;
  for (let c = 0; c < cols; c++) {
    const [s0, s1] = win(c);
    let best = 48, bp = -1;
    for (let m = 48; m <= 95; m++) {
      const p = goertzel(x, s0, s1, mtof(m), sr);
      if (p > bp) { bp = p; best = m; }
    }
    const hue = pc(best) * 30;
    const oct = Math.floor(best / 12) - 1;
    const v = clamp((oct - 3 + 0.6) / 3, 0.25, 1);
    for (let r = 0; r < rows; r++) grid[r][c] = cellFromHsv(hue, 0.8, v);
    if (meta.colSat[c] >= 0.12) { sum += 1 - angDiff(hue, meta.colHue[c]) / 180; cnt++; }
  }
  return { grid, cols, rows, score: cnt ? sum / cnt : 0, scoreLabel: 'Renk tonu benzerliği' };
}

/* ---------- görünümü güncelle ---------- */
function buildAudioGrid() {
  const mode = audMode();
  if (mode === 'align' && AU.meta && AU.buffer) {
    if (!AU.recon) AU.recon = reconstruct(AU.buffer, AU.meta);
    Object.assign(AU, { grid: AU.recon.grid, cols: AU.recon.cols, rows: AU.recon.rows });
    $('scoreLabel').textContent = AU.recon.scoreLabel;
    $('scoreVal').innerHTML = `${Math.round(AU.recon.score * 100)}<span class="figure__unit">%</span>`;
  } else if (AU.frames) {
    const nf = normalizeFrames(AU.frames, AU.live);
    AU.cols = AU.frames.length; AU.rows = +audUi.rows.value;
    AU.grid = mode === 'art' ? gridLandscape(nf, AU.cols, AU.rows) : gridSpectrogram(nf, AU.cols, AU.rows);
    const gch = new Float32Array(12);
    for (const f of AU.frames) if (f) for (let i = 0; i < 12; i++) gch[i] += f.chroma[i];
    const total = gch.reduce((a, b) => a + b, 0);
    $('roDom').textContent = total > 1e-9 ? NOTE_TR[gch.indexOf(Math.max(...gch))] : 'Yok';
  }
  audUi.compare.hidden = !(mode === 'align' && AU.meta);
  const lockSize = mode === 'align';
  audUi.cols.disabled = lockSize; audUi.rows.disabled = lockSize;
  $('roPix').innerHTML = AU.grid ? `${AU.cols}<span class="figure__unit">×</span>${AU.rows}` : `0<span class="figure__unit">×</span>0`;
  audUi.png.disabled = !AU.grid; audUi.toMusic.disabled = !AU.grid;
  drawAudio();
}
function drawAudio() {
  if ($('panel-muzik').hidden) return;
  drawGrid(audUi.canvas, AU.grid, AU.cols, AU.rows, AU.cols / AU.rows);
  if (AU.meta && !audUi.compare.hidden) drawGrid(audUi.orig, AU.meta.grid, AU.meta.cols, AU.meta.rows, AU.meta.cols / AU.meta.rows);
}

async function analyzeCurrent() {
  if (!AU.buffer || AU.live) return;
  const my = ++AU.token;
  audUi.busy.hidden = false;
  await new Promise((r) => setTimeout(r, 30));     // yükleme göstergesi çizilsin
  try {
    const frames = analyzeBuffer(AU.buffer, +audUi.cols.value, +audUi.rows.value);
    if (my !== AU.token) return;
    AU.frames = frames;
    buildAudioGrid();
  } catch (err) {
    console.error(err);
    setStatus(audUi.status, 'Ses analiz edilemedi.', 'error');
  } finally {
    if (my === AU.token) audUi.busy.hidden = true;
  }
}
const analyzeSoon = debounce(analyzeCurrent, 200);

function loadAudioBuffer(buf, { meta = null, label } = {}) {
  stopMic(true);
  stopSound();
  $('audPlay').disabled = false;
  AU.buffer = buf; AU.meta = meta; AU.recon = null; AU.live = false;
  const align = $('amAlign');
  align.disabled = !meta;
  if (meta) align.checked = true;
  else if (align.checked) $('amSpec').checked = true;
  setHint();
  audUi.stage.classList.add('is-filled');
  $('roDur').innerHTML = `${buf.duration.toFixed(1)}<span class="figure__unit">sn</span>`;
  setStatus(audUi.status, label || 'Ses yüklendi.', 'ok');
  analyzeCurrent();
  audMatch.show(buf, { source: meta ? 'sentez' : 'gercek', bpm: meta ? 30 / meta.step : 0 });
}

async function loadAudioFile(file) {
  if (!file) return;
  markSample($('audSamples'), null);
  audUi.busy.hidden = false;
  try {
    const data = await file.arrayBuffer();
    const buf = await audioCtx().decodeAudioData(data);
    loadAudioBuffer(buf, { label: `"${file.name}" yüklendi.` });
  } catch (err) {
    console.error(err);
    audUi.busy.hidden = true;
    setStatus(audUi.status, 'Bu ses dosyası çözülemedi. mp3, wav ya da ogg dene.', 'error');
  }
}

/* örnek ses: Do–La–Fa–Sol arpejleri, bas ve tiz zil */
async function sampleAudio() {
  const sr = 44100, bar = 2, prog = [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]];
  const oc = new OfflineAudioContext(2, sr * (bar * 4 + 1), sr);
  const comp = oc.createDynamicsCompressor(); comp.connect(oc.destination);
  prog.forEach((ch, i) => {
    const t0 = i * bar;
    voice(oc, comp, { t: t0, dur: bar * 0.95, freq: mtof(ch[0] - 24), wave: 'triangle', amp: 0.28 });
    for (let k = 0; k < 8; k++) {
      const m = ch[k % 3] + (k >= 3 ? 12 : 0) + (k === 7 ? 12 : 0);
      voice(oc, comp, { t: t0 + k * bar / 8, dur: bar / 8, freq: mtof(m), wave: i % 2 ? 'square' : 'triangle', amp: i % 2 ? 0.07 : 0.14, cutoff: 2500 + k * 400 });
    }
    voice(oc, comp, { t: t0 + bar * 0.5, dur: 0.12, freq: mtof(ch[2] + 36), wave: 'sine', amp: 0.05 });
  });
  return oc.startRendering();
}

/* ---------- mikrofon: canlı akan resim ---------- */
let mic = null;
async function startMic() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setStatus(audUi.status, 'Bu tarayıcı mikrofona erişemiyor. Chrome ya da Edge ile dene.', 'error');
    return;
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch (err) {
    setStatus(audUi.status, 'Mikrofon izni verilmedi. Adres çubuğundaki izinden açıp yeniden dene.', 'error');
    return;
  }
  const ctx = audioCtx();
  const src = ctx.createMediaStreamSource(stream);
  const an = ctx.createAnalyser();
  an.fftSize = N_FFT; an.smoothingTimeConstant = 0.25;
  src.connect(an);
  const db = new Float32Array(an.frequencyBinCount), mags = new Float32Array(an.frequencyBinCount), td = new Float32Array(an.fftSize);
  stopSound();
  $('audPlay').disabled = true;
  markSample($('audSamples'), null);
  AU.buffer = null; AU.meta = null; AU.recon = null; AU.live = true;
  $('amAlign').disabled = true;
  if ($('amAlign').checked) $('amSpec').checked = true;
  setHint();
  const cols = +audUi.cols.value, rows = +audUi.rows.value;
  const edges = bandEdges(rows, ctx.sampleRate, N_FFT);
  AU.frames = new Array(cols).fill(null);
  const t0 = performance.now();
  audUi.stage.classList.add('is-filled');
  audUi.mic.textContent = 'Mikrofonu durdur';
  audUi.mic.setAttribute('aria-pressed', 'true');
  setStatus(audUi.status, 'Dinliyorum: bir şarkı aç, ıslık çal ya da söyle. İlk tahmin 4 saniyede gelir.', 'ok');
  const timer = setInterval(() => {
    an.getFloatFrequencyData(db);
    an.getFloatTimeDomainData(td);
    for (let k = 0; k < db.length; k++) mags[k] = Math.pow(10, db[k] / 20);
    let e = 0; for (let i = 0; i < td.length; i++) e += td[i] * td[i];
    AU.frames.push(spectrumFeatures(mags, ctx.sampleRate, N_FFT, rows, edges, Math.sqrt(e / td.length)));
    AU.frames.shift();
    $('roDur').innerHTML = `${((performance.now() - t0) / 1000).toFixed(1)}<span class="figure__unit">sn</span>`;
    buildAudioGrid();
  }, 70);
  mic = { stream, src, timer, rec: recordForMatch(stream) };
}
/* Mikrofon kaydını parça parça çözer; tür tahmini kayıt sürerken her 4 saniyede bir yenilenir */
function recordForMatch(stream) {
  audMatch.clear();
  if (!window.MediaRecorder) return null;
  const rec = new MediaRecorder(stream), parts = [];
  let busy = false;
  rec.ondataavailable = async (e) => {
    if (e.data.size) parts.push(e.data);
    const done = rec.state === 'inactive';
    if (!parts.length || (busy && !done)) return;
    if (!done && (!mic || mic.rec !== rec)) return;
    busy = true;
    try {
      const buf = await audioCtx().decodeAudioData(await new Blob(parts, { type: rec.mimeType }).arrayBuffer());
      if (rec.cancelled) return;
      const res = await audMatch.show(buf, { source: 'mikrofon', live: !done });
      if (done && !res && AU.live && !mic) setStatus(audUi.status, 'Kayıt durdu ama öneri için ses çok kısa ya da çok sessiz. 5-10 saniye dinletmeyi dene.', 'error');
    } catch (err) { if (done) console.error(err); } finally { busy = false; }
  };
  rec.start(4000);
  return rec;
}
function stopMic(discard = false) {
  if (!mic) return;
  clearInterval(mic.timer);
  if (mic.rec && mic.rec.state !== 'inactive') { mic.rec.cancelled = discard; mic.rec.stop(); }
  mic.stream.getTracks().forEach((t) => t.stop());
  mic.src.disconnect();
  mic = null;
  audUi.mic.textContent = 'Mikrofonu aç';
  audUi.mic.setAttribute('aria-pressed', 'false');
  if (AU.live) setStatus(audUi.status, 'Kayıt durdu. Resim dondu; PNG indirebilir ya da müziğe çevirebilirsin.', 'ok');
}

/* ---------- olaylar: müzik sekmesi ---------- */
const AUD_HINT = {
  spec: 'Yatay eksen zaman, dikey eksen frekans. Renk tonu frekansı, parlaklık şiddeti gösterir.',
  art: 'Her sütun bir kule: yüksekliği ses enerjisi, rengi baskın nota, gökteki yıldızlar tiz sesler.',
  align: 'Resimden üretilen ses, nota frekanslarında geri ölçülür ve orijinalle karşılaştırılır.',
};
function setHint() { $('audHint').textContent = AUD_HINT[audMode()]; }
document.querySelectorAll('input[name="audMode"]').forEach((el) => el.addEventListener('change', () => {
  setHint();
  if (audMode() !== 'align' && !AU.live && AU.buffer && (!AU.frames || AU.frames.length !== +audUi.cols.value)) analyzeCurrent();
  else buildAudioGrid();
}));
$('audFile').addEventListener('change', (e) => loadAudioFile(e.target.files[0]));
setupDrop(audUi.stage, $('audDrop'), loadAudioFile);
let sampleToken = 0;
for (const { ad, yap } of [{ ad: 'Arpej', yap: sampleAudio }, ...PikselOrnek.sesler]) {
  sampleButton($('audSamples'), ad, async () => {
    const my = ++sampleToken;
    audUi.busy.hidden = false;
    const buf = await yap();
    if (my === sampleToken) loadAudioBuffer(buf, { label: `Örnek yüklendi: ${ad}.` });
  });
}
/* Yüklenen sesi dinleme */
let audSrc = null;
function stopSound() {
  if (audSrc) { const s = audSrc; audSrc = null; s.onended = null; s.stop(); }
  $('audPlay').textContent = 'Sesi dinle';
}
$('audPlay').addEventListener('click', () => {
  if (audSrc) { stopSound(); return; }
  if (!AU.buffer) return;
  PikselOneri.stopPreview();
  const ctx = audioCtx();
  audSrc = ctx.createBufferSource();
  audSrc.buffer = AU.buffer; audSrc.connect(ctx.destination); audSrc.onended = stopSound; audSrc.start();
  $('audPlay').textContent = 'Durdur';
});
audUi.mic.addEventListener('click', () => (mic ? stopMic() : startMic()));
audUi.cols.addEventListener('input', () => {
  $('aColsOut').textContent = audUi.cols.value;
  if (AU.live && mic) { stopMic(true); startMic(); } else analyzeSoon();
});
audUi.rows.addEventListener('input', () => {
  $('aRowsOut').textContent = audUi.rows.value;
  if (AU.live && mic) { stopMic(true); startMic(); } else analyzeSoon();
});
audUi.png.addEventListener('click', () => {
  if (!AU.grid) return;
  const scale = Math.max(4, Math.round(1200 / AU.cols));
  gridToCanvas(AU.grid, AU.cols, AU.rows, scale).toBlob((b) => b && download(b, `piksel-senfoni-${audMode()}.png`));
});
audUi.toMusic.addEventListener('click', () => {
  if (!AU.grid) return;
  stopMic();
  const cv = gridToCanvas(AU.grid, AU.cols, AU.rows, 1);
  const cols = clamp(Math.round(Math.min(AU.cols, 96) / 4) * 4, 12, 96);
  imgUi.cols.value = cols; $('colsOut').textContent = cols;
  location.hash = '#resim';
  setImageSource(cv, 'Sesten üretilen resim yüklendi. Şimdi çalabilirsin.');
});

/* ---------- sürükle bırak ---------- */
function setupDrop(stage, label, onFile) {
  label.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); label.control && label.control.click(); } });
  ['dragenter', 'dragover'].forEach((t) => stage.addEventListener(t, (e) => { e.preventDefault(); label.classList.add('is-over'); }));
  ['dragleave', 'drop'].forEach((t) => stage.addEventListener(t, (e) => { e.preventDefault(); label.classList.remove('is-over'); }));
  stage.addEventListener('drop', (e) => {
    const f = e.dataTransfer && e.dataTransfer.files[0];
    if (f) onFile(f);
  });
}

/* ---------- başlangıç ---------- */
const ro = new ResizeObserver(debounce(() => { drawImage(); drawPipeline(); drawAudio(); }, 60));
ro.observe(imgUi.canvas); ro.observe(audUi.canvas);
showTab();
updateReadout(-1);
})();
