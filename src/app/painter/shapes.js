// Vector shapes for the painter: a shape is a list of anchors { x, y, ix, iy, ox, oy } (the point and its in and
// out handles, all in picture pixels) joined by cubic curves, open or closed. Pure geometry, no browser needed.

const K = 0.5523; // handle length that makes four curves a circle
const pt = (x, y, ix = x, iy = y, ox = x, oy = y) => ({ x, y, ix, iy, ox, oy });

export function ellipsePts(cx, cy, rx, ry) {
  return [
    pt(cx + rx, cy, cx + rx, cy - ry * K, cx + rx, cy + ry * K),
    pt(cx, cy + ry, cx + rx * K, cy + ry, cx - rx * K, cy + ry),
    pt(cx - rx, cy, cx - rx, cy + ry * K, cx - rx, cy - ry * K),
    pt(cx, cy - ry, cx - rx * K, cy - ry, cx + rx * K, cy - ry),
  ];
}

export const rectPts = (x0, y0, x1, y1) => [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)];

// A leaf from its base to its tip. width is a share of the length, widest where along it (0..1), tip and base
// how round they are (0 = sharp).
export const LEAF = { width: 0.45, widest: 0.4, tip: 0, base: 0.3 };
export function leafPts(bx, by, tx, ty, o = LEAF) {
  const { width, widest, tip, base } = { ...LEAF, ...o };
  const L = Math.hypot(tx - bx, ty - by) || 1; const c = (tx - bx) / L; const s = (ty - by) / L;
  const w = (width * L) / 2; const p = widest * L;
  // Local x runs base to tip, y across.
  const at = (x, y) => [bx + x * c - y * s, by + x * s + y * c];
  const mk = (x, y, ix, iy, ox, oy) => { const [a, b] = at(x, y); const [c1, d1] = at(ix, iy); const [e, f] = at(ox, oy); return pt(a, b, c1, d1, e, f); };
  return [
    mk(0, 0, 0, -base * w * 0.8, 0, base * w * 0.8),
    mk(p, w, p * (1 - K), w, p + (L - p) * K, w),
    mk(L, 0, L, tip * w * 0.8, L, -tip * w * 0.8),
    mk(p, -w, p + (L - p) * K, -w, p * (1 - K), -w),
  ];
}

// Drops points that add nothing (Ramer-Douglas-Peucker), eps in pixels.
export function simplify(points, eps) {
  if (points.length < 3) return points.slice();
  const keep = new Uint8Array(points.length); keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); const A = points[a]; const B = points[b];
    const dx = B.x - A.x; const dy = B.y - A.y; const len = Math.hypot(dx, dy) || 1;
    let far = -1; let best = eps;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((points[i].x - A.x) * dy - (points[i].y - A.y) * dx) / len;
      if (d > best) { best = d; far = i; }
    }
    if (far > 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  return points.filter((_, i) => keep[i]);
}

// A freehand line made into smooth curves through fewer points.
export function smoothPts(points, eps = 2, closed = false) {
  const p = simplify(points, eps); const n = p.length;
  return p.map((q, i) => {
    const prev = p[closed ? (i - 1 + n) % n : Math.max(0, i - 1)]; const next = p[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const tx = (next.x - prev.x) / 6; const ty = (next.y - prev.y) / 6;
    return pt(q.x, q.y, q.x - tx, q.y - ty, q.x + tx, q.y + ty);
  });
}

// Every coordinate through the 2D matrix [a, b, c, d, e, f] (x' = a x + c y + e, y' = b x + d y + f).
export function transformPts(pts, [a, b, c, d, e, f]) {
  const m = (x, y) => [a * x + c * y + e, b * x + d * y + f];
  return pts.map((p) => { const [x, y] = m(p.x, p.y); const [ix, iy] = m(p.ix, p.iy); const [ox, oy] = m(p.ox, p.oy); return { ...p, x, y, ix, iy, ox, oy }; });
}
export const moveM = (dx, dy) => [1, 0, 0, 1, dx, dy];
export const scaleM = (sx, sy, cx, cy) => [sx, 0, 0, sy, cx - sx * cx, cy - sy * cy];
export function rotateM(t, cx, cy) {
  const c = Math.cos(t); const s = Math.sin(t);
  return [c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy];
}

// Box around anchors and handles (the curve always stays inside it).
export function bounds(pts) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const p of pts) for (const [x, y] of [[p.x, p.y], [p.ix, p.iy], [p.ox, p.oy]]) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  return { x0, y0, x1, y1 };
}

// The path as drawing steps: ['M', x, y] then ['C', ox, oy, ix, iy, x, y]..., and ['Z'] when closed.
export function pathOps(pts, closed) {
  if (!pts.length) return [];
  const ops = [['M', pts[0].x, pts[0].y]];
  const seg = (a, b) => ops.push(['C', a.ox, a.oy, b.ix, b.iy, b.x, b.y]);
  for (let i = 1; i < pts.length; i++) seg(pts[i - 1], pts[i]);
  if (closed && pts.length > 1) { seg(pts[pts.length - 1], pts[0]); ops.push(['Z']); }
  return ops;
}
