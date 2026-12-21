// app.js — ties the cube model, 3D view, solvers, telemetry dashboard and practice catalogue to the interface.

import { randomState } from './cube.js';
import { puzzle } from './nxn.js';
import { createView, FINISHES, STICKER_HEX } from './view3d.js';
import { netSVG, paintNet, topSVG, isoSVG } from './diagrams.js';
import { CATEGORIES, ITEMS, groupsIn, itemsIn, setupFor, goalReached, topArrows } from './algs.js';
import { PATTERN_DATA } from './algs-ll.js';
import { solveCube } from './solver-api.js';
import { createCamera } from './camera.js';
import { readCells, rgbToLab, PROTOS } from './vision.js';
import { detectFaces, project } from './detect.js';
import { turned } from './decode.js';
import { createScanner } from './scanner.js';
import { createFollower } from './follow.js';
import { arrowsFor, partWayTurn } from './arrows.js';
import { GUIDE_METHODS, GUIDE_METHOD_MAP, setupGuideStep, guideStepReached } from './guide.js';

// ---------- small helpers ----------
const $ = (id) => document.getElementById(id);
function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid);
  return n;
}
/** Append children, skipping empty ones (DOM append would print "null"). */
const put = (host, ...kids) => { for (const k of kids.flat()) if (k != null && k !== false) host.append(k); return host; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const fmtTime = (ms) => {
  const cs = Math.floor(ms / 10), m = Math.floor(cs / 6000), s = Math.floor(cs / 100) % 60, c = cs % 100;
  return `${m}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
};
const fmtShortTime = (ms) => (ms >= 60000 ? fmtTime(ms) : (ms / 1000).toFixed(2) + 's');
const reducedMotion = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
const store = {
  get(k, d) { try { const v = localStorage.getItem('cubestudio.' + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
  set(k, v) { try { localStorage.setItem('cubestudio.' + k, JSON.stringify(v)); } catch (_) { /* storage may be unavailable */ } },
};

const ICONS = {
  play: ['M7 5l12 7-12 7z', 1], pause: ['M7 5h3.6v14H7zM13.4 5H17v14h-3.6z', 1],
  next: ['M6 5l9 7-9 7zM16 5h2.6v14H16z', 1], prev: ['M18 5l-9 7 9 7zM5.4 5H8v14H5.4z', 1],
  first: ['M4 5v5h5M4.6 10A8 8 0 1 1 6 17.3'],
  undo: ['M8 8L4 12l4 4M4 12h10.5a4.5 4.5 0 0 1 0 9H12'], redo: ['M16 8l4 4-4 4M20 12H9.5a4.5 4.5 0 0 0 0 9H12'],
  shuffle: ['M3 7h3.5c5 0 6 10 11 10H21M18 14l3 3-3 3M3 17h3.5c1.6 0 2.8-1 3.8-2.4M13.7 9.4C14.7 8 15.9 7 17.5 7H21M18 4l3 3-3 3'],
  home: ['M12 3v3M12 18v3M3 12h3M18 12h3M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z'],
  flip: ['M4 12a8 8 0 0 1 14-5.3L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 0 1-14 5.3L4 15.5M4 20v-4.5h4.5'],
  map: ['M4 4h16v16H4zM4 9.3h16M4 14.7h16M9.3 4v16M14.7 4v16'],
  sound: ['M4 9.5h3l4-3.5v12l-4-3.5H4zM15 9a4 4 0 0 1 0 6M17.5 6.5a7.5 7.5 0 0 1 0 11'],
  mute: ['M4 9.5h3l4-3.5v12l-4-3.5H4zM15.5 9.5l5 5M20.5 9.5l-5 5'],
  check: ['M5 12.5l4.5 4.5L19 7.5'], back: ['M14.5 6l-6 6 6 6'], fwd: ['M9.5 6l6 6-6 6'],
  bulb: ['M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.3 1 2.1h5c0-.8.4-1.6 1-2.1A6 6 0 0 0 12 3z'],
  camera: ['M4 8.5h3.2L9 6h6l1.8 2.5H20V19H4zM12 10.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z'],
  style: ['M12 3l1.7 4.5L18.2 9.2l-4.5 1.7L12 15.4l-1.7-4.5-4.5-1.7 4.5-1.7zM5 16l.8 2L7.8 18.8l-2 .8L5 21.6l-.8-2-2-.8 2-.8zM18.5 15l.7 1.6 1.6.7-1.6.7-.7 1.6-.7-1.6-1.6-.7 1.6-.7z'],
  explode: ['M15 4h5v5M20 4l-6 6M9 20H4v-5M4 20l6-6M4 9V4h5M4 4l6 6M20 15v5h-5M20 20l-6-6'],
  orbit: ['M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM2.5 12c0-3 4.3-5.5 9.5-5.5s9.5 2.5 9.5 5.5-4.3 5.5-9.5 5.5S2.5 15 2.5 12z'],
  sun: ['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2.5v2M12 19.5v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2.5 12h2M19.5 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4'],
  moon: ['M20 14.5A8 8 0 1 1 9.5 4a6.4 6.4 0 0 0 10.5 10.5z'],
};
const icon = (name) => `<svg class="ic${ICONS[name][1] ? ' solid' : ''}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name][0]}"/></svg>`;

/** A labelled on/off switch. */
function switchEl(label, checked, onchange, id) {
  const input = el('input', { type: 'checkbox', role: 'switch' });
  if (id) input.id = id;
  input.checked = checked;
  input.addEventListener('change', () => onchange(input.checked, input));
  return el('label', { class: 'switch' }, input, el('span', { class: 'track', 'aria-hidden': 'true' }), el('span', { class: 'lbl' }, label));
}

const P3 = puzzle(3);
const SIZES = [2, 3, 4];
const zeros = (P) => new Uint8Array(P.SIZE);

// ---------- settings ----------
const SPEEDS = [900, 720, 560, 440, 340, 260, 200, 150, 110, 80];
const settings = Object.assign({
  speed: 340, sound: true, map: true, method: 'fewest', method2: 'fewest',
  cross: 0, cat: 'oll', focus: true, size: 3, arrows: true,
  finish: 'matte', theme: 'auto', inspect: false, loop: false,
  guideMethod: 'beginner', guideStep: 0, guideFocus: true,
}, store.get('settings', {}));
if (!SIZES.includes(settings.size)) settings.size = 3;
if (!FINISHES.some((f) => f.id === settings.finish)) settings.finish = 'matte';
if (!['auto', 'light', 'dark'].includes(settings.theme)) settings.theme = 'auto';
if (!GUIDE_METHOD_MAP.has(settings.guideMethod)) settings.guideMethod = 'beginner';
const saveSettings = () => store.set('settings', settings);
const learned = new Set(store.get('learned', []));
const guideDone = new Set(store.get('guideDone', []));
const saveGuideDone = () => store.set('guideDone', [...guideDone]);
const COLOR_NAMES = ['white', 'red', 'green', 'yellow', 'orange', 'blue'];

// ---------- solver client: a worker when possible, the page itself otherwise ----------
const solver = (() => {
  let worker = null, seq = 0;
  const pending = new Map();
  const local = (f, opts) => new Promise((res) => setTimeout(() => res(solveCube(f, opts)), 30));
  try {
    const src = $('worker-src').textContent;
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    worker = new Worker(url);
    URL.revokeObjectURL(url);
    worker.onmessage = (e) => { const p = pending.get(e.data.id); if (p) { pending.delete(e.data.id); p.res(e.data.result); } };
    worker.onerror = () => { worker = null; for (const p of pending.values()) local(p.f, p.opts).then(p.res); pending.clear(); };
    worker.postMessage({ id: 0, cmd: 'warm', opts: { size: settings.size } });
  } catch (_) { worker = null; }
  const warmed = new Set([settings.size]);
  return {
    warm(size) { if (worker && !warmed.has(size)) { warmed.add(size); worker.postMessage({ id: 0, cmd: 'warm', opts: { size } }); } },
    solve(f, opts) {
      if (!worker) return local(f, opts);
      return new Promise((res) => { const id = ++seq; pending.set(id, { res, f, opts }); worker.postMessage({ id, cmd: 'solve', f: Array.from(f), opts }); });
    },
  };
})();

// ---------- state ----------
const mkCtx = (P) => ({ P, f: P.solvedState(), mask: zeros(P), history: [], redo: [], solved: true, work: 0 });
const cubeKey = (n) => (n === 3 ? 'cube' : 'cube' + n);
const mains = new Map();
/** The main cube of each size, kept while you switch, and restored from the last visit. */
function mainFor(n, saved) {
  if (!mains.has(n)) {
    const P = puzzle(n), c = mkCtx(P);
    const f = saved || store.get(cubeKey(n), null);
    if (Array.isArray(f) && f.length === P.SIZE && P.validate(Uint8Array.from(f)).ok) { c.f = Uint8Array.from(f); c.solved = P.isSolved(c.f); }
    mains.set(n, c);
  }
  return mains.get(n);
}
let main = null;
const practice = mkCtx(P3);
const guideCube = mkCtx(P3);
let ctx = null, tab = 'play', view = null;
let draft = null, draftDirty = false, paintColor = 0;
let solveP = null, learnP = null, guideP = null;
let scrambleText = '';
const solveUI = { status: 'idle', error: '', result: null, chips: [], rows: [], barSegs: [], transport: null, banner: null };
const learn = { cat: settings.cat, q: '', open: null, chips: [], transport: null, banner: null };
const guideUI = { method: settings.guideMethod, step: settings.guideStep, variant: 0, anatomyPart: 'all', setup: null, reached: false, chips: [], transport: null, banner: null };
const thumbs = new Map();

// ---------- sound (pre-baked noise buffer + magnetic snap + solve chime) ----------
const audio = {
  ac: null,
  noiseBuf: null,
  unlock() {
    if (this.ac || !settings.sound) return;
    try {
      this.ac = new (window.AudioContext || window.webkitAudioContext)();
      const len = Math.floor(0.045 * this.ac.sampleRate);
      this.noiseBuf = this.ac.createBuffer(1, len, this.ac.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    } catch (_) { this.ac = null; }
  },
  click() {
    const ac = this.ac;
    if (!settings.sound || !ac || !this.noiseBuf) return;
    try {
      if (ac.state === 'suspended') ac.resume().catch(() => {});
      const t = ac.currentTime;
      const src = ac.createBufferSource(), bp = ac.createBiquadFilter(), g = ac.createGain();
      src.buffer = this.noiseBuf; bp.type = 'bandpass'; bp.frequency.value = 1650 + Math.random() * 650; bp.Q.value = 1.05; g.gain.value = 0.21;
      src.connect(bp); bp.connect(g); g.connect(ac.destination); src.start(t);
      // subtle magnetic speedcube snap body resonance
      const o = ac.createOscillator(), g2 = ac.createGain();
      o.type = 'triangle'; o.frequency.setValueAtTime(195 + Math.random() * 25, t); o.frequency.exponentialRampToValueAtTime(68, t + 0.055);
      g2.gain.setValueAtTime(0.11, t); g2.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
      o.connect(g2); g2.connect(ac.destination); o.start(t); o.stop(t + 0.07);
    } catch (_) { /* audio is a nicety */ }
  },
  chime() {
    const ac = this.ac;
    if (!settings.sound || !ac) return;
    try {
      if (ac.state === 'suspended') ac.resume().catch(() => {});
      const t = ac.currentTime;
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = 'sine';
        const t0 = t + idx * 0.065;
        o.frequency.setValueAtTime(freq, t0);
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.085, t0 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.52);
        o.connect(g); g.connect(ac.destination);
        o.start(t0); o.stop(t0 + 0.56);
      });
    } catch (_) { /* ignore */ }
  },
  beep(freq = 880, dur = 0.09) {
    const ac = this.ac;
    if (!settings.sound || !ac) return;
    try {
      if (ac.state === 'suspended') ac.resume().catch(() => {});
      const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.08, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + dur + 0.02);
    } catch (_) { /* ignore */ }
  },
};

// ---------- session telemetry & solve stats ----------
const statsKey = (n) => 'solves' + n;
const getSolves = (n) => store.get(statsKey(n), []);
function recordSolve(n, entry) {
  const list = getSolves(n);
  list.push(entry);
  if (list.length > 50) list.splice(0, list.length - 50);
  store.set(statsKey(n), list);
  renderStats();
}
function wcaAvg(list, count) {
  if (list.length < count) return null;
  const vals = list.slice(-count).map((s) => s.ms).sort((a, b) => a - b);
  const trimmed = vals.slice(1, -1);
  return trimmed.reduce((a, b) => a + b, 0) / trimmed.length;
}
function renderStats() {
  const list = getSolves(main.P.N);
  const clearBtn = $('btnClearStats');
  clearBtn.hidden = !list.length;
  if (!list.length) {
    $('kpiBest').textContent = '—';
    $('kpiAo5').textContent = '—';
    $('kpiAo12').textContent = '—';
    $('kpiTps').textContent = '—';
    $('sparkWrap').hidden = true;
    $('solveLog').innerHTML = '<p class="solve-empty">Scramble and solve by hand to track PB, Ao5, Ao12 &amp; TPS.</p>';
    return;
  }
  const best = Math.min(...list.map((s) => s.ms));
  const ao5 = wcaAvg(list, 5), ao12 = wcaAvg(list, 12);
  const avgTps = list.reduce((a, s) => a + (s.tps || 0), 0) / list.length;
  $('kpiBest').textContent = fmtShortTime(best);
  $('kpiAo5').textContent = ao5 != null ? fmtShortTime(ao5) : '—';
  $('kpiAo12').textContent = ao12 != null ? fmtShortTime(ao12) : '—';
  $('kpiTps').textContent = avgTps > 0 ? avgTps.toFixed(1) : '—';

  const spark = $('sparkWrap');
  if (list.length >= 2) {
    spark.hidden = false;
    const recent = list.slice(-16);
    const W = 280, H = 52, pad = 6;
    const min = Math.min(...recent.map((s) => s.ms)), max = Math.max(...recent.map((s) => s.ms));
    const span = Math.max(100, max - min);
    const mean = recent.reduce((a, s) => a + s.ms, 0) / recent.length;
    const xAt = (i) => pad + (i / (recent.length - 1)) * (W - pad * 2);
    const yAt = (ms) => H - pad - ((ms - min) / span) * (H - pad * 2);
    const pts = recent.map((s, i) => `${xAt(i).toFixed(1)},${yAt(s.ms).toFixed(1)}`).join(' ');
    const area = `${pad},${H - pad} ${pts} ${(W - pad).toFixed(1)},${H - pad}`;
    const meanY = yAt(mean).toFixed(1);
    const dots = recent.map((s, i) => {
      const isPb = s.ms === best;
      return `<circle cx="${xAt(i).toFixed(1)}" cy="${yAt(s.ms).toFixed(1)}" r="${isPb ? 3.8 : 2.5}" fill="${isPb ? 'var(--good)' : 'var(--accent)'}"><title>${fmtShortTime(s.ms)} · ${s.turns} turns (${(s.tps || 0).toFixed(1)} TPS)</title></circle>`;
    }).join('');
    spark.innerHTML = `<svg viewBox="0 0 ${W} ${H}" aria-label="Solve times trend chart">
      <line x1="${pad}" y1="${meanY}" x2="${W - pad}" y2="${meanY}" stroke="var(--line)" stroke-dasharray="3 3" stroke-width="1"/>
      <polygon points="${area}" fill="var(--accent)" opacity="0.1"/>
      <polyline points="${pts}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      ${dots}
    </svg>`;
  } else {
    spark.hidden = true;
  }

  const log = $('solveLog');
  log.innerHTML = '';
  const latest = list.slice(-5).reverse();
  latest.forEach((s, idx) => {
    const num = list.length - idx;
    const isPb = s.ms === best;
    log.append(el('div', { class: 'solve-item' },
      el('span', { class: 'idx' }, `#${num}`),
      el('span', { class: 'tm' + (isPb ? ' pb' : '') }, fmtTime(s.ms)),
      el('span', { class: 'meta' }, `${plural(s.turns, 'turn')}${s.tps ? ` · ${s.tps.toFixed(1)} TPS` : ''}`),
    ));
  });
}

