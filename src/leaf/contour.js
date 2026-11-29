// Finds cutouts by tracing the opacity: each island's outline (and, if asked, its holes) cut down to a chosen number
// of points, with a row of points along the leaf's middle that follows its vein. Plain { width, height, data } images.
import { meshAs } from './cutout.js';

// Distance from every pixel to the nearest pixel of the other kind (chamfer 3-4, in pixels).
function distance(mask, w, h, toOutside) {
  const BIG = 1e9;
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = (mask[i] === 1) === toOutside ? BIG : 0;
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? (toOutside ? 0 : BIG) : d[y * w + x]);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!d[i]) continue;
      d[i] = Math.min(d[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.4142, at(x + 1, y - 1) + 1.4142);
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (!d[i]) continue;
      d[i] = Math.min(d[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.4142, at(x - 1, y + 1) + 1.4142);
    }
  }
  return d;
}

// Every boundary of a mask as closed loops of pixel corners, clockwise on screen around what's inside
// (outlines one way, holes the other). Diagonal touches stay joined, matching 8-connected islands.
export function traceLoops(mask, w, h) {
  const inside = (x, y) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
  const out = new Map();
  const key = (x, y) => y * (w + 1) + x;
  const add = (ax, ay, bx, by) => { const k = key(ax, ay); (out.get(k) || out.set(k, []).get(k)).push([ax, ay, bx, by]); };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!inside(x, y)) continue;
      if (!inside(x, y - 1)) add(x, y, x + 1, y);
      if (!inside(x + 1, y)) add(x + 1, y, x + 1, y + 1);
      if (!inside(x, y + 1)) add(x + 1, y + 1, x, y + 1);
      if (!inside(x - 1, y)) add(x, y + 1, x, y);
    }
  }
  const loops = [];
  for (const list of out.values()) {
    while (list.length) {
      let e = list.pop();
      const loop = [];
      for (;;) {
        loop.push([e[0], e[1]]);
        const next = out.get(key(e[2], e[3]));
        if (!next?.length) break;
        let pick = 0;
        if (next.length > 1) {
          // At a pinch point take the right turn, which keeps diagonal pixels in one loop.
          const dx = e[2] - e[0]; const dy = e[3] - e[1];
          pick = Math.max(0, next.findIndex((n) => n[2] - n[0] === -dy && n[3] - n[1] === dx));
        }
        e = next.splice(pick, 1)[0];
      }
      if (loop.length >= 4) loops.push(loop);
    }
  }
  return loops;
}

const area = (loop) => { let s = 0; for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) s += (loop[j][0] - loop[i][0]) * (loop[j][1] + loop[i][1]); return s / 2; };

