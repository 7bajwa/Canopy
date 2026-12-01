// Map settings that never touch the picture itself: a material keeps them beside each map (m.adjust[slot]) and
// they are worked in whenever the map is shown, packed or exported. Apply bakes them into a new picture.
// Every function takes and returns { width, height, data } (RGBA bytes) and leaves its input alone.
import { bakeCurve, sampleCurve } from '../engine/math.js';
import { makeMap } from './imgops.js';

// What each kind of map offers, with the value that means "no change".
export const ADJUST = {
  color: { hue: 0, saturation: 0, brightness: 0, contrast: 0, gamma: 1, black: 0, white: 1, invert: false },
  gray: { brightness: 0, contrast: 0, gamma: 1, black: 0, white: 1, invert: false },
  // fromColor: the one "Detail from color" of older files, still worked in; large/medium/small replace it.
  // edgeCurve: the bevel's shape across Edge width ({ pts }), null for the round default. round: Puffiness.
  normal: { strength: 1, invertG: false, bump: false, bumpStrength: 2, fromColor: 0, large: 0, medium: 0, small: 0, edge: 0, edgeWidth: 6, edgeCurve: null, round: 0 },
  displace: { black: 0, white: 1, gamma: 1, clampLo: 0, clampHi: 1, invert: false, blur: 0 },
};

export const kindOfSlot = (map) => (map === 'texture' ? 'color' : map === 'normalMap' ? 'normal' : map === 'dispMap' ? 'displace' : 'gray');

// True when the settings change nothing.
// `gen`: the map is made from the slot's picture (the Color picture) by that recipe (leaf/imgops.js makeMap) first.
export function isPlain(kind, a) {
  if (!a) return true;
  if (a.gen) return false;
  const d = ADJUST[kind];
  return Object.keys(d).every((k) => a[k] === undefined || a[k] === d[k] || (k === 'edgeCurve' && !a.edge));
}

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const copy = (img) => ({ width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) });

// Levels, gamma, brightness, contrast and invert on one value 0..1.
function tone(v, a) {
  const lo = a.black ?? 0; const hi = a.white ?? 1;
  v = clamp01((v - lo) / Math.max(1e-4, hi - lo));
  if ((a.gamma ?? 1) !== 1) v = v ** (1 / Math.max(0.05, a.gamma));
  v += a.brightness || 0;
  if (a.contrast) v = (v - 0.5) * (1 + a.contrast) + 0.5;
  v = clamp01(v);
  return a.invert ? 1 - v : v;
}

function hsl(r, g, b) {
  const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn; const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
function rgb(h, s, l) {
  if (!s) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s; const p = 2 * l - q;
  const f = (t) => { t = ((t % 1) + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}

export function adjustColor(img, a) {
  const out = copy(img); const d = out.data;
  const hue = (a.hue || 0) / 360; const sat = a.saturation || 0;
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i] / 255; let g = d[i + 1] / 255; let b = d[i + 2] / 255;
    if (hue || sat) { const [h, s, l] = hsl(r, g, b); [r, g, b] = rgb(h + hue, clamp01(s * (1 + sat)), l); }
    d[i] = tone(r, a) * 255; d[i + 1] = tone(g, a) * 255; d[i + 2] = tone(b, a) * 255;
  }
  return out;
}

export function adjustGray(img, a) {
  const out = copy(img); const d = out.data;
  for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) d[i + k] = tone(d[i + k] / 255, a) * 255;
  return out;
}

// Box blur of a float field, `r` pixels each way, wrapping like a tiling texture.
function blurField(f, w, h, r) {
  if (r < 1) return f;
  const tmp = new Float32Array(f.length); const out = new Float32Array(f.length); const n = 2 * r + 1;
  for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x <= r; x++) s += f[y * w + ((x % w) + w) % w]; for (let x = 0; x < w; x++) { tmp[y * w + x] = s / n; s += f[y * w + (x + r + 1) % w] - f[y * w + ((x - r) % w + w) % w]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += tmp[(((y % h) + h) % h) * w + x]; for (let y = 0; y < h; y++) { out[y * w + x] = s / n; s += tmp[((y + r + 1) % h) * w + x] - tmp[(((y - r) % h + h) % h) * w + x]; } }
  return out;
}

