// decode.js — turn six photographed sides into a cube, even when the light is poor.
// Pure functions, no DOM.
//
// Naming stickers one by one goes wrong as soon as red looks like orange. A cube is made of known pieces, though:
// there is exactly one white-red-green corner, and so on. So this places whole pieces, choosing the real cube that
// agrees best with every colour seen, and works out on the way how each side was turned and lit.

import { puzzle } from './nxn.js';
import { CORNER_COLORS, EDGE_COLORS, EDGE_FACELETS } from './cube.js';
import { linToLab, lin, PROTOS, nameDist, hungarian, settle, meanOf } from './vision.js';

const CAP = 40;           // the most one sticker can count against a cube: a logo or a reflection must not decide
const MIRROR = 4;          // how much a mirrored picture must gain to be believed
const FAINT = 0.12;       // weight of a cell the detector did not make out

/** Where cell k of a side goes when the side is turned r quarter turns. cell -> place on the face. */
const TURNED = new Map();
export function turned(N) {
  if (!TURNED.has(N)) {
    const out = [Array.from({ length: N * N }, (_, i) => i)];
    for (let r = 1; r < 4; r++) out.push(out[r - 1].map((i) => { const y = (i / N) | 0, x = i % N; return x * N + (N - 1 - y); }));
    TURNED.set(N, out);
  }
  return TURNED.get(N);
}

// ---------- colour model ----------
/** Inverse of a symmetric 3×3 matrix [xx, xy, xz, yy, yz, zz]. */
function inv3([a, b, c, d, e, f]) {
  const A = d * f - e * e, B = c * e - b * f, C = b * e - c * d, det = a * A + b * B + c * C;
  return [A / det, B / det, C / det, (a * f - c * c) / det, (b * c - a * e) / det, (a * d - b * b) / det];
}
const PRIOR_COV = [130, 0, 0, 45, 0, 60]; // how far one colour usually wanders, in Lab
export const maha = (p, m, W) => {
  const x = p[0] - m[0], y = p[1] - m[1], z = p[2] - m[2];
  return W[0] * x * x + W[3] * y * y + W[5] * z * z + 2 * (W[1] * x * y + W[2] * x * z + W[4] * y * z);
};
/** Cost of each of the six colours for each cell of each side. */
function cellCosts(labs, wts, means, W) {
  const S = labs[0].length, out = new Float64Array(labs.length * S * 6);
  labs.forEach((side, v) => side.forEach((l, k) => {
    const o = (v * S + k) * 6;
    for (let c = 0; c < 6; c++) out[o + c] = Math.min(CAP, maha(l, means[c], W)) * wts[v][k];
  }));
  return out;
}

// ---------- exact placement of pieces ----------
/** Best way to put 8 corners in 8 slots, for each (order parity, twist): cost[slot*24 + piece*3 + twist]. */
function placeCorners(cost, back) {
  const INF = 1e18, dp = new Float64Array(256 * 6).fill(INF);
  dp[0] = 0;
  for (let m = 0; m < 255; m++) {
    let i = 0; for (let t = m; t; t &= t - 1) i++;
    for (let st = 0; st < 6; st++) {
      const base = dp[m * 6 + st]; if (base >= INF) continue;
      const par = st >= 3 ? 1 : 0, tw = st % 3;
      for (let j = 0, over = 0; j < 8; j++) {
        if (m >> j & 1) continue;
        over = 0; for (let t = m >> (j + 1); t; t &= t - 1) over ^= 1;
        const p2 = par ^ over, m2 = (m | 1 << j) * 6;
        for (let o = 0; o < 3; o++) {
          const s2 = m2 + p2 * 3 + (tw + o) % 3, v = base + cost[i * 24 + j * 3 + o];
          if (v < dp[s2]) { dp[s2] = v; if (back) back[s2] = (m * 6 + st) * 24 + j * 3 + o; }
        }
      }
    }
  }
  return dp.subarray(255 * 6);
}
const PAR12 = new Uint8Array(4096); for (let i = 1; i < 4096; i++) PAR12[i] = PAR12[i >> 1] ^ (i & 1);
const BITS12 = new Uint8Array(4096); for (let i = 1; i < 4096; i++) BITS12[i] = BITS12[i >> 1] + (i & 1);
/** The same for 12 edges: cost[slot*24 + piece*2 + flip], states (order parity, flip). */
function placeEdges(cost, back) {
  const dp = new Float64Array(4096 * 4).fill(1e18);
  dp[0] = 0;
  for (let m = 0; m < 4095; m++) {
    const i = BITS12[m] * 24;
    const a = m * 4, b0 = dp[a], b1 = dp[a + 1], b2 = dp[a + 2], b3 = dp[a + 3];
    for (let j = 0; j < 12; j++) {
      if (m >> j & 1) continue;
      const over = PAR12[m >> (j + 1)] * 2, m2 = (m | 1 << j) * 4, c0 = cost[i + j * 2], c1 = cost[i + j * 2 + 1];
      const put = (from, base, par, fl) => {
        let s = m2 + (par ^ over) + fl, v = base + c0; if (v < dp[s]) { dp[s] = v; if (back) back[s] = (a + from) * 24 + j * 2; }
        s = m2 + (par ^ over) + (fl ^ 1); v = base + c1; if (v < dp[s]) { dp[s] = v; if (back) back[s] = (a + from) * 24 + j * 2 + 1; }
      };
      put(0, b0, 0, 0); put(1, b1, 0, 1); put(2, b2, 2, 0); put(3, b3, 2, 1);
    }
  }
  return dp.subarray(4095 * 4);
}

