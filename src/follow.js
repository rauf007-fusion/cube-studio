// follow.js — keep the cube on screen in step with a real one, from whatever sides the camera can see.
// Pure logic, no DOM: feed it what detectFaces found in each frame.
//
// Each frame it asks: of the positions this cube could be in now, held any way at all, which one looks most like the
// picture? Those are: as it was, one to three steps on along the route, or one or two other turns away.

import { linToLab, lin, PROTOS, faceFrame } from './vision.js';
import { turned, maha, W0 } from './decode.js';

const CAP = 25;                // the most one sticker counts
const GAINS = [0.4, 0.55, 0.75, 1, 1.35, 1.8, 2.4];
const FRAMES = { same: 1, path: 3, back: 3, move: 5, two: 9 }; // frames that must agree before acting

const NORMALS = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
const faceOf = (v) => NORMALS.findIndex((n) => n.every((x, i) => x === v[i]));
const neg = (v) => v.map((x) => (x ? -x : 0));
/** NEXT_TO[face][turn][d]: the side you see on the right, bottom, left or top (d = 0…3) of a side that shows turned. */
const NEXT_TO = NORMALS.map((_, face) => {
  const { up, right } = faceFrame(face), ring = [right, neg(up), neg(right), up].map(faceOf);
  // one quarter turn puts the picture's right at the side's bottom
  return [0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((d) => ring[(d + r) % 4]));
});

/** The same side with its picture flipped left to right (for webcams that mirror). */
export const flipCells = (cells, N) => cells.map((_, k) => cells[k - k % N + N - 1 - k % N]);