export function adjustDisplace(img, a) {
  const { width: w, height: h } = img;
  let f = new Float32Array(w * h);
  for (let i = 0; i < f.length; i++) f[i] = img.data[i * 4] / 255;
  f = blurField(f, w, h, Math.round(a.blur || 0));
  const out = copy(img); const d = out.data;
  const lo = a.clampLo ?? 0; const hi = a.clampHi ?? 1;
  for (let i = 0; i < f.length; i++) {
    const v = Math.min(hi, Math.max(lo, tone(f[i], { black: a.black, white: a.white, gamma: a.gamma, invert: a.invert })));
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v * 255; d[i * 4 + 3] = 255;
  }
  return out;
}

// Distance (pixels) from each opaque pixel to the nearest see-through one, two-pass chamfer.
function edgeDistance(alpha, w, h) {
  const D = new Float32Array(w * h);
  const BIG = 1e9;
  for (let i = 0; i < D.length; i++) D[i] = alpha[i] > 127 ? BIG : 0;
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : D[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (D[i]) D[i] = Math.min(D[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.414, at(x + 1, y - 1) + 1.414); }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (D[i]) D[i] = Math.min(D[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.414, at(x - 1, y + 1) + 1.414); }
  return D;
}

// The detail bands, as a share of the picture's larger side: each is the color's brightness blurred this much,
// less it blurred at the next size up, so Small is the fine grain and Large the broad swells.
export const BANDS = { small: [0, 0.002], medium: [0.002, 0.008], large: [0.008, 0.03] };
// The default edge shape: a quarter round, smooth where it meets the flat middle.
export const EDGE_ROUND = [[0, 0, 's'], [0.35, 0.52, 's'], [0.7, 0.89, 's'], [1, 1, 's']];

const blur2 = (f, w, h, r) => (r < 1 ? f : blurField(blurField(f, w, h, r), w, h, r));

// Opaque shapes as separate pieces: a number per pixel (0 = see-through), so each leaf gets its own dome.
function pieces(D, w, h) {
  const id = new Int32Array(w * h); const stack = []; let n = 0;
  for (let s = 0; s < id.length; s++) {
    if (!D[s] || id[s]) continue;
    id[s] = ++n; stack.push(s);
    while (stack.length) {
      const i = stack.pop(); const x = i % w; const y = (i - x) / w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) if (j >= 0 && D[j] && !id[j]) { id[j] = n; stack.push(j); }
    }
  }
  return { id, n };
}