// ---------- geometry of the slots ----------
const GEO = new Map();
function geo(N) {
  if (GEO.has(N)) return GEO.get(N);
  const P = puzzle(N), S = N * N, solved = P.solvedState(), split = (i) => [(i / S) | 0, i % S];
  // for each face turned r, which cell of the side shows at each place on the face
  const inv = turned(N).map((t) => { const a = new Int16Array(S); t.forEach((to, k) => { a[to] = k; }); return a; });
  const g = {
    P, S, inv,
    corners: P.CORNER_FACELETS.map((a) => a.map(split)),
    edges: N === 3 ? EDGE_FACELETS.map((a) => a.map(split)) : [],
    wings: P.WINGS.map((a) => a.map(split)),
    wingColours: P.WINGS.map(([a, b]) => [solved[a], solved[b]]),
    middles: P.CENTRES,
  };
  GEO.set(N, g);
  return g;
}

/** Corner costs for sides placed by `at` (face -> side): table[slot][ra*16+rb*4+rc] = Float64Array(24), and the least of each. */
function cornerTables(g, cc, at) {
  const { S, inv, corners } = g, tab = [], low = [];
  corners.forEach((fl) => {
    const T = new Float64Array(64 * 24), L = new Float64Array(64);
    const pick = fl.map(([face, pos]) => [0, 1, 2, 3].map((r) => (at[face] * S + inv[r][pos]) * 6));
    for (let q = 0; q < 64; q++) {
      const o = [pick[0][q >> 4], pick[1][q >> 2 & 3], pick[2][q & 3]];
      let best = 1e9;
      for (let j = 0; j < 8; j++) for (let t = 0; t < 3; t++) {
        const c = CORNER_COLORS[j], v = cc[o[t] + c[0]] + cc[o[(t + 1) % 3] + c[1]] + cc[o[(t + 2) % 3] + c[2]];
        T[q * 24 + j * 3 + t] = v; if (v < best) best = v;
      }
      L[q] = best;
    }
    tab.push(T); low.push(L);
  });
  return { tab, low };
}
function edgeTables(g, cc, at) {
  const { S, inv, edges } = g, tab = [], low = [];
  edges.forEach((fl) => {
    const T = new Float64Array(16 * 24), L = new Float64Array(16);
    const pick = fl.map(([face, pos]) => [0, 1, 2, 3].map((r) => (at[face] * S + inv[r][pos]) * 6));
    for (let q = 0; q < 16; q++) {
      const a = pick[0][q >> 2], b = pick[1][q & 3];
      let best = 1e9;
      for (let j = 0; j < 12; j++) {
        const [x, y] = EDGE_COLORS[j], v0 = cc[a + x] + cc[b + y], v1 = cc[a + y] + cc[b + x];
        T[q * 24 + j * 2] = v0; T[q * 24 + j * 2 + 1] = v1; best = Math.min(best, v0, v1);
      }
      L[q] = best;
    }
    tab.push(T); low.push(L);
  });
  return { tab, low };
}

