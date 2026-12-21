// scanner.js — collect the six sides of a cube from a stream of camera frames, in any order and any way up.
// Pure logic, no DOM: feed it what detectFaces found in each frame.
//
// A side is taken once a few frames in a row agree on it, so there is no square to fill and no need to hold still.
// Every later look at the same side adds to what is known, and the six are read together as a cube.

import { linToLab, rgbToLab, lin, dist } from './vision.js';
import { turned, readCube } from './decode.js';

const NEED = 3;            // frames in a row that must agree
const LEAST = { 2: 4, 3: 8, 4: 14 };

/** The order the screen asks for. Any other order works too; this only settles ties on very regular cubes. */
export const GUIDE = [{ face: 2, turn: 0 }, { face: 1, turn: 0 }, { face: 5, turn: 0 }, { face: 4, turn: 0 }, { face: 0, turn: null }, { face: 3, turn: null }];

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
/**
 * How alike two looks at a side are once brightness is evened out, with b turned r quarter turns:
 * { mean, worst, mid } in colour distance. rgb in, one per cell.
 */
export function compare(a, b, N, r) {
  const t = turned(N)[r], S = N * N;
  let num = 0, den = 0;
  const A = a.map((c) => c.map(lin)), B = new Array(S);
  b.forEach((c, k) => { B[t[k]] = c.map(lin); });
  for (let k = 0; k < S; k++) for (let c = 0; c < 3; c++) { num += A[k][c] * B[k][c]; den += B[k][c] * B[k][c]; }
  const g = Math.max(0.4, Math.min(2.5, num / (den + 1e-9)));
  const d = A.map((p, k) => dist(linToLab(p), linToLab(B[k].map((v) => v * g))));
  const by = d.slice().sort((x, y) => x - y);
  return { mean: mean(d), worst: by[S - 1], close: by.filter((x) => x < 15).length, rest: mean(by.slice(0, Math.ceil(S * 0.75))), mid: N % 2 ? d[(S - 1) / 2] : 99, d };
}

