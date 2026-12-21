// detect.js — finds the sides of a cube anywhere in a camera picture: any position, size, tilt or roll.
// Pure functions on RGBA pixels, no DOM.
//
// 1. Mark edges, at several strengths (a black-bordered cube has strong ones, a stickerless cube faint ones).
// 2. Take the flat patches between edges and keep those shaped like a parallelogram.
// 3. Join patches that sit on a common grid, and fit the perspective of that grid.
// 4. Read each cell's colour from the middle of its patch.

const STRENGTHS = [9, 16, 28, 48];
const MIN_FOUND = { 2: 4, 3: 6, 4: 11 };
// a full grid may bend a little more than one with cells missing
const maxBent = (N, found) => 0.4 - 0.45 * (N * N - found) / (N * N);

let buf = { n: 0 };
function buffers(n) {
  if (buf.n !== n) buf = { n, edge: new Uint8Array(n), label: new Int32Array(n), stack: new Int32Array(n), soft: new Uint8Array(n * 3), tmp: new Uint16Array(n * 3) };
  return buf;
}

/** 3×3 box blur of the colour channels, then the largest colour step across each pixel. */
function edges(px, w, h, b) {
  const { soft, tmp, edge } = b;
  for (let y = 0; y < h; y++) {
    let i = y * w, o = i * 3;
    for (let x = 0; x < w; x++, i++, o += 3) {
      const l = (x ? i - 1 : i) * 4, m = i * 4, r = (x < w - 1 ? i + 1 : i) * 4;
      tmp[o] = px[l] + 2 * px[m] + px[r]; tmp[o + 1] = px[l + 1] + 2 * px[m + 1] + px[r + 1]; tmp[o + 2] = px[l + 2] + 2 * px[m + 2] + px[r + 2];
    }
  }
  const W = w * 3;
  for (let y = 0; y < h; y++) {
    const o = y * W, u = (y ? y - 1 : y) * W, d = (y < h - 1 ? y + 1 : y) * W;
    for (let k = 0; k < W; k++) soft[o + k] = (tmp[u + k] + 2 * tmp[o + k] + tmp[d + k]) >> 4;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!x || !y || x === w - 1 || y === h - 1) { edge[i] = 255; continue; }
    const o = i * 3;
    let g = 0, top = 0;
    for (let c = 0; c < 3; c++) {
      const v = soft[o + c]; if (v > top) top = v;
      const gx = Math.abs(soft[o + 3 + c] - soft[o - 3 + c]), gy = Math.abs(soft[o + W + c] - soft[o - W + c]);
      const s = gx > gy ? gx + (gy >> 1) : gy + (gx >> 1);
      if (s > g) g = s;
    }
    // the same edge is a smaller step in a dark picture
    g = g * 200 / (70 + top * 0.65 + 1);
    edge[i] = g > 255 ? 255 : g;
  }
}

/** Flat patches at one edge strength: { x, y, area, cxx, cxy, cyy } for those shaped like a sticker. */
function patches(w, h, T, b, minA, maxA, out) {
  const { edge, label, stack } = b;
  label.fill(0);
  let id = 0;
  for (let s = 0; s < label.length; s++) {
    if (label[s] || edge[s] >= T) continue;
    id++;
    let top = 0, n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
    stack[top++] = s; label[s] = id;
    const x0 = s % w, y0 = (s / w) | 0;
    while (top) {
      const p = stack[--top], x = p % w - x0, y = ((p / w) | 0) - y0;
      n++; sx += x; sy += y; sxx += x * x; sxy += x * y; syy += y * y;
      let q = p - 1; if (!label[q] && edge[q] < T) { label[q] = id; stack[top++] = q; }
      q = p + 1; if (!label[q] && edge[q] < T) { label[q] = id; stack[top++] = q; }
      q = p - w; if (!label[q] && edge[q] < T) { label[q] = id; stack[top++] = q; }
      q = p + w; if (!label[q] && edge[q] < T) { label[q] = id; stack[top++] = q; }
    }
    if (n < minA || n > maxA) continue;
    const mx = sx / n, my = sy / n, cxx = sxx / n - mx * mx + 1 / 12, cxy = sxy / n - mx * my, cyy = syy / n - my * my + 1 / 12;
    const det = cxx * cyy - cxy * cxy;
    if (det <= 0) continue;
    // a filled parallelogram has area 12·√det whatever its slant (an ellipse 4π·√det); ragged shapes have less
    const fill = n / (12 * Math.sqrt(det));
    if (fill < 0.84 || fill > 1.09) continue;
    const tr = cxx + cyy, e = Math.sqrt(Math.max(0, tr * tr / 4 - det));
    if ((tr / 2 + e) / (tr / 2 - e) > 12) continue;
    out.push({ x: x0 + mx, y: y0 + my, area: n, cxx, cxy, cyy, T });
  }
}