// ---------- stage furniture ----------
let toastTimer = 0;
function toast(msg, ms = 2600) {
  const t = $('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}
const DEFAULT_CAPTION = { play: 'Drag a face to turn it. Drag the background to look around.', solve: 'Drag a face to turn it. Drag the background to look around.', guide: 'Follow the 3D arrows, press Play, or drag the cube to practise this step.', setup: 'Click a sticker to paint it. Drag to look around.', learn: 'Drag a face to turn it. Drag the background to look around.' };
function showMove(m) {
  const g = $('glyph');
  g.textContent = m.name;
  if (!reducedMotion()) { g.classList.remove('pop'); void g.offsetWidth; g.classList.add('pop'); }
  $('caption').innerHTML = `<b>${m.name}</b>${m.words}`;
  audio.click();
}
function resetCaption() { $('caption').textContent = DEFAULT_CAPTION[tab]; $('glyph').textContent = `${ctx.P.N}×${ctx.P.N}`; }
let miniSvg = null;
function refreshMini() {
  if (!miniSvg) return;
  const want = tab === 'setup' && draft ? main.P.N : ctx.P.N;
  if (+miniSvg.dataset.n !== want) { $('minimap').innerHTML = netSVG({ n: want }); miniSvg = $('minimap').firstElementChild; }
  if (tab === 'setup' && draft) paintNet(miniSvg, draft, null); else paintNet(miniSvg, ctx.f, ctx.mask);
}
function updatePill() {
  const p = $('stagePill');
  if (tab === 'setup') p.innerHTML = '<b>Editing</b> position';
  else if (tab === 'guide') p.innerHTML = `<b>Guide</b> · ${currentGuideStep().short}`;
  else if (ctx === practice && learn.open) p.innerHTML = `<b>${learn.open.drill ? 'Drill' : learn.open.item.name}</b>`;
  else if (main.P.isSolved(main.f)) p.innerHTML = '<b>Solved</b>';
  else {
    const n = main.P.countMoves(main.history);
    p.innerHTML = `<b>${n}</b> ${n === 1 ? 'turn' : 'turns'}`;
  }
}
function display() {
  if (tab === 'setup' && draft) { view.setPuzzle(main.P); view.setState(draft, zeros(main.P)); } else { view.setPuzzle(ctx.P); view.setState(ctx.f, ctx.mask); }
  refreshMini(); updatePill(); refreshHint();
}

// ---------- timer (with optional 15s WCA inspection + live TPS) ----------
const timer = {
  state: 'idle', t0: 0, ms: 0, raf: 0, inspect0: 0, cue8: false, cue12: false, penalty: 0,
  stopLoop() { cancelAnimationFrame(this.raf); this.raf = 0; },
  draw() {
    const card = $('hudCard'), hint = $('inspectHint'), tps = $('tpsBadge');
    card.dataset.state = this.state;
    if (this.state === 'inspecting') {
      const elapsed = (performance.now() - this.inspect0) / 1000;
      const rem = 15 - elapsed;
      if (elapsed >= 8 && !this.cue8) { this.cue8 = true; audio.beep(760, 0.08); }
      if (elapsed >= 12 && !this.cue12) { this.cue12 = true; audio.beep(1020, 0.11); }
      if (rem > 0) {
        $('timer').textContent = Math.ceil(rem).toString().padStart(2, '0') + 's';
        hint.textContent = rem <= 3 ? 'Turn now!' : 'Inspecting…';
        hint.hidden = false;
        this.penalty = 0;
      } else if (rem > -2) {
        $('timer').textContent = '+2s';
        hint.textContent = '+2s penalty';
        hint.hidden = false;
        this.penalty = 2000;
      } else {
        $('timer').textContent = 'DNF';
        hint.textContent = 'Inspection exceeded';
        hint.hidden = false;
        this.penalty = 2000;
      }
      tps.hidden = true;
      return;
    }
    hint.hidden = true;
    const curMs = this.state === 'running' ? (performance.now() - this.t0) + this.penalty : this.ms;
    $('timer').textContent = fmtTime(curMs);
    const turns = main ? main.P.countMoves(main.history) : 0;
    if ((this.state === 'running' || this.state === 'done') && turns > 0 && curMs >= 200) {
      tps.textContent = `${(turns / (curMs / 1000)).toFixed(1)} TPS`;
      tps.hidden = false;
    } else {
      tps.hidden = true;
    }
  },
  loop() {
    this.stopLoop();
    const f = () => {
      if (this.state !== 'running' && this.state !== 'inspecting') return;
      this.draw();
      this.raf = requestAnimationFrame(f);
    };
    f();
  },
  arm() {
    this.stopLoop();
    this.ms = 0; this.penalty = 0; this.cue8 = false; this.cue12 = false;
    if (settings.inspect) {
      this.state = 'inspecting';
      this.inspect0 = performance.now();
      this.loop();
    } else {
      this.state = 'armed';
      this.draw();
    }
  },
  reset() { this.stopLoop(); this.state = 'idle'; this.ms = 0; this.penalty = 0; this.draw(); },
  userMove() {
    if (this.state === 'armed' || this.state === 'inspecting') {
      this.state = 'running';
      this.t0 = performance.now();
      this.loop();
    }
  },
  assist() {
    if (this.state === 'armed' || this.state === 'inspecting' || this.state === 'running') {
      this.stopLoop();
      this.ms = this.state === 'running' ? (performance.now() - this.t0) + this.penalty : 0;
      this.state = 'assisted';
      this.draw();
    }
  },
  finish() {
    if (this.state === 'running') {
      this.stopLoop();
      this.ms = (performance.now() - this.t0) + this.penalty;
      this.state = 'done';
      this.draw();
      return { timed: true, ms: this.ms, penalty: this.penalty };
    }
    return { timed: false };
  },
};

function renderMoveTape() {
  const box = $('moveTapeBox'), tape = $('moveTape');
  const hist = main.history;
  box.hidden = !hist.length;
  if (!hist.length) return;
  const recent = hist.slice(-24);
  tape.innerHTML = '';
  for (const m of recent) tape.append(el('span', {}, m));
  tape.scrollTop = tape.scrollHeight;
}

function updateHud() {
  $('moveCount').textContent = plural(main.P.countMoves(main.history), 'turn');
  const solved = main.P.isSolved(main.f);
  $('playStatus').textContent = {
    idle: solved ? 'Solved' : 'Free play',
    armed: 'Timer starts on your first turn',
    inspecting: 'Inspecting · turn to start',
    running: 'Solving',
    assisted: 'Solver helped, timer stopped',
    done: 'Solved',
  }[timer.state];
  $('btnUndo').disabled = !main.history.length; $('btnRedo').disabled = !main.redo.length;
  $('scrambleBox').hidden = !scrambleText; $('scrambleText').textContent = scrambleText;
  $('btnInspect').setAttribute('aria-pressed', String(settings.inspect));
  timer.draw();
  renderMoveTape();
  updatePill();
}

// ---------- the one place the cube changes ----------
/** Apply turns to the active cube. source: user | player | scramble | undo | redo. Resolves when the animation ends. */
function execute(names, { source = 'user', duration, visual = true } = {}) {
  const c = ctx, P = c.P;
  if (c === main) cam.beforeChange(c.f, names);
  let last = Promise.resolve();
  for (const n of names) {
    const m = P.MOVES[n];
    c.f = P.apply(c.f, m); c.mask = P.apply(c.mask, m);
    if (source === 'user' || source === 'player') { c.history.push(n); c.redo.length = 0; if (c.history.length > 4000) c.history.shift(); }
    if (visual) last = view.enqueue(m, c.f, c.mask, duration ?? (source === 'player' ? settings.speed : 165));
    else { view.setState(c.f, c.mask); showMove(m); }
  }
  afterChange(c, source);
  return last;
}
/** Replace a cube's whole state. source 'set' = from outside (invalidates solutions); 'jump' = a player seeking. */
function setCube(c, f, mask, source = 'set') {
  if (c === main) { if (source === 'set') cam.onSet(); else cam.beforeChange(c.f, null); }
  c.f = Uint8Array.from(f); c.mask = Uint8Array.from(mask || zeros(c.P)); c.history = []; c.redo = [];
  if (c === ctx && tab !== 'setup') { view.setPuzzle(c.P); view.setState(c.f, c.mask); }
  afterChange(c, source);
}
function afterChange(c, source) {
  if (c === ctx) refreshMini();
  if (c === main) {
    if (source === 'set') { clearSolution(); timer.reset(); main.solved = main.P.isSolved(main.f); main.work = 0; }
    else {
      if (solveP) solveP.sync();
      if (source === 'user') { if (solveP && solveP.playing) solveP.pause(); timer.userMove(); }
      if (source === 'player' || source === 'jump') timer.assist();
      const s = main.P.isSolved(main.f);
      if (!s && (source === 'user' || source === 'player')) main.work++;
      if (s && !main.solved && source !== 'scramble') {
        const info = timer.finish(); info.turns = main.P.countMoves(main.history);
        if (info.timed && info.ms > 0) {
          recordSolve(main.P.N, {
            ms: Math.round(info.ms),
            turns: info.turns,
            tps: info.ms >= 100 ? +(info.turns / (info.ms / 1000)).toFixed(2) : 0,
            scramble: scrambleText,
            ts: Date.now(),
          });
        }
        // a real solve gets a flourish; turning a face and turning it back does not
        const earned = info.timed || ((source === 'user' || source === 'player') && main.work >= 6);
        if (earned) { const cur = main; view.whenIdle().then(() => { if (cur === main && main.P.isSolved(main.f)) celebrate(info); }); }
      }
      if (s) main.work = 0;
      main.solved = s;
    }
    updateHud(); persist();
  } else if (c === guideCube) {
    if (source === 'user' && guideP && guideP.playing) guideP.pause();
    if (source !== 'set' && guideP) guideP.sync();
    guideChanged(source);
  } else {
    if (source === 'user' && learnP && learnP.playing) learnP.pause();
    if (source !== 'set' && learnP) learnP.sync();
    learnChanged(source);
  }
}
function celebrate(info) {
  if (!reducedMotion()) {
    view.spin();
    if (view.burst) view.burst();
  }
  audio.chime();
  toast(info.timed ? `Solved in ${fmtTime(info.ms)} with ${plural(info.turns, 'turn')}` : 'Solved', 3600);
}
function userMove(name) { if (tab !== 'setup' && ctx.P.MOVES[name]) execute([name], { source: 'user' }); }
function undo() {
  const c = ctx; if (tab === 'setup' || !c.history.length) return;
  const n = c.history.pop(); c.redo.push(n);
  execute([c.P.invertMove(n)], { source: 'undo', duration: 140 });
}
function redo() {
  const c = ctx; if (tab === 'setup' || !c.redo.length) return;
  const n = c.redo.pop(); c.history.push(n);
  execute([n], { source: 'redo', duration: 140 });
}
function scramble() {
  if (ctx !== main) return;
  const seq = main.P.randomScramble();
  setCube(main, main.P.solvedState(), null, 'set');
  scrambleText = seq.join(' ');
  execute(seq, { source: 'scramble', duration: main.P.N === 4 ? 50 : 62 });
  timer.arm(); updateHud();
}
function resetCube() { scrambleText = ''; setCube(main, main.P.solvedState(), null, 'set'); resetCaption(); }

let persistTimer = 0;
function persist() { clearTimeout(persistTimer); const c = main; persistTimer = setTimeout(() => store.set(cubeKey(c.P.N), Array.from(c.f)), 400); }

// ---------- sequence player: plays a move list, and follows along when you turn by hand ----------
class Player {
  constructor(c, moves, onChange, { allowLoop = false } = {}) {
    this.c = c; this.moves = moves; this.onChange = onChange || (() => {}); this.allowLoop = allowLoop;
    this.states = [c.f]; this.masks = [c.mask];
    const P = c.P;
    for (const n of moves) { this.states.push(P.apply(this.states[this.states.length - 1], n)); this.masks.push(P.apply(this.masks[this.masks.length - 1], n)); }
    this.index = 0; this.playing = false; this.offPath = false; this.half = false; this.halfInfo = null; this.token = 0;
  }
  get length() { return this.moves.length; }
  get stuck() { return this.offPath || this.half; }
  set(i) { this.index = i; this.offPath = false; this.half = false; this.halfInfo = null; this.onChange(); }
  /** Work out where the cube is along the sequence after any change. */
  sync() {
    const f = this.c.f, n = this.length, P = this.c.P;
    if (f.length !== this.states[0].length) { this.offPath = true; this.half = false; this.halfInfo = null; this.onChange(); return; }
    for (const i of [this.index, this.index + 1, this.index - 1]) if (i >= 0 && i <= n && P.equal(f, this.states[i])) return this.set(i);
    for (let i = 0; i <= n; i++) if (P.equal(f, this.states[i])) return this.set(i);
    const nx = this.moves[this.index];
    this.halfInfo = nx ? partWayTurn(P, this.states[this.index], f, nx) : null;
    this.half = !!this.halfInfo;
    this.offPath = !this.half;
    this.onChange();
  }
  step(dir) {
    if (ctx !== this.c || this.offPath) return Promise.resolve();
    if (this.half) {
      if (dir > 0 && this.halfInfo) return execute([this.halfInfo.move.name], { source: 'player' });
      if (dir < 0) {
        const last = this.c.history[this.c.history.length - 1], P = this.c.P;
        if (last && P.equal(P.apply(this.c.f, P.invertMove(last)), this.states[this.index])) {
          return execute([P.invertMove(last)], { source: 'player' });
        }
        this.jump(this.index);
        return Promise.resolve();
      }
      return Promise.resolve();
    }
    if (dir > 0 && this.index < this.length) return execute([this.moves[this.index]], { source: 'player' });
    if (dir < 0 && this.index > 0) return execute([this.c.P.invertMove(this.moves[this.index - 1])], { source: 'player' });
    return Promise.resolve();
  }
  async play() {
    if (this.playing || ctx !== this.c || this.offPath) return;
    if (this.index >= this.length) this.jump(0);
    const my = ++this.token;
    this.playing = true; this.onChange();
    if (this.index === 0 && !this.half) await sleep(220);
    while (this.playing && my === this.token && !this.offPath) {
      if (this.index >= this.length) {
        if (this.allowLoop && settings.loop) {
          await sleep(750);
          if (!this.playing || my !== this.token) return;
          setCube(this.c, this.states[0], this.masks[0], 'jump');
          this.set(0);
          await sleep(220);
          continue;
        }
        break;
      }
      await this.step(1);
      if (my !== this.token) return;
      await sleep(Math.max(24, settings.speed * 0.16));
    }
    if (my === this.token) { this.playing = false; this.onChange(); }
  }
  pause() { if (!this.playing) return; this.playing = false; this.token++; this.onChange(); }
  jump(i) {
    this.playing = false; this.token++;
    setCube(this.c, this.states[i], this.masks[i], 'jump');
    this.set(i);
  }
}
const ROT_UI = {
  x:    { dir: '\u2191', action: 'Tilt cube back',     desc: 'Bring front face to top' },
  "x'": { dir: '\u2193', action: 'Tilt cube forward',  desc: 'Bring top face to front' },
  x2:   { dir: '\u21c5', action: 'Flip whole cube',    desc: 'Flip top to bottom (2\u00d7)' },
  y:    { dir: '\u2190', action: 'Rotate cube left',   desc: 'Clockwise from top' },
  "y'": { dir: '\u2192', action: 'Rotate cube right',  desc: 'Counter-clockwise from top' },
  y2:   { dir: '\u21c4', action: 'Turn cube around',   desc: 'Half turn horizontally (2\u00d7)' },
  z:    { dir: '\u21bb', action: 'Roll cube right',    desc: 'Roll whole cube clockwise' },
  "z'": { dir: '\u21ba', action: 'Roll cube left',     desc: 'Roll counter-clockwise' },
  z2:   { dir: '\u21bb', action: 'Flip cube sideways', desc: 'Roll upside down (2\u00d7)' },
};

let rotActionKey = '';
function updateRotAction(p) {
  const box = $('rotAction');
  if (!box) return;
  const active = p && ctx === p.c && !p.offPath && !p.playing && p.index < p.length;
  const target = active ? (p.half && p.halfInfo ? p.halfInfo.move : p.c.P.MOVES[p.moves[p.index]]) : null;
  if (!target || !target.isRotation) {
    box.hidden = true;
    rotActionKey = '';
    return;
  }
  const origName = p.moves[p.index];
  const isHalf = !!(p.half && p.halfInfo);
  const key = `${target.name}|${origName}|${isHalf ? p.halfInfo.badge || 'h' : ''}`;
  box.hidden = false;
  if (key === rotActionKey) return;
  rotActionKey = key;
  const ui = ROT_UI[target.name] || { dir: '\u21bb', action: 'Rotate whole cube', desc: p.c.P.describe(target.name) };
  box.classList.toggle('half', isHalf);
  $('rotTag').textContent = isHalf && p.halfInfo.badge ? `Whole cube \u00b7 ${p.halfInfo.badge} left` : 'Whole cube';
  $('rotDesc').textContent = isHalf ? `1 turn left to finish ${origName}` : ui.desc;
  const btn = $('btnRotStep');
  btn.title = `${isHalf ? 'Finish' : ui.action}: ${p.c.P.describe(target.name)}`;
  btn.setAttribute('aria-label', `${ui.action} (${target.name})`);
  btn.innerHTML = `<span class="rot-arrow" aria-hidden="true">${ui.dir}</span><span>${isHalf ? 'Finish rotation' : ui.action}</span><span class="rot-code">${target.name}</span>`;
}

/** Arrows on the 3D cube for the next turn of whatever sequence is being followed. */
function refreshHint() {
  const p = activePlayer();
  updateRotAction(p);
  if (!view || !view.setHint) return;
  const show = settings.arrows && p && ctx === p.c && !p.offPath && !p.playing && p.index < p.length;
  if (!show) return view.setHint(null, null);
  if (p.half && p.halfInfo) return view.setHint(p.halfInfo.move, p.halfInfo.badge);
  view.setHint(p.c.P.MOVES[p.moves[p.index]], null);
}
const activePlayer = () => (tab === 'solve' ? solveP : tab === 'guide' ? guideP : tab === 'learn' && learn.open && !(learn.open.drill && (!learn.open.drill.revealed || learn.open.drill.state === 'done')) ? learnP : null);

function makeTransport(host, getP, { showLoop = false } = {}) {
  host.innerHTML = '';
  const bar = el('i'), nextLine = el('div', { class: 'next-line' });
  const btn = (title, ic, fn) => el('button', { class: 'btn icon', type: 'button', title, 'aria-label': title, html: icon(ic), onclick: fn });
  const withP = (fn) => () => { const p = getP(); if (p) fn(p); };
  const bFirst = btn('Back to the start', 'first', withP((p) => p.jump(0)));
  const bPrev = btn('Step back (Left arrow)', 'prev', withP((p) => { p.pause(); p.step(-1); }));
  const bPlay = el('button', { class: 'btn primary grow', type: 'button', onclick: withP((p) => (p.playing ? p.pause() : p.play())) });
  const bNext = btn('Step forward (Right arrow)', 'next', withP((p) => { p.pause(); p.step(1); }));
  const bHint = btn('Show the next turn on the cube', 'bulb', withP((p) => {
    if (p.offPath || p.index >= p.length) return;
    const m = p.half && p.halfInfo ? p.halfInfo.move : p.c.P.MOVES[p.moves[p.index]];
    if (m) view.nudge(m);
  }));
  const speed = el('input', { type: 'range', min: 0, max: SPEEDS.length - 1, step: 1, 'aria-label': 'Playback speed' });
  speed.addEventListener('input', () => { settings.speed = SPEEDS[+speed.value]; saveSettings(); });
  const arrows = switchEl('Arrows on the cube', settings.arrows, (on) => { settings.arrows = on; saveSettings(); for (const t of [solveUI.transport, learn.transport, guideUI.transport]) if (t) t.update(); refreshHint(); });
  const loopSw = showLoop ? switchEl('Loop', settings.loop, (on) => { settings.loop = on; saveSettings(); }) : null;
  host.append(
    el('div', { class: 'progress-bar' }, bar), nextLine,
    el('div', { class: 'row' }, bFirst, bPrev, bPlay, bNext, bHint),
    el('div', { class: 'speed' }, el('span', {}, 'Slow'), speed, el('span', {}, 'Fast')),
    el('div', { class: 'transport-opts' }, arrows, loopSw),
  );
  return {
    update() {
      const p = getP(); if (!p) return;
      const end = p.index >= p.length;
      bar.style.width = (p.length ? (p.index / p.length) * 100 : 100) + '%';
      bPlay.innerHTML = p.playing ? icon('pause') + 'Pause' : icon('play') + (end ? 'Replay' : p.index || p.half ? 'Continue' : 'Play');
      bPlay.disabled = p.offPath;
      bFirst.disabled = p.index === 0 && !p.stuck;
      bPrev.disabled = p.offPath || (p.index === 0 && !p.half);
      bNext.disabled = p.offPath || end; bHint.disabled = p.offPath || end;
      const n = p.moves[p.index], mv = n ? p.c.P.MOVES[n] : null, words = n ? p.c.P.describe(n) : '';
      const hi = p.half ? p.halfInfo : null;
      nextLine.title = hi ? `${hi.badge ? hi.badge + ' left' : 'Part way'} (${hi.move.name}) to finish ${n} — ${p.c.P.describe(hi.move.name)}` : words;
      const halfHtml = hi
        ? `<span class="k">Part way</span>${hi.badge ? `<span class="cd-pill">${hi.badge} left</span>` : ''}<b>${hi.move.name}</b><span class="w">${hi.move.isRotation ? 'whole cube \u00b7 ' : ''}to finish ${n}</span><span class="n">${p.index + 1} / ${p.length}</span>`
        : `<span class="k">Part way</span><span class="w">Finish: <b>${n}</b> ${words}</span>`;
      const nextK = mv && mv.isRotation ? '<span class="k rot">Whole cube</span>' : '<span class="k">Next</span>';
      nextLine.innerHTML = p.offPath ? 'Off the sequence.' : p.half ? halfHtml : end ? `All ${plural(p.length, 'move')} done.` : `${nextK}<b>${n}</b><span class="w">${words}</span><span class="n">${p.index + 1} / ${p.length}</span>`;
      let si = SPEEDS.indexOf(settings.speed); if (si < 0) si = 4;
      speed.value = si;
      arrows.querySelector('input').checked = settings.arrows;
      if (loopSw) loopSw.querySelector('input').checked = settings.loop;
    },
  };
}

// ---------- Play tab ----------
let padMod = '';
const PAD_GROUPS = {
  2: [['Faces', 'U D L R F B'], ['Rotate', 'x y z']],
  3: [['Faces', 'U D L R F B'], ['Slices', 'M E S'], ['Wide', 'u d l r f b'], ['Rotate', 'x y z']],
  4: [['Faces', 'U D L R F B'], ['Wide', 'Uw Dw Lw Rw Fw Bw'], ['Inner', '2U 2D 2L 2R 2F 2B'], ['Slices', 'M E S'], ['Rotate', 'x y z']],
};
const QUICK_SEQS = {
  2: [['Sexy', "R U R' U'"], ['Sune', "R U R' U R U2 R'"], ['T-Perm', "R U R' U' R' F R2 U' R' U' R U R' F'"]],
  3: [['Sexy', "R U R' U'"], ['Sune', "R U R' U R U2 R'"], ['T-Perm', "R U R' U' R' F R2 U' R' U' R U R' F'"], ['Checker', 'M2 E2 S2'], ['Cube in Cube', "F L F U' R U F2 L2 U' L' B D' B' L2 U"]],
  4: [['Sexy', "R U R' U'"], ['Checker', 'R2 L2 U2 D2 F2 B2 2R2 2L2 2U2 2D2 2F2 2B2'], ['PLL Parity', '2R2 U2 2R2 Uw2 2R2 Uw2']],
};
function renderPad() {
  const P = main.P, pad = $('pad');
  pad.innerHTML = '';
  pad.dataset.mod = padMod;
  for (const [label, bases] of PAD_GROUPS[P.N]) {
    const row = el('div', { class: 'pad-group' }, el('span', {}, label));
    for (const b of bases.split(' ')) {
      const attrs = { type: 'button', title: P.describe(b).replace(/, clockwise$/, ''), onclick: () => userMove(b + padMod) };
      if (/^[UDLRFB]$/.test(b)) attrs['data-face'] = b;
      row.append(el('button', attrs, b));
    }
    pad.append(row);
  }
  $('algInput').placeholder = { 2: "R U R' U'  or  (R U R' U')3", 3: "R U R' U'  or  (R U R' U')3", 4: "Rw U2 2R' U2  or  (R U R' U')3" }[P.N];
  const qs = $('quickSeqs');
  qs.innerHTML = '';
  for (const [name, seq] of QUICK_SEQS[P.N]) {
    qs.append(el('button', {
      class: 'chip', type: 'button', title: seq,
      onclick: () => {
        $('algInput').value = seq;
        $('algError').hidden = true;
        const p = main.P.parseAlg(seq);
        if (p.moves.length) execute(p.moves, { source: 'user', duration: Math.min(settings.speed, 220) });
      },
    }, name));
  }
}
function initPlay() {
  $('btnScramble').innerHTML = icon('shuffle') + 'Scramble';
  $('btnUndo').innerHTML = icon('undo'); $('btnRedo').innerHTML = icon('redo');
  $('btnScramble').onclick = scramble;
  $('btnReset').onclick = resetCube;
  $('btnUndo').onclick = undo; $('btnRedo').onclick = redo;
  $('btnInspect').onclick = () => {
    settings.inspect = !settings.inspect;
    saveSettings();
    if (timer.state === 'armed' || timer.state === 'inspecting') timer.arm();
    updateHud();
    toast(settings.inspect ? '15s WCA inspection enabled' : 'Instant timer mode');
  };
  $('btnCopyScramble').onclick = async () => {
    try { await navigator.clipboard.writeText(scrambleText); toast('Scramble copied'); } catch (_) { toast('Copy is blocked here. Select the text instead.'); }
  };
  $('btnCopyHistory').onclick = async () => {
    try { await navigator.clipboard.writeText(main.history.join(' ')); toast('Move history copied'); } catch (_) { toast('Copy is blocked here.'); }
  };
  $('btnClearStats').onclick = () => {
    store.set(statsKey(main.P.N), []);
    renderStats();
    toast(`${main.P.N}×${main.P.N} session stats cleared`);
  };
  $('padMod').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    padMod = b.dataset.mod;
    $('pad').dataset.mod = padMod;
    for (const x of $('padMod').children) x.setAttribute('aria-pressed', String(x === b));
  });
  renderPad();
  renderStats();
  $('algForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const p = main.P.parseAlg($('algInput').value), err = $('algError');
    if (p.error) { err.textContent = p.error; err.hidden = false; return; }
    err.hidden = true;
    if (p.moves.length) execute(p.moves, { source: 'user', duration: Math.min(settings.speed, 260) });
  });
}

