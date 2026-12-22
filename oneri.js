/* Piksel Senfoni — tür tahmini ve müzik önerisi
 * Ses parmak izini (analiz.js) katalogdaki gerçek şarkılarla (katalog.js) karşılaştırır: tür doğrusal ayrıştırma
 * analiziyle (LDA), benzer şarkılar kosinüs benzerliğiyle bulunur, hepsi iki boyutlu ses haritasında (PCA) gösterilir. */
(() => {
'use strict';
const A = globalThis.PikselAnaliz, K = globalThis.PikselKatalog;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const NOTE = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
const GROUP_TR = { tini: 'Tını', parlaklik: 'Parlaklık', ritim: 'Ritim', armoni: 'Armoni' };
/* Grupların şarkı benzerliğindeki ağırlığı */
const WEIGHT = { tini: 0.45, parlaklik: 0.15, ritim: 0.2, armoni: 0.2 };
const SHRINK = 0.3;     // LDA kovaryansının köşegene çekilme oranı (sanatçı bazlı çapraz doğrulamayla seçildi)
const TEMPERATURE = 2.4;  // olasılıkları fazla iddialı olmaktan çıkaran bölen (aynı doğrulamada log-olabilirliği en iyi yapan)

/* ================================================================
 * 1. Karşılaştırma
 * ================================================================ */
const slices = (() => { let i = 0; return A.GROUPS.map(([name, n]) => { const s = { name, from: i, to: i + n }; i += n; return s; }); })();
/* Her boyut, geldiği kaynağın (gerçek kayıt, sentez ya da mikrofon) ortalaması ve sapmasıyla ölçeklenir */
const scale = (v, stats) => Float64Array.from(v, (x, i) => clamp((x - stats.ort[i]) / stats.sap[i], -3, 3));
/* Kosinüs için grup ağırlıkları uygulanır */
function weigh(x) {
  const out = new Float64Array(A.DIM);
  for (const { name, from, to } of slices) {
    const w = Math.sqrt(WEIGHT[name] / (to - from));
    for (let i = from; i < to; i++) out[i] = x[i] * w;
  }
  return out;
}
function cosine(a, b, from = 0, to = a.length) {
  let ab = 0, aa = 0, bb = 0;
  for (let i = from; i < to; i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}
const SONGS = K.sarkilar.map((s) => { const x = scale(s.v, K.gercek); return { ...s, x, z: weigh(x) }; });

/* ---------- tür: LDA (türlerin ortalamaları ve ortak kovaryansı) ---------- */
function invert(m) {                                  // Gauss-Jordan
  const n = m.length, M = m.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => +(i === j))]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    [M[i], M[p]] = [M[p], M[i]];
    const d = M[i][i];
    for (let j = 0; j < 2 * n; j++) M[i][j] /= d;
    for (let r = 0; r < n; r++) {
      const f = M[r][i];
      if (r !== i && f) for (let j = 0; j < 2 * n; j++) M[r][j] -= f * M[i][j];
    }
  }
  return M.map((r) => r.slice(n));
}
function trainLda(songs) {
  const D = A.DIM, dot = (a, b) => a.reduce((t, v, i) => t + v * b[i], 0);
  const C = Array.from({ length: D }, () => new Float64Array(D));
  const mu = K.turler.map((g) => {
    const own = songs.filter((s) => s.g === g), m = new Float64Array(D);
    for (const s of own) for (let i = 0; i < D; i++) m[i] += s.x[i] / own.length;
    for (const s of own) for (let i = 0; i < D; i++) for (let j = 0; j < D; j++) C[i][j] += (s.x[i] - m[i]) * (s.x[j] - m[j]) / (songs.length - K.turler.length);
    return m;
  });
  const avg = C.reduce((t, r, i) => t + r[i], 0) / D;
  const inv = invert(C.map((r, i) => Array.from(r, (v, j) => v * (1 - SHRINK) + (i === j ? SHRINK * avg : 0))));
  const model = mu.map((m, k) => { const w = inv.map((r) => dot(r, m)); return { g: K.turler[k], w, b: -0.5 * dot(w, m) }; });
  return (x) => {
    const raw = model.map(({ g, w, b }) => ({ g, s: (b + dot(w, x)) / TEMPERATURE })), top = Math.max(...raw.map((r) => r.s));
    const tot = raw.reduce((t, r) => t + Math.exp(r.s - top), 0);
    return raw.map((r) => ({ g: r.g, p: Math.exp(r.s - top) / tot })).sort((a, b) => b.p - a.p);
  };
}
const classify = trainLda(SONGS);
/* ---------- şarkılar: kosinüs benzerliği ---------- */
const rank = (z) => SONGS.map((song) => ({ song, sim: cosine(z, song.z) })).sort((a, b) => b.sim - a.sim);
const HOME = new Set(K.turkiye);          // Türkiye'den türler
/* Sanatçı başına bir şarkı olacak şekilde ilk n benzer şarkı */
function pick(all, n) {
  const seen = new Set(), out = [];
  for (const x of all) {
    if (seen.has(x.song.s)) continue;
    seen.add(x.song.s); out.push(x);
    if (out.length === n) break;
  }
  return out;
}

