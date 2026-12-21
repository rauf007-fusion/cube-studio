// Injected before the page loads (by test/e2e.mjs, camera section): a make-believe webcam showing a cube held in the hand.
// __fakeCam.show(facelets, N, { face, up, a, b, c, … }) holds a side up to it (options as in render.js); __fakeCam.hide() takes it away;
// window.__camBlocked = true refuses access.
import { render, hold } from './render.js';

const W = 480, H = 360, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
const g = cv.getContext('2d');
let frames = [], n = 0;
const draw = (f, N, o) => new ImageData(render(f, N, o), W, H);
const empty = draw(new Uint8Array(54), 3, { w: W, h: H, x: 5, y: 5 });
const paint = () => { g.putImageData(frames.length ? frames[n++ % frames.length] : empty, 0, 0); };
setInterval(paint, 45); paint();
const stream = cv.captureStream(25);
window.__fakeCam = {
  show(f, N, o = {}) {
    const { face = 5, up = [5, 0, 0, 2, 0, 0][face], a = 0.12, b = 0.1, c = 0.06 } = o;
    frames = [0, 1, 2].map((k) => draw(Uint8Array.from(f), N, { size: 0.5, noise: 5, blur: 1, fingers: 2, light: [1, 0.92, 0.84], ...o, w: W, h: H, seed: k + 1, R: hold(face, up, a + 0.02 * k, b - 0.02 * k, c + 0.015 * k) }));
    paint();
  },
  hide() { frames = []; paint(); },
};
const md = navigator.mediaDevices || (navigator.mediaDevices = {});
md.getUserMedia = async () => { if (window.__camBlocked) { const e = new Error('blocked'); e.name = 'NotAllowedError'; throw e; } return stream; };