function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a]; const [bx, by] = pts[b];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    let far = -1; let best = tol;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / len;
      if (d > best) { best = d; far = i; }
    }
    if (far >= 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

const shoelace = (p) => { let s = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += p[j][0] * p[i][1] - p[i][0] * p[j][1]; return s / 2; };

// A closed pixel loop cut down to exactly n points: the stairs go first, then the point that changes the shape
// least, again and again. The kept points then step out (grow 1) or in (grow -1) just enough that the straight
// edges still cover every pixel they skipped, so the outline never cuts into the leaf (nor a hole into it).
export function reduceLoop(loop, n, grow = 1) {
  n = Math.max(3, Math.round(n));
  let far = 0; let best = -1;
  for (let i = 0; i < loop.length; i++) { const d = Math.hypot(loop[i][0] - loop[0][0], loop[i][1] - loop[0][1]); if (d > best) { best = d; far = i; } }
  const pts = [...simplify(loop.slice(0, far + 1), 0.5), ...simplify([...loop.slice(far), loop[0]], 0.5).slice(1, -1)];
  const m = pts.length;
  if (m < 3) return pts;
  const prev = Int32Array.from({ length: m }, (_, i) => (i + m - 1) % m);
  const next = Int32Array.from({ length: m }, (_, i) => (i + 1) % m);
  const alive = new Uint8Array(m).fill(1);
  const tri = (i) => { const a = pts[prev[i]]; const b = pts[i]; const c = pts[next[i]]; return Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])); };
  const cost = Float64Array.from({ length: m }, (_, i) => tri(i));
  for (let left = m; left > n; left--) {
    let k = -1; let low = Infinity;
    for (let i = 0; i < m; i++) if (alive[i] && cost[i] < low) { low = cost[i]; k = i; }
    alive[k] = 0;
    const a = prev[k]; const b = next[k]; next[a] = b; prev[b] = a;
    cost[a] = tri(a); cost[b] = tri(b);
  }
  const idx = []; for (let i = 0; i < m; i++) if (alive[i]) idx.push(i);
  const K = idx.length; const s = (Math.sign(shoelace(pts)) || 1) * grow;
  const normal = []; const dev = new Float64Array(K); const lens = new Float64Array(K);
  for (let e = 0; e < K; e++) {
    const a = pts[idx[e]]; const b = pts[idx[(e + 1) % K]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; lens[e] = len;
    const nx = (s * (b[1] - a[1])) / len; const ny = (-s * (b[0] - a[0])) / len;
    normal.push([nx, ny]);
    for (let j = (idx[e] + 1) % m; j !== idx[(e + 1) % K]; j = (j + 1) % m) dev[e] = Math.max(dev[e], (pts[j][0] - a[0]) * nx + (pts[j][1] - a[1]) * ny);
  }
  let out = idx.map((i, v) => {
    const p = normal[(v + K - 1) % K]; const q = normal[v];
    const bx = p[0] + q[0]; const by = p[1] + q[1]; const bl = Math.hypot(bx, by) || 1;
    const cos = Math.max(0.5, (bx * p[0] + by * p[1]) / bl);
    // Capped by the edges' length, so a lone spike doesn't blow the outline up.
    const d = Math.min(0.3 * Math.min(lens[(v + K - 1) % K], lens[v]), Math.max(dev[(v + K - 1) % K], dev[v])) / cos;
    return [pts[i][0] + (bx / bl) * d, pts[i][1] + (by / bl) * d];
  });
  // Too few corners for n (a plain shape): the longest edges are split.
  while (out.length < n) {
    let e = 0; let L = -1;
    out.forEach((p, i) => { const q = out[(i + 1) % out.length]; const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d > L) { L = d; e = i; } });
    const p = out[e]; const q = out[(e + 1) % out.length];
    out = [...out.slice(0, e + 1), [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], ...out.slice(e + 1)];
  }
  return out;
}

// Points along a leaf's middle from base to tip, `count` of them evenly along it. Each sits on the cross-section
// there: where the vein shows (a thin line lighter or darker than the leaf beside it, near the middle), else in the
// middle of the cross-section; then they are eased toward their neighbours so the line runs smoothly.
// inside(x, y) and lum(x, y) read the picture (lum may be null); step is the sampling distance.
export function layMidline(inside, lum, base, tip, count, step = 1) {
  const L = Math.hypot(tip[0] - base[0], tip[1] - base[1]);
  count = Math.max(0, Math.round(count));
  if (!count || L < step * 2) return [];
  const u = [(tip[0] - base[0]) / L, (tip[1] - base[1]) / L]; const v = [-u[1], u[0]];
  const offs = []; const qs = [];
  for (let k = 1; k <= count; k++) {
    const q = [base[0] + (u[0] * L * k) / (count + 1), base[1] + (u[1] * L * k) / (count + 1)];
    const at = (r) => [q[0] + v[0] * r, q[1] + v[1] * r];
    const inn = (r) => inside(...at(r));
    let o0 = null;
    for (let r = 0; r <= L; r += step) { if (inn(r)) { o0 = r; break; } if (inn(-r)) { o0 = -r; break; } }
    qs.push(q);
    if (o0 === null) { offs.push(null); continue; }
    let a = o0; let b = o0;
    while (a - step >= -L && inn(a - step)) a -= step;
    while (b + step <= L && inn(b + step)) b += step;
    let off = (a + b) / 2;
    const n = Math.round((b - a) / step) + 1;
    if (lum && n >= 7) {
      const raw = Array.from({ length: n }, (_, i) => lum(...at(a + i * step)));
      const prof = raw.map((x, i) => (raw[Math.max(0, i - 1)] + 2 * x + raw[Math.min(n - 1, i + 1)]) / 4);
      const sum = [0]; for (const x of prof) sum.push(sum.at(-1) + x);
      const win = Math.max(2, Math.round(n / 6)); const mid = (n - 1) / 2; const sig = n / 5;
      let top = 0; let pick = -1;
      for (let i = Math.ceil(n * 0.15); i <= Math.floor(n * 0.85); i++) {
        const lo = Math.max(0, i - win); const hi = Math.min(n, i + win + 1);
        const score = Math.abs(prof[i] - (sum[hi] - sum[lo]) / (hi - lo)) * Math.exp(-(((i - mid) / sig) ** 2) / 2);
        if (score > top) { top = score; pick = i; }
      }
      if (top > 3) off = a + pick * step;
    }
    offs.push(off);
  }
  const eased = offs.map((o, k) => (o === null ? null : ((offs[k - 1] ?? o) + 2 * o + (offs[k + 1] ?? o)) / 4));
  return eased.map((o, k) => (o === null ? null : [qs[k][0] + v[0] * o, qs[k][1] + v[1] * o])).filter(Boolean);
}