// ---------- grid ----------
/** How far patch p is from being one cell of a grid with steps a and b: its shape seen in grid units should be a square. */
function cellMisfit(p, a, b) {
  const D = a[0] * b[1] - a[1] * b[0]; if (Math.abs(D) < 1e-6) return 9;
  const i00 = b[1] / D, i01 = -b[0] / D, i10 = -a[1] / D, i11 = a[0] / D;
  const uu = i00 * i00 * p.cxx + 2 * i00 * i01 * p.cxy + i01 * i01 * p.cyy;
  const vv = i10 * i10 * p.cxx + 2 * i10 * i11 * p.cxy + i11 * i11 * p.cyy;
  const uv = i00 * i10 * p.cxx + (i00 * i11 + i01 * i10) * p.cxy + i01 * i11 * p.cyy;
  // a square of side s has s²/12 on both and nothing across
  const su = Math.sqrt(12 * uu), sv = Math.sqrt(12 * vv);
  if (su > 1.06 || sv > 1.06 || su < 0.42 || sv < 0.42) return 9;
  return Math.abs(su - sv) + Math.abs(uv) * 12 / (su * sv);
}

function nearest(list, x, y, r2) {
  let best = -1, bd = r2;
  for (let i = 0; i < list.length; i++) { const dx = list[i].x - x, dy = list[i].y - y, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = i; } }
  return best;
}

/** Grow a grid from patch i with steps a and b. Returns Map "u,v" -> patch index. */
function grow(list, i, a, b, N) {
  const cells = new Map([['0,0', { u: 0, v: 0, i, a, b }]]), queue = [cells.get('0,0')], used = new Set([i]);
  const R = N + 1;
  while (queue.length) {
    const c = queue.shift(), p = list[c.i];
    for (const [du, dv] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const u = c.u + du, v = c.v + dv, key = u + ',' + v;
      if (cells.has(key) || Math.abs(u) > R || Math.abs(v) > R) continue;
      const s = du ? c.a : c.b, sg = du || dv, len2 = s[0] * s[0] + s[1] * s[1];
      const j = nearest(list, p.x + sg * s[0], p.y + sg * s[1], len2 * 0.055);
      if (j < 0 || used.has(j)) continue;
      const q = list[j], step = [sg * (q.x - p.x), sg * (q.y - p.y)];
      if (q.area > p.area * 1.9 || p.area > q.area * 1.9) continue;
      const mix = (o, t) => [o[0] * 0.5 + t[0] * 0.5, o[1] * 0.5 + t[1] * 0.5];
      const na = du ? mix(c.a, step) : c.a, nb = dv ? mix(c.b, step) : c.b;
      if (cellMisfit(q, na, nb) > 0.5) continue;
      const nc = { u, v, i: j, a: na, b: nb };
      cells.set(key, nc); used.add(j); queue.push(nc);
    }
  }
  return cells;
}