/* ---------- PCA: 53 boyutu en çok bilgi taşıyan 2 eksene indirir (kuvvet yinelemesi) ---------- */
const PCA = (() => {
  const D = A.DIM, m = new Float64Array(D);
  for (const s of SONGS) for (let i = 0; i < D; i++) m[i] += s.z[i] / SONGS.length;
  const C = Array.from({ length: D }, () => new Float64Array(D));
  for (const s of SONGS) for (let i = 0; i < D; i++) for (let j = 0; j < D; j++) C[i][j] += (s.z[i] - m[i]) * (s.z[j] - m[j]) / SONGS.length;
  const axes = [];
  for (let a = 0; a < 2; a++) {
    let v = Float64Array.from({ length: D }, (_, i) => Math.sin(i * 1.7 + a + 1)), l = 0;
    for (let it = 0; it < 300; it++) {
      const w = C.map((row) => row.reduce((t, c, j) => t + c * v[j], 0));
      l = Math.hypot(...w);
      v = Float64Array.from(w, (x) => x / l);
    }
    for (let i = 0; i < D; i++) for (let j = 0; j < D; j++) C[i][j] -= l * v[i] * v[j];
    axes.push(v);
  }
  const project = (z) => axes.map((ax) => ax.reduce((t, c, i) => t + c * (z[i] - m[i]), 0));
  for (const s of SONGS) s.xy = project(s.z);
  const lim = [0, 1].map((k) => { const v = SONGS.map((s) => s.xy[k]); return [Math.min(...v), Math.max(...v)]; });
  return { project: (z) => project(z).map((v, k) => clamp(v, lim[k][0], lim[k][1])), lim };
})();

/* ================================================================
 * 2. Önizleme çalar (iTunes'un 30 saniyelik önizlemeleri; internet gerekir)
 * ================================================================ */
const player = new Audio();
player.preload = 'none';
let playing = null, retried = false;
const panels = [];
const refresh = () => panels.forEach((p) => p.syncPlayer());
function stopPreview() { player.pause(); playing = null; refresh(); }
function startPreview(song) {
  if (playing === song) { stopPreview(); return; }
  document.dispatchEvent(new CustomEvent('piksel:onizleme'));     // app.js kendi sesini durdurur
  playing = song; retried = false;
  player.src = song.p;
  player.play().catch(() => {});
  refresh();
}
/* Önizleme adresi değişmişse şarkı numarasıyla yenisi sorulur (JSONP: index.html çift tıklanınca da çalışır) */
function lookup(id) {
  return new Promise((ok, no) => {
    const cb = 'pikselOneri' + id, s = document.createElement('script');
    const end = (fn, v) => { clearTimeout(t); delete globalThis[cb]; s.remove(); fn(v); };
    const t = setTimeout(() => end(no, new Error('zaman aşımı')), 6000);
    globalThis[cb] = (r) => end(ok, r.results[0] && r.results[0].previewUrl);
    s.onerror = () => end(no, new Error('ağ'));
    s.src = `https://itunes.apple.com/lookup?id=${id}&country=TR&callback=${cb}`;
    document.head.append(s);
  });
}
player.addEventListener('error', async () => {
  const song = playing;
  if (!song) return;
  if (!retried) {
    retried = true;
    try {
      const url = await lookup(song.id);
      if (url && playing === song) { song.p = url; player.src = url; player.play().catch(() => {}); return; }
    } catch (_) { /* aşağıda bildirilir */ }
  }
  if (playing === song) { stopPreview(); panels.forEach((p) => p.note('Önizleme açılamadı. İnternet bağlantını kontrol et.')); }
});
player.addEventListener('ended', stopPreview);
player.addEventListener('timeupdate', refresh);

