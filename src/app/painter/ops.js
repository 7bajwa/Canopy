// Pixel work for the painter, free of the browser: every function takes { width, height, data } (RGBA bytes)
// and leaves its input alone unless it says so.
import { adjustColor } from '../../leaf/mapadjust.js';

const copy = (img) => ({ width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) });

// What a layer's adjustments look like when they change nothing.
export const ADJ = {
  light: false, lightStrength: 1, lightRadius: 64,
  hue: 0, saturation: 0, brightness: 0, contrast: 0, gamma: 1, black: 0, white: 1, invert: false,
};
export const adjPlain = (a) => !a || Object.keys(ADJ).every((k) => a[k] === undefined || a[k] === ADJ[k]);

// Box blur of one float channel, run three times so it is close to a gaussian. In place on a copy, returns it.
export function blurChannel(src, w, h, r) {
  r = Math.max(1, Math.round(r));
  let a = Float32Array.from(src); let b = new Float32Array(a.length);
  const pass = (from, to, len, count, step, lineStep) => {
    for (let l = 0; l < count; l++) {
      const o = l * lineStep; let sum = 0;
      for (let i = -r; i <= r; i++) sum += from[o + Math.min(len - 1, Math.max(0, i)) * step];
      for (let i = 0; i < len; i++) {
        to[o + i * step] = sum / (2 * r + 1);
        sum += from[o + Math.min(len - 1, i + r + 1) * step] - from[o + Math.max(0, i - r) * step];
      }
    }
  };
  for (let k = 0; k < 3; k++) { pass(a, b, w, h, 1, w); pass(b, a, h, w, w, 1); }
  return a;
}

// Takes baked-in light and shade out: each pixel is divided by the blurred brightness around it, so only the
// fine detail and the colour stay. Strength 0..1 mixes it in; radius is in pixels.
export function removeLighting(img, strength = 1, radius = 64) {
  const { width: w, height: h, data: d } = img; const n = w * h;
  const lum = new Float32Array(n); const alpha = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = d[i * 4 + 3] / 255; alpha[i] = a;
    lum[i] = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) / 255 * a;
  }
  // Weighted by alpha, so see-through parts don't darken the edges.
  const bl = blurChannel(lum, w, h, radius); const ba = blurChannel(alpha, w, h, radius);
  let mean = 0; let cnt = 0;
  for (let i = 0; i < n; i++) if (ba[i] > 1e-3) { bl[i] /= ba[i]; mean += bl[i] * alpha[i]; cnt += alpha[i]; }
  mean = cnt ? mean / cnt : 0.5;
  const out = copy(img); const o = out.data;
  for (let i = 0; i < n; i++) {
    const f = 1 + (mean / Math.max(0.02, bl[i]) - 1) * strength;
    o[i * 4] = d[i * 4] * f; o[i * 4 + 1] = d[i * 4 + 1] * f; o[i * 4 + 2] = d[i * 4 + 2] * f;
  }
  return out;
}

// All of a layer's adjustments in order. mask (alpha bytes, one per pixel, or null) limits where they show.
export function applyAdjust(img, a, mask = null) {
  if (adjPlain(a)) return img;
  const s = { ...ADJ, ...a };
  let out = s.light ? removeLighting(img, s.lightStrength, s.lightRadius) : img;
  out = adjustColor(out, s);
  return mask ? mixMask(img, out, mask) : out;
}

// before where the mask is 0, after where it is 255, mixed between. Alpha always comes from after.
export function mixMask(before, after, mask) {
  const out = copy(after); const o = out.data; const b = before.data;
  for (let i = 0; i < mask.length; i++) {
    const t = mask[i] / 255; if (t === 1) continue;
    for (let c = 0; c < 4; c++) o[i * 4 + c] = b[i * 4 + c] + (o[i * 4 + c] - b[i * 4 + c]) * t;
  }
  return out;
}

// The pixels joined to (x, y) whose colour and alpha are within tolerance (0..255) of it, as a mask of 0/255.
export function floodMask(img, x, y, tol = 32) {
  const { width: w, height: h, data: d } = img;
  const m = new Uint8Array(w * h);
  x = Math.floor(x); y = Math.floor(y);
  if (x < 0 || y < 0 || x >= w || y >= h) return m;
  const s = (y * w + x) * 4; const ref = [d[s], d[s + 1], d[s + 2], d[s + 3]];
  const near = (i) => Math.max(Math.abs(d[i * 4] - ref[0]), Math.abs(d[i * 4 + 1] - ref[1]), Math.abs(d[i * 4 + 2] - ref[2]), Math.abs(d[i * 4 + 3] - ref[3])) <= tol;
  const stack = [y * w + x]; m[y * w + x] = 255;
  while (stack.length) {
    const i = stack.pop(); const px = i % w;
    for (const j of [px > 0 ? i - 1 : -1, px < w - 1 ? i + 1 : -1, i - w, i + w]) {
      if (j >= 0 && j < w * h && !m[j] && near(j)) { m[j] = 255; stack.push(j); }
    }
  }
  return m;
}