// Inner points that sit clear of the outline and holes; the rest go.
function clearOf(pts, outline, holes, gap) {
  const loops = [outline, ...holes];
  return pts.filter((p) => inPoly(outline, p[0], p[1]) && !holes.some((h) => inPoly(h, p[0], p[1])) && loops.every((l) => edgeDist(l, p[0], p[1]) >= gap));
}

const medianEdge = (poly) => { const e = poly.map((p, i) => { const q = poly[(i + 1) % poly.length]; return Math.hypot(q[0] - p[0], q[1] - p[1]); }).sort((a, b) => a - b); return e[e.length >> 1] || 1; };

// Lays a cutout's middle points again from its pivot (basePx) and tip, inside its own outline. Its first midPts
// inner points are the middle ones; they are replaced by `count` new ones and any other inner points stay.
export function relayMidline(img, cut, o = {}) {
  const count = Math.round(o.inner ?? cut.midPts ?? 0);
  const L = Math.hypot(cut.tipPx[0] - cut.basePx[0], cut.tipPx[1] - cut.basePx[1]);
  const holes = cut.holesPx || [];
  const inside = (x, y) => inPoly(cut.outlinePx, x, y) && !holes.some((h) => inPoly(h, x, y));
  const W = img?.width || 0; const H = img?.height || 0; const d = img?.data;
  const lum = o.veins === false || !d?.length ? null : (x, y) => {
    const i = (Math.min(H - 1, Math.max(0, Math.floor(y))) * W + Math.min(W - 1, Math.max(0, Math.floor(x)))) * 4;
    return d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
  };
  const mid = layMidline(inside, lum, cut.basePx, cut.tipPx, count, Math.max(1, L / 200));
  const keep = clearOf(mid, cut.outlinePx, holes, Math.min(medianEdge(cut.outlinePx), L / (count + 1)) * 0.3);
  const rest = (cut.innerPx || []).slice(cut.midPts || 0);
  return { ...cut, innerPx: [...keep, ...rest], midPts: keep.length, faces: null, deform: undefined };
}

// Islands of opaque pixels, 8-connected, as label numbers with their bounds and size.
function islands(mask, w, h) {
  const label = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  const found = [];
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || label[s]) continue;
    const id = found.length + 1;
    const g = { id, area: 0, x0: w, y0: h, x1: 0, y1: 0, sx: 0, sy: 0, sxx: 0, syy: 0, sxy: 0 };
    let top = 0;
    stack[top++] = s; label[s] = id;
    while (top) {
      const i = stack[--top];
      const x = i % w; const y = (i / w) | 0;
      g.area++; g.sx += x; g.sy += y; g.sxx += x * x; g.syy += y * y; g.sxy += x * y;
      if (x < g.x0) g.x0 = x; if (x > g.x1) g.x1 = x; if (y < g.y0) g.y0 = y; if (y > g.y1) g.y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx; const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (mask[j] && !label[j]) { label[j] = id; stack[top++] = j; }
        }
      }
    }
    found.push(g);
  }
  return { label, found };
}

const inPoly = (poly, x, y) => {
  let on = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[i]; const [bx, by] = poly[j];
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) on = !on;
  }
  return on;
};

