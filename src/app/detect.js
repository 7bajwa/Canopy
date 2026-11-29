// Leaf detection in a worker, so large pictures never freeze Canopy. Falls back to this thread without workers.
import { contourCutouts } from '../leaf/contour.js';

let worker = null; let serial = 0; const waiting = new Map();
export function detectCutouts(img, o) {
  if (typeof Worker === 'undefined') return Promise.resolve(contourCutouts(img, o));
  if (!worker) {
    worker = new Worker(new URL('../leaf/detect-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data: r }) => { const w = waiting.get(r.id); waiting.delete(r.id); if (r.error) w?.reject(new Error(r.error)); else w?.resolve(r.found); };
  }
  const id = ++serial;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, img: { width: img.width, height: img.height, data: img.data }, o });
  });
}