// ---------- Solve tab ----------
const METHODS = {
  2: [['fewest', 'Fewest moves'], ['layers', 'Layer by layer']],
  3: [['fewest', 'Fewest moves'], ['cfop', 'CFOP'], ['beginner', 'Beginner']],
  4: [['fewest', 'Fewest moves'], ['cfop', 'CFOP'], ['beginner', 'Beginner']],
};
const METHOD_NOTES = {
  2: {
    fewest: 'The shortest possible route, found from a table of all 3,674,160 positions. Never more than 11 turns.',
    layers: 'The way most people learn: build one layer, turn the top face one colour, then place the top corners. Each step uses an algorithm from the Learn tab. About 27 turns.',
  },
  3: {
    fewest: 'Finds a route of about 20 turns with Kociemba\u2019s two-phase search. As short as it gets, but not something a person could reason out.',
    cfop: 'Solves the way speedcubers do: cross, four corner-edge pairs, one algorithm to orient the top, one to finish. About 55 turns, every stage named.',
    beginner: 'The same layers, but the top uses only the 17 two-look algorithms, the usual first set to learn. About 65 turns.',
  },
  4: {
    fewest: 'Reduction: solve the centres, pair up the edges, fix any 4\u00d74 parity, then finish it like a 3\u00d73 with the two-phase search. About 90 turns.',
    cfop: 'Reduction, then a speedcuber\u2019s CFOP finish: cross, pairs, one top algorithm, one last-layer algorithm. About 120 turns, every stage named.',
    beginner: 'Reduction, then the 3\u00d73 finish with only the two-look algorithms. About 130 turns.',
  },
};
const STAGE_COLORS = ['#4b68ff', '#10b15a', '#ff8412', '#e2223a', '#8b5cf6', '#06b6d4', '#eab308', '#ec4899'];
const methodOf = () => (main.P.N === 2 ? (settings.method2 === 'layers' ? 'layers' : 'fewest') : settings.method === 'layers' ? 'fewest' : settings.method);
function clearSolution() {
  if (solveP) solveP.pause();
  solveRun++;
  solveP = null; solveUI.status = 'idle'; solveUI.result = null;
  if (tab === 'solve') renderSolve();
  refreshHint();
}
let solveRun = 0;
async function runSolve() {
  if (main.P.isSolved(main.f)) { clearSolution(); return; }
  if (solveP) solveP.pause();
  solveP = null; solveUI.status = 'working'; renderSolve();
  const snapshot = main.f, run = ++solveRun;
  const res = await solver.solve(main.f, { method: methodOf(), crossColor: settings.cross });
  if (run !== solveRun) return;
  if (main.f !== snapshot) {
    if (solveUI.status === 'working') { solveUI.status = 'idle'; if (tab === 'solve') renderSolve(); }
    return;
  }
  if (!res.ok) { solveUI.status = 'error'; solveUI.error = res.error; }
  else {
    solveUI.status = 'ready'; solveUI.result = res;
    solveP = new Player(main, res.moves, updateSolveProgress);
  }
  renderSolve();
}
function renderSolve() {
  const N = main.P.N, method = methodOf(), seg = $('methodSeg');
  if (seg.dataset.n !== String(N)) {
    seg.innerHTML = ''; seg.dataset.n = String(N);
    for (const [id, label] of METHODS[N]) seg.append(el('button', { type: 'button', 'data-method': id }, label));
  }
  for (const b of seg.children) b.setAttribute('aria-pressed', String(b.dataset.method === method));
  $('methodNote').textContent = METHOD_NOTES[N][method];
  $('crossRow').hidden = method === 'fewest';
  $('crossLabel').textContent = N === 2 ? 'Build the first layer in' : 'Build the cross in';
  $('crossSel').value = String(settings.cross);
  const out = $('solveOut');
  out.innerHTML = '';
  solveUI.chips = []; solveUI.rows = []; solveUI.barSegs = []; solveUI.banner = null;
  $('solveTransport').hidden = !(solveUI.status === 'ready' && solveP);
  $('btnSolve').disabled = solveUI.status === 'working';
  $('btnSolve').textContent = solveUI.status === 'ready' ? 'Solve again' : 'Solve cube';
  if (solveUI.status === 'working') { out.append(el('div', { class: 'empty' }, N === 4 ? 'Working it out\u2026 The first 4\u00d74 solve builds its tables, which takes a few seconds.' : 'Working it out\u2026')); return; }
  if (solveUI.status === 'error') { out.append(el('div', { class: 'banner bad' }, el('span', {}, solveUI.error))); return; }
  if (solveUI.status !== 'ready' || !solveP) {
    out.append(el('div', { class: 'empty' }, main.P.isSolved(main.f)
      ? 'The cube is already solved. Press Scramble above, or paint your own position on the Set up tab.'
      : 'Press Solve to get a move-by-move route from this exact position. Play it, step through it, or turn the cube yourself and it follows along.'));
    out.append(el('div', { class: 'guide-cta-banner' },
      el('span', {}, 'New to cubing? Learn Daisy, Cross, CFOP & Roux step by step.'),
      el('button', { class: 'btn sm primary', type: 'button', onclick: () => setTab('guide') }, 'Open Guide')));
    return;
  }
  const res = solveUI.result, turns = main.P.countMoves(res.moves);
  const copySol = el('button', {
    class: 'btn sm', type: 'button', title: 'Copy full solution moves',
    onclick: async () => {
      try { await navigator.clipboard.writeText(res.moves.join(' ')); toast('Solution copied'); } catch (_) { toast('Copy is blocked here.'); }
    },
  }, 'Copy');
  out.append(el('div', { class: 'summary' },
    el('div', { class: 'summary-main' },
      el('strong', {}, plural(turns, 'turn')),
      el('span', { class: 'note' }, `${res.stages.length > 1 ? plural(res.stages.length, 'stage') + ' · ' : ''}found in ${res.ms < 10 ? res.ms.toFixed(1) : Math.round(res.ms)} ms`)),
    copySol));
  // Proportional color-coded stage breakdown bar
  if (res.stages.length > 1 && res.moves.length > 0) {
    const bar = el('div', { class: 'stage-bar', 'aria-hidden': 'true' });
    let off = 0;
    res.stages.forEach((st, k) => {
      const segEl = el('i', {
        style: `flex:${Math.max(1, st.moves.length)};background:${STAGE_COLORS[k % STAGE_COLORS.length]}`,
        title: `${st.label}: ${plural(st.moves.length, 'move')}`,
      });
      solveUI.barSegs.push({ el: segEl, to: off + st.moves.length });
      off += st.moves.length;
      bar.append(segEl);
    });
    out.append(bar);
  }
  solveUI.banner = el('div', { hidden: true });
  out.append(solveUI.banner);
  let i = 0;
  res.stages.forEach((st, k) => {
    const from = i, mvs = el('div', { class: 'mvs' });
    for (const n of st.moves) {
      const idx = i++;
      const chip = el('button', { class: 'mv', type: 'button', title: main.P.describe(n), onclick: () => solveP && solveP.jump(idx) }, n);
      solveUI.chips.push(chip); mvs.append(chip);
    }
    const head = el('div', { class: 'stage-head' }, el('span', { class: 'stage-no' }, String(k + 1)), el('span', { class: 'stage-label' }, st.label), el('span', { class: 'stage-count' }, String(st.moves.length)));
    if (st.ref && ITEMS.has(st.ref)) head.append(el('button', { class: 'btn sm', type: 'button', title: 'Open this algorithm in Learn', onclick: () => { setTab('learn'); openItem(st.ref); } }, 'Practise'));
    const row = el('div', { class: 'stage-row' }, head, st.note ? el('p', { class: 'note' }, st.note) : null, mvs);
    solveUI.rows.push({ row, from, to: i });
    out.append(row);
  });
  if (!solveUI.transport) solveUI.transport = makeTransport($('solveTransport'), () => solveP);
  updateSolveProgress();
}
function updateSolveProgress() {
  const p = solveP;
  if (!p || tab !== 'solve' || solveUI.status !== 'ready') return;
  solveUI.chips.forEach((c, i) => {
    const isRot = p.c.P.MOVES[p.moves[i]] && p.c.P.MOVES[p.moves[i]].isRotation;
    c.className = 'mv' + (isRot ? ' rot' : '') + (i < p.index ? ' done' : i === p.index && !p.offPath ? (p.half ? ' next half' : ' next') : '');
  });
  for (const r of solveUI.rows) r.row.className = 'stage-row' + (p.index >= r.to ? ' past' : p.index >= r.from ? ' now' : '');
  for (const s of solveUI.barSegs) s.el.className = p.index >= s.to ? 'st-done' : '';
  const b = solveUI.banner;
  if (b) {
    b.hidden = false; b.innerHTML = '';
    if (p.offPath) {
      b.className = 'banner warn';
      b.append(el('span', {}, 'That turn isn\u2019t in this solution. Undo it, or solve again from where you are.'),
        el('button', { class: 'btn sm', type: 'button', onclick: undo, disabled: !main.history.length }, 'Undo'),
        el('button', { class: 'btn sm primary', type: 'button', onclick: runSolve }, 'Solve again'));
    } else if (p.index >= p.length) { b.className = 'banner good'; b.append(el('span', {}, 'Solved. Step back through it, or replay from the start.')); }
    else b.hidden = true;
  }
  if (solveUI.transport) solveUI.transport.update();
  const now = solveUI.rows.find((r) => p.index >= r.from && p.index < r.to);
  if (now && p.playing) now.row.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  refreshHint();
  cam.onProgress();
}
function initSolve() {
  $('methodSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (main.P.N === 2) settings.method2 = b.dataset.method; else settings.method = b.dataset.method;
    saveSettings();
    if (solveUI.status !== 'idle') clearSolution(); else renderSolve();
  });
  $('crossSel').addEventListener('change', () => { settings.cross = +$('crossSel').value; saveSettings(); if (solveUI.status !== 'idle') clearSolution(); });
  $('btnSolve').onclick = runSolve;
  $('btnSolveScramble').innerHTML = icon('shuffle') + 'Scramble';
  $('btnSolveScramble').onclick = () => {
    scramble();
    renderSolve();
  };
}