// The leaf's main line in its own box: straight up (base at the bottom), across (base on the left), or along its
// longest direction (auto: base at the lower end, or for a leaf lying flat at its wider end).
function axisOf(own, bw, bh, mode) {
  let n = 0; let sx = 0; let sy = 0; let sxx = 0; let syy = 0; let sxy = 0;
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (own[y * bw + x]) { const px = x + 0.5; const py = y + 0.5; n++; sx += px; sy += py; sxx += px * px; syy += py * py; sxy += px * py; }
  const cx = sx / n; const cy = sy / n;
  let u = mode === 'horizontal' ? [1, 0] : [0, -1];
  if (mode === 'auto') {
    const a = 0.5 * Math.atan2(2 * (sxy / n - cx * cy), sxx / n - cx * cx - (syy / n - cy * cy));
    u = [Math.cos(a), Math.sin(a)];
    if (u[1] > 0) u = [-u[0], -u[1]];
  }
  const v = [-u[1], u[0]];
  let t0 = Infinity; let t1 = -Infinity;
  const each = (fn) => { for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (own[y * bw + x]) fn((x + 0.5 - cx) * u[0] + (y + 0.5 - cy) * u[1], (x + 0.5 - cx) * v[0] + (y + 0.5 - cy) * v[1]); };
  each((t) => { t0 = Math.min(t0, t); t1 = Math.max(t1, t); });
  const edge = Math.max(1, (t1 - t0) * 0.04);
  let na = 0; let nb = 0; let pa = 0; let pb = 0; let ea = 0; let eb = 0;
  each((t, p) => {
    if (t <= t0 + edge) { pa += p; ea++; }
    if (t >= t1 - edge) { pb += p; eb++; }
    if (t < t0 + (t1 - t0) * 0.25) na++; else if (t > t1 - (t1 - t0) * 0.25) nb++;
  });
  const at = (t, p) => [cx + u[0] * t + v[0] * p, cy + u[1] * t + v[1] * p];
  let base = at(t0, pa / ea); let tip = at(t1, pb / eb);
  // Lying flat: the narrower end is the tip.
  if (mode === 'auto' && Math.abs(u[1]) < Math.abs(u[0]) * 0.25 && na < nb) [base, tip] = [tip, base];
  return { base, tip };
}

// Finds the leaves by their opacity. The picture is first shrunk to at most maxSize pixels across, which is
// plenty for outlines of a few dozen points and keeps a large picture quick. Each leaf gets `outer` outline
// points, a pivot and tip along `axis` ('vertical', 'horizontal' or 'auto'), `inner` points along its middle
// (following the vein with veins on) and, with holes on, its holes of at least holeArea px² with holePts points each.
export function contourCutouts(img, o = {}) {
  const { threshold = 0.5, padding = 2, outer = 24, inner = 6, holes = false, holePts = 8, holeArea = 400, minArea = 64, axis = 'vertical', veins = true, maxSize = 512 } = o;
  const W = img.width; const H = img.height; const src = img.data;
  const sc = Math.min(1, maxSize / Math.max(W, H));
  const w = Math.max(1, Math.round(W * sc)); const h = Math.max(1, Math.round(H * sc));
  const fx = W / w; const fy = H / h;
  // A small pixel is opaque when any of its picture pixels is, so a shrunk outline still covers the leaf.
  const amax = new Uint8Array(w * h); const lum = new Float32Array(w * h); const cnt = new Uint32Array(w * h);
  const col = Int32Array.from({ length: W }, (_, x) => Math.min(w - 1, Math.floor(x / fx)));
  for (let y = 0; y < H; y++) {
    const row = Math.min(h - 1, Math.floor(y / fy)) * w;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4; const t = row + col[x];
      if (src[i + 3] > amax[t]) amax[t] = src[i + 3];
      lum[t] += src[i] * 0.299 + src[i + 1] * 0.587 + src[i + 2] * 0.114; cnt[t]++;
    }
  }
  for (let t = 0; t < lum.length; t++) lum[t] /= cnt[t] || 1;
  let mask = new Uint8Array(w * h);
  const cut = Math.max(1, threshold * 255);
  for (let i = 0; i < mask.length; i++) mask[i] = amax[i] >= cut ? 1 : 0;
  // Padding grows the opaque area, so the outline never cuts into the leaf.
  const pad = padding / fx;
  if (pad > 0) {
    const d = distance(mask, w, h, false);
    mask = mask.map((v, i) => (v || d[i] <= pad ? 1 : 0));
  }
  const { label, found } = islands(mask, w, h);
  const area2 = fx * fy;
  const toPx = (bx, by) => (pts) => pts.map(([x, y]) => [Math.min(W, Math.max(0, (x + bx) * fx)), Math.min(H, Math.max(0, (y + by) * fy))]);
  const cutouts = [];
  for (const g of found) {
    if (g.area * area2 < minArea) continue;
    // Work in the island's own box, with a clear border so every loop closes.
    const bx = g.x0 - 1; const by = g.y0 - 1; const bw = g.x1 - g.x0 + 3; const bh = g.y1 - g.y0 + 3;
    const own = new Uint8Array(bw * bh);
    for (let y = g.y0; y <= g.y1; y++) for (let x = g.x0; x <= g.x1; x++) if (label[y * w + x] === g.id) own[(y - by) * bw + (x - bx)] = 1;
    const loops = traceLoops(own, bw, bh).map((l) => ({ l, a: area(l) })).sort((p, q) => Math.abs(q.a) - Math.abs(p.a));
    if (!loops.length) continue;
    const shift = toPx(bx, by);
    const outline = shift(reduceLoop(loops[0].l, outer, 1));
    const holesPx = !holes ? [] : loops.slice(1).filter((x) => Math.sign(x.a) !== Math.sign(loops[0].a) && Math.abs(x.a) * area2 >= holeArea)
      .map((x) => shift(reduceLoop(x.l, holePts, -1))).filter((x) => x.length >= 3);
    const ax = axisOf(own, bw, bh, axis);
    const [basePx, tipPx] = shift([ax.base, ax.tip]);
    const look = (x, y) => { const X = Math.floor(x); const Y = Math.floor(y); return X >= 0 && Y >= 0 && X < bw && Y < bh ? Y * bw + X : -1; };
    const insideBox = (x, y) => { const i = look(x, y); return i >= 0 && own[i] === 1; };
    const lumBox = veins ? (x, y) => { const i = look(x, y); return i < 0 ? 0 : lum[(Math.floor(i / bw) + by) * w + (i % bw) + bx]; } : null;
    const mid = shift(layMidline(insideBox, lumBox, ax.base, ax.tip, inner, 1));
    const L = Math.hypot(tipPx[0] - basePx[0], tipPx[1] - basePx[1]);
    const innerPx = clearOf(mid, outline, holesPx, Math.min(medianEdge(outline), L / (inner + 1)) * 0.3);
    cutouts.push({ name: '', basePx, tipPx, outlinePx: outline, innerPx, midPts: innerPx.length, holesPx, sprouts: [], auto: true, meshMode: 'mixed', top: g.y0, left: g.x0 });
  }
  cutouts.sort((p, q) => p.top - q.top || p.left - q.left);
  return cutouts.map(({ top, left, ...c }, i) => meshAs({ ...c, name: `Leaf ${i + 1}` }, W, H));
}

