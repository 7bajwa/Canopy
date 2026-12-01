// The painter: a full-screen picture editor with layers, brushes, fills, gradients, selections, vector shapes
// (curves that stay editable until rasterized) and per-layer adjustments. openPainter() is the only entry; Save and
// Apply hand back the flattened picture as a PNG data URL plus the layered document (state), which reopens editable.
import { el, numberField, checkField, selectField } from './fields.js';
import { openColor, closeColor, hexToRgb, rgbToHex } from './colorpop.js';
import { ADJ, adjPlain, applyAdjust, floodMask } from './painter/ops.js';
import * as S from './painter/shapes.js';
import * as B from './painter/brush.js';
import { zoomAround, clampView, wheelIntent } from './painter/view.js';
import { normState, STYLE } from './painter/doc.js';

let open = null;

// image: the flattened picture (URL) to start from; state: a document from an earlier onSave/onApply, which wins.
// onApply(dataUrl, state) saves and closes; onSave(dataUrl, state) saves and stays open.
export function openPainter({ title = 'Paint', width = 1024, height = 1024, image = null, state = null, onApply, onSave } = {}) {
  open?.close(true);
  open = makePainter({ title, width, height, image, state, onApply, onSave });
  return open;
}

const ICON = {
  brush: '<path d="M4 20c2.5 0 4.5-1.2 4.5-3.3a2.2 2.2 0 0 0-4.4 0c0 1.4-.6 2.6-.1 3.3z"/><path d="M8 15.5 19.5 4a1.6 1.6 0 0 1 2.3 2.3L10.2 17.8"/>',
  eraser: '<path d="M3.5 15.5 13 6l6 6-7 7H7.5z"/><path d="M9 9.5l6 6M12 19h9"/>',
  fill: '<path d="M4 11 11 4l7 7-7 7z"/><path d="M4 11h14"/><path d="M20.5 14.5s1.5 2 1.5 3a1.5 1.5 0 0 1-3 0c0-1 1.5-3 1.5-3z"/>',
  gradient: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 4v16M12 4v16M16 4v16" opacity=".35"/><path d="M4 20 20 4"/>',
  select: '<rect x="4" y="5" width="16" height="14" rx="1" stroke-dasharray="3 2.4"/>',
  move: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>',
  shape: '<path d="M4 19C3 9 14 3 20 5c1 7-6 15-16 14z"/><path d="M4 19 15 9"/>',
  edit: '<path d="M5 3l12 7-5.5 1.5L9 17z"/><rect x="15" y="15" width="5" height="5"/>',
  picker: '<path d="M14.5 3.5l6 6-2.5 2.5-6-6z"/><path d="M13 7.5l-8 8V19h3.5l8-8"/>',
  hand: '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11M11 10.5V4a1.5 1.5 0 0 1 3 0v7M14 10.5V5.5a1.5 1.5 0 0 1 3 0V12M17 11a1.5 1.5 0 0 1 3 0v3c0 4-2.7 7-6.5 7-2.6 0-4.2-1.2-5.6-3.4L4 13.2a1.5 1.5 0 0 1 2.5-1.7L8 13"/>',
};
const TOOLS = [
  ['brush', 'Brush (B)', 'Paint with a soft or hard brush. A pen\'s pressure can change size and strength.'],
  ['eraser', 'Eraser (E)', 'Rub out paint on the layer.'],
  ['fill', 'Fill (F)', 'Fill the area of similar colour you click. "Fill all" fills the whole layer or selection.'],
  ['gradient', 'Gradient (G)', 'Drag to lay a gradient from the first colour to the second.'],
  ['shape', 'Shape (U)', 'Draw shapes made of curves: ellipse, box, freehand, pen or leaf. They stay editable.'],
  ['edit', 'Edit shape (A)', 'Pick a shape to move its points and handles, or move, scale and turn it. Double click a point to make it sharp or round.'],
  ['select', 'Select (M)', 'Mark an area: painting, fills and moves then stay inside it.'],
  ['move', 'Move (V)', 'Drag to move the layer, or the selected pixels.'],
  ['picker', 'Pick colour (I)', 'Click the picture to take its colour. Alt+click does this with any tool.'],
  ['hand', 'Hand (H)', 'Drag to move around the picture. Any tool: middle or right drag, or hold Space; two fingers on a touch screen.'],
];
const KEYS = { b: 'brush', e: 'eraser', f: 'fill', g: 'gradient', u: 'shape', a: 'edit', m: 'select', v: 'move', i: 'picker', h: 'hand' };
const BLENDS = [['normal', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay']];
// Brush and eraser: soft = how much of the edge fades; flow = paint per dab (builds up), opacity = the most a
// stroke can reach; spacing is a share of the size; the p* switches let pen pressure change size, opacity, flow and
// softness through the curve and minimum; scatter and the *Jit settings vary each dab.
const BRUSH = {
  tip: 'round', size: 24, soft: 0.3, opacity: 1, flow: 0.7, spacing: 0.1, smooth: 0, angle: 0, follow: false, mode: 'paint', tipInvert: false,
  pSize: true, pOpacity: false, pFlow: false, pSoft: false, pCurve: 0, pMin: 0.1,
  scatter: 0, sizeJit: 0, angleJit: 0, hueJit: 0, valJit: 0,
};
const DEF = {
  brush: { ...BRUSH },
  eraser: { ...BRUSH, size: 40, soft: 0.2, flow: 1 },
  fill: { tol: 32, all: true }, gradient: { type: 'linear', clear: false, opacity: 1 }, select: { mode: 'rect' },
  shape: { kind: 'ellipse', closed: true }, leaf: { ...S.LEAF },
  style: { ...STYLE }, dock: { edit: true, adjust: false },
};
const loadOpt = () => { try { const o = JSON.parse(localStorage.getItem('canopy-painter') || '{}'); return Object.fromEntries(Object.entries(DEF).map(([k, v]) => [k, { ...v, ...o[k] }])); } catch { return structuredClone(DEF); } };

function makePainter({ title, width, height, image, state, onApply, onSave }) {
  const opt = loadOpt();
  const saveOpt = () => { try { localStorage.setItem('canopy-painter', JSON.stringify(opt)); } catch { /* private mode */ } };
  const clampSize = (n) => Math.max(1, Math.min(4096, Math.round(n) || 1024));
  const P = { W: clampSize(width), H: clampSize(height), layers: [], active: 0, tool: 'brush', color: '#3f7a1e', color2: '#ffffff', sel: null, shapeSel: null, pen: null, live: null, view: { k: 1, x: 0, y: 0 }, hover: null, overlay: null };
  const cv = (w = P.W, h = P.H) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  let comp = cv(); let work = cv(); let buf = cv();
  let ids = 0;

  // ---------- layout ----------
  const root = el('div', 'pt'); root.id = 'painter';
  root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', title);
  const top = el('div', 'pt-top'); const ctx = el('div', 'pt-ctx'); const tools = el('div', 'pt-tools');
  const view = el('div', 'pt-view'); const canvas = el('canvas'); view.append(canvas);
  const hint = el('div', 'pt-hint');
  // Side docks: Adjust on the left, Edit (layers) on the right, each opened and closed by its tab on the edge.
  const dockL = el('div', 'pt-dock pt-dock-l'); const dockR = el('div', 'pt-dock pt-dock-r');
  const adjPanel = el('div', 'pt-side'); const side = el('div', 'pt-side');
  const pop = el('div', 'pt-pop'); pop.hidden = true;
  view.append(hint);
  root.append(top, ctx, tools, dockL, view, dockR, pop);
  document.body.append(root);
  const g = canvas.getContext('2d');

  const btn = (text, tip, fn, cls = 'mini') => { const b = el('button', cls, text); b.type = 'button'; if (tip) b.title = tip; b.addEventListener('click', fn); return b; };
  const icon = (svg) => `<svg viewBox="0 0 24 24" aria-hidden="true">${svg}</svg>`;
  const swatch = (tip, get, set) => {
    const b = el('button', 'pt-swatch'); b.type = 'button'; b.title = tip; b.setAttribute('aria-label', tip);
    b.paint = () => { b.style.background = get(); };
    b.addEventListener('click', () => openColor(b, get(), { onInput: (c) => { set(c, true); b.paint(); }, onChange: (c) => { set(c, false); b.paint(); } }));
    b.paint(); return b;
  };
  let sayT = 0;
  const say = (t) => { hint.textContent = t; hint.hidden = !t; clearTimeout(sayT); if (t) sayT = setTimeout(() => { hint.hidden = true; }, 3500); };
  say('');

  // ---------- layers ----------
  function mkLayer(kind, name) {
    const c = cv();
    return { id: ++ids, name, kind, visible: true, opacity: 1, blend: 'normal', canvas: c, ctx: c.getContext('2d'), shapes: [], adj: { ...ADJ }, adjMask: null, ver: 1, snap: null, snapVer: 0, drawn: 0, cache: null };
  }
  const L = () => P.layers[P.active];
  function addLayer(kind, name, at = P.active + 1) {
    const l = mkLayer(kind, name || `${kind === 'shape' ? 'Shapes' : 'Layer'} ${ids + 1}`);
    P.layers.splice(at, 0, l); P.active = at; return l;
  }
  function paintLayer() {
    const l = L();
    if (l?.kind === 'pixel') return l;
    say('This is a shape layer. Pick a paint layer, or rasterize this one first.');
    return null;
  }
  function shapeLayer() { return L()?.kind === 'shape' ? L() : addLayer('shape'); }

  // ---------- drawing the picture ----------
  const fade = (hex) => `rgba(${hexToRgb(hex).join(',')},0)`;
  function shapePath(s) {
    const p = new Path2D();
    for (const [op, ...a] of S.pathOps(s.pts, s.closed)) { if (op === 'M') p.moveTo(...a); else if (op === 'C') p.bezierCurveTo(...a); else p.closePath(); }
    return p;
  }
  function fillStyle(c, st, pts) {
    if (st.fill === 'solid') return st.a;
    const b = S.bounds(pts); const cx = (b.x0 + b.x1) / 2; const cy = (b.y0 + b.y1) / 2;
    const w = b.x1 - b.x0; const h = b.y1 - b.y0; const B = st.bClear ? fade(st.a) : st.b;
    let gr;
    if (st.fill === 'radial') gr = c.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) / 2 || 1);
    else {
      const t = (st.angle * Math.PI) / 180; const dx = Math.cos(t); const dy = Math.sin(t);
      const r = (Math.abs(w * dx) + Math.abs(h * dy)) / 2 || 1;
      gr = c.createLinearGradient(cx - dx * r, cy - dy * r, cx + dx * r, cy + dy * r);
    }
    gr.addColorStop(0, st.a); gr.addColorStop(1, B); return gr;
  }
  function drawShapes(l, c = l.ctx) {
    c.clearRect(0, 0, P.W, P.H);
    for (const s of l.shapes) {
      const p = shapePath(s); const st = s.style;
      if (st.fill !== 'none' && s.closed) { c.fillStyle = fillStyle(c, st, s.pts); c.fill(p); }
      if (st.sw > 0 || (!s.closed && st.fill !== 'none')) { c.lineWidth = st.sw || 2; c.lineJoin = c.lineCap = 'round'; c.strokeStyle = st.sw > 0 ? st.sc : st.a; c.stroke(p); }
    }
  }
  const alphaOf = (img) => { const m = new Uint8Array(img.width * img.height); for (let i = 0; i < m.length; i++) m[i] = img.data[i * 4 + 3]; return m; };
  function layerImage(l) {
    if (l.kind === 'shape' && l.drawn !== l.ver) { drawShapes(l); l.drawn = l.ver; }
    // shortcut: the layer being painted shows without its adjustments until the stroke ends, to stay fast.
    if (adjPlain(l.adj) || P.live === l) return l.canvas;
    const key = `${l.ver}|${JSON.stringify(l.adj)}|${!!l.adjMask}`;
    if (l.cache?.key !== key) {
      const out = applyAdjust(l.ctx.getImageData(0, 0, P.W, P.H), l.adj, l.adjMask);
      const c = l.cache?.canvas?.width === P.W && l.cache.canvas.height === P.H ? l.cache.canvas : cv();
      c.getContext('2d').putImageData(new ImageData(out.data, P.W, P.H), 0, 0);
      l.cache = { key, canvas: c };
    }
    return l.cache.canvas;
  }
  function composite() {
    const c = comp.getContext('2d'); c.clearRect(0, 0, P.W, P.H);
    for (const l of P.layers) {
      if (!l.visible) continue;
      c.globalAlpha = l.opacity; c.globalCompositeOperation = l.blend === 'normal' ? 'source-over' : l.blend;
      c.drawImage(layerImage(l), 0, 0);
    }
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    return comp;
  }

  // ---------- the view ----------
  const checker = (() => { const c = cv(16, 16); const x = c.getContext('2d'); x.fillStyle = '#3a4037'; x.fillRect(0, 0, 16, 16); x.fillStyle = '#2a2f28'; x.fillRect(0, 0, 8, 8); x.fillRect(8, 8, 8, 8); return g.createPattern(c, 'repeat'); })();
  let raf = 0;
  const need = () => { if (!raf) raf = requestAnimationFrame(render); };
  function render() {
    raf = 0;
    const r = Math.min(devicePixelRatio || 1, 2); const Wv = view.clientWidth; const Hv = view.clientHeight;
    if (canvas.width !== Math.round(Wv * r) || canvas.height !== Math.round(Hv * r)) { canvas.width = Wv * r; canvas.height = Hv * r; canvas.style.width = `${Wv}px`; canvas.style.height = `${Hv}px`; }
    const { k, x, y } = P.view;
    g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, Wv, Hv);
    g.fillStyle = checker; g.fillRect(x, y, P.W * k, P.H * k);
    g.imageSmoothingEnabled = k < 2;
    g.drawImage(composite(), x, y, P.W * k, P.H * k);
    g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = 1; g.strokeRect(x - 0.5, y - 0.5, P.W * k + 1, P.H * k + 1);
    // Overlays in picture pixels.
    g.setTransform(r * k, 0, 0, r * k, r * x, r * y);
    const px = 1 / k;
    const ants = (path) => { g.lineWidth = px; g.setLineDash([]); g.strokeStyle = '#000'; g.stroke(path); g.setLineDash([4 * px, 4 * px]); g.strokeStyle = '#fff'; g.stroke(path); g.setLineDash([]); };
    if (P.sel) ants(P.sel.path);
    if (P.overlay) ants(P.overlay);
    if (P.tool === 'edit' || P.tool === 'shape') {
      for (const l of P.layers) if (l.visible && l.kind === 'shape' && (l === L() || P.tool === 'edit')) for (const s of l.shapes) { g.lineWidth = px; g.strokeStyle = 'rgba(127,194,65,.55)'; g.stroke(shapePath(s)); }
    }
    const s = P.shapeSel?.s;
    if (s && P.tool === 'edit') {
      g.lineWidth = 1.5 * px; g.strokeStyle = '#7fc241'; g.stroke(shapePath(s));
      const b = S.bounds(s.pts);
      g.setLineDash([3 * px, 3 * px]); g.strokeStyle = 'rgba(255,255,255,.6)'; g.strokeRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); g.setLineDash([]);
      const dot = (X, Y, rad, fill) => { g.beginPath(); g.arc(X, Y, rad * px, 0, 7); g.fillStyle = fill; g.fill(); g.strokeStyle = '#000'; g.stroke(); };
      const sq = (X, Y) => { g.fillStyle = '#fff'; g.fillRect(X - 4 * px, Y - 4 * px, 8 * px, 8 * px); g.strokeStyle = '#000'; g.strokeRect(X - 4 * px, Y - 4 * px, 8 * px, 8 * px); };
      for (const [X, Y] of corners(b)) sq(X, Y);
      const [rx, ry] = rotKnob(b); g.beginPath(); g.moveTo((b.x0 + b.x1) / 2, b.y0); g.lineTo(rx, ry); g.strokeStyle = '#fff'; g.stroke(); dot(rx, ry, 5, '#7fc241');
      for (const p of s.pts) {
        g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = px; g.beginPath(); g.moveTo(p.ix, p.iy); g.lineTo(p.x, p.y); g.lineTo(p.ox, p.oy); g.stroke();
        if (p.ix !== p.x || p.iy !== p.y) dot(p.ix, p.iy, 3.5, '#de4dbb');
        if (p.ox !== p.x || p.oy !== p.y) dot(p.ox, p.oy, 3.5, '#de4dbb');
        dot(p.x, p.y, 4.5, '#fff');
      }
    }
    if (P.pen) { const p0 = P.pen.s.pts[0]; g.beginPath(); g.arc(p0.x, p0.y, 6 * px, 0, 7); g.strokeStyle = '#7fc241'; g.lineWidth = 1.5 * px; g.stroke(); }
    if (P.gradLine) { const [a, b2] = P.gradLine; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b2.x, b2.y); g.strokeStyle = '#fff'; g.lineWidth = 1.5 * px; g.stroke(); }
    if (P.hover && (P.tool === 'brush' || P.tool === 'eraser')) {
      g.beginPath(); g.arc(P.hover.x, P.hover.y, opt[P.tool].size / 2, 0, 7); g.lineWidth = px; g.strokeStyle = 'rgba(0,0,0,.7)'; g.stroke();
      g.beginPath(); g.arc(P.hover.x, P.hover.y, opt[P.tool].size / 2 + px, 0, 7); g.strokeStyle = 'rgba(255,255,255,.7)'; g.stroke();
    }
  }
  const corners = (b) => [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]];
  const rotKnob = (b) => [(b.x0 + b.x1) / 2, b.y0 - 26 / P.view.k];
  function fit() {
    const Wv = view.clientWidth || 800; const Hv = view.clientHeight || 600;
    const k = Math.min((Wv - 40) / P.W, (Hv - 40) / P.H, 4);
    P.view = { k, x: (Wv - P.W * k) / 2, y: (Hv - P.H * k) / 2 }; need();
  }
  const setView = (v) => { P.view = clampView(v, P.W, P.H, view.clientWidth || 800, view.clientHeight || 600); need(); };
  const zoomAt = (f, sx, sy) => setView(zoomAround(P.view, f, sx, sy));
  const panBy = (dx, dy) => setView({ ...P.view, x: P.view.x + dx, y: P.view.y + dy });

  // ---------- history ----------
  let hist = []; let hi = -1;
  function snapshot() {
    return {
      W: P.W, H: P.H, active: P.active,
      layers: P.layers.map((l) => {
        if (l.kind === 'pixel' && l.snapVer !== l.ver) { l.snap = l.ctx.getImageData(0, 0, P.W, P.H); l.snapVer = l.ver; }
        return { id: l.id, name: l.name, kind: l.kind, visible: l.visible, opacity: l.opacity, blend: l.blend, adj: { ...l.adj }, adjMask: l.adjMask, shapes: structuredClone(l.shapes), snap: l.kind === 'pixel' ? l.snap : null };
      }),
    };
  }
  let edits = 0; let savedAt = 0; // edits counts changes, so closing knows if anything is unsaved
  function commit() {
    edits++; hist = hist.slice(0, hi + 1); hist.push(snapshot());
    if (hist.length > 40) hist.shift();
    hi = hist.length - 1; refresh();
  }
  function restore(st) {
    edits++; const old = new Map(P.layers.map((l) => [l.id, l]));
    if (st.W !== P.W || st.H !== P.H) setSize(st.W, st.H);
    P.layers = st.layers.map((s) => {
      const l = old.get(s.id) || mkLayer(s.kind, s.name); l.id = s.id;
      if (l.kind !== s.kind) l.snap = null; // its pixels came from shapes, so put the saved ones back
      Object.assign(l, { kind: s.kind, name: s.name, visible: s.visible, opacity: s.opacity, blend: s.blend, adj: { ...s.adj }, adjMask: s.adjMask, shapes: structuredClone(s.shapes) });
      if (l.canvas.width !== P.W || l.canvas.height !== P.H) { l.canvas.width = P.W; l.canvas.height = P.H; l.snap = null; }
      if (s.kind === 'pixel' && l.snap !== s.snap) { l.ctx.clearRect(0, 0, P.W, P.H); l.ctx.putImageData(s.snap, 0, 0); l.snap = s.snap; }
      l.ver++; l.snapVer = l.ver; return l;
    });
    P.active = Math.min(st.active, P.layers.length - 1); P.shapeSel = null; P.pen = null; refresh();
  }
  const undo = () => { endAction(); if (hi > 0) restore(hist[--hi]); };
  const redo = () => { endAction(); if (hi < hist.length - 1) restore(hist[++hi]); };

  // Changes the picture size; scale moves the content along (Resize), otherwise layers start empty.
  function setSize(w, h, scale = false) {
    const sx = w / P.W; const sy = h / P.H;
    for (const l of P.layers) {
      const old = scale && l.kind === 'pixel' ? cv() : null;
      if (old) old.getContext('2d').drawImage(l.canvas, 0, 0);
      l.canvas.width = w; l.canvas.height = h; l.cache = null; l.adjMask = null; l.snap = null; l.ver++;
      if (old) { l.ctx.imageSmoothingQuality = 'high'; l.ctx.drawImage(old, 0, 0, w, h); }
      if (scale) for (const s of l.shapes) { s.pts = S.transformPts(s.pts, [sx, 0, 0, sy, 0, 0]); s.leaf = null; }
    }
    P.W = w; P.H = h; comp = cv(); work = cv(); buf = cv(); P.sel = null; sizeW.value = w; sizeH.value = h;
  }

  // ---------- selection ----------
  function setSel(path) {
    if (!path) { P.sel = null; need(); return; }
    const m = cv(); const c = m.getContext('2d'); c.fillStyle = '#fff'; c.fill(path);
    P.sel = { mask: m, path }; need();
  }
  const rectPath = (a, b) => { const p = new Path2D(); p.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y)); return p; };
  const ellPath = (a, b) => { const p = new Path2D(); p.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, 7); return p; };
  const polyPath = (pts) => { const p = new Path2D(); pts.forEach((q, i) => (i ? p.lineTo(q.x, q.y) : p.moveTo(q.x, q.y))); p.closePath(); return p; };
  function invertSel() {
    if (!P.sel) return;
    const m = cv(); const c = m.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, P.W, P.H);
    c.globalCompositeOperation = 'destination-out'; c.drawImage(P.sel.mask, 0, 0);
    const path = new Path2D(); path.rect(0, 0, P.W, P.H); path.addPath(P.sel.path);
    P.sel = { mask: m, path }; need();
  }
  // src limited to the selection (a shared scratch canvas), or src itself when nothing is selected.
  function masked(src) {
    if (!P.sel) return src;
    const c = work.getContext('2d'); c.clearRect(0, 0, P.W, P.H); c.drawImage(src, 0, 0);
    c.globalCompositeOperation = 'destination-in'; c.drawImage(P.sel.mask, 0, 0); c.globalCompositeOperation = 'source-over';
    return work;
  }
  const copyOf = (src) => { const c = cv(); c.getContext('2d').drawImage(src, 0, 0); return c; };
  // Shows pre with src laid over it on the layer (alpha, mode), selection kept.
  function layOver(l, pre, src, alpha = 1, mode = 'source-over') {
    const c = l.ctx; c.clearRect(0, 0, P.W, P.H); c.drawImage(pre, 0, 0);
    c.globalAlpha = alpha; c.globalCompositeOperation = mode; c.drawImage(masked(src), 0, 0);
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; l.ver++; need();
  }

  // ---------- tools ----------
  const pressure = (e) => (e.pointerType === 'pen' ? Math.max(0.05, e.pressure || 0) : 1);
  // Brush tips: a white canvas with the tip's alpha (for paint) and the raw mask (for the pixel modes), cached.
  const tips = new Map(); let picData = null; let picVer = 0;
  function setPicTip(img, save = false) {
    const f = Math.min(1, 256 / Math.max(img.width, img.height)); const c = cv(Math.max(1, Math.round(img.width * f)), Math.max(1, Math.round(img.height * f)));
    const x = c.getContext('2d'); x.drawImage(img, 0, 0, c.width, c.height);
    try { picData = x.getImageData(0, 0, c.width, c.height); } catch { say('That picture cannot be used as a brush.'); return; }
    picVer++; tips.clear();
    if (save) try { localStorage.setItem('canopy-painter-tip', c.toDataURL('image/png')); } catch { /* private mode: kept until closed */ }
  }
  function tipOf(o, soft) {
    const n = Math.min(512, Math.max(16, 2 ** Math.ceil(Math.log2(o.size))));
    const sq = Math.round(soft * 20) / 20; const pic = o.tip === 'picture' && picData;
    const key = `${pic ? 'picture' : o.tip === 'picture' ? 'round' : o.tip}|${n}|${sq}|${pic ? `${picVer}|${o.tipInvert}` : ''}`;
    let t = tips.get(key);
    if (!t) {
      if (tips.size > 48) tips.clear();
      const mask = B.tipMask(key.split('|')[0], n, sq, pic ? B.alphaFromPixels(picData, o.tipInvert) : null);
      const img = new ImageData(n, n);
      for (let i = 0; i < mask.length; i++) { img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255; img.data[i * 4 + 3] = mask[i] * 255; }
      const c = cv(n, n); c.getContext('2d').putImageData(img, 0, 0); t = { n, mask, canvas: c }; tips.set(key, t);
    }
    return t;
  }
  function stroke(p, e, erase) {
    const l = paintLayer(); if (!l) return null;
    const o = opt[erase ? 'eraser' : 'brush']; const mode = erase ? 'paint' : o.mode;
    const pre = copyOf(l.canvas); const b = buf.getContext('2d'); b.clearRect(0, 0, P.W, P.H);
    // Paint goes onto an empty stroke buffer laid over the layer (flow builds up in it, opacity caps it); the pixel
    // modes work on a copy of the layer instead.
    let edit = null; let ec = null;
    if (mode !== 'paint') { edit = cv(); ec = edit.getContext('2d', { willReadFrequently: true }); ec.drawImage(pre, 0, 0); }
    const rgb = hexToRgb(P.color); const dabC = cv(1, 1); const dc = dabC.getContext('2d');
    let dabT = null; let dabCol = ''; let carry = null; let dabs = 0;
    const stamp = (q, pr, dir) => {
      const d = B.dabParams(o, pr, Math.random, dir); const t = tipOf(o, d.soft);
      const x = q.x + d.dx; const y = q.y + d.dy; dabs++;
      if (edit) {
        // shortcut: smudge keeps one dab size (no pen size) so the paint it carries lines up; pixel modes stop at 400px.
        const D = Math.max(2, Math.min(400, Math.round(mode === 'smudge' ? o.size : d.size)));
        const x0 = Math.round(x - D / 2); const y0 = Math.round(y - D / 2);
        const img = ec.getImageData(x0, y0, D, D);
        const c = B.modeDab(img, B.sampleMask(t.mask, t.n, D, d.angle), d.alpha, mode, carry);
        if (mode === 'smudge') carry = c;
        ec.putImageData(img, x0, y0); return;
      }
      const col = erase ? '#000000' : o.hueJit || o.valJit ? rgbToHex(...B.shiftColor(rgb, d.hue, d.val)) : P.color;
      if (dabT !== t || dabCol !== col) {
        dabC.width = dabC.height = t.n; dc.drawImage(t.canvas, 0, 0);
        dc.globalCompositeOperation = 'source-in'; dc.fillStyle = col; dc.fillRect(0, 0, t.n, t.n); dc.globalCompositeOperation = 'source-over';
        dabT = t; dabCol = col;
      }
      const r = d.size / 2;
      b.save(); b.globalAlpha = d.alpha; b.translate(x, y); b.rotate(d.angle); b.drawImage(dabC, -r, -r, r * 2, r * 2); b.restore();
    };
    const gapOf = (pr) => Math.max(0.5, o.size * (o.pSize ? B.pressureCurve(pr, o.pCurve, o.pMin) : 1) * o.spacing);
    let last = null; let sm = null; let lastPr = 1; let end = p;
    const step = (q, pr) => {
      lastPr = pr;
      // Following the stroke, the first dab waits for the direction.
      if (!last) { if (!o.follow) stamp(q, pr, 0); last = { ...q, rest: o.follow ? gapOf(pr) : 0 }; return; }
      const r = B.spaceDabs(last, q, gapOf(pr)); for (const c of r.pts) stamp(c, pr, r.dir); last = r.last;
    };
    const feed = (raw, pr) => { sm = sm ? B.steady(sm, raw, o.smooth) : raw; step(sm, pr); };
    P.live = l; feed(p, pressure(e));
    const show = () => (edit ? layOver(l, pre, edit, o.opacity) : layOver(l, pre, buf, o.opacity, erase ? 'destination-out' : 'source-over'));
    show();
    return {
      move(q, ev) { const list = ev.getCoalescedEvents?.(); for (const c of list?.length ? list : [ev]) { end = toDoc(c); feed(end, pressure(c)); } show(); },
      up() { if (o.smooth > 0) step(end, lastPr); if (!dabs) stamp(last, lastPr, 0); show(); P.live = null; commit(); },
      cancel() { l.ctx.clearRect(0, 0, P.W, P.H); l.ctx.drawImage(pre, 0, 0); l.ver++; P.live = null; need(); },
    };
  }
  function bucket(p) {
    const l = paintLayer(); if (!l) return;
    const src = opt.fill.all ? composite().getContext('2d') : l.ctx;
    const m = floodMask(src.getImageData(0, 0, P.W, P.H), p.x, p.y, opt.fill.tol);
    const img = new ImageData(P.W, P.H); const [r, gg, bb] = hexToRgb(P.color);
    for (let i = 0; i < m.length; i++) if (m[i]) { img.data[i * 4] = r; img.data[i * 4 + 1] = gg; img.data[i * 4 + 2] = bb; img.data[i * 4 + 3] = 255; }
    buf.getContext('2d').putImageData(img, 0, 0);
    layOver(l, copyOf(l.canvas), buf); commit();
  }
  function fillAll() {
    const l = paintLayer(); if (!l) return;
    const b = buf.getContext('2d'); b.clearRect(0, 0, P.W, P.H); b.fillStyle = P.color; b.fillRect(0, 0, P.W, P.H);
    layOver(l, copyOf(l.canvas), buf); commit();
  }
  function gradient(p0) {
    const l = paintLayer(); if (!l) return null;
    const pre = copyOf(l.canvas); const o = opt.gradient; P.live = l;
    return {
      move(p1) {
        const b = buf.getContext('2d'); const d = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1;
        const gr = o.type === 'radial' ? b.createRadialGradient(p0.x, p0.y, 0, p0.x, p0.y, d) : b.createLinearGradient(p0.x, p0.y, p1.x, p1.y);
        gr.addColorStop(0, P.color); gr.addColorStop(1, o.clear ? fade(P.color) : P.color2);
        b.clearRect(0, 0, P.W, P.H); b.fillStyle = gr; b.fillRect(0, 0, P.W, P.H);
        P.gradLine = [p0, p1]; layOver(l, pre, buf, o.opacity);
      },
      up() { P.gradLine = null; P.live = null; commit(); },
      cancel() { P.gradLine = null; P.live = null; l.ctx.clearRect(0, 0, P.W, P.H); l.ctx.drawImage(pre, 0, 0); l.ver++; need(); },
    };
  }
  function select(p0) {
    const mode = opt.select.mode; const pts = [p0]; let p1 = p0;
    const path = () => (mode === 'rect' ? rectPath(p0, p1) : mode === 'ellipse' ? ellPath(p0, p1) : polyPath(pts));
    return {
      move(q) { p1 = q; pts.push(q); P.overlay = path(); need(); },
      up() { const b = S.bounds(pts.map((q) => ({ ...q, ix: q.x, iy: q.y, ox: q.x, oy: q.y }))); P.overlay = null; setSel(Math.max(b.x1 - b.x0, b.y1 - b.y0) * P.view.k < 3 ? null : path()); },
      cancel() { P.overlay = null; need(); },
    };
  }
  function move(p0) {
    const l = L(); if (!l) return null;
    if (l.kind === 'shape') {
      const orig = structuredClone(l.shapes);
      const at = (q) => { l.shapes = orig.map((s) => moved(s, S.moveM(q.x - p0.x, q.y - p0.y))); l.ver++; need(); };
      return { move: at, up() { commit(); }, cancel() { at(p0); } };
    }
    const full = copyOf(l.canvas); const float = copyOf(masked(full));
    const pre = copyOf(full); const pc = pre.getContext('2d');
    if (P.sel) { pc.globalCompositeOperation = 'destination-out'; pc.drawImage(P.sel.mask, 0, 0); } else pc.clearRect(0, 0, P.W, P.H);
    const sel = P.sel; let dx = 0; let dy = 0; P.sel = null; P.live = l;
    const show = () => { l.ctx.clearRect(0, 0, P.W, P.H); l.ctx.drawImage(pre, 0, 0); l.ctx.drawImage(float, dx, dy); l.ver++; need(); };
    return {
      move(q) { dx = Math.round(q.x - p0.x); dy = Math.round(q.y - p0.y); show(); if (sel) { const p = new Path2D(); p.addPath(sel.path, new DOMMatrix().translate(dx, dy)); P.overlay = p; } },
      up() {
        P.overlay = null; P.live = null;
        if (sel) { const p = new Path2D(); p.addPath(sel.path, new DOMMatrix().translate(dx, dy)); const m = cv(); m.getContext('2d').drawImage(sel.mask, dx, dy); P.sel = { mask: m, path: p }; }
        commit();
      },
      cancel() { P.overlay = null; P.live = null; P.sel = sel; l.ctx.clearRect(0, 0, P.W, P.H); l.ctx.drawImage(full, 0, 0); l.ver++; need(); },
    };
  }
  function flip(h) {
    const l = L(); if (!l) return;
    const m = h ? [-1, 0, 0, 1, P.W, 0] : [1, 0, 0, -1, 0, P.H];
    if (l.kind === 'shape') l.shapes = l.shapes.map((s) => moved(s, m));
    else { const c = copyOf(l.canvas); l.ctx.clearRect(0, 0, P.W, P.H); l.ctx.setTransform(...m); l.ctx.drawImage(c, 0, 0); l.ctx.setTransform(1, 0, 0, 1, 0, 0); }
    l.ver++; commit();
  }
  // A shape through a matrix; a leaf keeps its base and tip so its sliders still work.
  function moved(s, m) {
    const out = { ...s, pts: S.transformPts(s.pts, m) };
    if (s.leaf) { const [b, t] = S.transformPts([{ x: s.leaf.bx, y: s.leaf.by, ix: 0, iy: 0, ox: 0, oy: 0 }, { x: s.leaf.tx, y: s.leaf.ty, ix: 0, iy: 0, ox: 0, oy: 0 }], m); out.leaf = { ...s.leaf, bx: b.x, by: b.y, tx: t.x, ty: t.y }; }
    return out;
  }
  function pick(p) {
    const x = Math.floor(p.x); const y = Math.floor(p.y);
    if (x < 0 || y < 0 || x >= P.W || y >= P.H) return;
    const d = composite().getContext('2d').getImageData(x, y, 1, 1).data;
    if (d[3]) { P.color = rgbToHex(d[0], d[1], d[2]); col1.paint(); }
  }

  // Shapes: drag to draw; the pen adds a point per click.
  const newShape = (pts, closed, leaf = null) => ({ pts, closed, style: { ...opt.style }, leaf });
  function drawShape(p0, e) {
    const kind = opt.shape.kind;
    if (kind === 'pen') return pen(p0);
    const l = shapeLayer(); const s = newShape([], kind !== 'free' || opt.shape.closed); l.shapes.push(s);
    const raw = [p0];
    const set = (q, ev) => {
      let { x, y } = q;
      if (ev?.shiftKey && kind !== 'free' && kind !== 'leaf') { const d = Math.max(Math.abs(x - p0.x), Math.abs(y - p0.y)); x = p0.x + Math.sign(x - p0.x || 1) * d; y = p0.y + Math.sign(y - p0.y || 1) * d; }
      if (kind === 'ellipse') s.pts = S.ellipsePts((p0.x + x) / 2, (p0.y + y) / 2, Math.abs(x - p0.x) / 2, Math.abs(y - p0.y) / 2);
      else if (kind === 'rect') s.pts = S.rectPts(Math.min(p0.x, x), Math.min(p0.y, y), Math.max(p0.x, x), Math.max(p0.y, y));
      else if (kind === 'leaf') { s.leaf = { bx: p0.x, by: p0.y, tx: x, ty: y }; s.pts = S.leafPts(p0.x, p0.y, x, y, opt.leaf); }
      else { raw.push(q); s.pts = raw.map((r) => ({ x: r.x, y: r.y, ix: r.x, iy: r.y, ox: r.x, oy: r.y })); }
      l.ver++; need();
    };
    set(p0, e);
    refreshLayers();
    return {
      move: set,
      up() {
        if (kind === 'free') s.pts = S.smoothPts(raw, Math.max(0.75, 1.5 / P.view.k), s.closed);
        const b = S.bounds(s.pts);
        if ((b.x1 - b.x0) + (b.y1 - b.y0) < 2) { l.shapes.pop(); l.ver++; need(); return; }
        l.ver++; P.shapeSel = { l, s }; commit();
      },
      cancel() { l.shapes.pop(); l.ver++; need(); },
    };
  }
  function pen(p) {
    const tol = 10 / P.view.k;
    if (P.pen) {
      const { s } = P.pen; const f = s.pts[0];
      if (s.pts.length > 1 && Math.hypot(p.x - f.x, p.y - f.y) < tol) { s.closed = true; finishPen(); return null; }
    } else {
      const l = shapeLayer(); const s = newShape([], false); l.shapes.push(s); P.pen = { s, l }; refreshLayers();
      say('Click to add points, drag for curves. Click the first point to close, Enter or double click to finish.');
    }
    const { s, l } = P.pen; const a = { x: p.x, y: p.y, ix: p.x, iy: p.y, ox: p.x, oy: p.y }; s.pts.push(a); l.ver++; need();
    return {
      move(q) { Object.assign(a, { ox: q.x, oy: q.y, ix: 2 * a.x - q.x, iy: 2 * a.y - q.y }); l.ver++; need(); },
      up() {}, cancel() {},
    };
  }
  function finishPen(cancel = false) {
    const pn = P.pen; if (!pn) return; P.pen = null;
    pn.s.pts = pn.s.pts.filter((q, i, a) => !i || Math.hypot(q.x - a[i - 1].x, q.y - a[i - 1].y) > 0.5); // a double click adds the last point twice
    if (cancel || pn.s.pts.length < 2) { pn.l.shapes.splice(pn.l.shapes.indexOf(pn.s), 1); pn.l.ver++; need(); return; }
    P.shapeSel = { l: pn.l, s: pn.s }; commit();
  }

  // Edit shape: points, handles, box corners (scale), the knob above (turn), or the body (move).
  function hitShape(p, tol) {
    const hc = work.getContext('2d');
    for (let i = P.layers.length - 1; i >= 0; i--) {
      const l = P.layers[i]; if (!l.visible || l.kind !== 'shape') continue;
      for (let j = l.shapes.length - 1; j >= 0; j--) {
        const s = l.shapes[j]; const path = shapePath(s); hc.lineWidth = Math.max(s.style.sw, tol * 2);
        if ((s.closed && hc.isPointInPath(path, p.x, p.y)) || hc.isPointInStroke(path, p.x, p.y)) return { l, s };
      }
    }
    return null;
  }
  function edit(p, e) {
    const tol = (e.pointerType === 'touch' ? 16 : 8) / P.view.k;
    const near = (x, y) => Math.hypot(p.x - x, p.y - y) < tol;
    let hit = P.shapeSel;
    if (hit) {
      const { s, l } = hit; const b = S.bounds(s.pts); const orig = s.pts.map((q) => ({ ...q })); const origLeaf = s.leaf;
      let changed = false;
      const live = (fn) => ({
        move(q, ev) { changed = true; fn(q, ev); l.ver++; need(); },
        up() { if (changed) commit(); },
        cancel() { s.pts = orig; s.leaf = origLeaf; l.ver++; need(); },
      });
      const [rx, ry] = rotKnob(b);
      if (near(rx, ry)) {
        const cx = (b.x0 + b.x1) / 2; const cy = (b.y0 + b.y1) / 2; const a0 = Math.atan2(p.y - cy, p.x - cx);
        return live((q, ev) => { let t = Math.atan2(q.y - cy, q.x - cx) - a0; if (ev.shiftKey) t = Math.round(t / (Math.PI / 12)) * (Math.PI / 12); Object.assign(s, moved({ ...s, pts: orig, leaf: origLeaf }, S.rotateM(t, cx, cy))); });
      }
      for (const q of s.pts) for (const side of ['i', 'o']) {
        const x = q[`${side}x`]; const y = q[`${side}y`];
        if ((x === q.x && y === q.y) || !near(x, y)) continue;
        return live((m, ev) => {
          s.leaf = null; const o = side === 'i' ? 'o' : 'i';
          q[`${side}x`] = m.x; q[`${side}y`] = m.y;
          if (!ev.altKey) { const len = Math.hypot(q[`${o}x`] - q.x, q[`${o}y`] - q.y); const d = Math.hypot(m.x - q.x, m.y - q.y) || 1; if (len) { q[`${o}x`] = q.x - ((m.x - q.x) / d) * len; q[`${o}y`] = q.y - ((m.y - q.y) / d) * len; } }
        });
      }
      const ai = s.pts.findIndex((q) => near(q.x, q.y));
      if (ai >= 0) {
        const q = s.pts[ai]; const o = orig[ai];
        return live((m) => { s.leaf = null; const dx = m.x - p.x; const dy = m.y - p.y; Object.assign(q, { x: o.x + dx, y: o.y + dy, ix: o.ix + dx, iy: o.iy + dy, ox: o.ox + dx, oy: o.oy + dy }); });
      }
      const cs = corners(b); const ci = cs.findIndex(([x, y]) => near(x, y));
      if (ci >= 0) {
        const [ox, oy] = cs[(ci + 2) % 4]; const [sx0, sy0] = cs[ci];
        return live((m, ev) => {
          let sx = (m.x - ox) / (sx0 - ox || 1); let sy = (m.y - oy) / (sy0 - oy || 1);
          if (ev.shiftKey) sx = sy = Math.max(Math.abs(sx), Math.abs(sy)) * Math.sign(sx || 1);
          Object.assign(s, moved({ ...s, pts: orig, leaf: origLeaf }, S.scaleM(sx || 0.01, sy || 0.01, ox, oy)));
        });
      }
    }
    hit = hitShape(p, tol);
    P.shapeSel = hit;
    if (!hit) { refresh(); return null; }
    P.active = P.layers.indexOf(hit.l); refresh();
    const { s, l } = hit; const orig = { ...s };
    return {
      move(q) { Object.assign(s, moved(orig, S.moveM(q.x - p.x, q.y - p.y))); l.ver++; need(); },
      up() { if (s.pts !== orig.pts) commit(); },
      cancel() { Object.assign(s, orig); l.ver++; need(); },
    };
  }
  function toggleCorner(p) {
    const s = P.shapeSel?.s; if (!s) return;
    const n = s.pts.length; const tol = 10 / P.view.k;
    const i = s.pts.findIndex((q) => Math.hypot(p.x - q.x, p.y - q.y) < tol); if (i < 0) return;
    const q = s.pts[i]; s.leaf = null;
    if (q.ix !== q.x || q.iy !== q.y || q.ox !== q.x || q.oy !== q.y) Object.assign(q, { ix: q.x, iy: q.y, ox: q.x, oy: q.y });
    else {
      const a = s.pts[(i - 1 + n) % n]; const b = s.pts[(i + 1) % n]; const tx = (b.x - a.x) / 6; const ty = (b.y - a.y) / 6;
      Object.assign(q, { ix: q.x - tx, iy: q.y - ty, ox: q.x + tx, oy: q.y + ty });
    }
    P.shapeSel.l.ver++; commit();
  }
  function deleteShape() {
    const h = P.shapeSel; if (!h) return false;
    h.l.shapes.splice(h.l.shapes.indexOf(h.s), 1); h.l.ver++; P.shapeSel = null; commit(); return true;
  }
  function rasterize(l = L()) {
    if (l?.kind !== 'shape') return;
    drawShapes(l); l.kind = 'pixel'; l.shapes = []; l.ver++; P.shapeSel = null; commit();
  }
  function bake(l = L()) {
    if (!l || adjPlain(l.adj)) return;
    if (l.kind === 'shape') { drawShapes(l); l.kind = 'pixel'; l.shapes = []; }
    const out = applyAdjust(l.ctx.getImageData(0, 0, P.W, P.H), l.adj, l.adjMask);
    l.ctx.putImageData(new ImageData(out.data, P.W, P.H), 0, 0);
    l.adj = { ...ADJ }; l.adjMask = null; l.ver++; commit();
  }

  // ---------- pointer input ----------
  const ptrs = new Map(); let act = null; let pan = null; let pinch = null; let penAt = -Infinity; let space = false;
  const toDoc = (e) => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left - P.view.x) / P.view.k, y: (e.clientY - r.top - P.view.y) / P.view.k }; };
  const local = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  function endAction() { act?.cancel?.(); act = null; }
  function startTool(p, e) {
    if (e.altKey && P.tool !== 'edit') { pick(p); return { move: (q) => pick(q), up() {} }; }
    switch (P.tool) {
      case 'brush': return stroke(p, e, false);
      case 'eraser': return stroke(p, e, true);
      case 'fill': bucket(p); return null;
      case 'gradient': return gradient(p);
      case 'select': return select(p);
      case 'move': return move(p);
      case 'shape': return drawShape(p, e);
      case 'edit': return edit(p, e);
      case 'picker': pick(p); return { move: (q) => pick(q), up() {} };
      default: return null; // the hand pans before a tool starts
    }
  }
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId); closeColor();
    if (e.pointerType === 'pen') penAt = performance.now();
    ptrs.set(e.pointerId, { ...local(e), type: e.pointerType });
    const touches = [...ptrs.values()].filter((q) => q.type === 'touch');
    if (e.pointerType === 'touch' && touches.length === 2) {
      endAction(); pan = null; finishPenIfEmpty();
      const [a, b] = touches; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, c: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, k: P.view.k, v: { ...P.view } };
      return;
    }
    if (pinch) return;
    // Pan: middle or right button (a pen's barrel button too), Space + drag, or the hand tool with mouse, pen or finger.
    if (e.button === 1 || e.button === 2 || (e.button === 0 && (space || P.tool === 'hand'))) {
      e.preventDefault(); endAction(); pan = { ...local(e), v: { ...P.view }, id: e.pointerId }; cursor(); return;
    }
    // Palm rest: a finger or palm does not paint while a pen was used in the last few seconds.
    if (e.pointerType === 'touch' && performance.now() - penAt < 3000) return;
    if (e.button !== 0 || act || pan) return;
    act = startTool(toDoc(e), e);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'pen') penAt = performance.now();
    if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { ...local(e), type: e.pointerType });
    if (pinch) {
      const t = [...ptrs.values()].filter((q) => q.type === 'touch'); if (t.length < 2) return;
      const [a, b] = t; const d = Math.hypot(a.x - b.x, a.y - b.y) || 1; const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const k = Math.min(64, Math.max(0.02, pinch.k * (d / pinch.d))); const f = k / pinch.v.k;
      setView({ k, x: c.x - (pinch.c.x - pinch.v.x) * f, y: c.y - (pinch.c.y - pinch.v.y) * f }); return;
    }
    if (pan) { if (e.pointerId === pan.id) { const q = local(e); setView({ ...pan.v, x: pan.v.x + q.x - pan.x, y: pan.v.y + q.y - pan.y }); } return; }
    P.hover = e.pointerType === 'touch' ? null : toDoc(e);
    if (act) act.move?.(toDoc(e), e); else if (P.tool === 'brush' || P.tool === 'eraser') need();
  });
  const up = (e) => {
    ptrs.delete(e.pointerId);
    if (pinch) { if (![...ptrs.values()].some((q) => q.type === 'touch')) pinch = null; return; }
    if (pan) { if (e.pointerId === pan.id) { pan = null; cursor(); } return; }
    if (act) { const a = act; act = null; if (e.type === 'pointercancel') a.cancel?.(); else a.up?.(toDoc(e), e); }
  };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', () => { P.hover = null; need(); });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  // The middle button would start the browser's autoscroll instead of panning.
  for (const t of ['mousedown', 'auxclick']) canvas.addEventListener(t, (e) => { if (e.button === 1) e.preventDefault(); });
  canvas.addEventListener('dblclick', (e) => { if (P.tool === 'shape' && P.pen) finishPen(); else if (P.tool === 'edit') toggleCorner(toDoc(e)); });
  view.addEventListener('wheel', (e) => {
    e.preventDefault(); const w = wheelIntent(e);
    if (w.zoom) { const q = local(e); zoomAt(w.zoom, q.x, q.y); } else panBy(...w.pan);
  }, { passive: false });
  const cursor = () => { canvas.style.cursor = pan ? 'grabbing' : space || P.tool === 'hand' ? 'grab' : ''; };
  const finishPenIfEmpty = () => { if (P.pen && P.pen.s.pts.length < 2) finishPen(true); };

  const onKey = (e) => {
    if (e.target.closest?.('input, textarea, select, .colorpop')) return;
    e.stopPropagation();
    const k = e.key.toLowerCase(); const mod = e.ctrlKey || e.metaKey;
    if (k === ' ') { if (!space) { space = true; cursor(); } e.preventDefault(); return; }
    if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && k === 'y') { e.preventDefault(); redo(); return; }
    if (mod && k === 's') { e.preventDefault(); if (onSave) save(); return; }
    if (mod && k === 'a') { e.preventDefault(); const p = new Path2D(); p.rect(0, 0, P.W, P.H); setSel(p); return; }
    if (mod && k === 'd') { e.preventDefault(); setSel(null); return; }
    if (mod) return;
    if (k === 'enter' && P.pen) { finishPen(); return; }
    if (k === 'escape') { if (act) endAction(); else if (P.pen) finishPen(true); else if (P.shapeSel) { P.shapeSel = null; need(); } else setSel(null); return; }
    if (k === 'delete' || k === 'backspace') {
      if (deleteShape()) return;
      const l = L(); if (P.sel && l?.kind === 'pixel') { l.ctx.globalCompositeOperation = 'destination-out'; l.ctx.drawImage(P.sel.mask, 0, 0); l.ctx.globalCompositeOperation = 'source-over'; l.ver++; commit(); }
      return;
    }
    if (k === 'x') { [P.color, P.color2] = [P.color2, P.color]; col1.paint(); col2.paint(); return; }
    if ((k === '[' || k === ']') && opt[P.tool]?.size) { opt[P.tool].size = Math.max(1, Math.min(500, opt[P.tool].size * (k === ']' ? 1.2 : 1 / 1.2))); saveOpt(); buildCtx(); need(); return; }
    if (KEYS[k]) setTool(KEYS[k]);
  };
  // Space is let go wherever focus is, so it can't stick and turn every click into a pan.
  const onKeyUp = (e) => { if (e.key !== ' ') return; space = false; cursor(); if (!e.target.closest?.('input, textarea, select')) e.preventDefault(); };
  const onBlur = () => { space = false; cursor(); };
  addEventListener('keydown', onKey, true); addEventListener('keyup', onKeyUp, true); addEventListener('blur', onBlur);
  root.addEventListener('keydown', (e) => e.stopPropagation());
  const ro = new ResizeObserver(() => need()); ro.observe(view);

  // ---------- top bar ----------
  const sizeW = el('input', 'pt-size'); const sizeH = el('input', 'pt-size');
  for (const [i, n] of [[sizeW, 'Width'], [sizeH, 'Height']]) { i.type = 'number'; i.min = 1; i.max = 4096; i.setAttribute('aria-label', n); i.title = `${n} in pixels`; }
  sizeW.value = P.W; sizeH.value = P.H;
  const undoB = btn('↶', 'Undo (Ctrl+Z)', undo); const redoB = btn('↷', 'Redo (Ctrl+Shift+Z)', redo);
  // The flattened picture and the layered document, or null when the picture can't be read back.
  function output() {
    endAction(); finishPen();
    try { return [composite().toDataURL('image/png'), docState()]; } catch { say('This picture comes from another site and cannot be saved. Load it from a file instead.'); return null; }
  }
  const save = () => { const r = output(); if (!r) return; savedAt = edits; onSave(...r); say('Saved. Your layers stay editable.'); };
  const apply = () => { const r = output(); if (!r) return; close(true); onApply?.(...r); };
  const cancel = () => {
    if (edits !== savedAt && !confirm(onSave ? 'Close without saving? Changes since the last save will be lost.' : 'Close without applying? The painting will be lost.')) return;
    close(true);
  };
  top.append(el('strong', 'pt-title', title), sizeW, el('span', 'pt-x', '×'), sizeH,
    btn('Resize', 'Change the picture size. Everything is scaled to fit.', () => { endAction(); finishPen(); setSize(clampSize(+sizeW.value), clampSize(+sizeH.value), true); commit(); fit(); }),
    el('span', 'pt-gap'), undoB, redoB, btn('Fit', 'Show the whole picture', fit),
    btn(onSave ? 'Close' : 'Cancel', onSave ? 'Close the painter; unsaved changes are lost' : 'Close without changing the map', cancel),
    ...(onSave ? [btn('Save', 'Save the picture to the map and keep the layers to come back to; the painter stays open (Ctrl+S)', save)] : []),
    btn('Apply', 'Save the picture to the map and close', apply, 'mini primary'));

  // ---------- toolbar ----------
  const toolBtns = {};
  for (const [id, name, tip] of TOOLS) {
    const b = el('button', 'pt-tool'); b.type = 'button'; b.innerHTML = icon(ICON[id]); b.title = `${name}\n${tip}`; b.setAttribute('aria-label', name);
    b.addEventListener('click', () => setTool(id)); toolBtns[id] = b; tools.append(b);
  }
  const col1 = swatch('First colour (X swaps)', () => P.color, (c) => { P.color = c; });
  const col2 = swatch('Second colour, for gradients', () => P.color2, (c) => { P.color2 = c; });
  const cols = el('div', 'pt-cols'); cols.append(col1, col2, btn('⇄', 'Swap colours (X)', () => { [P.color, P.color2] = [P.color2, P.color]; col1.paint(); col2.paint(); }, 'pt-swap'));
  tools.append(el('span', 'pt-gap'), cols);
  function setTool(id) {
    if (P.tool === id) return;
    endAction(); if (id !== 'shape') finishPen();
    P.tool = id; P.hover = null; pop.hidden = true;
    for (const [k, b] of Object.entries(toolBtns)) b.classList.toggle('on', k === id);
    buildCtx(); cursor(); need();
  }

  // ---------- tool settings bar ----------
  const num = (label, o, key, min, max, tip, after, int = false) => {
    const f = numberField(label, o[key], { min, max, int }, (v) => { o[key] = v; after?.(v); }, saveOpt); f.title = tip || ''; return f;
  };
  const chk = (label, o, key, tip, after) => { const f = checkField(label, o[key], (v) => { o[key] = v; saveOpt(); after?.(v); }); f.title = tip || ''; return f; };
  const seg = (o, key, items, after) => {
    const box = el('div', 'pt-seg');
    for (const [v, text, tip] of items) {
      const b = btn(text, tip, () => { o[key] = v; saveOpt(); after?.(v); buildCtx(); }); b.classList.toggle('on', o[key] === v); box.append(b);
    }
    return box;
  };
  // Shape colours: changes go to new shapes and to the picked shape.
  const styleTo = (patch) => { Object.assign(opt.style, patch); saveOpt(); const h = P.shapeSel; if (h) { Object.assign(h.s.style, patch); h.l.ver++; need(); } };
  const styleDone = () => { if (P.shapeSel) commit(); };
  function styleBar() {
    const st = P.tool === 'edit' && P.shapeSel ? P.shapeSel.s.style : opt.style; const out = [];
    out.push(selectField('Fill', st.fill, [['solid', 'Colour'], ['linear', 'Gradient'], ['radial', 'Round gradient'], ['none', 'None']], (v) => { styleTo({ fill: v }); styleDone(); buildCtx(); }));
    if (st.fill !== 'none') out.push(swatch('Fill colour', () => st.a, (c, draft) => { styleTo({ a: c }); if (!draft) styleDone(); }));
    if (st.fill === 'linear' || st.fill === 'radial') {
      out.push(swatch('Second fill colour', () => st.b, (c, draft) => { styleTo({ b: c }); if (!draft) styleDone(); }));
      const f = checkField('Fade out', st.bClear, (v) => { styleTo({ bClear: v }); styleDone(); }); f.title = 'The gradient fades to see-through instead of the second colour'; out.push(f);
    }
    if (st.fill === 'linear') { const f = numberField('Angle', st.angle, { min: -180, max: 180, int: true, unit: '°' }, (v) => styleTo({ angle: v }), styleDone); f.title = 'Direction of the gradient'; out.push(f); }
    const w = numberField('Line', st.sw, { min: 0, max: 100, unit: 'px' }, (v) => styleTo({ sw: v }), styleDone); w.title = 'Outline width, 0 for none'; out.push(w);
    if (st.sw > 0) out.push(swatch('Outline colour', () => st.sc, (c, draft) => { styleTo({ sc: c }); if (!draft) styleDone(); }));
    return out;
  }
  function leafBar() {
    const regen = () => { const h = P.shapeSel; if (h?.s.leaf) { const f = h.s.leaf; h.s.pts = S.leafPts(f.bx, f.by, f.tx, f.ty, opt.leaf); h.l.ver++; need(); } };
    const f = (label, key, min, max, tip) => { const x = numberField(label, opt.leaf[key], { min, max }, (v) => { opt.leaf[key] = v; regen(); }, () => { saveOpt(); if (P.shapeSel?.s.leaf) commit(); }); x.title = tip; return x; };
    return [f('Width', 'width', 0.05, 1.5, 'How wide the leaf is, as a share of its length'), f('Widest', 'widest', 0.1, 0.9, 'Where along the leaf it is widest'),
      f('Tip', 'tip', 0, 1, 'How round the tip is'), f('Base', 'base', 0, 1, 'How round the base is')];
  }
  // The rest of the brush settings, in a panel under the settings bar.
  const tipFile = el('input'); tipFile.type = 'file'; tipFile.accept = 'image/*'; tipFile.hidden = true; root.append(tipFile);
  tipFile.addEventListener('change', () => {
    const f = tipFile.files?.[0]; tipFile.value = ''; if (!f) return;
    const url = URL.createObjectURL(f);
    loadImage(url).then((img) => { setPicTip(img, true); opt[P.tool === 'eraser' ? 'eraser' : 'brush'].tip = 'picture'; saveOpt(); buildCtx(); if (!pop.hidden) buildPop(); })
      .catch(() => say('That file could not be read as a picture.')).finally(() => URL.revokeObjectURL(url));
  });
  try { const u = localStorage.getItem('canopy-painter-tip'); if (u) loadImage(u).then((img) => setPicTip(img)).catch(() => {}); } catch { /* no storage */ }
  function buildPop() {
    const o = opt[P.tool === 'eraser' ? 'eraser' : 'brush']; pop.textContent = '';
    const head = (t) => el('h4', '', t);
    pop.append(head('Stroke'),
      num('Spacing', o, 'spacing', 0.02, 2, 'Gap between dabs, as a share of the size'),
      num('Smoothing', o, 'smooth', 0, 1, 'Steadies the line: the brush trails the pen on a string'),
      num('Angle', o, 'angle', -180, 180, 'Turns the tip', null, true),
      chk('Follow stroke', o, 'follow', 'Turn the tip with the direction of the stroke (leaf and grass tips point along it)'),
      head('Pen pressure'),
      chk('Size', o, 'pSize', 'Pressing harder makes the brush bigger'), chk('Opacity', o, 'pOpacity', 'Pressing harder paints stronger'),
      chk('Flow', o, 'pFlow', 'Pressing harder lays down more paint per dab'), chk('Softness', o, 'pSoft', 'A light touch paints with a softer edge'),
      num('Curve', o, 'pCurve', -1, 1, 'Above 0 a light touch already gives a lot; below 0 you need to press harder'),
      num('Minimum', o, 'pMin', 0, 1, 'What the lightest touch still gives'),
      head('Effects'),
      num('Scatter', o, 'scatter', 0, 3, 'Spreads dabs around the line, as a share of the size'),
      num('Size jitter', o, 'sizeJit', 0, 1, 'Each dab a random amount smaller'),
      num('Angle jitter', o, 'angleJit', 0, 1, 'Each dab turned a random amount (1 = any angle)'));
    if (P.tool === 'brush') pop.append(num('Hue jitter', o, 'hueJit', 0, 1, 'Each dab a little different in colour'), num('Value jitter', o, 'valJit', 0, 1, 'Each dab a little lighter or darker'));
    const row = el('div', 'pt-row');
    row.append(btn('Load picture…', 'Use a picture as the tip: its transparency, or its brightness (white paints)', () => tipFile.click()));
    pop.append(head('Picture tip'), row, chk('Invert', o, 'tipInvert', 'Swap where the picture paints and where it does not', () => tips.clear()));
  }
  function buildCtx() {
    ctx.textContent = '';
    const t = P.tool; const o = opt[t]; const add = (...xs) => ctx.append(...xs.flat());
    if (t === 'brush' || t === 'eraser') {
      const tip = selectField('Tip', o.tip, B.TIPS, (v) => { o.tip = v; saveOpt(); if (v === 'picture' && !picData) tipFile.click(); }); tip.title = 'The shape of the brush';
      add(tip, num('Size', o, 'size', 1, 500, 'Brush size in pixels ([ and ] change it)', need), num('Softness', o, 'soft', 0, 1, 'How much of the edge fades out: 0 hard, 1 very soft'),
        num('Opacity', o, 'opacity', 0, 1, 'The most one stroke can reach, however often you go over a spot'), num('Flow', o, 'flow', 0.02, 1, 'Paint per dab; low flow builds up where you go over it'));
      if (t === 'brush') { const m = selectField('Mode', o.mode, B.MODES, (v) => { o.mode = v; saveOpt(); }); m.title = 'Paint, or blur, smudge, lighten or darken what is already on the layer'; add(m); }
      const more = btn('Brush…', 'Spacing, smoothing, pen pressure, scatter, jitter and picture tips', () => { if (pop.hidden) { buildPop(); pop.style.top = `${ctx.getBoundingClientRect().bottom + 4}px`; pop.hidden = false; } else pop.hidden = true; more.classList.toggle('on', !pop.hidden); });
      more.classList.toggle('on', !pop.hidden); add(more);
    } else if (t === 'fill') {
      add(num('Tolerance', o, 'tol', 0, 255, 'How different a colour can be and still be filled', null, true),
        chk('All layers', o, 'all', 'Find the area to fill from everything you see, not just this layer'), btn('Fill all', 'Fill the whole layer, or the selection, with the first colour', fillAll));
    } else if (t === 'gradient') {
      add(seg(o, 'type', [['linear', 'Straight', 'From one side to the other'], ['radial', 'Round', 'From a centre outwards']]),
        chk('Fade out', o, 'clear', 'Fade the first colour to see-through instead of using the second colour'), num('Opacity', o, 'opacity', 0, 1, 'Strength of the gradient'));
    } else if (t === 'select') {
      add(seg(o, 'mode', [['rect', 'Box', 'Drag a box'], ['ellipse', 'Round', 'Drag an ellipse'], ['lasso', 'Lasso', 'Draw around an area']]),
        btn('All', 'Select everything (Ctrl+A)', () => { const p = new Path2D(); p.rect(0, 0, P.W, P.H); setSel(p); }),
        btn('None', 'Clear the selection (Ctrl+D)', () => setSel(null)), btn('Invert', 'Select everything else', invertSel));
    } else if (t === 'move') {
      add(el('span', 'pt-note', 'Drag to move the layer or the selection.'), btn('Flip ↔', 'Mirror the layer left to right', () => flip(true)), btn('Flip ↕', 'Mirror the layer top to bottom', () => flip(false)));
    } else if (t === 'shape') {
      add(seg(opt.shape, 'kind', [['ellipse', 'Ellipse', 'Drag to draw; Shift for a circle'], ['rect', 'Box', 'Drag to draw; Shift for a square'], ['free', 'Free', 'Draw freely; the line is smoothed into curves'], ['pen', 'Pen', 'Click points, drag for curves'], ['leaf', 'Leaf', 'Drag from the base to the tip']], () => finishPen()));
      if (opt.shape.kind === 'free') add(chk('Closed', opt.shape, 'closed', 'Join the end back to the start so it can be filled'));
      if (opt.shape.kind === 'leaf') add(leafBar());
      if (opt.shape.kind === 'pen') add(btn('Finish', 'Finish the shape (Enter)', () => finishPen()));
      add(el('span', 'pt-sep'), styleBar());
    } else if (t === 'edit') {
      if (P.shapeSel) {
        add(styleBar());
        if (P.shapeSel.s.leaf) add(el('span', 'pt-sep'), leafBar());
        add(btn('Delete', 'Delete this shape (Delete)', deleteShape));
      } else add(el('span', 'pt-note', 'Click a shape to edit it.'));
    } else if (t === 'picker') add(el('span', 'pt-note', 'Click the picture to take a colour.'));
    else if (t === 'hand') add(el('span', 'pt-note', 'Drag to move around. Mouse wheel or Ctrl+wheel zooms, two fingers on a touchpad move, pinch zooms.'), btn('Fit', 'Show the whole picture', fit), btn('100%', 'Show the picture at its real size', () => { const r = view.getBoundingClientRect(); zoomAt(1 / P.view.k, r.width / 2, r.height / 2); }));
  }

  // ---------- layers panel ----------
  const list = el('div', 'pt-layers'); const props = el('div', 'pt-props');
  const fileIn = el('input'); fileIn.type = 'file'; fileIn.accept = 'image/*'; fileIn.hidden = true;
  fileIn.addEventListener('change', () => {
    const f = fileIn.files?.[0]; fileIn.value = ''; if (!f) return;
    const url = URL.createObjectURL(f);
    loadImage(url).then((img) => {
      const l = addLayer('pixel', f.name.replace(/\.[^.]+$/, '') || 'Picture');
      const s = Math.min(P.W / img.width, P.H / img.height, 1);
      l.ctx.drawImage(img, (P.W - img.width * s) / 2, (P.H - img.height * s) / 2, img.width * s, img.height * s); l.ver++; commit();
    }).catch(() => say('That file could not be read as a picture.')).finally(() => URL.revokeObjectURL(url));
  });
  const layerBtns = el('div', 'pt-row');
  layerBtns.append(
    btn('+ Paint', 'New paint layer', () => { addLayer('pixel'); commit(); }),
    btn('+ Shapes', 'New layer for shapes', () => { addLayer('shape'); commit(); }),
    btn('+ Colour', 'New layer filled with the first colour', () => { const l = addLayer('pixel', 'Colour'); l.ctx.fillStyle = P.color; l.ctx.fillRect(0, 0, P.W, P.H); l.ver++; commit(); }),
    btn('+ Picture', 'Add a picture from a file as a new layer', () => fileIn.click()));
  const layerOps = el('div', 'pt-row');
  layerOps.append(
    btn('▲', 'Move layer up', () => shiftLayer(1)), btn('▼', 'Move layer down', () => shiftLayer(-1)),
    btn('Copy', 'Duplicate the layer', duplicate), btn('Delete', 'Delete the layer', () => {
      if (P.layers.length < 2) { say('The last layer cannot be deleted.'); return; }
      P.layers.splice(P.active, 1); P.active = Math.max(0, P.active - 1); P.shapeSel = null; commit();
    }));
  const adjBox = el('div');
  side.append(el('h4', '', 'Layers'), layerBtns, list, layerOps, props, fileIn);
  adjPanel.append(adjBox);
  // Each dock: a tab on the outer edge that opens and closes its panel; open or closed is remembered. The picture
  // stays put on screen when the view's left edge moves.
  function dock(box, key, label, tip, panel, tabFirst) {
    const tab = el('button', 'pt-tab', label); tab.type = 'button'; tab.title = tip;
    const set = (on) => { panel.hidden = !on; tab.classList.toggle('on', on); tab.setAttribute('aria-expanded', String(on)); };
    tab.addEventListener('click', () => {
      const x0 = view.getBoundingClientRect().left;
      set(panel.hidden); opt.dock[key] = !panel.hidden; saveOpt();
      P.view = { ...P.view, x: P.view.x - (view.getBoundingClientRect().left - x0) }; need();
    });
    box.append(...(tabFirst ? [tab, panel] : [panel, tab])); set(opt.dock[key] !== false);
  }
  dock(dockL, 'adjust', 'Adjust', 'Show or hide the layer adjustments', adjPanel, true);
  dock(dockR, 'edit', 'Edit', 'Show or hide the layers', side, false);
  function shiftLayer(d) {
    const i = P.active; const j = i + d; if (j < 0 || j >= P.layers.length) return;
    [P.layers[i], P.layers[j]] = [P.layers[j], P.layers[i]]; P.active = j; commit();
  }
  function duplicate() {
    const s = L(); const l = mkLayer(s.kind, `${s.name} copy`);
    Object.assign(l, { visible: s.visible, opacity: s.opacity, blend: s.blend, adj: { ...s.adj }, adjMask: s.adjMask, shapes: structuredClone(s.shapes) });
    l.ctx.drawImage(s.canvas, 0, 0); P.layers.splice(P.active + 1, 0, l); P.active++; commit();
  }
  function refreshLayers() {
    list.textContent = '';
    for (let i = P.layers.length - 1; i >= 0; i--) {
      const l = P.layers[i]; const row = el('div', `pt-layer${i === P.active ? ' on' : ''}`);
      const eye = btn(l.visible ? '◉' : '○', l.visible ? 'Hide layer' : 'Show layer', (e) => { e.stopPropagation(); l.visible = !l.visible; commit(); }, 'pt-eye');
      const name = el('span', 'pt-name', l.name); name.title = 'Double click to rename';
      const tag = el('span', 'pt-tag', l.kind === 'shape' ? 'shapes' : adjPlain(l.adj) ? '' : 'adjusted');
      row.append(eye, name, tag);
      row.addEventListener('click', () => { if (P.active !== i) { P.active = i; P.shapeSel = null; refresh(); } });
      name.addEventListener('dblclick', () => {
        const inp = el('input', 'pt-rename'); inp.value = l.name; name.replaceWith(inp); inp.focus(); inp.select();
        const done = () => { const v = inp.value.trim(); if (v && v !== l.name) { l.name = v; commit(); } else refreshLayers(); };
        inp.addEventListener('blur', done); inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') inp.blur(); if (e.key === 'Escape') { inp.value = l.name; inp.blur(); } });
      });
      list.append(row);
    }
  }
  function refreshProps() {
    props.textContent = ''; const l = L(); if (!l) return;
    const op = numberField('Opacity', l.opacity, { min: 0, max: 1 }, (v) => { l.opacity = v; need(); }, commit); op.title = 'How see-through the whole layer is';
    const bl = selectField('Blend', l.blend, BLENDS, (v) => { l.blend = v; commit(); }); bl.title = 'How the layer mixes with the layers below';
    props.append(op, bl);
    if (l.kind === 'shape') props.append(btn('Rasterize', 'Turn the shapes into paint so brushes and fills work on them. They can no longer be edited as shapes.', () => rasterize()));
    refreshAdjust();
  }
  function refreshAdjust() {
    adjBox.textContent = ''; const l = L(); if (!l) return;
    const props = adjBox; // the adjustments live in their own dock
    const a = l.adj; const set = (k) => (v) => { a[k] = v; need(); };
    const nf = (label, k, min, max, tip, unit) => { const f = numberField(label, a[k], { min, max, unit }, set(k), commit); f.title = tip; return f; };
    const cf = (label, k, tip) => { const f = checkField(label, a[k], (v) => { a[k] = v; commit(); }); f.title = tip; return f; };
    const head = el('h4', '', 'Adjustments'); head.append(el('span', 'pt-of', ` · ${l.name}`));
    props.append(head,
      cf('Remove lighting', 'light', 'Evens out light and shade baked into a photo, so only colour and detail stay'),
      nf('Strength', 'lightStrength', 0, 1, 'How much of the lighting is taken out'),
      nf('Radius', 'lightRadius', 4, 256, 'Size of the light patches to even out, in pixels', 'px'),
      nf('Hue', 'hue', -180, 180, 'Turn the colours around the colour wheel', '°'),
      nf('Saturation', 'saturation', -1, 1, 'More or less colourful'),
      nf('Brightness', 'brightness', -1, 1, 'Lighter or darker'),
      nf('Contrast', 'contrast', -1, 1, 'More or less difference between light and dark'),
      nf('Gamma', 'gamma', 0.2, 3, 'Brightens or darkens the middle tones'),
      nf('Black', 'black', 0, 1, 'Values below this turn black'),
      nf('White', 'white', 0, 1, 'Values above this turn white'),
      cf('Invert', 'invert', 'Turn the colours into their opposites'));
    const row = el('div', 'pt-row');
    row.append(
      btn(l.adjMask ? 'Everywhere' : 'In selection', l.adjMask ? 'Let the adjustments work on the whole layer again' : 'Limit the adjustments to the selected area', () => {
        if (l.adjMask) l.adjMask = null;
        else if (P.sel) l.adjMask = alphaOf(P.sel.mask.getContext('2d').getImageData(0, 0, P.W, P.H));
        else { say('Select an area first.'); return; }
        commit();
      }),
      btn('Reset', 'Undo all adjustments on this layer', () => { l.adj = { ...ADJ }; l.adjMask = null; commit(); }),
      btn('Bake', 'Work the adjustments into the layer\'s pixels', () => bake()));
    props.append(row);
  }
  function refresh() {
    refreshLayers(); refreshProps(); buildCtx();
    undoB.disabled = hi <= 0; redoB.disabled = hi >= hist.length - 1; need();
  }

  // ---------- start ----------
  function loadImage(src) {
    return new Promise((res, rej) => {
      const img = new Image();
      if (!/^(data|blob):/.test(src)) img.crossOrigin = 'anonymous';
      img.onload = () => res(img);
      // Without sharing allowed by its site it still shows; Apply then explains why it cannot save.
      img.onerror = () => { if (img.crossOrigin) { img.removeAttribute('crossorigin'); img.src = src; } else rej(); };
      img.src = src;
    });
  }
  let closed = false;
  function close() {
    if (closed) return; closed = true;
    endAction(); closeColor(); cancelAnimationFrame(raf); ro.disconnect();
    removeEventListener('keydown', onKey, true); removeEventListener('keyup', onKeyUp, true); removeEventListener('blur', onBlur);
    root.remove(); if (open?.root === root) open = null;
  }
  // The saved document: pixels and masks as PNG data URLs, shapes and adjustments as plain data.
  function maskUrl(m) {
    const img = new ImageData(P.W, P.H);
    for (let i = 0; i < m.length; i++) { img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255; img.data[i * 4 + 3] = m[i]; }
    const c = cv(); c.getContext('2d').putImageData(img, 0, 0); return c.toDataURL('image/png');
  }
  function docState() {
    return {
      v: 1, W: P.W, H: P.H, active: P.active,
      layers: P.layers.map((l) => ({
        name: l.name, kind: l.kind, visible: l.visible, opacity: l.opacity, blend: l.blend, adj: { ...l.adj },
        mask: l.adjMask ? maskUrl(l.adjMask) : null, png: l.kind === 'pixel' ? l.canvas.toDataURL('image/png') : null,
        shapes: l.kind === 'shape' ? structuredClone(l.shapes) : [],
      })),
    };
  }
  async function loadState(st) {
    const s = normState(st); if (!s) return false;
    const load = (u) => (u ? loadImage(u).catch(() => null) : null);
    const [pics, masks] = await Promise.all([Promise.all(s.layers.map((l) => load(l.png))), Promise.all(s.layers.map((l) => load(l.mask)))]);
    if (closed) return true;
    setSize(s.W, s.H);
    P.layers = s.layers.map((d, i) => {
      const l = mkLayer(d.kind, d.name); Object.assign(l, { visible: d.visible, opacity: d.opacity, blend: d.blend, adj: d.adj, shapes: d.shapes });
      if (pics[i]) l.ctx.drawImage(pics[i], 0, 0, P.W, P.H);
      if (masks[i]) { const c = cv(); const x = c.getContext('2d'); x.drawImage(masks[i], 0, 0, P.W, P.H); l.adjMask = alphaOf(x.getImageData(0, 0, P.W, P.H)); }
      return l;
    });
    P.active = s.active; P.shapeSel = null; hist = []; hi = -1; commit(); savedAt = edits; fit();
    return true;
  }
  function startImage() {
    if (!image) return;
    loadImage(image).then((img) => {
      if (closed) return;
      setSize(clampSize(img.naturalWidth || img.width), clampSize(img.naturalHeight || img.height));
      const pic = mkLayer('pixel', 'Picture'); pic.ctx.drawImage(img, 0, 0, P.W, P.H);
      P.layers.forEach((l) => { l.ver++; }); P.layers.unshift(pic); P.active = 1;
      hist = []; hi = -1; commit(); savedAt = edits; fit();
    }).catch(() => say('The picture could not be loaded; starting with an empty one.'));
  }
  P.layers = [mkLayer('pixel', 'Layer 1')];
  toolBtns.brush.classList.add('on'); cursor();
  commit(); savedAt = edits; requestAnimationFrame(fit);
  if (state) loadState(state).catch(() => false).then((ok) => { if (!ok) { say('The saved layers could not be read; starting from the picture.'); startImage(); } });
  else startImage();
  return { root, close, isOpen: () => !closed };
}
