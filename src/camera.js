// camera.js — the webcam: start and stop it, and hand over frames small enough to read quickly.
// Frames come as the camera sends them (not mirrored).

const LONG = 560; // width of a frame when it is read

export function createCamera(video) {
  let stream = null;
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d', { willReadFrequently: true });
  const api = {
    get on() { return !!stream; },
    get ready() { return !!stream && video.readyState >= 2 && video.videoWidth > 0; },
    get size() { return { w: video.videoWidth, h: video.videoHeight }; },
    /** Ask for the camera. Rejects with the browser's error (NotAllowedError, NotFoundError, …). */
    async start() {
      if (stream) return;
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        const e = new Error('no camera API'); e.name = window.isSecureContext === false ? 'InsecureContext' : 'NotSupported'; throw e;
      }
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: false });
      stream = s;
      video.srcObject = s;
      video.muted = true; video.playsInline = true;
      try { await video.play(); } catch (_) { /* plays once it has a frame */ }
    },
    stop() {
      if (!stream) return;
      for (const t of stream.getTracks()) t.stop();
      stream = null; video.srcObject = null;
    },
    /** The current picture: { data (RGBA), w, h, scale } with scale = video pixels per frame pixel. */
    grab() {
      if (!api.ready) return null;
      const W = video.videoWidth, H = video.videoHeight, k = Math.min(1, LONG / Math.max(W, H)), w = Math.round(W * k), h = Math.round(H * k);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      g.drawImage(video, 0, 0, w, h);
      return { data: g.getImageData(0, 0, w, h).data, w, h, scale: W / w };
    },
    /** The last grabbed picture as a small canvas copy, for saving. */
    snapshot() { const c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height; c.getContext('2d').drawImage(canvas, 0, 0); return c; },
  };
  return api;
}
