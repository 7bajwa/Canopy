// The painter's saved document: layers (pixels as PNG data URLs), shapes, adjustments, sizes and names, as plain
// JSON kept inside the plant file. normState checks one read back from a file before the painter uses it.
import { ADJ } from './ops.js';

export const BLEND_IDS = ['normal', 'multiply', 'screen', 'overlay'];
export const STYLE = { fill: 'solid', a: '#4a8a22', b: '#c6e07a', bClear: false, angle: 90, sw: 0, sc: '#1d3510' };
const FILLS = ['solid', 'linear', 'radial', 'none'];

const num = (v, lo, hi, d) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, +v)) : d);
const hex = (v, d) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : d);
// Only pictures inside the file itself: a saved document never makes the painter fetch from anywhere.
const dataUrl = (u) => (typeof u === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(u) ? u : null);
const point = (p) => {
  const q = {}; for (const k of ['x', 'y', 'ix', 'iy', 'ox', 'oy']) { q[k] = +p?.[k]; if (!Number.isFinite(q[k])) return null; }
  return q;
};

function shape(s) {
  if (!s || !Array.isArray(s.pts)) return null;
  const pts = s.pts.slice(0, 20000).map(point); if (!pts.length || pts.includes(null)) return null;
  const st = s.style || {};
  const style = {
    fill: FILLS.includes(st.fill) ? st.fill : STYLE.fill, a: hex(st.a, STYLE.a), b: hex(st.b, STYLE.b), bClear: !!st.bClear,
    angle: num(st.angle, -180, 180, STYLE.angle), sw: num(st.sw, 0, 100, 0), sc: hex(st.sc, STYLE.sc),
  };
  const f = s.leaf; const leaf = f && ['bx', 'by', 'tx', 'ty'].every((k) => Number.isFinite(+f[k])) ? { bx: +f.bx, by: +f.by, tx: +f.tx, ty: +f.ty } : null;
  return { pts, closed: !!s.closed, style, leaf };
}

// A clean copy of a saved document, or null when it isn't one.
export function normState(s) {
  if (!s || typeof s !== 'object' || !Array.isArray(s.layers) || !s.layers.length) return null;
  const size = (n) => Math.max(1, Math.min(4096, Math.round(+n) || 1024));
  const layers = s.layers.slice(0, 100).filter((l) => l && typeof l === 'object').map((l) => {
    const kind = l.kind === 'shape' ? 'shape' : 'pixel'; const adj = { ...ADJ };
    for (const [k, d] of Object.entries(ADJ)) if (l.adj && k in l.adj) adj[k] = typeof d === 'boolean' ? !!l.adj[k] : num(l.adj[k], -1e3, 1e3, d);
    return {
      name: String(l.name ?? 'Layer').slice(0, 80) || 'Layer', kind, visible: l.visible !== false, opacity: num(l.opacity, 0, 1, 1),
      blend: BLEND_IDS.includes(l.blend) ? l.blend : 'normal', adj, mask: dataUrl(l.mask),
      png: kind === 'pixel' ? dataUrl(l.png) : null, shapes: kind === 'shape' && Array.isArray(l.shapes) ? l.shapes.map(shape).filter(Boolean) : [],
    };
  });
  if (!layers.length) return null;
  return { v: 1, W: size(s.W), H: size(s.H), active: Math.min(layers.length - 1, Math.max(0, Math.round(+s.active) || 0)), layers };
}