const KEEP = 6;
/**
 * The best few ways to place all pieces, over the given side orders and every way each side may be turned.
 * only: [{ at, r }] looks at just those. bias(at, r) is added to the cost. A quick lower bound skips nearly all of them.
 */
function fitAll(g, cc, ats, bias, only, firstFixed) {
  const { corners, edges } = g, list = [], tabs = new Map(), r = [0, 0, 0, 0, 0, 0];
  const tablesOf = (at) => { let t = tabs.get(at); if (!t) { t = { C: cornerTables(g, cc, at), E: edges.length ? edgeTables(g, cc, at) : null }; tabs.set(at, t); } return t; };
  const bound = (at, t, r) => {
    let b = bias(at, r);
    for (let i = 0; i < 8; i++) { const c = corners[i]; b += t.C.low[i][r[c[0][0]] * 16 + r[c[1][0]] * 4 + r[c[2][0]]]; }
    if (t.E) for (let i = 0; i < 12; i++) { const e = edges[i]; b += t.E.low[i][r[e[0][0]] * 4 + r[e[1][0]]]; }
    return b;
  };
  if (only) for (const o of only) list.push([bound(o.at, tablesOf(o.at), o.r), o.at, o.r]);
  else {
    let cut = 1e9;
    for (const at of ats) {
      const t = tablesOf(at);
      for (let q = 0; q < 4096; q++) {
        for (let f = 0; f < 6; f++) r[f] = q >> (2 * f) & 3;
        if (firstFixed && r[2]) continue;
        const b = bound(at, t, r);
        if (b < cut) { list.push([b, at, r.slice()]); if (b + 80 < cut) cut = b + 80; }
      }
    }
  }
  list.sort((p, q) => p[0] - q[0]);
  const top = [];
  let tried = 0;
  for (const [b, at, r] of list) {
    if (top.length && b >= (top.length < KEEP ? top[0].cost + 30 : top[KEEP - 1].cost)) break;
    if (++tried > 40) break;
    const t = tabs.get(at), cost = new Float64Array(192);
    for (let i = 0; i < 8; i++) { const [[x], [y], [z]] = corners[i], o = (r[x] * 16 + r[y] * 4 + r[z]) * 24; for (let k = 0; k < 24; k++) cost[i * 24 + k] = t.C.tab[i][o + k]; }
    const dc = placeCorners(cost, null), extra = bias(at, r);
    let c0 = dc[0], c1 = dc[3], ecost = null;
    if (t.E) {
      ecost = new Float64Array(288);
      for (let i = 0; i < 12; i++) { const [[x], [y]] = edges[i], o = (r[x] * 4 + r[y]) * 24; for (let k = 0; k < 24; k++) ecost[i * 24 + k] = t.E.tab[i][o + k]; }
      const de = placeEdges(ecost, null); c0 += de[0]; c1 += de[2];
    }
    top.push({ cost: Math.min(c0, c1) + extra, par: c1 < c0 ? 1 : 0, at, r, ccost: cost, ecost });
    top.sort((p, q) => p.cost - q.cost); if (top.length > KEEP + 6) top.length = KEEP + 6;
  }
  return top;
}

/** Read the pieces back out of the tables: corner and edge placements of the best fit. */
function readPieces(fit) {
  const back = new Int32Array(256 * 6), cp = [], co = [], ep = [], eo = [];
  placeCorners(fit.ccost, back);
  let s = 255 * 6 + fit.par * 3;
  for (let i = 7; i >= 0; i--) { const v = back[s], k = v % 24; cp[i] = (k / 3) | 0; co[i] = k % 3; s = (v - k) / 24; }
  if (fit.ecost) {
    const b2 = new Int32Array(4096 * 4);
    placeEdges(fit.ecost, b2);
    s = 4095 * 4 + fit.par * 2;
    for (let i = 11; i >= 0; i--) { const v = b2[s], k = v % 24; ep[i] = k >> 1; eo[i] = k & 1; s = (v - k) / 24; }
  }
  return { cp, co, ep, eo };
}

