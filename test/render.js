// render.js — a make-believe webcam picture of a hand-held cube, for testing the camera without one.
// Casts a ray through every pixel at a cube held at any angle, then adds what real webcams add: uneven light, a colour
// cast, soft focus, noise, dark gaps or none (stickerless), and fingers. Works in Node and in the browser.
import { puzzle } from '../src/nxn.js';

export const PAINT = [[238, 240, 238], [186, 22, 36], [20, 150, 72], [238, 214, 30], [250, 110, 20], [18, 72, 180]];
const NORM = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
const mul = (A, B) => A.map((r) => [0, 1, 2].map((c) => r[0] * B[0][c] + r[1] * B[1][c] + r[2] * B[2][c]));
export const rx = (a) => [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]];
export const ry = (a) => [[Math.cos(a), 0, Math.sin(a)], [0, 1, 0], [-Math.sin(a), 0, Math.cos(a)]];
export const rz = (a) => [[Math.cos(a), -Math.sin(a), 0], [Math.sin(a), Math.cos(a), 0], [0, 0, 1]];
/** Rotation that brings `face` to the camera with `up` on top, then tilts it: a about the picture's x, b about y, c in the picture. */
export function hold(face, up, a = 0, b = 0, c = 0) {
  const n = NORM[face], u = NORM[up], r = [u[1] * n[2] - u[2] * n[1], u[2] * n[0] - u[0] * n[2], u[0] * n[1] - u[1] * n[0]];
  return mul(rz(c), mul(rx(a), mul(ry(b), [r, u, n])));
}
export function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

/**
 * f: facelets of an N×N cube. o: { w, h, R, x, y, size, style: 'black' | 'stickerless', light: [r, g, b], lamp, noise, blur, fingers, mirror, seed, paint }
 * x, y (0…1) and size (cube width over picture height) place it. Returns RGBA bytes.
 */
export function render(f, N, o = {}) {
  const { w = 480, h = 360, R = hold(2, 0), x = 0.5, y = 0.5, size = 0.5, style = 'black', light = [1, 1, 1], lamp = [0.3, 0.7, 0.75], noise = 5, blur = 1, fingers = 0, mirror = false, seed = 1, paint = PAINT } = o;
  const P = puzzle(N), rnd = rng(seed * 7919 + 13), F = 1.1 * w, dist = F * 1 / (size * h), S = N * N;
  const cx = (x - 0.5) * w * dist / F, cy = -(y - 0.5) * h * dist / F, buf = new Float32Array(w * h * 3);
  const Rt = [0, 1, 2].map((i) => [R[0][i], R[1][i], R[2][i]]);          // cube from camera
  const at = (v) => Rt.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
  const eye = at([-cx, -cy, dist]);
  const shade = NORM.map((n) => { const v = R.map((r) => r[0] * n[0] + r[1] * n[1] + r[2] * n[2]); return 0.55 + 0.5 * Math.max(0, v[0] * lamp[0] + v[1] * lamp[1] + v[2] * lamp[2]); });
  // where each face's cells are: facelet at (axis a, axis b)
  const grid = NORM.map((n, face) => { const m = new Int16Array(S), ax = n.findIndex((v) => v), [a, b] = [0, 1, 2].filter((k) => k !== ax); for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const p = [0, 0, 0]; p[ax] = n[ax] * (N - 1); p[a] = 2 * i - N + 1; p[b] = 2 * j - N + 1; m[i * N + j] = P.faceletAt(p, face); } return { ax, a, b, m }; });
  const tips = Array.from({ length: fingers }, (_, i) => { const s = i % 2 ? 1 : -1; return [(x + s * size * h / w * (0.5 + rnd() * 0.12)) * w, (y + (rnd() - 0.3) * size) * h, size * h * 0.14]; });
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const i = (py * w + px) * 3;
    // a plain room: wall, a darker desk, a few shapes
    let c = py > h * 0.78 ? [96, 78, 62] : [150 - py * 0.1, 146 - py * 0.1, 140 - py * 0.05];
    if (px > w * 0.72 && py < h * 0.4) c = [70, 92, 104]; else if (px < w * 0.2 && py > h * 0.3 && py < h * 0.78) c = [58, 52, 60];
    const d = at([(px - w / 2) / F, -(py - h / 2) / F, -1]);
    let t0 = -1e9, t1 = 1e9, face = -1;
    for (let k = 0; k < 3; k++) {
      if (Math.abs(d[k]) < 1e-9) { if (Math.abs(eye[k]) > 0.5) t1 = -1; continue; }
      let a = (-0.5 - eye[k]) / d[k], b = (0.5 - eye[k]) / d[k], s = d[k] > 0 ? -1 : 1;
      if (a > b) [a, b] = [b, a];
      if (a > t0) { t0 = a; face = NORM.findIndex((n) => n[k] === s); }
      if (b < t1) t1 = b;
    }
    if (t0 < t1 && t0 > 0) {
      const g = grid[face], u = (eye[g.a] + d[g.a] * t0 + 0.5) * N, v = (eye[g.b] + d[g.b] * t0 + 0.5) * N;
      const iu = Math.max(0, Math.min(N - 1, u | 0)), iv = Math.max(0, Math.min(N - 1, v | 0)), fu = Math.abs(u - iu - 0.5), fv = Math.abs(v - iv - 0.5);
      const gap = style === 'black' ? 0.43 : 0.478, round = style === 'black' ? 0.1 : 0.14, qx = Math.max(0, fu - gap + round), qy = Math.max(0, fv - gap + round);
      const on = fu < gap && fv < gap && qx * qx + qy * qy < round * round, col = paint[f[g.m[iu * N + iv]]];
      c = on ? col.map((q) => q * shade[face]) : style === 'black' ? [16, 16, 18] : col.map((q) => q * shade[face] * 0.5);
    }
    for (const [fx, fy, r] of tips) { const q = Math.hypot((px - fx) / 1.7, py - fy) / r; if (q < 1) c = [214 - q * 50, 158 - q * 45, 130 - q * 40]; }
    buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2];
  }
  // soft focus: repeated small blurs
  const tmp = new Float32Array(buf.length);
  for (let k = 0; k < Math.round(blur * 2); k++) {
    for (let q = 0; q < w * h; q++) for (let c = 0; c < 3; c++) { const l = q % w ? q - 1 : q, r = q % w < w - 1 ? q + 1 : q; tmp[q * 3 + c] = (buf[l * 3 + c] + 2 * buf[q * 3 + c] + buf[r * 3 + c]) / 4; }
    for (let q = 0; q < w * h; q++) for (let c = 0; c < 3; c++) { const l = q >= w ? q - w : q, r = q < w * (h - 1) ? q + w : q; buf[q * 3 + c] = (tmp[l * 3 + c] + 2 * tmp[q * 3 + c] + tmp[r * 3 + c]) / 4; }
  }
  const out = new Uint8ClampedArray(w * h * 4);
  for (let q = 0; q < w * h; q++) {
    const to = mirror ? q - q % w + w - 1 - q % w : q;
    for (let c = 0; c < 3; c++) out[to * 4 + c] = buf[q * 3 + c] * light[c] + (rnd() + rnd() + rnd() - 1.5) * noise * 1.8;
    out[to * 4 + 3] = 255;
  }
  return out;
}
