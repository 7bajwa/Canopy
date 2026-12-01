// Brush work for the painter, free of the browser: tip shapes, pen pressure, dab spacing, the stabilizer, per-dab
// effects (scatter, jitter, colour jitter) and the pixel brush modes (blur, smudge, lighten, darken).
import { blurChannel } from './ops.js';

// Tip shapes; 'picture' uses a loaded picture's alpha (see alphaFromPixels).
export const TIPS = [['round', 'Round'], ['square', 'Square'], ['leaf', 'Leaf'], ['grass', 'Grass blade'], ['speckle', 'Speckle'], ['scatter', 'Dots'], ['picture', 'Picture']];
export const MODES = [['paint', 'Paint'], ['blur', 'Blur'], ['smudge', 'Smudge'], ['lighten', 'Lighten'], ['darken', 'Darken']];

// Small seeded random numbers, so a tip looks the same every time.
export function rng(seed = 1) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smoothstep = (e0, e1, x) => { const t = clamp01((x - e0) / ((e1 - e0) || 1e-6)); return t * t * (3 - 2 * t); };

// The tip's alpha (0..1) on an n×n grid. soft 0..1 is how much of the edge fades out. Leaf and grass point up.
// pic = { w, h, a } from alphaFromPixels, for the 'picture' tip.
export function tipMask(kind, n, soft = 0, pic = null) {
  const m = new Float32Array(n * n);
  // 1 inside, fading to 0 at d = 1; at least about a texel of fade so hard tips stay smooth.
  const edge = (d) => 1 - smoothstep(Math.min(1 - soft, 1 - 1.5 / n), 1, d);
  const dots = [];
  if (kind === 'scatter') { const r = rng(11); for (let i = 0; i < 14; i++) { const a = r() * Math.PI * 2; const d = Math.sqrt(r()) * 0.78; dots.push([Math.cos(a) * d, Math.sin(a) * d, 0.07 + r() * 0.1]); } }
  const r = rng(7);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const u = ((i + 0.5) / n) * 2 - 1; const v = ((j + 0.5) / n) * 2 - 1; let a = 0;
      if (kind === 'square') a = edge(Math.max(Math.abs(u), Math.abs(v)));
      else if (kind === 'leaf' || kind === 'grass') {
        const t = (1 - v) / 2; // 0 at the base (bottom), 1 at the tip
        const w = kind === 'leaf' ? 0.5 * Math.pow(Math.sin(Math.PI * t), 0.8) : 0.16 * Math.pow(1 - t, 0.7);
        const x = kind === 'grass' ? u - 0.35 * t * t : u; // a blade bends a little
        a = w > 1e-3 ? edge(Math.abs(x) / w) * edge(Math.abs(v)) : 0;
      } else if (kind === 'speckle') { const g = r(); a = edge(Math.hypot(u, v)) * (g > 0.55 ? g : 0); } else if (kind === 'scatter') {
        for (const [x, y, rad] of dots) a = Math.max(a, edge(Math.hypot(u - x, v - y) / rad));
      } else if (kind === 'picture' && pic) {
        // Fit the picture into the square, keeping its shape.
        const s = Math.max(pic.w, pic.h) / 2; const px = Math.floor((u * s) + pic.w / 2); const py = Math.floor((v * s) + pic.h / 2);
        a = px >= 0 && py >= 0 && px < pic.w && py < pic.h ? pic.a[py * pic.w + px] : 0;
      } else a = edge(Math.hypot(u, v));
      m[j * n + i] = a;
    }
  }
  return m;
}

// A picture as brush alpha: its transparency when it has any, otherwise its brightness (white paints).
export function alphaFromPixels({ width: w, height: h, data: d }, invert = false) {
  const a = new Float32Array(w * h); let clear = false;
  for (let i = 0; i < a.length; i++) if (d[i * 4 + 3] < 250) { clear = true; break; }
  for (let i = 0; i < a.length; i++) {
    const v = clear ? d[i * 4 + 3] / 255 : (d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114) / 255;
    a[i] = invert ? 1 - v : v;
  }
  return { w, h, a };
}