/* ================================================================
 * 3. Sonuç paneli
 * ================================================================ */
const css = getComputedStyle(document.documentElement);
const tok = (n) => css.getPropertyValue(n).trim();
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const pct = (x) => Math.round(clamp(x, 0, 1) * 100);

class Panel {
  constructor(root) {
    this.root = root; this.token = 0; this.result = null; this.selected = null; this.hover = null; this.filter = 'only'; this.allGenres = false;
    root.innerHTML = `
      <div class="match__head">
        <div class="match__genre"><h2 class="match__label">En yakın tür</h2><p class="match__name" data-ref="name"></p><p class="match__facts" data-ref="facts"></p></div>
        <div class="match__scale"><ol class="match__bars" data-ref="bars" aria-label="Türlere yakınlık"></ol><button type="button" class="match__more" data-ref="more" aria-expanded="false"></button></div>
      </div>
      <div class="match__body">
        <div class="match__list"><h3 class="match__label">Buna en çok benzeyen şarkılar</h3>
          <div class="match__filter"><button type="button" data-ref="only"></button><button type="button" data-ref="home">Türkiye’den</button><button type="button" data-ref="every">Tüm türler</button></div><ol class="songs" data-ref="songs"></ol></div>
        <div class="match__side">
          <h3 class="match__label">Ses haritası</h3>
          <div class="map2d"><canvas data-ref="map" role="img"></canvas><span class="map2d__tip" data-ref="tip" hidden></span></div>
          <p class="hint" data-ref="legend"></p>
          <h3 class="match__label" data-ref="whyTitle"></h3>
          <dl class="why" data-ref="why"></dl>
        </div>
      </div>
      <p class="hint" data-ref="note" role="status"></p>`;
    this.ref = {};
    root.querySelectorAll('[data-ref]').forEach((e) => (this.ref[e.dataset.ref] = e));
    for (const f of ['only', 'home', 'every']) this.ref[f].addEventListener('click', () => { this.filter = f; this.renderSongs(); });
    this.ref.more.addEventListener('click', () => { this.allGenres = !this.allGenres; this.renderGenres(); });
    const cv = this.ref.map;
    cv.addEventListener('mousemove', (e) => this.onMove(e));
    cv.addEventListener('mouseleave', () => { this.hover = null; this.drawMap(); });
    cv.addEventListener('click', () => { if (this.hover) { this.select(this.hover); startPreview(this.hover); } });
    new ResizeObserver(() => this.drawMap()).observe(cv);
    panels.push(this);
  }
  clear() { this.token++; this.result = null; this.root.hidden = true; if (playing) stopPreview(); }
  note(t) { this.ref.note.textContent = t; }

  /* source: 'gercek' (dosya), 'sentez' (resimden üretilen ses) ya da 'mikrofon'; her kaynağın kendi ölçeği var */
  async show(buffer, { source = 'gercek', live = false, bpm = 0 } = {}) {
    const my = ++this.token;
    let f = null;
    try { f = await A.analyze(buffer); } catch (err) { console.error(err); }
    if (my !== this.token) return null;
    if (!f) { this.clear(); return null; }
    if (playing && !live) stopPreview();
    if (bpm) f.bpm = bpm;                       // sentezlenen seste tempo zaten biliniyor
    const x = scale(f.v, K[source]), z = weigh(x);
    this.result = { f, z, genres: classify(x), all: rank(z), xy: PCA.project(z) };
    this.root.hidden = false;
    this.render();
    return this.result;
  }
  select(song) { this.selected = song; this.renderWhy(); this.drawMap(); this.syncPlayer(); }