export function createScanner(N) {
  const S = N * N;
  let tracks = [], sides = [], result = null, tries = 0;
  const good = (f) => f.found >= LEAST[N] && f.bent < 0.28 && f.err < 0.05 && f.cell > 7 && f.cells.filter((c) => c.rough > 70).length <= (N === 2 ? 0 : 1);
  const look = (f) => ({ rgbs: f.cells.map((c) => c.rgb), wts: f.cells.map((c) => (c.ok ? 1 : 0.15)) });
  /** Add a look to a side. Each cell keeps separate tallies for clearly different colours, so a passing finger is outvoted, not mixed in. */
  function add(into, l, r = 0, most = 14) {
    const t = turned(N)[r];
    l.rgbs.forEach((c, k) => {
      const votes = into.votes[t[k]], lab = rgbToLab(c);
      let near = null;
      for (const v of votes) { v.w *= 1 - 1 / most; const d = dist(v.lab, lab); if (d < 14 && (!near || d < near.d)) near = { v, d }; }
      if (near) { const v = near.v, w = v.w + l.wts[k]; v.rgb = v.rgb.map((x, i) => (x * v.w + c[i] * l.wts[k]) / w); v.w = w; v.lab = rgbToLab(v.rgb); } else votes.push({ rgb: c.slice(), lab, w: l.wts[k] });
      votes.sort((x, y) => y.w - x.w); if (votes.length > 4) votes.length = 4;
    });
    into.n++; tally(into);
    return into;
  }
  function tally(s) {
    s.rgbs = s.votes.map((v) => v[0].rgb);
    s.wts = s.votes.map((v) => { const all = v.reduce((a, x) => a + x.w, 0); return Math.min(1, v[0].w / 2) * (v[0].w / (all + 1e-9)) ** 2; });
  }
  const blank = () => ({ votes: Array.from({ length: S }, () => []), n: 0, doubt: 0 });
  const copy = (s) => { const c = { votes: s.votes.map((v) => v.map((x) => ({ ...x }))), n: s.n, doubt: 0 }; tally(c); return c; };
  const match = (l, side) => {
    let best = null;
    for (let r = 0; r < 4; r++) { const m = compare(side.rgbs, l.rgbs, N, r); if (!best || m.mean < best.mean) best = { ...m, r }; }
    return best;
  };
  // A finger over a cell or two must not make a side look new. Two different sides of a 3×3 never share a centre, and
  // two sides of a 4×4 hardly ever agree on 13 stickers.
  const isSame = (m) => m.rest < 7 && (N === 3 ? m.close >= 7 && m.mid < 10 : m.close >= (N === 2 ? 4 : 13));
  /** A track that several frames agree on: a new side, another look at an old one, or a doubtful one. */
  function settle(tr) {
    let hit = -1, how = null, rival = -1;
    sides.forEach((s, i) => {
      const m = match(tr, s);
      if (isSame(m) && (!how || m.mean < how.mean)) { hit = i; how = m; }
      if (N === 3 && m.mid < 9) rival = i;
    });
    if (hit >= 0) { tr.side = hit; tr.turn = how.r; add(sides[hit], tr, how.r); return 'again'; }
    if (rival >= 0) {
      // the same centre with other stickers round it: one of the two looks was wrong. The longer-lived one wins;
      // if both last, they are two sides with centres that look alike.
      const s = sides[rival];
      if (tr.n < 6) return null;
      if (s.n >= 6 && sides.length < 6) { /* fall through: a side of its own */ }
      else if (tr.n > s.n || s.doubt > 1) { sides[rival] = { ...copy(tr), alt: s }; tr.side = rival; tr.turn = 0; return 'better'; }
      else { s.doubt = (s.doubt || 0) + 1; return null; }
    }
    if (sides.length >= 6) return null;
    sides.push(copy(tr));
    tr.side = sides.length - 1; tr.turn = 0;
    return 'new';
  }

  const api = {
    N,
    get sides() { return sides; },
    get result() { return result; },
    get tracks() { return tracks; },
    /**
     * faces: from detectFaces. t: time in ms. Returns { event, live }: event is 'new' | 'again' | 'better' | 'done' | 'unsure' | null.
     */
    frame(faces, t) {
      let event = null;
      const next = [];
      for (const f of faces) {
        if (!good(f)) continue;
        const l = look(f);
        let tr = null;
        for (const o of tracks) {
          if (next.includes(o) || t - o.t > 300 || Math.hypot(o.mid[0] - f.mid[0], o.mid[1] - f.mid[1]) > o.cell * 1.6) continue;
          const m = compare(o.rgbs, l.rgbs, N, 0);
          if (m.rest < 9 && m.close >= (N === 2 ? 3 : S - (N === 3 ? 2 : 4))) { tr = o; break; }
        }
        if (!tr) tr = { ...blank(), t0: t, side: -1, turn: 0 };
        add(tr, l, 0, 8);
        Object.assign(tr, { t, mid: f.mid, cell: f.cell, face: f });
        next.push(tr);
        if (tr.n >= NEED && (tr.side < 0 || tr.n % 8 === 0)) { const e = settle(tr); if (e && (e !== 'again' || !event)) event = e; }
      }
      for (const o of tracks) if (!next.includes(o) && t - o.t < 300) next.push(o);
      tracks = next;
      if (sides.length === 6 && !result && (event === 'new' || event === 'better' || (event === 'again' && tries < 40))) {
        const r = api.read();
        if (r && r.sure) { result = r; event = 'done'; } else event = 'unsure';
      }
      return event;
    },
    /** The best reading of what has been seen so far, sure or not. */
    read() {
      if (sides.length !== 6) return null;
      tries++;
      const once = (list) => readCube(list, N, { guide: GUIDE });
      let best = once(sides);
      if (!best || !best.sure) sides.forEach((s, i) => {
        if (!s.alt || (best && best.sure)) return;
        const r = once(sides.map((x, k) => (k === i ? s.alt : x)));
        if (r && (!best || r.sure || r.cost < best.cost * 0.6)) best = r;
      });
      api.last = best;
      return best;
    },
    /** Take what is in view as a new side, whatever it looks like (two sides of a 2×2 can be alike). */
    take() {
      const tr = tracks.find((x) => x.n >= 1);
      if (!tr || sides.length >= 6) return null;
      sides.push(copy(tr));
      tr.side = sides.length - 1; tr.turn = 0; result = null;
      if (sides.length < 6) return 'new';
      const r = api.read();
      if (r && r.sure) { result = r; return 'done'; }
      return 'unsure';
    },
    undo() { sides.pop(); tracks = []; result = null; },
    /** The side in view now: { side, turn } or null. */
    get view() { const tr = tracks.filter((x) => x.side >= 0).sort((a, b) => b.t - a.t || b.cell - a.cell)[0]; return tr ? { side: tr.side, turn: tr.turn, t: tr.t } : null; },
  };
  return api;
}