// ---------- Guide tab (Interactive step-by-step tutorials: Beginner Daisy, CFOP, Roux) ----------
function currentGuideMethod() { return GUIDE_METHOD_MAP.get(guideUI.method) || GUIDE_METHODS[0]; }
function currentGuideStep() {
  const m = currentGuideMethod();
  const idx = Math.max(0, Math.min(guideUI.step, m.steps.length - 1));
  guideUI.step = idx;
  return m.steps[idx];
}
function loadGuideStep({ keepAnatomy = false } = {}) {
  const step = currentGuideStep();
  if (guideP) guideP.pause();
  if (!keepAnatomy) guideUI.anatomyPart = 'all';
  if (guideUI.variant >= step.variants.length) guideUI.variant = 0;
  guideUI.setup = setupGuideStep(step, {
    variantIndex: guideUI.variant,
    focus: settings.guideFocus,
    anatomyPart: guideUI.anatomyPart,
  });
  guideUI.reached = false;
  guideP = null;
  setCube(guideCube, guideUI.setup.f, guideUI.setup.mask, 'set');
  guideP = new Player(guideCube, guideUI.setup.moves, updateGuideProgress, { allowLoop: true });
  renderGuide();
  resetCaption();
}
function renderGuide() {
  const m = currentGuideMethod(), step = currentGuideStep(), total = m.steps.length;
  const seg = $('guideMethodSeg');
  if (!seg.childElementCount) {
    for (const gm of GUIDE_METHODS) {
      seg.append(el('button', {
        type: 'button', 'data-gmethod': gm.id,
        onclick: () => {
          if (guideUI.method === gm.id) return;
          guideUI.method = gm.id; guideUI.step = 0; guideUI.variant = 0;
          settings.guideMethod = gm.id; settings.guideStep = 0; saveSettings();
          loadGuideStep();
        },
      }, gm.label));
    }
  }
  for (const b of seg.children) b.setAttribute('aria-pressed', String(b.dataset.gmethod === m.id));
  $('guideMethodNote').textContent = m.summary;
  $('guideSizeNote').hidden = main.P.N === 3;
  const doneCnt = m.steps.filter((s) => guideDone.has(s.id)).length;
  $('guideProgressLabel').textContent = `${m.label} · ${plural(total, 'step')}`;
  $('guideProgressCount').textContent = `${doneCnt} / ${total} completed`;
  $('guideBar').style.width = (total ? (doneCnt / total) * 100 : 0) + '%';

  const stepsHost = $('guideSteps');
  stepsHost.innerHTML = '';
  m.steps.forEach((s, idx) => {
    const done = guideDone.has(s.id);
    const pill = el('button', {
      class: 'guide-step-pill' + (done ? ' done' : ''), type: 'button', role: 'listitem',
      'aria-current': idx === guideUI.step ? 'step' : null,
      onclick: () => {
        guideUI.step = idx; guideUI.variant = 0;
        settings.guideStep = idx; saveSettings();
        loadGuideStep();
      },
    },
    el('span', { class: 'num' }, done ? '\u2713' : String(idx + 1)),
    el('span', {}, s.short));
    stepsHost.append(pill);
  });

  const host = $('guideCard');
  host.innerHTML = '';
  guideUI.chips = []; guideUI.transport = null; guideUI.banner = null;
  if (!guideUI.setup) return;

  const lesson = el('div', { class: 'guide-lesson' });
  lesson.append(
    el('div', { class: 'guide-kicker' },
      el('span', {}, `Step ${guideUI.step + 1} of ${total} · ${m.badge}`),
      guideDone.has(step.id) ? el('span', { style: 'color: var(--good)' }, '\u2713 Completed') : null),
    el('h3', {}, step.title),
    el('div', { class: 'guide-goal' }, el('strong', {}, 'Goal:'), step.goalText),
    el('p', { class: 'note' }, step.why),
    el('div', { class: 'guide-tip' }, el('strong', {}, 'Tip: '), step.tip),
  );

  if (step.anatomy) {
    const parts = [['all', 'All pieces'], ['centres', 'Centres (6)'], ['edges', 'Edges (12)'], ['corners', 'Corners (8)']];
    lesson.append(
      el('div', { class: 'stack' },
        el('h2', {}, 'Highlight on 3D cube'),
        el('div', { class: 'chips' }, parts.map(([id, lbl]) => el('button', {
          class: 'chip sm', type: 'button', 'aria-pressed': String(guideUI.anatomyPart === id),
          onclick: () => {
            guideUI.anatomyPart = id;
            loadGuideStep({ keepAnatomy: true });
          },
        }, lbl)))));
  }

  if (step.variants.length > 1) {
    lesson.append(
      el('div', { class: 'stack' },
        el('h2', {}, 'Practice case'),
        el('div', { class: 'chips' }, step.variants.map((v, vi) => el('button', {
          class: 'chip sm', type: 'button', 'aria-pressed': String(guideUI.variant === vi),
          onclick: () => { guideUI.variant = vi; loadGuideStep({ keepAnatomy: step.anatomy }); },
        }, v.label)))));
  }

  guideUI.chips = guideUI.setup.moves.map((n, i) => el('button', {
    class: 'mv', type: 'button', title: P3.describe(n),
    onclick: () => guideP && guideP.jump(i),
  }, n));
  lesson.append(el('div', { class: 'stack' }, el('h2', {}, 'Guided moves (click any step or turn by hand)'), el('div', { class: 'mvs' }, guideUI.chips)));

  guideUI.banner = el('div', { hidden: true });
  const tr = el('div', { class: 'transport' });
  const focusChk = el('input', { type: 'checkbox', id: 'chkGuideFocus' });
  focusChk.checked = settings.guideFocus;
  focusChk.addEventListener('change', () => {
    settings.guideFocus = focusChk.checked; saveSettings();
    loadGuideStep({ keepAnatomy: step.anatomy });
  });
  const goStep = (delta) => {
    const nextIdx = Math.max(0, Math.min(total - 1, guideUI.step + delta));
    if (nextIdx === guideUI.step) return;
    guideUI.step = nextIdx; guideUI.variant = 0;
    settings.guideStep = nextIdx; saveSettings();
    loadGuideStep();
  };

  put(lesson,
    guideUI.banner,
    tr,
    el('div', { class: 'row wrap' },
      el('button', { class: 'btn sm', type: 'button', onclick: () => loadGuideStep({ keepAnatomy: step.anatomy }) }, 'Reset lesson'),
      !step.anatomy ? el('label', { class: 'check', for: 'chkGuideFocus' }, focusChk, 'Highlight key pieces') : null),
    el('div', { class: 'guide-nav' },
      el('button', { class: 'btn sm', type: 'button', disabled: guideUI.step === 0, onclick: () => goStep(-1) }, '\u2190 Previous step'),
      guideUI.step < total - 1
        ? el('button', { class: 'btn sm primary', type: 'button', onclick: () => goStep(1) }, `Next: ${m.steps[guideUI.step + 1].short} \u2192`)
        : el('button', { class: 'btn sm primary', type: 'button', onclick: () => { setTab('play'); scramble(); toast('Your turn! Scramble ready.'); } }, 'Try a full solve \u2192')),
  );
  host.append(lesson);
  guideUI.transport = makeTransport(tr, () => guideP, { showLoop: true });
  updateGuideProgress();
  updatePill();
}
function updateGuideProgress() {
  const p = guideP, step = currentGuideStep(), m = currentGuideMethod();
  if (!p || tab !== 'guide') return;
  guideUI.chips.forEach((c, i) => {
    const isRot = p.c.P.MOVES[p.moves[i]] && p.c.P.MOVES[p.moves[i]].isRotation;
    c.className = 'mv' + (isRot ? ' rot' : '') + (i < p.index ? ' done' : i === p.index && !p.offPath ? (p.half ? ' next half' : ' next') : '');
  });
  const b = guideUI.banner;
  if (b) {
    b.hidden = false; b.innerHTML = '';
    if (guideUI.reached) {
      b.className = 'banner good';
      const hasNext = guideUI.step < m.steps.length - 1;
      b.append(
        el('span', {}, hasNext ? `${step.short} complete! Ready for the next step.` : 'Cube solved! You completed the whole method.'),
        el('button', { class: 'btn sm', type: 'button', onclick: () => loadGuideStep({ keepAnatomy: step.anatomy }) }, 'Again'),
        hasNext ? el('button', { class: 'btn sm primary', type: 'button', onclick: () => { guideUI.step++; guideUI.variant = 0; settings.guideStep = guideUI.step; saveSettings(); loadGuideStep(); } }, 'Next step') : null);
    } else if (p.offPath) {
      b.className = 'banner warn';
      b.append(
        el('span', {}, 'Off the guided moves—keep going if you want to solve this step your own way, or Undo / Reset.'),
        el('button', { class: 'btn sm', type: 'button', onclick: undo, disabled: !guideCube.history.length }, 'Undo'),
        el('button', { class: 'btn sm', type: 'button', onclick: () => loadGuideStep({ keepAnatomy: step.anatomy }) }, 'Reset'));
    } else b.hidden = true;
  }
  if (guideUI.transport) guideUI.transport.update();
  refreshHint();
}
function guideChanged(source) {
  if (source === 'set' || !guideUI.setup) { updateGuideProgress(); return; }
  const step = currentGuideStep(), m = currentGuideMethod();
  const reachedNow = guideStepReached(step, guideCube.f, guideUI.setup.target);
  if (reachedNow && !guideUI.reached) {
    guideUI.reached = true;
    const newlyDone = !guideDone.has(step.id);
    guideDone.add(step.id);
    saveGuideDone();
    audio.chime();
    if (guideUI.step === m.steps.length - 1 && !reducedMotion() && view.burst) {
      view.whenIdle().then(() => { if (tab === 'guide' && guideUI.reached) { view.burst(); view.spin(); } });
    }
    if (newlyDone) {
      // Refresh progress count & green checkmark pill without tearing down active transport
      const doneCnt = m.steps.filter((s) => guideDone.has(s.id)).length;
      $('guideProgressCount').textContent = `${doneCnt} / ${m.steps.length} completed`;
      $('guideBar').style.width = (m.steps.length ? (doneCnt / m.steps.length) * 100 : 0) + '%';
      const pills = $('guideSteps').children;
      if (pills[guideUI.step]) {
        pills[guideUI.step].classList.add('done');
        const num = pills[guideUI.step].querySelector('.num');
        if (num) num.textContent = '\u2713';
      }
    }
  } else if (!reachedNow) {
    guideUI.reached = false;
  }
  updateGuideProgress();
  updatePill();
}
function initGuide() {
  // Lesson loads lazily when the user enters the Guide tab so startup stays on main cube
}