/** Least-squares perspective map from grid (u,v) to picture (x,y). pts: [u, v, x, y]. */
export function fitPerspective(pts) {
  // normalise the picture side so the equations are well scaled
  let mx = 0, my = 0; for (const p of pts) { mx += p[2]; my += p[3]; } mx /= pts.length; my /= pts.length;
  let sc = 0; for (const p of pts) sc += Math.hypot(p[2] - mx, p[3] - my); sc = sc / pts.length || 1;
  const A = Array.from({ length: 8 }, () => new Float64Array(9));
  const add = (r, t) => { for (let i = 0; i < 8; i++) { for (let j = 0; j < 8; j++) A[i][j] += r[i] * r[j]; A[i][8] += r[i] * t; } };
  for (const [u, v, X, Y] of pts) {
    const x = (X - mx) / sc, y = (Y - my) / sc;
    add([u, v, 1, 0, 0, 0, -u * x, -v * x], x); add([0, 0, 0, u, v, 1, -u * y, -v * y], y);
  }
  // a faint pull towards no perspective keeps small, noisy grids sane
  A[6][6] += 0.02 * pts.length; A[7][7] += 0.02 * pts.length;
  for (let i = 0; i < 8; i++) {
    let p = i; for (let r = i + 1; r < 8; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    if (Math.abs(A[p][i]) < 1e-12) return null;
    [A[i], A[p]] = [A[p], A[i]];
    for (let r = 0; r < 8; r++) if (r !== i) { const k = A[r][i] / A[i][i]; if (k) for (let c = i; c < 9; c++) A[r][c] -= k * A[i][c]; }
  }
  const q = A.map((r, i) => r[8] / r[i]);
  const H = [q[0] * sc + mx * q[6], q[1] * sc + mx * q[7], q[2] * sc + mx, q[3] * sc + my * q[6], q[4] * sc + my * q[7], q[5] * sc + my, q[6], q[7], 1];
  return H;
}
export const project = (H, u, v) => { const w = H[6] * u + H[7] * v + H[8]; return [(H[0] * u + H[1] * v + H[2]) / w, (H[3] * u + H[4] * v + H[5]) / w]; };

const med = (a) => { a.sort((p, q) => p - q); return a[a.length >> 1]; };
/** The colour in the middle of one cell: [r, g, b, unevenness]. */
function cellColour(px, w, h, H, u, v, half) {
  const R = [], G = [], B = [];
  const K = 4;
  for (let i = -K; i <= K; i++) for (let j = -K; j <= K; j++) {
    const [x, y] = project(H, u + i * half / K, v + j * half / K), X = Math.round(x), Y = Math.round(y);
    if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
    const o = (Y * w + X) * 4; R.push(px[o]); G.push(px[o + 1]); B.push(px[o + 2]);
  }
  if (R.length < 20) return null;
  const c = [med(R), med(G), med(B)];
  const sp = (a) => a[Math.floor(a.length * 0.9)] - a[Math.floor(a.length * 0.1)];
  return [c[0], c[1], c[2], Math.max(sp(R), sp(G), sp(B))];
}

/**
 * How far a perspective map is from a flat square seen by an ordinary camera: 0 is perfect.
 * A grid that runs over the edge of the cube onto the next side bends, and only fits with a perspective no camera gives.
 */
export function squareness(H, w, h) {
  let best = 9;
  for (const k of [0.7, 0.9, 1.15, 1.5, 2.2]) { // focal length, in picture widths
    const f = k * Math.max(w, h);
    const a = [(H[0] - w / 2 * H[6]) / f, (H[3] - h / 2 * H[6]) / f, H[6]], b = [(H[1] - w / 2 * H[7]) / f, (H[4] - h / 2 * H[7]) / f, H[7]];
    const la = Math.hypot(...a), lb = Math.hypot(...b);
    const m = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (la * lb) + Math.abs(Math.log(la / lb));
    if (m < best) best = m;
  }
  return best;
}

/** Turn a grown grid into an N×N face, or null. */
function toFace(list, cells, N, px, w, h) {
  const all = [...cells.values()];
  let u0 = 99, u1 = -99, v0 = 99, v1 = -99;
  for (const c of all) { if (c.u < u0) u0 = c.u; if (c.u > u1) u1 = c.u; if (c.v < v0) v0 = c.v; if (c.v > v1) v1 = c.v; }
  if (u1 - u0 + 1 < N || v1 - v0 + 1 < N) return null; // cannot tell which rows are missing
  let best = null, second = null;
  for (let u = u0; u + N - 1 <= u1; u++) for (let v = v0; v + N - 1 <= v1; v++) {
    const inside = all.filter((c) => c.u >= u && c.u < u + N && c.v >= v && c.v < v + N);
    if (inside.length < MIN_FOUND[N]) continue;
    // every outer row and column needs a patch, or the window could be one step off
    let open = false;
    for (const k of [0, N - 1]) if (!inside.some((c) => c.u - u === k) || !inside.some((c) => c.v - v === k)) open = true;
    if (open) continue;
    const pts = inside.map((c) => [c.u - u, c.v - v, list[c.i].x, list[c.i].y]);
    const H = fitPerspective(pts); if (!H) continue;
    const cell = Math.sqrt(Math.abs(cross(project(H, 0, 0), project(H, N - 1, 0), project(H, 0, N - 1)))) / (N - 1);
    let err = 0;
    for (const [a, b, x, y] of pts) { const [X, Y] = project(H, a, b); err += (X - x) ** 2 + (Y - y) ** 2; }
    err = Math.sqrt(err / pts.length) / cell;
    if (!(err < 0.09)) continue;
    const bent = squareness(H, w, h);
    if (N === 2) {
      // four points fit any perspective, so on a 2×2 the patches must also fill their cells, all to the same degree
      let lo = 9, hi = 0;
      for (const c of inside) {
        const a = c.u - u, b = c.v - v, o = project(H, a, b), fill = list[c.i].area / Math.abs(cross(o, project(H, a + 0.5, b), project(H, a, b + 0.5)) * 4);
        if (fill < lo) lo = fill; if (fill > hi) hi = fill;
      }
      if (lo < 0.42 || hi > 1.1 || hi > lo * 1.45 || bent > 0.22) continue;
    }
    const f = { N, H, cell, err, bent, found: inside.length, has: new Set(pts.map(([a, b]) => a + ',' + b)), score: inside.length - 15 * err - 7 * bent };
    if (!best || f.score > best.score) { second = best; best = f; } else if (!second || f.score > second.score) second = f;
  }
  if (!best || best.bent > maxBent(N, best.found) || (second && second.score > best.score - 0.6)) return null;
  return best;
}
const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** Order the grid as the camera sees it: row 0 at the top, column 0 on the left, never mirrored. */
function upright(f) {
  const n = f.N - 1, at = (u, v) => project(f.H, u, v);
  let best = null;
  for (let r = 0; r < 4; r++) for (const flip of [0, 1]) {
    const map = (row, col) => { let a = col, b = row; for (let k = 0; k < r; k++) [a, b] = [n - b, a]; return flip ? [b, a] : [a, b]; };
    const tl = at(...map(0, 0)), tr = at(...map(0, n)), bl = at(...map(n, 0));
    if (cross(tl, tr, bl) <= 0) continue;                       // mirrored
    const dx = tr[0] - tl[0], dy = tr[1] - tl[1], s = dx / Math.hypot(dx, dy) - ((bl[1] - tl[1]) < 0 ? 1 : 0);
    if (!best || s > best.s) best = { s, map };
  }
  return best.map;
}

/**
 * Sides of an N×N cube in the picture.
 * px: RGBA bytes, w×h (about 480 wide works well).
 * Returns [{ H, cell, found, err, corners, cells: [{ rgb, rough, ok, x, y }] }], best first. cells run row by row as seen;
 * ok is false where no sticker was made out (a finger, a reflection), so its colour is only a guess.
 * H maps (column, row) of the seen grid, cell centres at whole numbers, to pixels.
 */
export function detectFaces(px, w, h, N, opts = {}) {
  const b = buffers(w * h);
  edges(px, w, h, b);
  const minA = opts.minArea || 45, maxA = w * h / (N * N * 0.9);
  const faces = [];
  for (const T of STRENGTHS) {
    const list = [];
    patches(w, h, T, b, minA, maxA, list);
    if (list.length < MIN_FOUND[N] || list.length > 900) continue;
    faces.push(...grids(list, N, px, w, h));
  }
  faces.sort((p, q) => q.score - p.score);
  const out = [];
  for (const f of faces) {
    const c = project(f.H, (N - 1) / 2, (N - 1) / 2);
    if (out.some((o) => Math.hypot(o.mid[0] - c[0], o.mid[1] - c[1]) < Math.max(o.cell, f.cell) * N * 0.45)) continue;
    f.mid = c;
    const done = finish(f, px, w, h);
    if (done) out.push(done);
    if (out.length === 3) break;
  }
  return out;
}

function grids(list, N, px, w, h) {
  const out = [], tried = new Set();
  const order = list.map((_, i) => i).sort((i, j) => list[j].area - list[i].area);
  const taken = new Uint8Array(list.length);
  for (const i of order) {
    if (taken[i]) continue;
    const p = list[i], size = Math.sqrt(p.area);
    // neighbours at about one step away and of about the same size
    const near = [];
    for (let j = 0; j < list.length; j++) {
      if (j === i || taken[j]) continue;
      const q = list[j], dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
      if (d > size * 3 || d < size * 0.5 || q.area > p.area * 1.9 || p.area > q.area * 1.9) continue;
      near.push([dx, dy, d, j]);
    }
    near.sort((s, t) => s[2] - t[2]); near.length = Math.min(near.length, 8);
    let best = null;
    for (let s = 0; s < near.length; s++) for (let t = s + 1; t < near.length; t++) {
      let a = near[s], c = near[t];
      const D = a[0] * c[1] - a[1] * c[0], sin = Math.abs(D) / (a[2] * c[2]);
      if (sin < 0.5) continue;
      const fill = (size + 2) ** 2 / Math.abs(D); // allow for the edge taken off all round
      if (fill < 0.5 || fill > 1.35) continue;
      if (cellMisfit(p, a, c) > 0.45) continue;
      const key = [i, a[3], c[3]].join();
      if (tried.has(key)) continue; tried.add(key);
      const cells = grow(list, i, [a[0], a[1]], [c[0], c[1]], N);
      if (cells.size < MIN_FOUND[N] || (best && cells.size <= best.size)) continue;
      const f = toFace(list, cells, N, px, w, h);
      if (f) { f.members = [...cells.values()].map((x) => x.i); best = { size: cells.size, f }; }
    }
    if (best) { out.push(best.f); for (const m of best.f.members) taken[m] = 1; }
  }
  return out;
}

function finish(f, px, w, h) {
  const N = f.N, map = upright(f), n = N - 1;
  // the same grid with (column, row) as seen
  const pts = [];
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) { const [u, v] = map(r, c), [x, y] = project(f.H, u, v); pts.push([c, r, x, y]); }
  const H = fitPerspective(pts); if (!H) return null;
  const cells = [];
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const [u, v] = map(r, c), col = cellColour(px, w, h, H, c, r, 0.24), [x, y] = project(H, c, r);
    if (!col) return null;
    cells.push({ rgb: col.slice(0, 3), rough: col[3], ok: f.has.has(u + ',' + v) && col[3] < 90, x, y });
  }
  const corners = [[-0.5, -0.5], [n + 0.5, -0.5], [n + 0.5, n + 0.5], [-0.5, n + 0.5]].map(([a, c]) => project(H, a, c));
  if (looksLikeNothing(cells)) return null;
  return { N, H, cell: f.cell, found: f.found, err: f.err, bent: f.bent, corners, mid: f.mid, cells };
}
/** Keyboards, tiles and window panes make grids too, but grey or black ones. */
function looksLikeNothing(cells) {
  let vivid = 0, dark = 0;
  for (const { rgb } of cells) { const hi = Math.max(...rgb), lo = Math.min(...rgb); if (hi - lo > 45 && (hi - lo) / hi > 0.28) vivid++; if (hi < 45) dark++; }
  if (dark > cells.length / 3) return true;
  if (vivid) return false;
  return cells.filter(({ rgb }) => Math.max(...rgb) > 120).length < cells.length; // an all-white side is allowed
}