export function createFollower(P) {
  const N = P.N, S = P.S, T = turned(N);
  let means = PROTOS.map((m) => m.slice()), W = W0, mirrored = false, taught = false;
  let options = [], forState = null, forRoute = '', last = null, run = { key: '', n: 0 }, misses = 0;

  const keyOf = (f) => String.fromCharCode(...f);
  /** Everything the cube might be now: { f, kind, names, prior }. */
  function listOptions(f, route, routeNames, trail) {
    const seen = new Map(), add = (g, kind, names, prior, extra) => { const k = keyOf(g); if (!seen.has(k)) seen.set(k, { key: k, f: g, kind, names, prior, ...extra }); };
    add(f, 'same', [], 0);
    for (let j = 1; j < Math.min(route.length, 4); j++) add(route[j], 'path', routeNames.slice(0, j), j === 1 ? 0.5 : 2 * j, { to: j });
    for (const t of trail) add(t.f, 'back', t.names, 1.5);
    const outer = Object.values(P.MOVES).filter((m) => /^[URFDLB][2']?$/.test(m.name)), all = N === 4 ? Object.values(P.MOVES).filter((m) => !m.isRotation && !/^3|^[MES]/.test(m.name)) : outer;
    // half of a half turn on the route is the likeliest odd one
    const half = route.length > 1 ? routeNames[0].replace(/[2']$/, '') : '';
    for (const m of all) add(P.apply(f, m), 'move', [m.name], m.base === half ? 2 : 5 + (outer.includes(m) ? 0 : 2));
    if (route.length > 2) for (const m of outer) add(P.apply(route[1], m), 'two', [routeNames[0], m.name], 9);
    if (N < 4) for (const a of outer) { const g = P.apply(f, a); for (const b of outer) if (b.base !== a.base) add(P.apply(g, b), 'two', [a.name, b.name], 12); }
    return [...seen.values()];
  }

  /** Cost of each colour for each cell of a face, with the picture's brightness evened out. */
  function costs(face) {
    const cells = mirrored ? flipCells(face.cells, N) : face.cells, obs = cells.map((c) => c.rgb.map(lin));
    let best = null;
    for (const g of GAINS) {
      const labs = obs.map((p) => linToLab(p.map((v) => v / g))), cc = new Float64Array(S * 6);
      let sum = 6 * Math.log(g) ** 2;
      labs.forEach((l, k) => {
        const w = cells[k].ok ? 1 : 0.2; let least = 1e9;
        for (let c = 0; c < 6; c++) { const v = Math.min(CAP, maha(l, means[c], W)) * w; cc[k * 6 + c] = v; if (v < least) least = v; }
        sum += least;
      });
      if (!best || sum < best.sum) best = { sum, cc, labs };
    }
    best.w = cells.reduce((a, c) => a + (c.ok ? 1 : 0.2), 0);
    return best;
  }
  /** Which way face b lies from face a in the picture, in a's own grid: 0 right, 1 down, 2 left, 3 up. */
  function sideOf(a, b) {
    const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], k = a.corners;
    const ds = [mid(k[1], k[2]), mid(k[2], k[3]), mid(k[3], k[0]), mid(k[0], k[1])].map((m) => Math.hypot(m[0] - b.mid[0], m[1] - b.mid[1]));
    let d = 0; for (let i = 1; i < 4; i++) if (ds[i] < ds[d]) d = i;
    return mirrored && d % 2 === 0 ? 2 - d : d;
  }

  const api = {
    get taught() { return taught; },
    get mirrored() { return mirrored; },
    get view() { return last; },
    /** Use the colours of a scan. */
    teach(m) { if (!m || !m.means) return; means = m.means.map((x) => x.slice()); if (m.W) W = m.W.slice(); mirrored = !!m.mirrored; taught = true; },
    colours() { return { means, W, mirrored }; },
    reset() { last = null; run = { key: '', n: 0 }; forState = null; },
    /**
     * One frame. f: the cube on screen. route: positions ahead (route[0] is now), routeNames: the turns between them.
     * trail: earlier positions [{ f, names }]. Returns null when no side is clear, else
     * { kind, names, to, act, sure, hidden, view: { face, turn, seen } }:
     * act is true once kind has held for long enough to follow it; hidden means the next step would not show from here.
     */
    frame(faces, f, route = [], routeNames = [], trail = [], t = 0) {
      const good = faces.filter((x) => x.found >= S - (N === 2 ? 0 : N === 3 ? 2 : 3) && x.err < 0.06 && x.bent < 0.33);
      if (!good.length) return null;
      const rk = route.length + ':' + routeNames.slice(0, 3).join() + trail.length;
      if (f !== forState || rk !== forRoute) { options = listOptions(f, route, routeNames, trail); if (f !== forState) run = { key: '', n: 0 }; forState = f; forRoute = rk; }
      good.sort((a, b) => (b.found - a.found) || b.cell - a.cell);
      const main = good[0], cm = costs(main), others = good.slice(1).map((x) => ({ c: costs(x), d: sideOf(main, x), x }));
      const cells = cm.w + others.reduce((a, o) => a + o.c.w, 0);
      const total = (cc, g, s, r) => { const q = T[r], base = s * S; let v = 0; for (let k = 0; k < S; k++) v += cc[k * 6 + g[base + q[k]]]; return v; };
      // Turning the side that faces the camera looks just like rolling the whole cube. If that is the next step, take it as the step.
      const m = route.length > 1 ? P.MOVES[routeNames[0]] : null, H = (N - 1) / 2;
      const spin = m && last && t - last.t < 5000 && !m.isRotation && m.layers.some((l) => NORMALS[last.face][m.axis] * H === l) ? last.face : -1;
      for (const o of options) {
        o.e = 1e9;
        const roll = spin >= 0 && o.kind === 'same' ? 16 : 3;
        for (let s = 0; s < 6; s++) for (let r = 0; r < 4; r++) {
          let v = last ? (s === last.face ? (r === last.turn ? 0 : roll) : NEXT_TO[s][r].includes(last.face) ? 1.5 : 3) : 0;
          v += total(cm.cc, o.f, s, r);
          if (v >= o.e) continue;
          for (const x of others) { const ns = NEXT_TO[s][r][x.d]; let b = 1e9; for (let q = 0; q < 4; q++) b = Math.min(b, total(x.c.cc, o.f, ns, q)); v += b; }
          if (v < o.e) { o.e = v; o.face = s; o.turn = r; }
        }
      }
      let win = options[0]; for (const o of options) if (o.e + o.prior < win.e + win.prior) win = o;
      const fit = win.e / cells, tw = T[win.turn], shown = Array.from({ length: S }, (_, k) => win.f[win.face * S + tw[k]]);
      const seenCells = shown.map((c, k) => { let b = 0; for (let i = 1; i < 6; i++) if (cm.cc[k * 6 + i] < cm.cc[k * 6 + b]) b = i; return b; });
      const out = { kind: win.kind, names: win.names, to: win.to, act: false, sure: false, hidden: false, fit, face: main, view: { face: win.face, turn: win.turn, seen: seenCells } };
      // How clearly the picture rules out the simpler explanations: nothing has changed, or fewer steps were made.
      // A longer story that would look the same from here is no reason to wait.
      let rival = 1e9;
      for (const o of options) {
        if (o === win) continue;
        const simpler = o.kind === 'same' || (o.kind === 'path' && (win.kind !== 'path' || o.to < win.to)) || (win.kind === 'back' && o.kind === 'back');
        const equal = win.kind === 'two' || (win.kind === 'move' && o.kind !== 'two');
        if (simpler || equal) rival = Math.min(rival, o.e);
      }
      out.margin = rival - win.e;
      // a blurred frame or a side caught half way round fits nothing: skip it, but keep what was building up
      if (fit > 4.5) { out.kind = 'none'; out.n = ++misses; return out; }
      misses = 0;
      const next = route.length > 1 ? options.find((o) => o.kind === 'path' && o.to === 1) : null;
      out.hidden = win.kind === 'same' && !!next && Math.abs(next.e - win.e) < 6;
      out.sure = win.kind === 'same' || out.margin > (win.kind === 'two' ? 14 : 8);
      if (!out.sure) { if (win.kind !== 'same') out.kind = 'unclear'; return out; }
      // seeing step two done also backs up step one
      const onward = win.kind === 'path' && run.kind === 'path' && win.to >= run.to;
      if (run.key === win.key || onward) { run.n++; run.key = win.key; run.to = win.to; } else run = { key: win.key, kind: win.kind, to: win.to, n: 1 };
      out.n = run.n;
      out.act = run.n >= FRAMES[win.kind] - (fit < 3 && out.margin > 30 && win.kind !== 'same' ? 1 : 0);
      if (out.act || win.kind === 'same') {
        last = { face: win.face, turn: win.turn, t };
        // keep up with the light: ease each colour towards how it looks now
        if (fit < 2.5) cm.labs.forEach((l, k) => { const c = shown[k], m = means[c]; if (maha(l, m, W) < 12) for (let i = 0; i < 3; i++) m[i] += (l[i] - m[i]) * 0.04; });
      }
      return out;
    },
  };
  return api;
}