// ---------- Set up tab ----------
const PALETTE = [0, 3, 2, 5, 1, 4, 6];
let editSvg = null;
function setDraft(f, dirty = true) { draft = Uint8Array.from(f); draftDirty = dirty; renderSetup(); display(); }
function paintAt(i) {
  if (tab !== 'setup' || !draft || i < 0 || i >= draft.length) return;
  if (main.P.isFixedCentre(i)) { toast('Centres are fixed. They decide which colour each face becomes.'); return; }
  if (draft[i] === paintColor) return;
  draft[i] = paintColor; draftDirty = true;
  renderSetup(); display();
}
function renderSetup() {
  if (!draft) return;
  const P = main.P, S = P.S, v = P.validate(draft, COLOR_NAMES);
  if (+editSvg.dataset.n !== P.N) { $('editNet').innerHTML = netSVG({ n: P.N, label: 'Unfolded cube map. Click a sticker to paint it.' }); editSvg = $('editNet').firstElementChild; }
  $('setupNote').textContent = P.N === 3
    ? 'Copy a real cube: pick a colour, then click stickers on the 3D cube or on the map. Centres stay fixed, so hold your cube with the same centres facing you.'
    : `Copy a real cube: pick a colour, then click stickers on the 3D cube or on the map. A ${P.N}\u00d7${P.N} has no fixed centres, so hold it any way up and paint every sticker.`;
  $('edPatternsSec').hidden = P.N !== 3;
  const pal = $('palette');
  pal.innerHTML = '';
  for (const c of PALETTE) {
    const n = c === 6 ? v.blanks : v.counts[c];
    pal.append(el('button', {
      class: 'swatch' + (c < 6 && n === S ? ' full' : c < 6 && n > S ? ' over' : ''), type: 'button', 'aria-pressed': String(paintColor === c),
      title: c === 6 ? 'Blank (eraser)' : COLOR_NAMES[c], 'aria-label': (c === 6 ? 'Blank' : COLOR_NAMES[c]) + `, ${n} used`,
      onclick: () => { paintColor = c; renderSetup(); },
    }, el('i', { style: `background: var(--c${c === 6 ? 'blank' : c})` }), c === 6 ? `${n}` : `${n}/${S}`));
  }
  paintNet(editSvg, draft, null);
  const box = $('validation');
  box.innerHTML = '';
  if (v.ok) box.append(el('div', { class: 'banner good' }, el('span', {}, P.isSolved(draft) ? `This is a solved cube. Paint a position${P.N === 3 ? ', type a scramble, or load a pattern' : ' or type a scramble'}.` : 'This position is valid and can be solved.')));
  else box.append(el('div', { class: 'banner ' + (v.blanks ? 'warn' : 'bad') }, el('ul', {}, v.messages.map((m) => el('li', {}, m)))));
  $('edSolve').disabled = !v.ok || P.isSolved(draft);
  $('edUse').disabled = !v.ok;
}
function commitDraft() {
  scrambleText = '';
  setCube(main, draft, null, 'set');
  draftDirty = false;
}
function validCentres3(arr) {
  const centres = [0, 1, 2, 3, 4, 5].map((k) => arr[k * 9 + 4]);
  const ok = new Set(centres).size === 6 && centres.every((c) => c < 6) && P3.validate(P3.solvedState().map((c) => centres[c])).ok;
  return ok ? centres : null;
}
function initSetup() {
  const host = $('editNet');
  host.innerHTML = netSVG({ n: main.P.N, label: 'Unfolded cube map. Click a sticker to paint it.' });
  editSvg = host.firstElementChild;
  const hit = (e) => { const r = document.elementFromPoint(e.clientX, e.clientY); if (r && r.dataset && r.dataset.i != null && host.contains(r)) paintAt(+r.dataset.i); };
  let painting = false;
  host.addEventListener('pointerdown', (e) => { painting = true; hit(e); });
  host.addEventListener('pointermove', (e) => { if (painting && e.buttons) hit(e); });
  window.addEventListener('pointerup', () => { painting = false; });
  $('edBlank').onclick = () => setDraft(draft.map((c, i) => (main.P.isFixedCentre(i) ? c : 6)));
  $('edSolved').onclick = () => {
    if (main.P.N !== 3) { setDraft(main.P.solvedState()); return; }
    const centres = validCentres3(draft);
    setDraft(centres ? P3.solvedState().map((c) => centres[c]) : P3.solvedState());
  };
  $('edRandom').onclick = () => {
    if (main.P.N !== 3) { setDraft(main.P.randomState()); return; }
    const r = randomState(), centres = validCentres3(draft);
    setDraft(centres ? r.map((c) => centres[c]) : r);
  };
  $('edRevert').onclick = () => setDraft(main.f, false);
  $('edSolve').onclick = () => { commitDraft(); setTab('solve'); runSolve(); };
  $('edUse').onclick = () => { commitDraft(); setTab('play'); toast('Position loaded'); };
  $('edScrForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const p = main.P.parseAlg($('edScrInput').value), err = $('edScrError');
    if (p.error) { err.textContent = p.error; err.hidden = false; return; }
    err.hidden = true;
    setDraft(main.P.applyAll(main.P.solvedState(), p.moves));
  });
  for (const [, name, alg] of PATTERN_DATA) {
    $('edPatterns').append(el('button', { class: 'chip', type: 'button', onclick: () => { if (main.P.N === 3) setDraft(P3.applyAll(P3.solvedState(), P3.parseAlg(alg).moves)); } }, name));
  }
}

// ---------- Learn tab ----------
function diagram(item) {
  if (thumbs.has(item.id)) return thumbs.get(item.id);
  const s = setupFor(item);
  let svg;
  if (item.diagram === 'oll' || item.diagram === 'eo') svg = topSVG(s.f, { mode: item.diagram });
  else if (item.diagram === 'pll') svg = topSVG(s.f, { mode: 'pll', arrows: topArrows(item) });
  else if (item.kind === 'pattern') svg = isoSVG(s.target, null);
  else svg = isoSVG(s.f, s.mask);
  thumbs.set(item.id, svg);
  return svg;
}
const catLabel = (id) => CATEGORIES.find((c) => c.id === id).label;
function saveLearned() { store.set('learned', [...learned]); }

function renderLearn() {
  $('learnList').hidden = !!learn.open; $('learnDetail').hidden = !learn.open;
  if (learn.open) renderDetail(); else renderList();
  updatePill();
}
function renderList() {
  const chips = $('catChips');
  chips.innerHTML = '';
  for (const c of CATEGORIES) {
    chips.append(el('button', { class: 'chip', type: 'button', 'aria-pressed': String(c.id === learn.cat), onclick: () => { learn.cat = c.id; settings.cat = c.id; saveSettings(); renderList(); } }, c.label));
  }
  const cat = CATEGORIES.find((c) => c.id === learn.cat);
  $('catBlurb').textContent = cat.blurb;
  $('learnSizeNote').hidden = main.P.N === 3;
  $('btnDrill').innerHTML = icon('shuffle') + 'Drill';
  $('btnDrill').hidden = learn.cat === 'patterns';
  const all = itemsIn(learn.cat), done = all.filter((i) => learned.has(i.id)).length;
  const q = learn.q.trim().toLowerCase(), host = $('algGroups');
  host.innerHTML = '';
  let shown = 0;
  for (const g of groupsIn(learn.cat)) {
    const items = g.items.filter((it) => !q || `${it.name} ${it.nick || ''} ${g.group} ${it.algs.join(' ')}`.toLowerCase().includes(q));
    if (!items.length) continue;
    shown += items.length;
    const list = el('div', { class: 'alg-list' });
    for (const it of items) {
      list.append(el('button', { class: 'alg-row', type: 'button', onclick: () => openItem(it.id) },
        el('div', { class: 'thumb', html: diagram(it) }),
        el('div', {}, el('div', { class: 'name' }, it.name, it.nick ? el('small', {}, it.nick) : null), el('code', {}, it.alg)),
        el('span', { class: 'tick', html: learned.has(it.id) ? icon('check') : '', title: learned.has(it.id) ? 'Learned' : null })));
    }
    host.append(el('div', { class: 'stack' }, el('div', { class: 'group-head' }, el('h2', {}, g.group), el('span', {}, String(items.length))), list));
  }
  const unit = learn.cat === 'patterns' ? 'pattern' : 'algorithm';
  $('learnCount').textContent = q ? `${shown} of ${plural(all.length, unit)}` : plural(all.length, unit);
  $('learnDone').textContent = `${done} learned`;
  $('learnBar').style.width = (all.length ? (done / all.length) * 100 : 0) + '%';
  if (!shown) host.append(el('div', { class: 'empty' }, `Nothing in ${cat.label} matches \u201c${learn.q}\u201d.`));
}

function openItem(id, algIndex = 0) {
  const item = ITEMS.get(id); if (!item) return;
  if (!itemsIn(learn.cat).includes(item)) { learn.cat = item.cat; settings.cat = item.cat; saveSettings(); }
  learn.open = { item, algIndex, drill: null };
  ctx = practice;
  resetCase();
  renderLearn();
}
function closeItem() {
  if (learnP) learnP.pause();
  cancelAnimationFrame(drillRaf);
  learn.open = null; learnP = null; ctx = main;
  display(); renderLearn(); resetCaption();
}
function resetCase() {
  const o = learn.open;
  if (learnP) learnP.pause();
  o.setup = setupFor(o.item, { alg: o.item.algs[o.algIndex], focus: settings.focus, auf: o.drill ? o.drill.auf : 0 });
  learnP = null;
  setCube(practice, o.setup.f, o.setup.mask, 'set');
  learnP = new Player(practice, o.setup.moves, updateLearnProgress, { allowLoop: !o.drill });
}
function stepItem(delta) {
  const list = itemsIn(learn.cat), i = list.indexOf(learn.open.item);
  const next = list[(i + delta + list.length) % list.length] || list[0];
  openItem(next.id);
}
function algChips(moves) {
  learn.chips = moves.map((n, i) => el('button', { class: 'mv', type: 'button', title: P3.describe(n), onclick: () => learnP && learnP.jump(i) }, n));
  return el('div', { class: 'mvs' }, learn.chips);
}
function renderDetail() {
  const o = learn.open, host = $('learnDetail');
  host.innerHTML = '';
  learn.banner = null; learn.chips = []; learn.transport = null;
  const back = el('button', { class: 'btn sm quiet', type: 'button', html: icon('back') + `All ${catLabel(learn.cat)}`, onclick: closeItem });
  if (o.drill) { renderDrill(host, back); return; }
  const it = o.item, turns = P3.countMoves(o.setup.moves);
  const chk = el('input', { type: 'checkbox', id: 'chkLearned' });
  chk.checked = learned.has(it.id);
  chk.addEventListener('change', () => { if (chk.checked) learned.add(it.id); else learned.delete(it.id); saveLearned(); });
  put(host,
    el('div', { class: 'row' }, back, el('span', { class: 'grow' }),
      el('button', { class: 'btn sm icon', type: 'button', title: 'Previous', 'aria-label': 'Previous', html: icon('back'), onclick: () => stepItem(-1) }),
      el('button', { class: 'btn sm icon', type: 'button', title: 'Next', 'aria-label': 'Next', html: icon('fwd'), onclick: () => stepItem(1) })),
    el('div', { class: 'detail-head' }, el('div', { class: 'thumb', html: diagram(it) }),
      el('div', {}, el('h3', {}, it.nick ? `${it.name} · ${it.nick}` : it.name), el('p', { class: 'meta' }, `${it.group} · ${plural(turns, 'turn')}`),
        el('label', { class: 'check', for: 'chkLearned' }, chk, 'I know this one'))),
    it.note ? el('p', { class: 'note' }, it.note) : null,
    it.kind === 'pattern' ? el('p', { class: 'note' }, 'Starts from a solved cube.') : null,
    algChips(o.setup.moves),
  );
  if (it.algs.length > 1) {
    host.append(el('div', { class: 'stack' }, el('h2', {}, 'Other ways to do it'),
      it.algs.map((a, i) => el('button', { class: 'alt', type: 'button', 'aria-pressed': String(i === o.algIndex), onclick: () => { o.algIndex = i; resetCase(); renderDetail(); } }, a))));
  }
  learn.banner = el('div', { hidden: true });
  const tr = el('div', { class: 'transport' });
  const focusChk = el('input', { type: 'checkbox', id: 'chkFocus' });
  focusChk.checked = settings.focus;
  focusChk.addEventListener('change', () => { settings.focus = focusChk.checked; saveSettings(); resetCase(); updateLearnProgress(); });
  put(host, learn.banner, tr, el('div', { class: 'row wrap' },
    el('button', { class: 'btn sm', type: 'button', onclick: () => { resetCase(); updateLearnProgress(); } }, 'Reset position'),
    it.focus !== 'all' ? el('label', { class: 'check', for: 'chkFocus' }, focusChk, 'Grey out stickers that don\u2019t matter') : null));
  learn.transport = makeTransport(tr, () => learnP, { showLoop: true });
  updateLearnProgress();
}
function updateLearnProgress() {
  const p = learnP, o = learn.open;
  if (!p || !o || tab !== 'learn') return;
  learn.chips.forEach((c, i) => {
    const isRot = p.c.P.MOVES[p.moves[i]] && p.c.P.MOVES[p.moves[i]].isRotation;
    c.className = 'mv' + (isRot ? ' rot' : '') + (i < p.index ? ' done' : i === p.index && !p.offPath ? (p.half ? ' next half' : ' next') : '');
  });
  const b = learn.banner;
  if (b && !o.drill) {
    b.hidden = false; b.innerHTML = '';
    if (p.offPath) {
      b.className = 'banner warn';
      b.append(el('span', {}, 'That turn isn\u2019t part of this algorithm.'),
        el('button', { class: 'btn sm', type: 'button', onclick: undo, disabled: !practice.history.length }, 'Undo'),
        el('button', { class: 'btn sm', type: 'button', onclick: () => { resetCase(); updateLearnProgress(); } }, 'Reset'));
    } else if (p.index >= p.length) {
      b.className = 'banner good';
      b.append(el('span', {}, o.item.kind === 'pattern' ? 'Pattern made.' : 'Done. Run it again until your hands know it.'),
        el('button', { class: 'btn sm', type: 'button', onclick: () => { resetCase(); updateLearnProgress(); } }, 'Again'),
        el('button', { class: 'btn sm primary', type: 'button', onclick: () => stepItem(1) }, 'Next'));
    } else b.hidden = true;
  }
  if (learn.transport) learn.transport.update();
  refreshHint();
}

