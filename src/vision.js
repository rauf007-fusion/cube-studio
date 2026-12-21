// vision.js — reading a real cube through a camera: colour science, the scanning plan and turn
// detection. Pure functions, no DOM, so they run in tests as well as in the page.

// ---------- colour ----------
export const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
const fLab = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
/** Linear RGB (0..1) to CIE Lab (D65). */
export function linToLab([R, G, B]) {
  const x = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047;
  const y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  const z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const fx = fLab(x), fy = fLab(y), fz = fLab(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
/** sRGB 0..255 to CIE Lab (D65). */
export function rgbToLab([r, g, b]) { return linToLab([lin(r), lin(g), lin(b)]); }

/** Typical sticker colours under a webcam, in the app's colour order: white, red, green, yellow, orange, blue. */
export const PROTO_RGB = [[236, 238, 236], [196, 30, 44], [24, 160, 84], [236, 218, 40], [246, 116, 26], [28, 86, 196]];
export const PROTOS = PROTO_RGB.map(rgbToLab);

// Lightness changes most between faces (one side is always nearer the lamp), so it counts for less.
const W_L = 0.45;
/** Distance between two Lab colours, forgiving about brightness. */
export function dist(p, q) {
  const dl = (p[0] - q[0]) * W_L, da = p[1] - q[1], db = p[2] - q[2];
  return Math.sqrt(dl * dl + da * da + db * db);
}
/** Chroma-led distance for naming a group: which of the six it is depends on hue far more than on brightness. */
export function nameDist(p, q) {
  const cp = Math.hypot(p[1], p[2]), cq = Math.hypot(q[1], q[2]);
  if (cp < 14 || cq < 14) return Math.abs(cp - cq) * 2 + Math.abs(p[0] - q[0]) * 0.3; // white against anything
  let dh = Math.abs(Math.atan2(p[2], p[1]) - Math.atan2(q[2], q[1]));
  if (dh > Math.PI) dh = 2 * Math.PI - dh;
  return dh * 60 + Math.abs(cp - cq) * 0.15 + Math.abs(p[0] - q[0]) * 0.25;
}

// ---------- assignment ----------
/** Minimum-cost perfect matching on a square cost matrix (Hungarian method). Returns row -> column. */
export function hungarian(cost) {
  const n = cost.length, INF = 1e18;
  const u = new Float64Array(n + 1), v = new Float64Array(n + 1), p = new Int32Array(n + 1), way = new Int32Array(n + 1);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Float64Array(n + 1).fill(INF), used = new Uint8Array(n + 1);
    do {
      used[j0] = 1;
      const i0 = p[j0];
      let delta = INF, j1 = 0;
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= n; j++) if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const out = new Int32Array(n);
  for (let j = 1; j <= n; j++) out[p[j] - 1] = j - 1;
  return out;
}

/** Put each colour into one of six groups of exactly `per`, as close to the group means as possible. */
function balanced(labs, means, per, pinned) {
  const n = labs.length, cost = [];
  for (let i = 0; i < n; i++) {
    const row = new Array(n);
    for (let g = 0; g < 6; g++) {
      const d = pinned && pinned[i] >= 0 ? (pinned[i] === g ? 0 : 1e6) : dist(labs[i], means[g]);
      for (let k = 0; k < per; k++) row[g * per + k] = d;
    }
    cost.push(row);
  }
  const m = hungarian(cost);
  return Array.from(m, (col) => Math.floor(col / per));
}
export const meanOf = (labs, groups, g) => {
  const s = [0, 0, 0]; let k = 0;
  groups.forEach((x, i) => { if (x === g) { s[0] += labs[i][0]; s[1] += labs[i][1]; s[2] += labs[i][2]; k++; } });
  return k ? s.map((v) => v / k) : null;
};

/** Group into six exact-size groups, moving the group means until nothing changes. */
export function settle(labs, means, S, pinned) {
  let groups = balanced(labs, means, S, pinned);
  for (let it = 0; it < 8; it++) {
    const next = means.map((m, g) => meanOf(labs, groups, g) || m);
    const regroup = balanced(labs, next, S, pinned);
    means = next;
    if (regroup.every((g, i) => g === groups[i])) break;
    groups = regroup;
  }
  return { groups, means };
}
/** Per-face, per-channel gain that best explains each face's stickers as the six shared colours. */
function lightOfFaces(obs, groups, S) {
  const faces = obs.length / S, gain = [];
  // the shared colours, in linear light, from every face at once
  let true6 = Array.from({ length: 6 }, (_, g) => { const s = [0, 0, 0]; let k = 0; groups.forEach((x, i) => { if (x === g) { k++; for (let c = 0; c < 3; c++) s[c] += obs[i][c]; } }); return s.map((v) => v / Math.max(1, k)); });
  for (let it = 0; it < 3; it++) {
    gain.length = 0;
    for (let f = 0; f < faces; f++) {
      const gf = [0, 1, 2].map((c) => { let num = 0, den = 0; for (let i = f * S; i < (f + 1) * S; i++) { const t = true6[groups[i]][c]; num += obs[i][c] * t; den += t * t; } return den > 1e-9 ? num / den : 1; });
      gain.push(gf);
    }
    // only differences between faces matter: keep the average gain at 1
    for (let c = 0; c < 3; c++) { const avg = gain.reduce((a, g) => a + g[c], 0) / faces; for (const g of gain) g[c] = Math.max(0.2, g[c] / avg); }
    true6 = true6.map((_, g) => { const s = [0, 0, 0]; let k = 0; groups.forEach((x, i) => { if (x === g) { k++; const gf = gain[Math.floor(i / S)]; for (let c = 0; c < 3; c++) s[c] += obs[i][c] / gf[c]; } }); return s.map((v) => v / Math.max(1, k)); });
  }
  return gain;
}

/**
 * Turn the colours read off all six faces (facelet order, RGB) into a cube.
 * Every colour gets exactly N×N stickers. On a 3×3 the centres anchor the six groups.
 * validate(f) -> true when f is a real cube; with it, near misses are repaired.
 * Returns { f: colour index per facelet (0 white … 5 blue), means: Lab of each colour index, spread, repaired, valid }.
 */
export function classifyCube(rgbs, N, validate = null, opts = {}) {
  const S = N * N, obs = rgbs.map((c) => c.map(lin));
  // First read the colours as they came. If that is not a real cube, read them again with each face's
  // lighting taken out, and only then try swapping near-identical stickers.
  const plain = readOnce(obs, N, false);
  if (!validate || validate(plain.f)) return finish(plain, 0, validate);
  const lit = readOnce(obs, N, true);
  if (validate(lit.f)) return finish(lit, 0, validate);
  for (const r of opts.repair === false ? [] : [plain, lit]) {
    const fixed = repair(r.f, r.labs, r.means, validate, r.pinned);
    if (fixed) return finish({ ...r, f: fixed.f }, fixed.swaps, validate);
  }
  return finish(lit, 0, validate);
}
function finish(r, repaired, validate) {
  let spread = 0;
  r.labs.forEach((l, i) => { spread = Math.max(spread, dist(l, r.means[r.f[i]])); });
  return { f: r.f, means: r.means, spread, repaired, valid: validate ? validate(r.f) : undefined };
}
function readOnce(obs, N, correctLight) {
  const S = N * N, n = obs.length;
  let labs = obs.map(linToLab), means, pinned = null;
  if (N === 3) {
    pinned = new Int8Array(n).fill(-1);
    means = [];
    for (let face = 0; face < 6; face++) { pinned[face * 9 + 4] = face; means.push(labs[face * 9 + 4]); }
  } else {
    // start from the nearest standard colour, then let the groups settle on this cube's own colours
    const near = labs.map((l) => { let b = 0; for (let g = 1; g < 6; g++) if (nameDist(l, PROTOS[g]) < nameDist(l, PROTOS[b])) b = g; return b; });
    means = PROTOS.map((p, g) => meanOf(labs, near, g) || p);
  }
  let groups;
  ({ groups, means } = settle(labs, means, S, pinned));
  // Each face was lit differently (nearer the lamp, a different white balance). Work out a brightness
  // and colour cast for each face from the stickers themselves, take it out, and group again.
  for (let round = 0; correctLight && round < 4; round++) {
    const gain = lightOfFaces(obs, groups, S);
    labs = obs.map((c, i) => linToLab(c.map((v, ch) => v / gain[Math.floor(i / S)][ch])));
    const before = groups;
    ({ groups, means } = settle(labs, means.map((m, g) => meanOf(labs, groups, g) || m), S, pinned));
    if (groups.every((g, i) => g === before[i])) break;
  }
  // name the six groups: which is white, which is red, and so on
  const naming = hungarian(means.map((m) => PROTOS.map((p) => nameDist(m, p))));
  const f = new Uint8Array(n);
  groups.forEach((g, i) => { f[i] = naming[g]; });
  const byColour = new Array(6);
  means.forEach((m, g) => { byColour[naming[g]] = m; });
  return { f, means: byColour, labs, pinned };
}

/**
 * Colours that are nearly the same in poor light (red and orange, mostly) can land in each other's
 * group. If the result is not a real cube, swap the least certain pairs until it is.
 */
function repair(f, labs, means, validate, pinned) {
  const n = f.length, swaps = [];
  for (let i = 0; i < n; i++) {
    if (pinned && pinned[i] >= 0) continue;
    for (let j = i + 1; j < n; j++) {
      if (f[i] === f[j] || (pinned && pinned[j] >= 0)) continue;
      const cost = dist(labs[i], means[f[j]]) + dist(labs[j], means[f[i]]) - dist(labs[i], means[f[i]]) - dist(labs[j], means[f[j]]);
      swaps.push([cost, i, j]);
    }
  }
  swaps.sort((a, b) => a[0] - b[0]);
  const swapped = (g, [, i, j]) => { const h = Uint8Array.from(g); h[i] = g[j]; h[j] = g[i]; return h; };
  for (const s of swaps.slice(0, 400)) { const g = swapped(f, s); if (validate(g)) return { f: g, swaps: 1 }; }
  const few = swaps.slice(0, 48);
  let best = null;
  for (let a = 0; a < few.length; a++) for (let b = a + 1; b < few.length; b++) {
    const [, i1, j1] = few[a], [, i2, j2] = few[b];
    if (new Set([i1, j1, i2, j2]).size < 4) continue;
    const cost = few[a][0] + few[b][0];
    if (best && cost >= best.cost) continue;
    const g = swapped(swapped(f, few[a]), few[b]);
    if (validate(g)) best = { f: g, cost, swaps: 2 };
  }
  return best;
}

/** Read one face live: the nearest known colour for each cell, and how sure that is (0 unsure … 1 sure). */
export function readCells(labs, means = PROTOS) {
  return labs.map((l) => {
    let b = 0, b2 = -1;
    const d = means.map((m) => dist(l, m));
    for (let g = 1; g < 6; g++) if (d[g] < d[b]) b = g;
    for (let g = 0; g < 6; g++) if (g !== b && (b2 < 0 || d[g] < d[b2])) b2 = g;
    const sure = Math.max(0, Math.min(1, (d[b2] - d[b]) / (d[b2] + 1e-6) * 2.2)) * (d[b] < 42 ? 1 : 0.4);
    return { c: b, sure };
  });
}

// ---------- geometry ----------
const NORMALS = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Which way is up when you look straight at each face, as the cube is drawn: sides keep U on top, U has B on top, D has F on top. */
export const FACE_UP = [5, 0, 0, 2, 0, 0];
/** The right and up directions of a face seen from the front, with `up` the face shown at its top. */
export function faceFrame(face, up = FACE_UP[face]) {
  const n = NORMALS[face], u = NORMALS[up];
  return { n, up: u, right: cross(n.map((v) => -v), u) };
}
/** Facelet at each grid cell (row by row, as a camera sees the face) when `face` faces it with `up` on top. */
export function faceGrid(P, face, up = FACE_UP[face]) {
  const N = P.N, M = N - 1, { n, up: u, right } = faceFrame(face, up), out = new Int16Array(N * N);
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const p = [0, 1, 2].map((k) => (2 * c - M) * right[k] + (M - 2 * r) * u[k] + M * n[k]);
    out[r * N + c] = P.faceletAt(p, face);
  }
  return out;
}

/**
 * The six views of a scan. You hold the cube up with a side to the camera, then turn it
 * a quarter at a time (the side on your left comes round to the camera), then tip it twice.
 */
export const SCAN_STEPS = [
  { face: 2, up: 0, say: 'Hold the cube up with one side to the camera.', more: 'On a 3\u00d73, green to the camera with white on top matches the screen.', turn: null },
  { face: 1, up: 0, say: 'Turn the cube a quarter so the side on your left faces the camera.', more: 'Keep the same side on top.', turn: 'y' },
  { face: 5, up: 0, say: 'Another quarter turn the same way.', more: 'Keep the same side on top.', turn: 'y' },
  { face: 4, up: 0, say: 'And one more quarter turn the same way.', more: 'Keep the same side on top.', turn: 'y' },
  { face: 0, up: 5, say: 'Turn it once more so the first side faces the camera, then tip the top towards the camera.', more: 'The top side now faces the camera.', turn: 'tip' },
  { face: 3, up: 2, say: 'Tip it the same way twice more.', more: 'The bottom side now faces the camera.', turn: 'tip2' },
];

// ---------- watching turns ----------
/** The colours on the side facing the camera (F, with U on top), in camera grid order. */
export function frontColours(P, f) { return Array.from(faceGrid(P, 2, 0), (i) => f[i]); }
/** Does what the camera sees agree with these colours? Unsure cells are skipped; `allow` is how many may be skipped. */
export function sameFace(seen, want, allow) {
  let unsure = 0;
  for (let i = 0; i < want.length; i++) {
    if (seen[i] < 0) { if (++unsure > allow) return false; continue; }
    if (seen[i] !== want[i]) return false;
  }
  return true;
}
/**
 * Work out what the person did to their cube, from the side facing the camera.
 * path: the states ahead along a solution (path[0] is now), or null.
 * Returns { kind: 'same' } · { kind: 'path', to } · { kind: 'move', name } · { kind: 'unclear', names }
 * · { kind: 'turned', moves } (the whole cube is held another way) · { kind: 'lost' }.
 * Turning the whole cube in your hand is never taken as a move unless the path asks for it:
 * the screen keeps its view and asks you to hold the cube the same way instead.
 */
export function explain(P, f, seen, path, allow = 0) {
  const now = frontColours(P, f);
  if (sameFace(seen, now, allow)) return { kind: 'same' };
  if (path) for (let j = 1; j < Math.min(path.length, 4); j++) if (sameFace(seen, frontColours(P, path[j]), allow)) return { kind: 'path', to: j };
  const hits = new Map();
  for (const m of Object.values(P.MOVES)) {
    if (m.isRotation) continue;
    const g = P.apply(f, m), key = g.join('');
    if (!hits.has(key) && sameFace(seen, frontColours(P, g), allow)) hits.set(key, m.name);
  }
  if (!hits.size) {
    for (const r of P.ROTATIONS) if (r.moves.length && sameFace(seen, frontColours(P, P.applyAll(f, r.moves)), allow)) return { kind: 'turned', moves: r.moves };
    return { kind: 'lost' };
  }
  const names = [...hits.values()];
  if (names.length === 1) return { kind: 'move', name: names[0] };
  // prefer an ordinary face turn when a face turn and something bigger look the same from the front
  const plain = names.filter((n) => /^[URFDLB](2|')?$/.test(n));
  if (plain.length === 1) return { kind: 'move', name: plain[0] };
  return { kind: 'unclear', names };
}