// The n×n mask drawn at D×D pixels and turned by angle (radians, the same way as a canvas rotate), bilinear.
export function sampleMask(mask, n, D, angle = 0) {
  const out = new Float32Array(D * D); const c = Math.cos(angle); const s = Math.sin(angle);
  const at = (x, y) => (x < 0 || y < 0 || x >= n || y >= n ? 0 : mask[y * n + x]);
  for (let j = 0; j < D; j++) {
    for (let i = 0; i < D; i++) {
      const u = ((i + 0.5) / D) * 2 - 1; const v = ((j + 0.5) / D) * 2 - 1;
      const lu = u * c + v * s; const lv = -u * s + v * c;
      const tx = ((lu + 1) / 2) * n - 0.5; const ty = ((lv + 1) / 2) * n - 0.5;
      const x0 = Math.floor(tx); const y0 = Math.floor(ty); const fx = tx - x0; const fy = ty - y0;
      out[j * D + i] = (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
    }
  }
  return out;
}

// Pen pressure through a curve: curve -1..1 (above 0 a light touch already gives a lot), min is the floor.
export const pressureCurve = (p, curve = 0, min = 0) => min + (1 - min) * Math.pow(clamp01(p), 3 ** -curve);

// One dab's settings from the brush options o, the pen pressure, a random source and the stroke direction.
export function dabParams(o, pressure, rand = Math.random, dir = 0) {
  const k = pressureCurve(pressure, o.pCurve, o.pMin);
  const size = Math.max(0.5, o.size * (o.pSize ? k : 1) * (1 - (o.sizeJit || 0) * rand()));
  const soft = o.pSoft ? o.soft + (1 - o.soft) * (1 - k) : o.soft;
  const alpha = o.flow * (o.pFlow ? k : 1) * (o.pOpacity ? k : 1);
  const angle = ((o.angle || 0) * Math.PI) / 180 + (o.follow ? dir + Math.PI / 2 : 0) + (rand() * 2 - 1) * Math.PI * (o.angleJit || 0);
  const sr = Math.sqrt(rand()) * (o.scatter || 0) * size; const st = rand() * Math.PI * 2;
  return { size, soft: clamp01(soft), alpha: clamp01(alpha), angle, dx: Math.cos(st) * sr, dy: Math.sin(st) * sr, hue: (rand() * 2 - 1) * 180 * (o.hueJit || 0), val: (rand() * 2 - 1) * (o.valJit || 0) };
}

// Dab centres every gap pixels from last ({ x, y, rest }, rest = distance already covered since the last dab) to q.
export function spaceDabs(last, q, gap) {
  const dx = q.x - last.x; const dy = q.y - last.y; const d = Math.hypot(dx, dy);
  if (!d) return { pts: [], last, dir: 0 };
  const pts = []; let t = gap - last.rest;
  for (; t <= d; t += gap) pts.push({ x: last.x + (dx * t) / d, y: last.y + (dy * t) / d });
  return { pts, last: { x: q.x, y: q.y, rest: d - (t - gap) }, dir: Math.atan2(dy, dx) };
}

// The stabilizer: the brush follows the pen on a string; amount 0 (off) .. 1 (very smooth).
export const steady = (s, q, amount) => (amount > 0 ? { x: s.x + (q.x - s.x) * (1 - amount * 0.92), y: s.y + (q.y - s.y) * (1 - amount * 0.92) } : { x: q.x, y: q.y });

// A colour turned around the colour wheel (hue in degrees) and made lighter or darker (val -1..1).
export function shiftColor([r, g, b], hue, val) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const c = mx - mn;
  let h = !c ? 0 : mx === r ? ((g - b) / c) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4;
  h = (((h * 60 + hue) % 360) + 360) % 360;
  const v = clamp01(mx + val); const s = mx ? c / mx : 0; const C = v * s; const X = C * (1 - Math.abs(((h / 60) % 2) - 1)); const m = v - C;
  const [R, G, B] = h < 60 ? [C, X, 0] : h < 120 ? [X, C, 0] : h < 180 ? [0, C, X] : h < 240 ? [0, X, C] : h < 300 ? [X, 0, C] : [C, 0, X];
  return [Math.round((R + m) * 255), Math.round((G + m) * 255), Math.round((B + m) * 255)];
}

// The pixel brush modes, on img ({ width: D, height: D, data }) under a D×D mask, in place. amount 0..1 per dab.
// Smudge carries paint along in carry (a Float32Array D*D*4, filled from the first dab); returns the carry.
export function modeDab(img, mask, amount, mode, carry = null) {
  const d = img.data; const n = mask.length;
  if (mode === 'blur') {
    const D = img.width; const rad = Math.max(1, Math.round(D * 0.08));
    const ch = [0, 1, 2, 3].map((c) => { const f = new Float32Array(n); for (let i = 0; i < n; i++) f[i] = c === 3 ? d[i * 4 + 3] : d[i * 4 + c] * d[i * 4 + 3] / 255; return blurChannel(f, D, img.height, rad); });
    for (let i = 0; i < n; i++) {
      const t = mask[i] * amount; if (!t) continue;
      const a = ch[3][i]; const na = d[i * 4 + 3] + (a - d[i * 4 + 3]) * t;
      for (let c = 0; c < 3; c++) { const v = a > 0.5 ? (ch[c][i] * 255) / a : d[i * 4 + c]; d[i * 4 + c] += (v - d[i * 4 + c]) * t; }
      d[i * 4 + 3] = na;
    }
    return null;
  }
  if (mode === 'smudge') {
    if (!carry || carry.length !== n * 4) return Float32Array.from(d);
    for (let i = 0; i < n; i++) {
      const t = mask[i]; if (!t) continue;
      for (let c = 0; c < 4; c++) { const nv = d[i * 4 + c] + (carry[i * 4 + c] - d[i * 4 + c]) * t * amount; d[i * 4 + c] = nv; carry[i * 4 + c] += (d[i * 4 + c] - carry[i * 4 + c]) * t * (1 - amount * 0.9); }
    }
    return carry;
  }
  const up = mode === 'lighten';
  for (let i = 0; i < n; i++) {
    const t = mask[i] * amount * 0.3; if (!t) continue;
    for (let c = 0; c < 3; c++) d[i * 4 + c] = up ? d[i * 4 + c] + (255 - d[i * 4 + c]) * t : d[i * 4 + c] * (1 - t);
  }
  return null;
}
