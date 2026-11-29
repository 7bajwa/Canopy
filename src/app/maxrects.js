// MaxRects packing (best short side fit) of boxes on a sheet `aspect` wide and 1 high, at the largest scale that
// still fits. Each box may offer several turns; boxes with a fixed scale keep it, the others share one factor times
// their own relative scale (rel, 1 when not given), so they keep their sizes next to each other. Taken areas (pieces left where they are) are kept free of new boxes.

// One pass at scale k: where each box goes, or null when one does not fit.
function fitAt(boxes, k, { pad, aspect, taken }) {
  let free = [{ x: pad / 2, y: pad / 2, w: aspect - pad, h: 1 - pad }];
  const cut = (r) => {
    const next = [];
    for (const f of free) {
      if (r.x >= f.x + f.w || r.x + r.w <= f.x || r.y >= f.y + f.h || r.y + r.h <= f.y) { next.push(f); continue; }
      if (r.x > f.x) next.push({ x: f.x, y: f.y, w: r.x - f.x, h: f.h });
      if (r.x + r.w < f.x + f.w) next.push({ x: r.x + r.w, y: f.y, w: f.x + f.w - r.x - r.w, h: f.h });
      if (r.y > f.y) next.push({ x: f.x, y: f.y, w: f.w, h: r.y - f.y });
      if (r.y + r.h < f.y + f.h) next.push({ x: f.x, y: r.y + r.h, w: f.w, h: f.y + f.h - r.y - r.h });
    }
    // Drop free areas that sit inside another one.
    free = next.filter((a, i) => a.w > 1e-9 && a.h > 1e-9 && !next.some((b, j) => j !== i && b.x <= a.x && b.y <= a.y && b.x + b.w >= a.x + a.w && b.y + b.h >= a.y + a.h && (j < i || b.w * b.h > a.w * a.h)));
  };
  for (const t of taken) cut({ x: t.x - pad / 2, y: t.y - pad / 2, w: t.w + pad, h: t.h + pad });
  const scaleOf = (b) => b.k ?? k * (b.rel ?? 1);
  const order = boxes.map((b, i) => i).sort((i, j) => Math.max(...boxes[j].turns.map((t) => Math.max(t.w, t.h))) * scaleOf(boxes[j]) - Math.max(...boxes[i].turns.map((t) => Math.max(t.w, t.h))) * scaleOf(boxes[i]));
  const out = new Array(boxes.length);
  for (const i of order) {
    const b = boxes[i]; const s = scaleOf(b);
    let best = null;
    for (let ti = 0; ti < b.turns.length; ti++) {
      const w = b.turns[ti].w * s + pad; const h = b.turns[ti].h * s + pad;
      for (const f of free) {
        if (w > f.w + 1e-12 || h > f.h + 1e-12) continue;
        const score = Math.min(f.w - w, f.h - h); const tie = Math.max(f.w - w, f.h - h);
        if (!best || score < best.score - 1e-12 || (Math.abs(score - best.score) <= 1e-12 && tie < best.tie)) best = { score, tie, x: f.x, y: f.y, w, h, ti };
      }
    }
    if (!best) return null;
    cut(best);
    out[i] = { x: best.x + pad / 2, y: best.y + pad / 2, turn: best.ti, k: s };
  }
  return out;
}

// boxes: [{ turns: [{ w, h }], k?, rel? }] in source units; taken: [{ x, y, w, h }] on the sheet.
// Returns [{ x, y, turn, k }] (top-left corner on the sheet, which turn, the scale) or null when nothing fits.
export function maxRects(boxes, { pad = 0.01, aspect = 1, taken = [] } = {}) {
  if (!boxes.length) return [];
  const o = { pad, aspect, taken };
  if (boxes.every((b) => b.k != null)) return fitAt(boxes, 1, o);
  const side = Math.max(...boxes.filter((b) => b.k == null).flatMap((b) => b.turns.map((t) => Math.max(t.w, t.h) * (b.rel ?? 1))));
  let lo = 0; let hi = Math.max(1, aspect) / Math.max(side, 1e-9);
  let at = null;
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) / 2; const r = fitAt(boxes, mid, o);
    if (r) { lo = mid; at = r; } else hi = mid;
  }
  return at;
}