const edgeDist = (poly, x, y) => {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]; const b = poly[(i + 1) % poly.length];
    const dx = b[0] - a[0]; const dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t));
  }
  return best;
};

// Detects one cutout again with new settings: only the picture inside its outline (and a little around it) counts,
// and the biggest leaf found there becomes its new shape. Its id, name, pivot, sprouts and LODs stay. Null if none.
export function redetectCutout(img, cut, o = {}) {
  const margin = 8;
  const pad = Math.ceil(margin + Math.max(0, o.padding ?? 2) + 2);
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const [x, y] of cut.outlinePx) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  x0 = Math.max(0, Math.floor(x0) - pad); y0 = Math.max(0, Math.floor(y0) - pad);
  x1 = Math.min(img.width, Math.ceil(x1) + pad); y1 = Math.min(img.height, Math.ceil(y1) + pad);
  const w = x1 - x0; const h = y1 - y0;
  if (w < 2 || h < 2) return null;
  // Work on the cutout's own box, so a big atlas stays quick.
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + x0 + 0.5; const py = y + y0 + 0.5; const s = ((y + y0) * img.width + x + x0) * 4; const d = (y * w + x) * 4;
      data[d] = img.data[s]; data[d + 1] = img.data[s + 1]; data[d + 2] = img.data[s + 2];
      data[d + 3] = inPoly(cut.outlinePx, px, py) || edgeDist(cut.outlinePx, px, py) < margin ? img.data[s + 3] : 0;
    }
  }
  const found = contourCutouts({ width: w, height: h, data }, o);
  if (!found.length) return null;
  const size = (c) => Math.abs(c.outlinePx.reduce((s, p, i, a) => { const q = a[(i + 1) % a.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0));
  const best = found.reduce((a, b) => (size(b) > size(a) ? b : a));
  const shift = (pts) => pts.map(([x, y]) => [x + x0, y + y0]);
  // The middle is laid again from this cutout's own pivot and tip, which stay.
  return meshAs(relayMidline(img, {
    ...cut, outlinePx: shift(best.outlinePx), innerPx: [], midPts: 0, holesPx: best.holesPx.map(shift),
    faces: null, deform: undefined, auto: true, meshMode: cut.meshMode || 'mixed',
  }, { inner: 6, ...o }), img.width, img.height);
}