/** How much worse the nearest other real cube is: the smaller this is, the less sure the reading. */
function marginOf(fit, pc, N) {
  const { ccost, ecost } = fit, { cp, co, ep, eo } = pc;
  const C = (i, j, o) => ccost[i * 24 + j * 3 + o] - ccost[i * 24 + cp[i] * 3 + co[i]];
  let best = 1e9;
  const least = (a) => { for (const v of a) if (v < best) best = v; };
  // two corners twisted opposite ways
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) if (i !== j) least([C(i, cp[i], (co[i] + 1) % 3) + C(j, cp[j], (co[j] + 2) % 3)]);
  // corners swapped: least over twists that keep the total
  const swapC = (i, j) => { let b = 1e9; const t = co[i] + co[j]; for (let a = 0; a < 3; a++) b = Math.min(b, C(i, cp[j], a) + C(j, cp[i], (t - a + 6) % 3)); return b; };
  let sc = 1e9;
  for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) sc = Math.min(sc, swapC(i, j));
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) for (let k = 0; k < 8; k++) {
    if (i === j || j === k || i === k || i > j || i > k) continue;
    const t = co[i] + co[j] + co[k];
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) least([C(i, cp[j], a) + C(j, cp[k], b) + C(k, cp[i], (t - a - b + 6) % 3)]);
  }
  if (N !== 3) return Math.min(best, sc);
  const E = (i, j, o) => ecost[i * 24 + j * 2 + o] - ecost[i * 24 + ep[i] * 2 + eo[i]];
  const flips = Array.from({ length: 12 }, (_, i) => E(i, ep[i], eo[i] ^ 1)).sort((a, b) => a - b);
  least([flips[0] + flips[1]]);
  let se = 1e9;
  for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) for (let a = 0; a < 2; a++) se = Math.min(se, E(i, ep[j], a) + E(j, ep[i], (eo[i] + eo[j] + a) & 1));
  least([sc + se]);
  for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) for (let k = i + 1; k < 12; k++) {
    if (j === k) continue;
    const t = eo[i] + eo[j] + eo[k];
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) least([E(i, ep[j], a) + E(j, ep[k], b) + E(k, ep[i], (t + a + b) & 1)]);
  }
  return best;
}

// ---------- the extra pieces of a 4×4 ----------
function fitInner(g, cc, at, r) {
  const { S, inv, wings, wingColours, middles } = g, cell = (face, pos) => (at[face] * S + inv[r[face]][pos]) * 6;
  const wc = wings.map(([[fa, pa], [fb, pb]]) => { const a = cell(fa, pa), b = cell(fb, pb); return wingColours.map(([x, y]) => cc[a + x] + cc[b + y]); });
  const wp = hungarian(wc);
  const mc = middles.map((i) => { const o = cell((i / S) | 0, i % S), row = []; for (let c = 0; c < 6; c++) for (let k = 0; k < 4; k++) row.push(cc[o + c]); return row; });
  const mp = Array.from(hungarian(mc), (c) => c >> 2);
  let cost = 0; wp.forEach((w, s) => { cost += wc[s][w]; }); mp.forEach((c, k) => { cost += mc[k][c * 4]; });
  let margin = 1e9;
  for (let i = 0; i < 24; i++) for (let j = i + 1; j < 24; j++) {
    margin = Math.min(margin, wc[i][wp[j]] + wc[j][wp[i]] - wc[i][wp[i]] - wc[j][wp[j]]);
    if (mp[i] !== mp[j]) margin = Math.min(margin, mc[i][mp[j] * 4] + mc[j][mp[i] * 4] - mc[i][mp[i] * 4] - mc[j][mp[j] * 4]);
  }
  return { cost, wp, mp, margin };
}

// ---------- the whole reading ----------
const PERMS6 = (() => { const out = []; const go = (a, left) => { if (!left.length) out.push(a); left.forEach((x, i) => go([...a, x], left.filter((_, k) => k !== i))); }; go([], [0, 1, 2, 3, 4, 5]); return out; })();