// drill: random cases from the current set, timed from the first turn
let drillRaf = 0;
function startDrill() {
  const pool = itemsIn(learn.cat).filter((i) => i.kind === 'case');
  if (!pool.length) return;
  learn.open = { item: pool[0], algIndex: 0, drill: { pool, n: 0, best: null, auf: 0, revealed: false, state: 'ready', t0: 0, ms: 0, onlyLearned: false } };
  ctx = practice;
  nextDrill();
}
function nextDrill() {
  const o = learn.open, d = o.drill;
  let pool = d.onlyLearned ? d.pool.filter((i) => learned.has(i.id)) : d.pool;
  if (!pool.length) pool = d.pool;
  let it;
  do { it = pool[Math.floor(Math.random() * pool.length)]; } while (pool.length > 1 && it === o.item);
  o.item = it; o.algIndex = 0;
  d.auf = it.goal === 'exact' ? 0 : Math.floor(Math.random() * 4);
  d.revealed = false; d.state = 'ready'; d.ms = 0; d.n++;
  cancelAnimationFrame(drillRaf);
  resetCase(); renderLearn(); resetCaption();
}
function renderDrill(host, back) {
  const o = learn.open, d = o.drill, it = o.item;
  const time = el('div', { class: 'timer sm', id: 'drillTime' }, (d.ms / 1000).toFixed(2));
  const only = el('input', { type: 'checkbox', id: 'chkOnly' });
  only.checked = d.onlyLearned;
  only.addEventListener('change', () => { d.onlyLearned = only.checked; });
  host.append(
    el('div', { class: 'row' }, back),
    el('div', { class: 'hud' }, el('div', {}, el('h3', { style: 'font: 700 22px/1.15 var(--font-ui)' }, `${catLabel(learn.cat)} drill`), el('p', { class: 'note' }, `Case ${d.n}${d.best != null ? ` · best ${(d.best / 1000).toFixed(2)} s` : ''}`)), time),
  );
  if (!d.revealed) {
    host.append(el('div', { class: 'empty' },
      el('p', {}, 'Recognise the case and solve it on the cube. The clock starts on your first turn. Lining up the top layer first is part of the job.'),
      el('div', { style: 'margin-top: 12px' }, el('button', { class: 'btn', type: 'button', onclick: () => { d.revealed = true; resetCase(); renderDetail(); } }, 'Show me the algorithm'))));
  } else {
    const done = d.state === 'done';
    const head = el('div', { class: 'detail-head' }, el('div', { class: 'thumb', html: diagram(it) }), el('div', {}, el('h3', {}, it.nick ? `${it.name} · ${it.nick}` : it.name), el('p', { class: 'meta' }, it.group)));
    if (done) {
      put(host, el('div', { class: 'banner good' }, el('span', {}, d.ms ? `Solved in ${(d.ms / 1000).toFixed(2)} s.` : 'Solved.')), head,
        el('div', { class: 'mvs' }, o.setup.moves.map((n) => el('span', { class: 'mv', title: P3.describe(n) }, n))));
    } else {
      const tr = el('div', { class: 'transport' });
      put(host, head, algChips(o.setup.moves), tr);
      learn.transport = makeTransport(tr, () => learnP);
    }
  }
  const again = () => { d.revealed = false; d.state = 'ready'; d.ms = 0; cancelAnimationFrame(drillRaf); resetCase(); renderDetail(); };
  put(host, el('div', { class: 'row wrap' },
    el('button', { class: 'btn primary', type: 'button', onclick: nextDrill }, 'Next case'),
    d.revealed ? el('button', { class: 'btn', type: 'button', onclick: again }, 'Same case again') : null,
    el('label', { class: 'check', for: 'chkOnly' }, only, 'Only ones I know')));
  updateLearnProgress();
}
function learnChanged(source) {
  const o = learn.open;
  if (!o) return;
  const d = o.drill;
  if (d && source !== 'set') {
    if (d.state === 'ready' && source === 'user' && !d.revealed) {
      d.state = 'running'; d.t0 = performance.now();
      const tick = () => { const t = $('drillTime'); if (d.state !== 'running' || !t) return; t.textContent = ((performance.now() - d.t0) / 1000).toFixed(2); drillRaf = requestAnimationFrame(tick); };
      tick();
    }
    if (d.state !== 'done' && goalReached(o.item, practice.f, o.setup.target)) {
      const timed = d.state === 'running';
      d.ms = timed ? performance.now() - d.t0 : 0;
      d.state = 'done';
      cancelAnimationFrame(drillRaf);
      if (timed && (d.best == null || d.ms < d.best)) d.best = d.ms;
      d.revealed = true;
      audio.chime();
      view.whenIdle().then(() => { if (learn.open === o && tab === 'learn') renderDetail(); });
    }
  }
  if (!d || d.revealed) updateLearnProgress();
  updatePill();
}
function initLearn() {
  $('algSearch').addEventListener('input', () => { learn.q = $('algSearch').value; renderList(); });
  $('btnDrill').onclick = startDrill;
}

// ---------- tabs, theme, studio appearance, keys, tools ----------
function setTab(name) {
  if (name === tab) return;
  for (const p of [solveP, learnP, guideP]) if (p) p.pause();
  tab = name;
  for (const b of document.querySelectorAll('.tabs button')) b.setAttribute('aria-selected', String(b.dataset.tab === name));
  for (const p of ['play', 'solve', 'guide', 'setup', 'learn']) $('pane-' + p).hidden = p !== name;
  view.setMode(name === 'setup' ? 'paint' : 'turn');
  ctx = name === 'learn' && learn.open ? practice : name === 'guide' ? guideCube : main;
  if (name === 'setup') { if (!draftDirty || !draft || draft.length !== main.f.length) { draft = Uint8Array.from(main.f); draftDirty = false; } renderSetup(); }
  if (name === 'solve') renderSolve();
  if (name === 'guide') { if (!guideP) loadGuideStep(); else renderGuide(); }
  if (name === 'learn') renderLearn();
  if (name === 'play') { updateHud(); renderStats(); }
  display(); resetCaption();
  refreshHint(); cam.onTab();
}

/** Switch to the 2x2, 3x3 or 4x4. Each size keeps its own cube while you are away. */
function setSize(n) {
  if (!SIZES.includes(n) || n === main.P.N) { renderSizeSeg(); return; }
  for (const p of [solveP, learnP, guideP]) if (p) p.pause();
  persist();
  clearTimeout(persistTimer); store.set(cubeKey(main.P.N), Array.from(main.f));
  settings.size = n; saveSettings();
  main = mainFor(n);
  if (ctx !== practice && ctx !== guideCube) ctx = main;
  scrambleText = ''; timer.reset();
  clearSolution();
  draft = null; draftDirty = false;
  renderPad(); renderSizeSeg(); renderStats();
  if (tab === 'setup') { draft = Uint8Array.from(main.f); renderSetup(); }
  if (tab === 'solve') renderSolve();
  if (tab === 'guide') renderGuide();
  if (tab === 'learn') renderLearn();
  updateHud(); display(); resetCaption();
  solver.warm(n);
  cam.onSize();
}
function renderSizeSeg() {
  for (const b of $('sizeSeg').children) b.setAttribute('aria-pressed', String(+b.dataset.size === main.P.N));
}

function isDarkTheme() {
  const attr = document.documentElement.getAttribute('data-theme');
  return attr ? attr === 'dark' : !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
}
function applyTheme(mode) {
  settings.theme = mode;
  saveSettings();
  if (mode === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', mode);
  syncThemeUI();
}
function syncThemeUI() {
  const dark = isDarkTheme();
  if (view.setTheme) view.setTheme(dark); else view.setShadow(dark ? 0.75 : 0.42);
  $('toolTheme').innerHTML = icon(dark ? 'sun' : 'moon');
  $('toolTheme').title = dark ? 'Switch to light studio theme' : 'Switch to dark obsidian theme';
  for (const b of $('themeSeg').children) b.setAttribute('aria-pressed', String(b.dataset.theme === settings.theme));
}

function initChrome() {
  document.querySelector('.tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setTab(b.dataset.tab); });
  $('minimap').innerHTML = netSVG({ n: main.P.N });
  miniSvg = $('minimap').firstElementChild;
  $('sizeSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setSize(+b.dataset.size); });
  renderSizeSeg();

  // Studio appearance popover
  const pop = $('stylePop'), finishGrid = $('finishGrid');
  const syncFinishUI = () => {
    for (const b of finishGrid.children) b.setAttribute('aria-pressed', String(b.dataset.finish === settings.finish));
  };
  for (const f of FINISHES) {
    finishGrid.append(el('button', {
      class: 'finish-btn', type: 'button', 'data-finish': f.id, title: f.desc, 'aria-pressed': String(f.id === settings.finish),
      onclick: () => {
        settings.finish = f.id; saveSettings();
        if (view.setFinish) view.setFinish(f.id);
        syncFinishUI();
      },
    }, el('i', { class: `finish-dot f-${f.id}`, 'aria-hidden': 'true' }), el('span', {}, f.label)));
  }
  if (view.setFinish) view.setFinish(settings.finish);

  const setExplodeUI = (pct) => {
    const v = Math.max(0, Math.min(100, Math.round(pct)));
    $('explodeRange').value = String(v);
    $('explodeVal').textContent = `${v}%`;
    $('toolExplode').setAttribute('aria-pressed', String(v > 0));
    if (view.setExplode) view.setExplode(v / 100);
  };
  $('explodeRange').addEventListener('input', (e) => setExplodeUI(+e.target.value));
  $('themeSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) applyTheme(b.dataset.theme);
  });
  $('btnCelebrateDemo').onclick = () => {
    if (view.burst) view.burst();
    if (!reducedMotion()) view.spin();
    audio.chime();
  };
  const togglePop = (force) => {
    const open = force != null ? force : pop.hidden;
    pop.hidden = !open;
    $('toolStyle').setAttribute('aria-expanded', String(open));
  };
  $('btnCloseStyle').onclick = () => togglePop(false);
  document.addEventListener('pointerdown', (e) => {
    if (!pop.hidden && !pop.contains(e.target) && !e.target.closest('#toolStyle')) togglePop(false);
  });

  const syncTools = () => {
    $('toolMap').setAttribute('aria-pressed', String(settings.map)); $('minimap').hidden = !settings.map;
    $('toolSound').setAttribute('aria-pressed', String(settings.sound)); $('toolSound').innerHTML = icon(settings.sound ? 'sound' : 'mute');
    $('toolOrbit').setAttribute('aria-pressed', String(!!view.autoOrbit));
  };
  $('toolStyle').innerHTML = icon('style');
  $('toolExplode').innerHTML = icon('explode');
  $('toolOrbit').innerHTML = icon('orbit');
  $('toolMap').innerHTML = icon('map'); $('toolFlip').innerHTML = icon('flip'); $('toolHome').innerHTML = icon('home');

  $('toolStyle').onclick = () => togglePop();
  $('toolExplode').onclick = () => setExplodeUI((view.explode || 0) > 0.05 ? 0 : 72);
  $('toolOrbit').onclick = () => {
    if (view.setAutoOrbit) view.setAutoOrbit(!view.autoOrbit);
    syncTools();
  };
  $('toolTheme').onclick = () => applyTheme(isDarkTheme() ? 'light' : 'dark');
  $('toolMap').onclick = () => { settings.map = !settings.map; saveSettings(); syncTools(); };
  $('toolSound').onclick = () => { settings.sound = !settings.sound; saveSettings(); syncTools(); audio.unlock(); audio.click(); };
  $('toolFlip').onclick = () => view.flipCamera();
  $('toolHome').onclick = () => { if (view.setAutoOrbit) view.setAutoOrbit(false); syncTools(); view.resetCamera(); };
  $('btnRotStep').onclick = () => {
    const p = activePlayer();
    if (!p || ctx !== p.c || p.offPath || p.playing || p.index >= p.length) return;
    const target = p.half && p.halfInfo ? p.halfInfo.move : p.c.P.MOVES[p.moves[p.index]];
    if (target && target.isRotation) execute([target.name], { source: 'user' });
  };
  syncTools();

  const unlock = () => audio.unlock();
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !pop.hidden) { togglePop(false); return; }
    const t = e.target, k = e.key, low = k.toLowerCase();
    if (t && t.matches && t.matches('input, textarea, select')) return;
    if ((e.ctrlKey || e.metaKey) && low === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if ((e.ctrlKey || e.metaKey) && low === 'y') { e.preventDefault(); redo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const p = activePlayer();
    if (k === ' ' && p && !(t && t.tagName === 'BUTTON')) { e.preventDefault(); if (p.playing) p.pause(); else p.play(); return; }
    if (k === 'ArrowRight' && p) { e.preventDefault(); p.pause(); p.step(1); return; }
    if (k === 'ArrowLeft' && p) { e.preventDefault(); p.pause(); p.step(-1); return; }
    if (tab === 'setup' || k.length !== 1) return;
    if ('udlrfb'.includes(low)) { e.preventDefault(); userMove(low.toUpperCase() + (e.shiftKey ? "'" : '')); }
    else if ('mes'.includes(low)) { e.preventDefault(); userMove(low.toUpperCase() + (e.shiftKey ? "'" : '')); }
    else if ('xyz'.includes(low)) { e.preventDefault(); userMove(low + (e.shiftKey ? "'" : '')); }
  });

  // apply initial theme & keep in sync with OS preference and data-theme mutations
  if (settings.theme !== 'auto') document.documentElement.setAttribute('data-theme', settings.theme);
  syncThemeUI();
  new MutationObserver(syncThemeUI).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncThemeUI);
}