  render() {
    const { f, genres } = this.result, r = this.ref;
    r.name.textContent = genres[0].g;
    r.facts.textContent = `Yaklaşık ${Math.round(f.bpm)} BPM, ${NOTE[f.key]} ${f.minor ? 'minör' : 'majör'}, ses merkezi ${Math.round(f.centroid)} Hz`;
    this.renderGenres();
    r.only.textContent = `Yalnızca ${genres[0].g}`;
    this.note('Önizlemeler iTunes tarafından sağlanır ve internet ister. Eşleştirme internetsiz de çalışır.');
    this.renderSongs();
  }
  renderGenres() {
    const { genres } = this.result, r = this.ref;
    r.bars.replaceChildren(...(this.allGenres ? genres : genres.slice(0, 5)).map(({ g, p }) => {
      const li = el('li', 'match__bar'), track = el('span', 'match__track'), fill = el('span', 'match__fill');
      fill.style.width = `${100 * p / genres[0].p}%`;
      track.append(fill);
      li.append(el('span', '', g), track, el('span', 'match__pct', `%${pct(p)}`));
      return li;
    }));
    this.root.classList.toggle('is-expanded', this.allGenres);
    r.more.textContent = this.allGenres ? 'Yalnızca ilk 5 tür' : `${genres.length} türün hepsini göster`;
    r.more.setAttribute('aria-expanded', String(this.allGenres));
  }
  renderSongs() {
    const { all, genres } = this.result;
    const top = this.result.top = pick(all.filter(({ song }) => this.filter === 'every' || (this.filter === 'home' ? HOME.has(song.g) : song.g === genres[0].g)), 6);
    this.rows = top.map(({ song, sim }) => this.songRow(song, sim));
    this.ref.songs.replaceChildren(...this.rows.map((x) => x.li));
    for (const f of ['only', 'home', 'every']) this.ref[f].setAttribute('aria-pressed', String(this.filter === f));
    this.select(top[0].song);
  }
  songRow(song, sim) {
    const li = el('li', 'song');
    const btn = el('button', 'song__play'); btn.type = 'button';
    const img = el('img', 'song__cover'); img.alt = ''; img.loading = 'lazy'; img.width = img.height = 56; img.src = song.c;
    img.addEventListener('error', () => img.classList.add('is-missing'));
    const icon = el('span', 'song__icon');
    btn.append(img, icon);
    btn.addEventListener('click', () => { this.select(song); startPreview(song); });
    const info = el('div', 'song__info');
    const a = el('a', 'song__title', song.t); a.href = song.u; a.target = '_blank'; a.rel = 'noopener'; a.title = 'Apple Music’te aç';
    info.append(a, el('span', 'song__meta', `${song.a}, ${song.y}`), el('span', 'song__genre', song.g));
    const score = el('button', 'song__score', `%${pct(sim)}`); score.type = 'button'; score.title = 'Neden benziyor?';
    score.setAttribute('aria-label', `${song.t}: yüzde ${pct(sim)} benzer. Nedenini göster`);
    score.addEventListener('click', () => this.select(song));
    const bar = el('span', 'song__progress');
    li.append(btn, info, score, bar);
    return { li, btn, bar, song };
  }
  syncPlayer() {
    if (!this.rows || !this.result) return;
    for (const { li, btn, bar, song } of this.rows) {
      const on = playing === song;
      li.classList.toggle('is-playing', on);
      li.classList.toggle('is-selected', this.selected === song);
      btn.setAttribute('aria-label', `${song.t}, ${song.a}: ${on ? 'durdur' : 'önizlemeyi çal'}`);
      bar.style.width = on && player.duration ? `${100 * player.currentTime / player.duration}%` : '0';
    }
  }
  renderWhy() {
    const s = this.selected, { z, f } = this.result, r = this.ref;
    r.whyTitle.textContent = `“${s.t}” neden benziyor?`;
    r.why.replaceChildren(...slices.flatMap(({ name, from, to }) => {
      const c = cosine(z, s.z, from, to);
      const dt = el('dt', '', GROUP_TR[name]), dd = el('dd', 'match__track'), fill = el('span', 'match__fill');
      fill.style.width = `${pct(c)}%`; dd.append(fill); dd.title = `%${pct(c)}`;
      return [dt, dd, el('dd', 'match__pct', `%${pct(c)}`)];
    }), el('dt', '', 'Tempo'), el('dd', 'why__tempo', `Seninki ${Math.round(f.bpm)}, şarkı ${s.bpm} BPM`));
  }