// Normals: strength, flip green, a bump picture read as height, three bands of detail from the color picture's
// brightness, a bevel along the shape's edges (Edge, Edge width, the edge curve) and a smooth dome over each shape
// (Puffiness). The shapes come from `mask` (the material's opacity map, read in `maskCh`) or else the color's alpha.
// Heights become normals and add onto the map's own; Flip green turns the whole result's green over.
export function adjustNormal(img, a, { color = null, mask = null, maskCh = 'A' } = {}) {
  const { width: w, height: h } = img;
  const out = copy(img); const d = out.data;
  const H = new Float32Array(w * h); let useH = false;
  const same = (p) => p && p.width === w && p.height === h;
  if (a.bump) { useH = true; for (let i = 0; i < H.length; i++) H[i] += (img.data[i * 4] / 255) * (a.bumpStrength ?? 2); }
  if ((a.fromColor || a.large || a.medium || a.small) && same(color)) {
    useH = true;
    const L = new Float32Array(w * h);
    for (let i = 0; i < L.length; i++) L[i] = (0.299 * color.data[i * 4] + 0.587 * color.data[i * 4 + 1] + 0.114 * color.data[i * 4 + 2]) / 255;
    if (a.fromColor) for (let i = 0; i < H.length; i++) H[i] += L[i] * a.fromColor;
    const big = Math.max(w, h); const cache = new Map();
    const at = (r) => { if (!cache.has(r)) cache.set(r, blur2(L, w, h, r)); return cache.get(r); };
    for (const k of ['small', 'medium', 'large']) {
      if (!a[k]) continue;
      // On a small picture (the preview) each band still spans at least a pixel.
      const r0 = Math.round(BANDS[k][0] * big); const r = Math.max(r0 + 1, Math.round(BANDS[k][1] * big));
      const fine = at(r0); const coarse = at(r);
      // Broad bands are scaled by their size so their slopes show as much as the fine ones.
      const g = a[k] * (r + 1);
      for (let i = 0; i < H.length; i++) H[i] += (fine[i] - coarse[i]) * g;
    }
  }
  const src = same(mask) ? mask : same(color) ? color : null;
  if ((a.edge || a.round) && src) {
    useH = true;
    const off = src === mask ? Math.max(0, 'RGBA'.indexOf(maskCh || 'A')) : 3;
    const al = new Uint8Array(w * h); for (let i = 0; i < al.length; i++) al[i] = src.data[i * 4 + off];
    const D = edgeDistance(al, w, h);
    if (a.edge) {
      const ew = Math.max(1, a.edgeWidth ?? 6);
      const table = a.edgeCurve?.pts?.length ? bakeCurve(a.edgeCurve) : null;
      for (let i = 0; i < H.length; i++) {
        if (!D[i]) continue;
        const t = Math.min(1, Math.min(D[i], 1e6) / ew);
        H[i] += a.edge * 4 * (table ? sampleCurve(table, t) : Math.sin(t * Math.PI / 2));
      }
    }
    if (a.round) {
      // A round dome per shape, as high as the shape is wide, then softened so the ridge down its middle melts away.
      const { id, n } = pieces(D, w, h);
      const far = new Float32Array(n + 1);
      for (let i = 0; i < D.length; i++) if (id[i] && D[i] < 1e8 && D[i] > far[id[i]]) far[id[i]] = D[i];
      const P = new Float32Array(w * h);
      for (let i = 0; i < P.length; i++) {
        if (!id[i]) continue;
        const R = Math.max(1, far[id[i]]); const t = Math.min(1, Math.min(D[i], 1e6) / R);
        P[i] = Math.sqrt(1 - (1 - t) ** 2) * R * 0.15 * a.round;
      }
      const soft = blur2(P, w, h, Math.max(1, Math.round(Math.max(w, h) * 0.006)));
      // Only inside the shape, so the dome keeps a clean outline.
      for (let i = 0; i < H.length; i++) if (id[i]) H[i] += soft[i];
    }
  }
  const sx = a.strength ?? 1; const g = a.invertG ? -1 : 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x; const p = i * 4;
      // The map's own normal (or flat, when the picture is a bump map), then the height's slope on top.
      let nx = a.bump ? 0 : img.data[p] / 127.5 - 1; let ny = a.bump ? 0 : img.data[p + 1] / 127.5 - 1; let nz = a.bump ? 1 : img.data[p + 2] / 127.5 - 1;
      nx *= sx; ny *= sx;
      if (useH) {
        const l = H[y * w + Math.max(0, x - 1)]; const r = H[y * w + Math.min(w - 1, x + 1)];
        const u = H[Math.max(0, y - 1) * w + x]; const dn = H[Math.min(h - 1, y + 1) * w + x];
        // Picture rows run down, normal Y points up.
        nx += (l - r) * 0.5 * sx; ny += (dn - u) * 0.5 * sx;
      }
      ny *= g;
      const len = Math.hypot(nx, ny, Math.max(0.05, nz)) || 1;
      d[p] = (nx / len * 0.5 + 0.5) * 255; d[p + 1] = (ny / len * 0.5 + 0.5) * 255; d[p + 2] = (Math.max(0.05, nz) / len * 0.5 + 0.5) * 255;
      d[p + 3] = 255;
    }
  }
  return out;
}

// The settings worked into a map's pixels. For normals, `extra.color` is the material's color picture and
// `extra.mask`/`extra.maskCh` its opacity map.
export function adjustPixels(img, kind, a, extra = {}) {
  if (a?.gen) { img = makeMap(img, a.gen); a = { ...a, gen: undefined }; }
  if (isPlain(kind, a)) return img;
  const s = { ...ADJUST[kind], ...a };
  if (kind === 'color') return adjustColor(img, s);
  if (kind === 'normal') return adjustNormal(img, s, extra);
  if (kind === 'displace') return adjustDisplace(img, s);
  return adjustGray(img, s);
}