// ---------- camera: scan a real cube, then follow its turns ----------
const cam = (() => {
  let camera = null, raf = 0, nextAt = 0, sig = '';
  const st = {
    mode: 'off',        // off | starting | error | scan | follow | setup | learn
    error: '', note: '',
    scan: null,         // { scanner, t0, sides: colours read so far, flash, unsure, seenAt }
    follower: null,
    faces: [], facesAt: 0, view: null,
    status: 'look', extra: null,
    good: 0, missed: 0, matchedAt: 0, synced: false,
    trail: [],          // positions the screen left by itself (a click, a drag), newest first
    applying: false,
    auto: false,        // keep a route ready: find a new one when a turn leaves it
    shots: [],          // the last few pictures, kept only in memory, for the Save pictures button
    timing: 0,
  };
  const modeForTab = () => (tab === 'setup' ? 'setup' : (tab === 'learn' || tab === 'guide') ? 'learn' : 'follow');
  const errText = (e) => {
    const inFrame = (() => { try { return window.self !== window.top; } catch (_) { return true; } })();
    if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError' || e.name === 'NotSupported' || e.name === 'InsecureContext')) {
      return inFrame
        ? 'The camera can\u2019t be used while Cube Studio is shown inside another page, such as Claude\u2019s viewer. Open the online version or the downloaded copy in Chrome or Edge to use it.'
        : e.name === 'NotSupported' || e.name === 'InsecureContext' ? 'This browser gives this page no camera. Open the online version in Chrome or Edge to use it.'
        : 'Camera access was blocked. Allow the camera for this page in your browser\u2019s site settings, then turn the switch on again.';
    }
    if (e && e.name === 'NotFoundError') return 'No camera was found. Plug one in, then turn the switch on again.';
    if (e && (e.name === 'NotReadableError' || e.name === 'AbortError')) return 'The camera is busy in another app. Close that app, then turn the switch on again.';
    return 'The camera could not start (' + ((e && e.name) || 'unknown error') + ').';
  };
  const follower = () => {
    if (!st.follower || st.follower.N !== main.P.N) { st.follower = Object.assign(createFollower(main.P), { N: main.P.N }); st.follower.teach(st.learned); }
    return st.follower;
  };

  // ---- on and off ----
  async function turnOn(then) {
    if (camera && camera.on) { if (then) then(); return true; }
    st.mode = 'starting'; st.error = ''; render(true);
    try {
      if (!camera) camera = createCamera($('camVideo'));
      await camera.start();
    } catch (e) {
      if (st.mode === 'off') return false;
      st.mode = 'error'; st.error = errText(e); $('camSwitch').checked = false; render(true);
      return false;
    }
    if (st.mode === 'off') { camera.stop(); return false; }
    $('camSwitch').checked = true;
    st.mode = modeForTab(); st.good = st.missed = 0; st.status = 'look';
    if (then) then();
    cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
    render(true);
    return true;
  }
  function turnOff() {
    if (camera) camera.stop();
    cancelAnimationFrame(raf); raf = 0;
    st.mode = 'off'; st.scan = null; st.note = ''; st.error = ''; st.faces = []; st.view = null; st.shots = []; st.auto = false;
    $('camSwitch').checked = false;
    refreshHint(); render(true);
  }
  function loop(t) {
    raf = requestAnimationFrame(loop);
    if (t < nextAt) return;
    const t0 = performance.now();
    tick();
    const took = performance.now() - t0;
    st.timing = st.timing * 0.9 + took * 0.1;
    nextAt = t + Math.max(33, took * 1.6); // leave the 3D view room to breathe
  }

  /** Read one frame and act on it. */
  function tick() {
    if (!camera || !camera.ready) return;
    const { w, h } = camera.size, ov = $('camOverlay');
    if (ov.width !== w || ov.height !== h) { ov.width = w; ov.height = h; $('camFeed').style.setProperty('--ar', `${w} / ${h}`); }
    const scanning = st.mode === 'scan' && st.scan;
    if (scanning || st.mode === 'follow') {
      const fr = camera.grab(), now = performance.now();
      if (!fr) return;
      const faces = detectFaces(fr.data, fr.w, fr.h, scanning ? st.scan.N : main.P.N);
      st.scale = fr.scale;
      if (faces.length) { st.faces = faces; st.facesAt = now; } else if (now - st.facesAt > 180) st.faces = [];
      if (!st.shots.length || now - st.shots[st.shots.length - 1].t > 260) { st.shots.push({ t: now, c: camera.snapshot() }); if (st.shots.length > 24) st.shots.shift(); }
      if (scanning) tickScan(faces, now); else tickFollow(faces, now);
    } else st.faces = [];
    draw();
    render();
  }

  // ---- scan ----
  function startScan() {
    const go = () => {
      const N = main.P.N;
      st.scan = { N, scanner: createScanner(N), t0: performance.now(), flash: 0, unsure: false, again: false };
      st.mode = 'scan'; st.note = ''; st.view = null; st.faces = [];
      refreshHint(); render(true);
    };
    if (camera && camera.on) go(); else turnOn(go);
  }
  function tickScan(faces, now) {
    const sc = st.scan, e = sc.scanner.frame(faces, now);
    const v = sc.scanner.view;
    sc.again = !!v && now - v.t < 200;
    if (e === 'new' || e === 'done' || (e === 'unsure' && sc.count !== sc.scanner.sides.length)) { sc.flash = now; audio.click(); }
    sc.count = sc.scanner.sides.length;
    if (e === 'unsure') sc.unsure = true;
    if (e === 'done') finishScan(sc.scanner.result);
  }
  function capture() {
    const sc = st.scan; if (!sc) return;
    const e = sc.scanner.take();
    if (e) { sc.flash = performance.now(); audio.click(); }
    if (e === 'unsure') sc.unsure = true;
    if (e === 'done') finishScan(sc.scanner.result); else render(true);
  }
  function back() { const sc = st.scan; if (!sc || !sc.scanner.sides.length) return; sc.scanner.undo(); sc.unsure = false; render(true); }
  function cancelScan() { st.scan = null; st.mode = modeForTab(); st.status = 'look'; refreshHint(); render(true); }

  /** The scan read as a real cube: put it on screen, find the route, and start following. */
  function finishScan(res) {
    const sc = st.scan, P = main.P, secs = (performance.now() - sc.t0) / 1000;
    const f = asHeld(P, res, sc.scanner.view);
    st.learned = { means: res.means, W: res.W, mirrored: res.mirrored };
    store.set('camColours2', st.learned);
    st.scan = null; st.follower = null; st.trail = [];
    st.lastScan = { secs, cost: res.cost, margin: res.margin };
    setCube(main, f, null, 'set');
    st.mode = 'follow'; st.status = 'look'; st.synced = true; st.good = st.missed = 0; st.auto = true;
    if (tab !== 'solve') setTab('solve');
    st.mode = 'follow';
    display(); refreshHint();
    if (P.isSolved(main.f)) toast(`Scanned in ${secs.toFixed(1)} s. This cube is already solved.`);
    else { toast(`Scanned in ${secs.toFixed(1)} s`); runSolve(); }
    render(true);
  }
  /** Turn the whole scanned cube so the screen shows it as it is held: the side the camera sees is the back. */
  function asHeld(P, res, v) {
    if (!v || !res.views[v.side]) return res.f;
    const N = P.N, S = P.S, T = turned(N), at = res.views[v.side], flip = (k) => (res.mirrored ? k - k % N + N - 1 - k % N : k);
    const place = (k) => at.face * S + T[at.turn][flip(T[v.turn][flip(k)])];
    for (const R of P.ROTATIONS) if (R.dest[place(0)] === 5 * S && R.dest[place(1)] === 5 * S + 1) return P.applyAll(res.f, R.moves);
    return res.f;
  }
  /** Take the best reading so far to the Set up tab, to be checked by eye. */
  function useAnyway() {
    const sc = st.scan, r = sc && (sc.scanner.last || sc.scanner.read());
    if (!r) return;
    st.learned = { means: r.means, W: r.W, mirrored: r.mirrored }; st.scan = null; st.follower = null;
    if (tab !== 'setup') setTab('setup');
    st.mode = 'setup'; st.auto = true;
    st.note = 'This is my best reading. Check it against your cube, fix any sticker by painting, then press Solve this position.';
    setDraft(r.f, true); render(true);
  }

  // ---- follow ----
  function tickFollow(faces, now) {
    if (view.busy) return;
    if (st.auto && tab === 'solve' && !solveP && solveUI.status === 'idle' && !main.P.isSolved(main.f)) runSolve();
    const p = tab === 'solve' && solveP && !solveP.stuck && solveP.c === main ? solveP : null;
    // a whole-cube turn on the route changes nothing the camera could check: the screen just makes it
    if (st.auto && p && !p.playing && p.index < p.length && main.P.MOVES[p.moves[p.index]].isRotation && st.good > 2) { apply([p.moves[p.index]]); follower().reset(); return; }
    const o = follower().frame(faces, main.f, p ? p.states.slice(p.index) : [], p ? p.moves.slice(p.index) : [], st.trail, now);
    if (!o) { if (st.missed && now - st.facesAt > 1500) st.missed = 0; if (now - st.facesAt > 1200 && st.status !== 'lost') setStatus('look'); st.view = null; return; }
    st.view = o;
    if (o.kind === 'none') { st.missed++; if (st.missed > 45 && now - st.matchedAt > 3500) setStatus(st.synced ? 'lost' : 'unsynced'); return; }
    st.missed = 0; st.matchedAt = now;
    if (o.kind === 'same') { st.good++; st.trail = []; if (st.good > 3) st.synced = true; setStatus(o.hidden ? 'hidden' : 'good'); return; }
    if (o.kind === 'unclear' || !o.act) return;
    if (o.kind === 'back') { setStatus('behind', o.names); return; }
    if (o.kind === 'path') { apply(p.moves.slice(p.index, p.index + o.to)); setStatus('good'); return; }
    // some other turn: follow it, then find a route from there
    apply(o.names); setStatus('good');
    if (st.auto && tab === 'solve' && solveP && solveP.offPath && !main.P.isSolved(main.f)) { toast(`You turned ${o.names.join(' ')}. Here is a new route from there.`); runSolve(); }
  }
  function apply(names) {
    st.applying = true;
    try { execute(names, { source: 'user' }); } finally { st.applying = false; }
    st.trail = []; st.synced = true;
  }
  function setStatus(kind, extra) { st.status = kind; st.extra = extra || null; }
  /** Said by hand: the turn the camera can't see has been made. */
  function madeIt() { const p = solveP; if (p && p.c === main && !p.stuck && p.index < p.length) { apply([p.moves[p.index]]); setStatus('good'); render(true); } }

  // ---- drawing on the picture ----
  /** From a side's own coordinates (x right, y up, 0 in the middle, 1 per sticker, side upright) to video pixels. */
  function placer(face, turn, N, mirrored) {
    const m = (N - 1) / 2;
    return (x, y) => {
      let row = m - y, col = x + m;
      for (let i = 0; i < turn; i++) [row, col] = [N - 1 - col, row];
      if (mirrored) col = N - 1 - col;
      const [px, py] = project(face.H, col, row);
      return [px * st.scale, py * st.scale];
    };
  }
  function draw() {
    const ov = $('camOverlay'), g = ov.getContext('2d'), now = performance.now();
    g.clearRect(0, 0, ov.width, ov.height);
    const lw = Math.max(2, ov.height / 240), sc = st.mode === 'scan' ? st.scan : null;
    const flash = sc && now - sc.flash < 400;
    const main0 = st.view && st.view.face;
    for (const f of st.faces) {
      const pts = f.corners.map(([x, y]) => [x * st.scale, y * st.scale]);
      const known = sc ? sc.scanner.tracks.some((t) => t.face === f && t.side >= 0) : st.status === 'good' || st.status === 'hidden';
      g.lineJoin = 'round';
      const path = () => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.closePath(); };
      path(); g.lineWidth = lw * (flash ? 5 : 3.2); g.strokeStyle = 'rgba(6, 10, 18, 0.55)'; g.stroke();
      path(); g.lineWidth = lw * (flash ? 3.4 : 1.8); g.strokeStyle = known ? '#3ddc8b' : '#ffffff'; g.stroke();
      if (flash) { path(); g.fillStyle = 'rgba(61, 220, 139, 0.22)'; g.fill(); }
      if (sc) for (const c of f.cells) {
        g.beginPath(); g.arc(c.x * st.scale, c.y * st.scale, Math.max(3, f.cell * st.scale * 0.1), 0, 7);
        g.fillStyle = c.ok ? '#fff' : 'rgba(255,255,255,0.25)'; g.fill(); g.lineWidth = lw * 0.7; g.strokeStyle = 'rgba(6,10,18,.6)'; g.stroke();
      }
    }
    if (st.mode === 'follow' && settings.arrows && main0 && st.faces.includes(main0) && st.view.kind !== 'none') {
      const p = activePlayer();
      if (p && p.c === main && !p.offPath && p.index < p.length) {
        const half = p.half && p.halfInfo, mv = half ? p.halfInfo.move : main.P.MOVES[p.moves[p.index]];
        drawArrows(g, placer(main0, st.view.view.turn, main.P.N, follower().mirrored), st.view.view.face, main.P.N, mv, half ? p.halfInfo.badge : null);
      }
    }
  }
  /** The next turn's arrows, laid flat on the side the camera sees. */
  function drawArrows(g, at, face, N, move, badgeText) {
    const poly = (pts, colour) => { g.beginPath(); pts.forEach((q, i) => (i ? g.lineTo(...at(...q)) : g.moveTo(...at(...q)))); g.closePath(); g.fillStyle = colour; g.fill(); };
    for (const it of arrowsFor(main.P, move)) {
      if (it.face !== face) continue;
      let line = [];
      if (it.kind === 'line') {
        const half = N / 2 - 0.28;
        for (let i = 0; i <= 8; i++) { const t = -half + (2 * half) * i / 8; line.push([it.at[0] + it.dir[0] * t, it.at[1] + it.dir[1] * t]); }
      } else {
        const r = Math.max(0.62, N * 0.3), sgn = it.ccw ? 1 : -1;
        for (let i = 0; i <= 28; i++) { const a = -0.42 * Math.PI + (i / 28) * 1.42 * Math.PI; line.push([r * Math.cos(sgn * a), r * Math.sin(sgn * a)]); }
      }
      const n = line.length, fill = move.isRotation ? '#9333ea' : '#2860ff';
      for (const [colour, grow] of [['rgba(7,11,22,0.72)', 0.11], ['rgba(225,248,255,0.96)', 0.06], [fill, 0]]) {
        const w = 0.09 + grow, hw = 0.25 + grow * 1.5, hl = 0.42 + grow, L = [], R = [];
        const tip = line[n - 1], q = line[n - 3], d0 = Math.hypot(tip[0] - q[0], tip[1] - q[1]), dir = [(tip[0] - q[0]) / d0, (tip[1] - q[1]) / d0], nrm = [-dir[1], dir[0]];
        const neck = [tip[0] - dir[0] * (0.42 - 0.06), tip[1] - dir[1] * (0.42 - 0.06)];
        for (let i = 0; i < n; i++) {
          const c = line[i]; if ((c[0] - neck[0]) * dir[0] + (c[1] - neck[1]) * dir[1] > 0 && Math.hypot(c[0] - tip[0], c[1] - tip[1]) < 0.5) break;
          const a = line[Math.max(0, i - 1)], b = line[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]), k = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
          L.push([c[0] + k[0] * w, c[1] + k[1] * w]); R.push([c[0] - k[0] * w, c[1] - k[1] * w]);
        }
        L.push([neck[0] + nrm[0] * w, neck[1] + nrm[1] * w]); R.push([neck[0] - nrm[0] * w, neck[1] - nrm[1] * w]);
        poly([...L, ...R.reverse()], colour);
        const t2 = [tip[0] + dir[0] * grow * 1.6, tip[1] + dir[1] * grow * 1.6], base = [tip[0] - dir[0] * hl, tip[1] - dir[1] * hl];
        poly([t2, [base[0] + nrm[0] * hw, base[1] + nrm[1] * hw], [base[0] - nrm[0] * hw, base[1] - nrm[1] * hw]], colour);
      }
      const label = badgeText != null ? String(badgeText) : it.double ? '2' : null;
      if (label) {
        const mid = it.kind === 'arc' ? [0, 0] : it.at, [x, y] = at(...mid), [x1, y1] = at(mid[0] + 0.3, mid[1]), r = Math.max(9, Math.hypot(x1 - x, y1 - y));
        g.save(); g.translate(x, y); g.scale(-1, 1); // the picture is shown mirrored, so the figure is mirrored back
        g.beginPath(); g.arc(0, 0, r, 0, 7); g.fillStyle = label === '1' ? '#0fb978' : '#2458ff'; g.fill(); g.lineWidth = r * 0.14; g.strokeStyle = '#fff'; g.stroke();
        g.fillStyle = '#fff'; g.font = `800 ${Math.round(r * 1.25)}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, 0, r * 0.08);
        g.restore();
        if (it.kind === 'line') badgeText = null;
      }
    }
  }

  /** Save the last few pictures as one image, so a misread can be looked into. Nothing leaves this computer by itself. */
  function savePictures() {
    const s = st.shots; if (!s.length) return;
    const w = s[0].c.width, h = s[0].c.height, cols = 4, rows = Math.ceil(s.length / cols), c = document.createElement('canvas');
    c.width = w * cols; c.height = h * rows; const g = c.getContext('2d');
    s.forEach((x, i) => g.drawImage(x.c, (i % cols) * w, Math.floor(i / cols) * h));
    c.toBlob((b) => { const a = el('a', { href: URL.createObjectURL(b), download: 'cube-camera-pictures.jpg' }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast('Saved to your Downloads folder'); }, 'image/jpeg', 0.94);
  }

  // ---- the card ----
  const mini = (cols, N) => el('div', { class: 'mini', style: `grid-template-columns: repeat(${N}, 1fr)` }, cols.map((c) => el('i', { class: c == null ? '' : c < 0 ? 'kq' : 'k' + c })));
  const nameCells = (rgbs) => { const m = st.learned ? st.learned.means : PROTOS; return readCells(rgbs.map(rgbToLab), m).map((c) => c.c); };
  function render(force) {
    const box = $('cam'), scanning = st.mode === 'scan' && st.scan, sc = st.scan, N = scanning ? sc.N : main.P.N, S = N * N;
    let title = 'Camera', say = '', more = '', dot = '', faces = () => [], facesKey = '', actions = [];
    if (st.mode === 'error') { title = 'Camera off'; say = st.error; dot = 'bad'; actions = [['Close', () => { st.mode = 'off'; render(true); }]]; }
    else if (st.mode === 'starting') { title = 'Starting the camera\u2026'; say = 'Your browser may ask for permission first.'; actions = [['Cancel', turnOff, 'sm quiet']]; }
    else if (scanning) {
      const sides = sc.scanner.sides, n = sides.length, late = performance.now() - sc.t0 > 20000;
      title = n < 6 ? `Scan \u00b7 ${n} of 6 sides` : 'Checking\u2026';
      const seeing = st.faces.length > 0;
      dot = seeing ? 'good' : 'warn';
      if (n === 0) { say = 'Hold your cube up to the camera.'; more = 'Any side first. No need to line it up or hold it still.'; }
      else if (n < 6) {
        say = sc.again ? (n < 4 ? 'Got it. Turn the cube to the next side.' : n === 4 ? 'Got it. Now show the top.' : 'Got it. Now show the bottom.') : seeing ? 'Reading this side\u2026' : n < 4 ? 'Show the next side.' : n === 4 ? 'Show the top.' : 'Show the bottom.';
        more = 'Go round the four sides, then the top and the bottom. Any order works, and tilting it to show two sides at once is quicker.';
      } else {
        say = 'Almost there. Show me the sides again, one after another.';
        more = 'One or two colours are still in doubt. Turn any glare away from the camera.';
        dot = 'warn';
      }
      if (late && n < 6 && !seeing) more = 'I can\u2019t make out a side yet. Bring the cube closer, keep your fingers off the stickers, and avoid a bright window behind you.';
      facesKey = sides.map((s) => s.n).join() + n;
      faces = () => Array.from({ length: 6 }, (_, k) => el('figure', { class: k === n ? 'now' : k < n ? 'done' : '' }, mini(sides[k] ? nameCells(mirrorShown(sides[k].rgbs, N)) : new Array(S).fill(null), N), el('figcaption', {}, String(k + 1))));
      if (n === 6) actions.push(['Use it, I\u2019ll check', useAnyway, 'sm primary']);
      if (N === 2 && n < 6 && seeing) actions.push(['Take this side', capture]);
      if (n) actions.push(['Undo last', back]);
      if (late || n === 6) actions.push(['Save pictures', savePictures, 'sm quiet']);
      actions.push(['Cancel', cancelScan, 'sm quiet']);
    } else if (st.mode === 'setup') {
      say = st.note || `Scan your ${N}\u00d7${N}: show the camera its six sides and it fills in here.`;
      dot = st.note ? 'good' : '';
      actions = [['Scan my cube', startScan, 'sm primary']];
    } else if (st.mode === 'learn') {
      say = 'The camera follows your cube on the Play and Solve tabs.';
    } else if (st.mode === 'follow') {
      title = 'Following your cube';
      const p = tab === 'solve' && solveP && solveP.c === main ? solveP : null;
      const next = p && !p.stuck && p.index < p.length ? p.moves[p.index] : null, k = st.status;
      const word = next ? `Next <b>${next}</b> ${main.P.describe(next).toLowerCase()}.` : '';
      actions = [['Scan again', startScan, 'sm quiet']];
      if (k === 'lost' || k === 'unsynced') {
        dot = 'bad';
        say = k === 'lost' ? 'Your cube and the screen differ.' : 'The screen doesn\u2019t match your cube yet.';
        more = k === 'lost' ? 'Hold it still for a moment with a whole side showing. If that doesn\u2019t help, scan it again; it takes a few seconds.' : 'Scan it so the screen starts from the same position.';
        actions = [['Scan my cube', startScan, 'sm primary'], ['Save pictures', savePictures, 'sm quiet']];
      } else if (k === 'behind') {
        dot = 'warn'; const names = st.extra;
        say = names && names.length === 1 ? `Make the same turn on your cube: <b>${names[0]}</b>.` : 'The screen is ahead of your cube.';
        more = 'Or undo it on screen.';
      } else if (tab === 'solve' && solveUI.status === 'working') { dot = 'good'; say = 'Finding the route\u2026'; }
      else if (next) {
        dot = k === 'look' ? 'warn' : 'good'; say = word;
        if (k === 'hidden') { more = 'The camera can\u2019t see this layer from here. Make the turn, then tip another side towards it.'; actions.unshift(['I made it', madeIt, 'sm primary']); }
        else more = k === 'look' ? 'Hold the cube so the camera can see a whole side.' : 'Hold it like the cube on screen, front towards you. The screen follows.';
      } else if (p && p.half) { const hi = p.halfInfo; dot = 'good'; say = hi ? `Half way. Turn <b>${hi.move.name}</b> once more.` : 'Half way. Finish the turn.'; }
      else if (p && p.offPath) { dot = 'warn'; say = 'That turn wasn\u2019t on the route.'; more = 'Turn it back, or press Solve again for a new route from here.'; }
      else if (p && p.index >= p.length) { dot = 'good'; say = 'Solved. Nice work.'; }
      else { dot = k === 'look' ? 'warn' : 'good'; say = k === 'look' ? 'Show the camera any side of your cube.' : 'In step with your cube. Turn it and the screen turns too.'; }
    }
    const show = st.mode !== 'off';
    const key = [st.mode, title, say, more, dot, facesKey, actions.map((a) => a[0]).join()].join('|');
    if (!force && key === sig) return;
    sig = key;
    box.hidden = !show;
    box.className = 'cam ' + (scanning ? 'scan' : 'follow');
    box.dataset.status = st.mode === 'follow' ? st.status : '';
    $('camFeed').hidden = !(camera && camera.on) || st.mode === 'error';
    $('camTitle').textContent = title;
    $('camSay').innerHTML = say; $('camMore').textContent = more;
    $('camDot').dataset.state = dot;
    put(Object.assign($('camFaces'), { innerHTML: '' }), faces());
    put(Object.assign($('camActions'), { innerHTML: '' }), actions.map(([label, fn, cls]) => el('button', { class: 'btn ' + (cls || 'sm'), type: 'button', onclick: fn }, label)));
  }
  /** The little maps match the mirrored picture beside them. */
  const mirrorShown = (rgbs, N) => rgbs.map((_, k) => rgbs[k - k % N + N - 1 - k % N]);

  return {
    state: st,
    get on() { return !!(camera && camera.on); },
    init() {
      const l = store.get('camColours2', null); st.learned = l && l.means && l.means.length === 6 ? l : null;
      $('camSwitch').addEventListener('change', (e) => { if (!e.target.checked) turnOff(); else if (tab === 'learn' || tab === 'guide') turnOn(); else startScan(); });
      $('edScan').innerHTML = icon('camera') + 'Scan your cube with the camera';
      $('edScan').onclick = startScan;
      render(true);
    },
    startScan, capture, back, cancelScan, turnOn, turnOff, tick, savePictures,
    beforeChange(prev, names) {
      if (st.applying || !camera || !camera.on) return;
      st.trail.unshift({ f: prev, names: names && names.length === 1 ? names : null });
      st.trail.length = Math.min(st.trail.length, 4);
    },
    onSet() { st.trail = []; st.synced = false; st.good = st.missed = 0; if (st.follower) st.follower.reset(); },
    onTab() {
      if (st.mode === 'off' || st.mode === 'error' || st.mode === 'starting') return;
      if (st.mode === 'scan' && st.scan) { render(true); return; }
      st.mode = modeForTab();
      if (st.mode !== 'setup') st.note = '';
      render(true);
    },
    onSize() { const was = !!st.scan; st.scan = null; st.follower = null; st.synced = false; st.trail = []; st.view = null; if (camera && camera.on) { if (was) startScan(); else st.mode = modeForTab(); } render(true); },
    onProgress() { render(); },
  };
})();

// ---------- boot ----------
const THREE_FALLBACKS = [
  'https://cdnjs.cloudflare.com/ajax/libs/three.js/0.160.0/three.min.js',
  'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.min.js',
];
async function loadThree() {
  const add = (src) => new Promise((res) => {
    const s = document.createElement('script');
    s.src = src; s.onload = () => res(!!window.THREE); s.onerror = () => res(false);
    document.head.append(s);
  });
  if (window.THREE) return true;
  for (const src of THREE_FALLBACKS) if (await add(src)) return true;
  return false;
}
const hooks = {
  onMoveStart: showMove,
  onUserTurn: (name) => execute([name], { source: 'user', visual: false }),
  onPaint: paintAt,
  onGesture: () => audio.unlock(),
  onGrab: () => { for (const p of [solveP, learnP, guideP]) if (p) p.pause(); },
};
const stubView = () => ({
  enqueue: (m) => { showMove(m); return Promise.resolve(); }, flush() {}, setState() {}, whenIdle: () => Promise.resolve(),
  nudge() {}, resetCamera() {}, flipCamera() {}, spin() {}, burst() {}, setMode() {}, setShadow() {}, setTheme() {},
  setFinish() {}, setExplode() {}, setAutoOrbit() {}, setPuzzle() {}, setHint() {}, busy: false, explode: 0, autoOrbit: false,
});

async function start(saved) {
  saved = saved || {};
  const size = SIZES.includes(saved.size) ? saved.size : saved.f && saved.f.length === 54 ? 3 : settings.size;
  settings.size = size;
  main = mainFor(size, saved.f && saved.f.length === 6 * size * size ? saved.f : null);
  ctx = main;
  const ok = await loadThree();
  try { if (!ok) throw new Error('three.js did not load'); view = createView($('gl'), hooks); }
  catch (err) { console.error(err); $('nogl').hidden = false; $('gl').hidden = true; view = stubView(); }
  initChrome(); initPlay(); initSolve(); initGuide(); initSetup(); initLearn(); cam.init();
  timer.draw(); updateHud(); display(); resetCaption();
  const wanted = (saved && saved.tab) || 'play';
  if (wanted !== 'play' && ['solve', 'guide', 'setup', 'learn'].includes(wanted)) setTab(wanted);
  window.cubeStudio = {
    get main() { return main; }, practice, guideCube, execute, setTab, setSize, openItem, runSolve, settings, timer, solveUI, learn, guideUI,
    get view() { return view; }, get solveP() { return solveP; }, get learnP() { return learnP; }, get guideP() { return guideP; }, get draft() { return draft; }, puzzle, cam,
  };
}

const hot = window.claude && window.claude.hot;
if (hot && hot.snapshot) hot.snapshot(() => ({ f: Array.from(main.f), tab, size: main.P.N }));
if (hot && hot.ready) hot.ready(start); else start((hot && hot.data) || {});