/** Take each side's own lighting out: how bright it was, and its colour cast. labels: colour of each cell. */
function evenLight(obs, wts, labels) {
  // compare in linear light; without strong evidence a side keeps the light of the others
  const sum = Array.from({ length: 6 }, () => [0, 0, 0, 1e-9]);
  obs.forEach((side, v) => side.forEach((p, k) => { const m = sum[labels[v][k]], w = wts[v][k]; for (let c = 0; c < 3; c++) m[c] += w * p[c]; m[3] += w; }));
  let true6 = sum.map((m) => [m[0] / m[3], m[1] / m[3], m[2] / m[3]]), gain = [];
  for (let it = 0; it < 3; it++) {
    gain = obs.map((side, v) => {
      let num = 0.12, den = 0.12;
      side.forEach((p, k) => { const t = true6[labels[v][k]], w = wts[v][k]; for (let c = 0; c < 3; c++) { num += w * p[c] * t[c]; den += w * t[c] * t[c]; } });
      const b = num / den;
      return [0, 1, 2].map((c) => {
        let n = 0.6 * b, d = 0.6;
        side.forEach((p, k) => { const t = true6[labels[v][k]], w = wts[v][k]; n += w * p[c] * t[c]; d += w * t[c] * t[c]; });
        return Math.max(0.1, n / d);
      });
    });
    for (let c = 0; c < 3; c++) { const a = gain.reduce((x, y) => x + y[c], 0) / gain.length; for (const y of gain) y[c] /= a; }
    const s2 = Array.from({ length: 6 }, () => [0, 0, 0, 1e-9]);
    obs.forEach((side, v) => side.forEach((p, k) => { const m = s2[labels[v][k]], w = wts[v][k]; for (let c = 0; c < 3; c++) m[c] += w * p[c] / gain[v][c]; m[3] += w; }));
    true6 = s2.map((m) => [m[0] / m[3], m[1] / m[3], m[2] / m[3]]);
  }
  return gain;
}
/** Colour means and spread from labelled cells. */
function learnColours(labs, wts, labels, old) {
  const means = old.map((m, c) => {
    const s = [0, 0, 0]; let n = 0;
    labs.forEach((side, v) => side.forEach((l, k) => { if (labels[v][k] === c) { const w = wts[v][k] / (1 + Math.hypot(l[0] - m[0], l[1] - m[1], l[2] - m[2]) / 40); n += w; for (let i = 0; i < 3; i++) s[i] += w * l[i]; } }));
    return n > 0.5 ? s.map((x) => x / n) : m;
  });
  const cov = PRIOR_COV.map((x) => x * 14); let n = 14;
  labs.forEach((side, v) => side.forEach((l, k) => {
    const m = means[labels[v][k]], d = [l[0] - m[0], l[1] - m[1], l[2] - m[2]], w = wts[v][k] * Math.min(1, 900 / (d[0] * d[0] + d[1] * d[1] + d[2] * d[2] + 1));
    cov[0] += w * d[0] * d[0]; cov[1] += w * d[0] * d[1]; cov[2] += w * d[0] * d[2]; cov[3] += w * d[1] * d[1]; cov[4] += w * d[1] * d[2]; cov[5] += w * d[2] * d[2]; n += w;
  }));
  return { means, W: inv3(cov.map((x) => x / n)) };
}
export const W0 = inv3(PRIOR_COV);
const nameCost = (means) => means.reduce((a, m, c) => a + nameDist(m, PROTOS[c]), 0);

/**
 * Read a cube from six sides.
 * views: [{ rgbs: N×N colours row by row as the camera saw them (not mirrored), wts: how well each was seen, 0…1 }], in the order they were shown.
 * opts.guide: [{ face, turn }] the faces they were asked for (turn null: any way up); only decides between equally good readings.
 * Returns null, or { f, cost, margin, sure, means, W, views: [{ face, turn }] }: f in the app's colours. On a 3×3 white is up and green in front;
 * otherwise the first side is the front as it was held. cost is the average misfit of a sticker (about 1–3 when all is well),
 * margin how much worse the next best cube fits, and turn says how many quarter turns bring each side upright.
 */