  /* ---------- ses haritası ---------- */
  pos([x, y]) {
    const { w, h } = this.size, p = 18, [lx, ly] = PCA.lim;
    return [p + (x - lx[0]) / (lx[1] - lx[0]) * (w - 2 * p), h - p - (y - ly[0]) / (ly[1] - ly[0]) * (h - 2 * p)];
  }
  onMove(e) {
    if (!this.result) return;
    const b = this.ref.map.getBoundingClientRect(), mx = e.clientX - b.left, my = e.clientY - b.top;
    let best = null, bd = 14;
    for (const s of SONGS) { const [x, y] = this.pos(s.xy), d = Math.hypot(x - mx, y - my); if (d < bd) { bd = d; best = s; } }
    if (best !== this.hover) { this.hover = best; this.drawMap(); }
  }
  drawMap() {
    const cv = this.ref.map, b = cv.getBoundingClientRect();
    if (!this.result || !b.width) return;
    const d = window.devicePixelRatio || 1;
    this.size = { w: b.width, h: b.height };
    cv.width = Math.round(b.width * d); cv.height = Math.round(b.height * d);
    const c = cv.getContext('2d');
    c.scale(d, d);
    const { genres, top, xy } = this.result, g0 = genres[0].g;
    const ink = tok('--color-ink'), lime = tok('--color-accent-2'), ember = tok('--color-accent'), muted = tok('--color-muted');
    const sq = (x, y, s) => c.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s);
    const near = new Set(top.map((t) => t.song)), [ux, uy] = this.pos(xy);
    c.fillStyle = muted; c.globalAlpha = 0.45;
    for (const s of SONGS) if (s.g !== g0 && !near.has(s)) sq(...this.pos(s.xy), 4);
    c.fillStyle = lime; c.globalAlpha = 0.9;
    for (const s of SONGS) if (s.g === g0 && !near.has(s)) sq(...this.pos(s.xy), 5);
    c.globalAlpha = 1; c.strokeStyle = ink; c.lineWidth = 1; c.setLineDash([3, 3]);
    for (const s of near) { const [x, y] = this.pos(s.xy); c.beginPath(); c.moveTo(ux, uy); c.lineTo(x, y); c.stroke(); }
    c.setLineDash([]);
    for (const s of near) { const p = this.pos(s.xy); c.fillStyle = ink; sq(...p, 10); c.fillStyle = s.g === g0 ? lime : muted; sq(...p, 6); }
    c.fillStyle = ink; sq(ux, uy, 18); c.fillStyle = ember; sq(ux, uy, 14);       // senin sesin
    const focus = this.hover || this.selected, tip = this.ref.tip;
    if (focus) { const [x, y] = this.pos(focus.xy); c.strokeStyle = ember; c.lineWidth = 2; c.strokeRect(Math.round(x) - 8, Math.round(y) - 8, 16, 16); }
    cv.style.cursor = this.hover ? 'pointer' : 'default';
    tip.hidden = !this.hover;
    if (this.hover) {
      const [x, y] = this.pos(this.hover.xy);
      tip.textContent = `${this.hover.t}, ${this.hover.a} (${this.hover.g})`;
      const tw = Math.min(tip.offsetWidth, b.width);
      tip.style.left = `${clamp(x - tw / 2, 0, b.width - tw)}px`;
      tip.style.top = `${y > 60 ? y - 14 - tip.offsetHeight : y + 14}px`;
    }
    cv.setAttribute('aria-label', `${SONGS.length} şarkının ses haritası. Senin sesin ${g0} şarkılarına yakın.`);
    this.ref.legend.textContent = `Her kare bir şarkı, yakın olanların sesi de yakın. Turuncu: senin sesin. Yeşil: ${g0}. Dinlemek için bir kareye tıkla.`;
  }
}

globalThis.PikselOneri = { Panel, stopPreview, trainLda, classify, SONGS };
})();