export function readCube(views, N, opts = {}) {
  const g = geo(N), S = N * N;
  if (views.length !== 6) return null;
  // Some webcams hand over a mirrored picture. A mirrored cube has pieces no real cube has, so both ways are tried.
  const lookAt = (flip) => {
    const at = (k) => (flip ? k - k % N + N - 1 - k % N : k), order = Array.from({ length: S }, (_, k) => at(k));
    const obs = views.map((v) => order.map((k) => v.rgbs[k].map(lin)));
    const wts = views.map((v) => order.map((k) => (v.wts ? Math.max(FAINT, Math.min(1, v.wts[k])) : 1)));
    return { flip, obs, wts, labs0: obs.map((side) => side.map(linToLab)) };
  };
  const back = opts.guide && opts.guide.map((x) => x.face);

  // On a 3×3 the colours say which face is which, so the asked-for order holds in any of the 24 ways to pick the cube up.
  const plans = !opts.guide ? [] : (N === 3 ? g.P.ROTATIONS : g.P.ROTATIONS.slice(0, 1)).map((R) => {
    const p = { side: [], turn: [] }; // face -> which side was asked for there, and how it would be turned
    opts.guide.forEach(({ face, turn }, v) => {
      const t = turned(N)[turn || 0], to = R.dest[face * S + t[0]], to1 = R.dest[face * S + t[1]], f = (to / S) | 0;
      p.side[f] = v; p.turn[f] = turn == null ? -1 : turned(N).findIndex((u) => u[0] === to % S && u[1] === to1 % S);
    });
    return p;
  });
  const bias = (at, r) => {
    let least = plans.length ? 99 : 0;
    for (const p of plans) { let b = 0; for (let f = 0; f < 6; f++) { if (at[f] !== p.side[f]) b += 4; if (p.turn[f] >= 0 && r[f] !== p.turn[f]) b += 4; } if (b < least) least = b; }
    return least;
  };
  const solveFor = (cc, ats, only) => {
    const top = fitAll(g, cc, ats, bias, only, N !== 3);
    if (N === 4) { for (const t of top) { t.inner = fitInner(g, cc, t.at, t.r); t.cost += t.inner.cost; } top.sort((p, q) => p.cost - q.cost); }
    return top.slice(0, KEEP);
  };
  const toFacelets = (fit) => {
    const pc = readPieces(fit), f = new Uint8Array(6 * S);
    g.corners.forEach((fl, i) => { for (let k = 0; k < 3; k++) { const [face, pos] = fl[(k + pc.co[i]) % 3]; f[face * S + pos] = CORNER_COLORS[pc.cp[i]][k]; } });
    g.edges.forEach((fl, i) => { for (let k = 0; k < 2; k++) { const [face, pos] = fl[(k + pc.eo[i]) % 2]; f[face * S + pos] = EDGE_COLORS[pc.ep[i]][k]; } });
    if (N === 3) for (let c = 0; c < 6; c++) f[c * 9 + 4] = c;
    if (fit.inner) {
      g.wings.forEach((fl, i) => fl.forEach(([face, pos], k) => { f[face * S + pos] = g.wingColours[fit.inner.wp[i]][k]; }));
      g.middles.forEach((i, k) => { f[i] = fit.inner.mp[k]; });
    }
    return { f, pc };
  };
  const labelsOf = (fit, f) => views.map((_, v) => { const face = fit.at.indexOf(v), t = turned(N)[fit.r[face]]; return Array.from({ length: S }, (_, k) => f[face * S + t[k]]); });
  const refine = (run, rounds) => {
    const { obs, wts, flip } = run.seen;
    for (; run.it < rounds && !run.done; run.it++) {
      const top = solveFor(cellCosts(run.labs, wts, run.means, run.W), run.ats, run.top);
      const { f, pc } = toFacelets(top[0]), labels = labelsOf(top[0], f);
      run.done = !!run.labels && labels.every((a, v) => a.every((x, k) => x === run.labels[v][k]));
      Object.assign(run, { top, f, pc, labels });
      if (run.done) break;
      const gain = evenLight(obs, wts, labels);
      run.labs = obs.map((side, v) => side.map((p) => linToLab(p.map((x, c) => x / gain[v][c]))));
      Object.assign(run, learnColours(run.labs, wts, labels, run.means));
    }
    // compare readings on one fixed scale
    let cost = 0, n = 0;
    run.labs.forEach((side, v) => side.forEach((l, k) => { cost += wts[v][k] * Math.min(CAP, maha(l, run.means[run.labels[v][k]], W0)); n += wts[v][k]; }));
    run.cost = cost / n; run.score = cost + (flip ? MIRROR : 0) + nameCost(run.means) + bias(run.top[0].at, run.top[0].r);
    return run;
  };
  const begin = (seen, ats, means) => ({ seen, ats, means, W: W0, labs: seen.labs0, it: 0, top: null, labels: null });

  const starts = [];
  for (const seen of opts.mirrored == null ? [lookAt(false), lookAt(true)] : [lookAt(opts.mirrored)]) {
  const { labs0 } = seen;
  if (N === 3) {
    const mid = labs0.map((s) => s[4]), D = mid.map((m) => PROTOS.map((p) => nameDist(m, p)));
    const ranked = PERMS6.map((p) => [p.reduce((a, c, v) => a + D[v][c], 0), p]).sort((a, b) => a[0] - b[0]);
    for (const [c, p] of ranked.slice(0, 6)) {
      if (starts.length > 1 && c > ranked[0][0] + 45) break;
      const at = [], means = [];
      p.forEach((colour, v) => { at[colour] = v; means[colour] = mid[v]; });
      starts.push(begin(seen, [at], means));
    }
  } else {
    const flat = labs0.flat(), near = flat.map((l) => { let b = 0; for (let c = 1; c < 6; c++) if (nameDist(l, PROTOS[c]) < nameDist(l, PROTOS[b])) b = c; return b; });
    const first = PROTOS.map((p, c) => meanOf(flat, near, c) || p), { means: grp } = settle(flat, first, S, null);
    const D = grp.map((m) => PROTOS.map((p) => nameDist(m, p)));
    const ranked = PERMS6.map((p) => [p.reduce((a, c, i) => a + D[i][c], 0), p]).sort((a, b) => a[0] - b[0]);
    let ats = PERMS6.filter((p) => p[2] === 0); // p: face -> side, the first side in front
    if (back) { const want = [0, 1, 2, 3, 4, 5].map((f) => back.indexOf(f)); ats = ats.sort((a, b) => a.filter((v, f) => v !== want[f]).length - b.filter((v, f) => v !== want[f]).length); }
    for (const [c, p] of ranked.slice(0, 4)) {
      if (starts.length && c > ranked[0][0] + 25) break;
      const means = []; p.forEach((colour, i) => { means[colour] = grp[i]; });
      starts.push(begin(seen, ats, means));
    }
  }
  }
  // a first look at every start, then the promising ones in full
  const order = (l) => l.sort((p, q) => p.score - q.score);
  let runs = order(starts.map((s) => refine(s, 1)));
  runs = order(runs.filter((r, i) => i < 4 && r.score < runs[0].score + 120).map((s) => refine(s, 5)));
  const best = runs[0], differs = (f) => f.some((x, i) => x !== best.f[i]);
  let margin = marginOf(best.top[0], best.pc, N);
  if (N === 4) margin = Math.min(margin, best.top[0].inner.margin);
  for (const r of runs.slice(1)) if (differs(r.f)) margin = Math.min(margin, r.score - best.score);
  for (const t of best.top.slice(1)) if (t.cost - best.top[0].cost < margin && differs(toFacelets(t).f)) margin = Math.min(margin, t.cost - best.top[0].cost);
  return {
    f: best.f, cost: best.cost, margin, mirrored: best.seen.flip, means: best.means, W: best.W,
    sure: best.cost < 2.8 && margin > (bias(best.top[0].at, best.top[0].r) === 0 && plans.length ? 3.5 : 8),
    views: views.map((_, v) => { const face = best.top[0].at.indexOf(v); return { face, turn: best.top[0].r[face] }; }),
  };
}
