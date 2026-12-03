// The texture packer: every cutout of the chosen materials laid out on one square, like a UV editor. Each piece
// moves by its middle dot and turns and scales by the dot on its ring (both work with a finger). Packing draws
// every map of every piece into one set of textures, turns normals with their pieces, and can move the plant
// over to the new material.
import { doc, commit, changed, undo, redo, primary } from './doc.js';
import { maxRects } from './maxrects.js';
import { el, numberField, selectField } from './fields.js';
import { atlasPixels, textureSource, slotPixels } from './textures.js';
import { kindOfSlot, isPlain } from '../leaf/mapadjust.js';
import { meshCutout } from '../leaf/cutout.js';
import { rotateNormal } from '../leaf/imgops.js';
import { sproutFromPixels } from './sprout.js';
import { EXPORT_DEFAULTS, SIZES, exportFields, saveMaps, fold, sizeOf, withDefaults } from './texout.js';
import { rotateUv } from '../engine/tube.js';
import { meshKinds } from '../engine/expand.js';
import { snapBar, snapOn, snapTo, snapStep } from './snap.js';

// Piece middles snap to steps of the sheet's height; the move step counts grid cells, 8 to the height.
const packStep = () => snapStep('pack', 'move') / 8;

const inPoly = (poly, x, y) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[i]; const [bx, by] = poly[j];
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
};

// A piece's outline turned by r about its middle (sc): its box size and where the middle sits in that box.
export function turnedBox(px, sc, r) {
  const c = Math.cos(r); const sn = Math.sin(r);
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const [px0, py0] of px) {
    const dx = px0 - sc[0]; const dy = py0 - sc[1];
    const x = dx * c - dy * sn; const y = dx * sn + dy * c;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  return { w: x1 - x0, h: y1 - y0, ox: -x0, oy: -y0, r };
}

// The turn (under a quarter) that wraps the outline in the smallest box.
function tightTurn(px, sc) {
  let best = 0; let area = Infinity;
  for (let d = 0; d < 90; d += 3) { const t = turnedBox(px, sc, (d * Math.PI) / 180); if (t.w * t.h < area - 1e-9) { area = t.w * t.h; best = t.r; } }
  return best;
}

const rectOf = (it) => [[it.sc[0] - it.w / 2, it.sc[1] - it.h / 2], [it.sc[0] + it.w / 2, it.sc[1] - it.h / 2], [it.sc[0] + it.w / 2, it.sc[1] + it.h / 2], [it.sc[0] - it.w / 2, it.sc[1] + it.h / 2]];

// Where a piece sits on the sheet now, as a box (for keeping other pieces off it).
export function sheetBox(it, px = rectOf(it)) {
  const t = turnedBox(px, it.sc, it.rot || 0);
  return { x: it.cx - t.ox * it.k, y: it.cy - t.oy * it.k, w: t.w * it.k, h: t.h * it.k };
}

// Packs the pieces (MaxRects) as large as still fits the sheet `aspect` wide and 1 high, around the `taken` boxes.
// Each piece keeps its scale next to the others (all grow or shrink by one factor); a piece without a scale yet
// takes the average one. A piece may turn a quarter, or to its tightest box, unless its turn is locked (tubes only
// by quarters). A locked scale is kept when it fits; when it does not, locked pieces scale with the rest and this
// returns 'scaled'. Returns false when they do not fit at all.
export function autoPack(list, pad = 0.01, aspect = 1, { taken = [], outline = () => null } = {}) {
  if (!list.length) return true;
  const known = list.filter((it) => it.k > 0);
  const mean = known.length ? known.reduce((a, it) => a + it.k, 0) / known.length : 1;
  const boxes = list.map((it) => {
    const px = outline(it) || rectOf(it);
    // Tubes and trims turn by quarters only, so trims stay square to the sheet and keep repeating.
    const q = Math.PI / 2; const tight = it.tube || it.trim ? 0 : tightTurn(px, it.sc);
    const rs = it.lockRot ? [it.rot || 0] : [...new Set([0, q, tight, tight + q].map((r) => Math.round(r * 1e6) / 1e6))];
    return { it, turns: rs.map((r) => turnedBox(px, it.sc, r)), rel: it.k > 0 ? it.k : mean, k: it.lockScale && it.k > 0 ? it.k : undefined };
  });
  let at = maxRects(boxes, { pad, aspect, taken });
  let freed = false;
  if (!at && boxes.some((b) => b.k != null)) { for (const b of boxes) b.k = undefined; at = maxRects(boxes, { pad, aspect, taken }); freed = true; }
  if (!at) return false;
  at.forEach((a, i) => {
    const t = boxes[i].turns[a.turn];
    Object.assign(boxes[i].it, { rot: t.r, k: a.k, cx: a.x + t.ox * a.k, cy: a.y + t.oy * a.k });
  });
  return freed ? 'scaled' : true;
}

// Texel density, in sheet pixels per metre on the plant. Presets: 1 is 1024 px/m.
export const TD_PRESETS = [0.25, 0.5, 1, 2, 4];
export const TD_UNIT = 1024;
// k: sheet heights per picture pixel; H: sheet height in pixels; ppm: picture pixels per metre on the plant.
export const tdOf = (k, H, ppm) => k * H * ppm;
export const kForTd = (td, H, ppm) => td / (H * ppm);

// Picture pixels per metre on the plant, for each piece ('mat|cut' or 'mat|tube:node'), measured from the built
// meshes: the square root of the picture area over the surface area their triangles cover. A leaf triangle belongs
// to the cutout its middle falls in. srcs: [{ nodeId, kind, position (cm), uv, index, material: { texture } }].
export function pictureDensity(srcs, mats, dimsOf) {
  const acc = new Map();
  const cuts = new Map(mats.map((m) => [m.id, (m.cutouts || []).filter((c) => c.outlinePx).map((c) => ({ c, b: bounds(c.outlinePx) }))]));
  for (const s of srcs) {
    const m = mats.find((x) => x.texture && x.texture === s.material?.texture);
    const wh = m && dimsOf(m);
    if (!wh || !s.index?.length) continue;
    const [tw, th] = wh; const P = s.position; const U = s.uv;
    const leaf = s.kind === 'leaf';
    for (let t = 0; t < s.index.length; t += 3) {
      const [a, b, c] = [s.index[t], s.index[t + 1], s.index[t + 2]];
      const ux = [U[a * 2] * tw, U[b * 2] * tw, U[c * 2] * tw]; const uy = [(1 - U[a * 2 + 1]) * th, (1 - U[b * 2 + 1]) * th, (1 - U[c * 2 + 1]) * th];
      const pa = Math.abs((ux[1] - ux[0]) * (uy[2] - uy[0]) - (ux[2] - ux[0]) * (uy[1] - uy[0])) / 2;
      const e1 = [0, 1, 2].map((i) => P[b * 3 + i] - P[a * 3 + i]); const e2 = [0, 1, 2].map((i) => P[c * 3 + i] - P[a * 3 + i]);
      const wa = Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]) / 2 / 1e4;
      if (!(pa > 0 && wa > 0)) continue;
      let key = null;
      if (!leaf) key = `${m.id}|tube:${s.nodeId}`;
      else {
        const x = (ux[0] + ux[1] + ux[2]) / 3; const y = (uy[0] + uy[1] + uy[2]) / 3;
        const hit = cuts.get(m.id).find(({ c: cut, b: [x0, y0, x1, y1] }) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && inPoly(cut.outlinePx, x, y));
        if (hit) key = `${m.id}|${hit.c.id}`;
      }
      if (!key) continue;
      const v = acc.get(key) || [0, 0]; v[0] += pa; v[1] += wa; acc.set(key, v);
    }
  }
  return new Map([...acc].map(([k, [pa, wa]]) => [k, Math.sqrt(pa / wa)]));
}

// Where a point of a piece's source picture lands on the packed sheet, S pixels high.
export function place(it, [px, py], S = 1) {
  const c = Math.cos(it.rot); const s = Math.sin(it.rot);
  const x = (px - it.sc[0]) * it.k; const y = (py - it.sc[1]) * it.k;
  return [(it.cx + x * c - y * s) * S, (it.cy + x * s + y * c) * S];
}

// A tube's UV at a (0..1 around) and b (0..1 along one repeat), as tube.js lays it out on Spline nodes; `wrap` is
// how many tileU fit round (2 on old tubes with Even texel size off, else 1). shortcut: Twist and the tile range are left out, fine for a box.
export function tubeUv(P, a, b, wrap = P.uvMatch === false ? 2 : 1) {
  const fixU = P.uvFix === 'U';
  const u = (P.flipU ? -1 : 1) * (fixU ? 1 : (+P.tileU || 1) * wrap) * a + (+P.offsetU || 0);
  const v = (P.flipV ? -1 : 1) * (P.uvFix === 'V' ? 1 : +P.tileV || 1) * b + (+P.offsetV || 0);
  const uv = [u, v];
  rotateUv(uv, 0, 1, +P.uvAngle || 0);
  return uv;
}

// The tube's box on its picture, in source pixels (v up, pixels down), as the four corners of one tile.
export const tubeRectPx = (P, tw, th, wrap = P.uvMatch === false ? 2 : 1) => [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => { const [u, v] = tubeUv(P, a, b, wrap); return [u * tw, (1 - v) * th]; });

// The UV map of a packed tube piece: old picture (tw by th pixels) to the sheet `aspect` wide.
export const sheetMap = (it, tw, th, aspect) => ([u, v]) => { const [x, y] = place(it, [u * tw, (1 - v) * th]); return [x / aspect, 1 - y]; };

// New UV params so the tube reads the same texels where T moved them: scale and turn from where its U and V
// edges go, offsets solved last. shortcut: exact when T keeps right angles (square picture and sheet), otherwise close.
export function remapTubeUv(P, T, wrap = P.uvMatch === false ? 2 : 1) {
  const d = (p, q) => [q[0] - p[0], q[1] - p[1]];
  const F = (Q, a, b) => tubeUv(Q, a, b, wrap);
  const o0 = F(P, 0, 0); const eA = d(o0, F(P, 1, 0));
  const o = T(o0); const dA = d(o, T(F(P, 1, 0))); const dB = d(o, T(F(P, 0, 1)));
  // Fit U or V can't scale, so the piece gets plain tiles that cover the same: V once along the line is Tile V without distance.
  const q = { ...P, tileU: Math.hypot(...dA) / wrap, tileV: Math.hypot(...dB), uvFix: 'none' };
  if (P.uvFix === 'V') q.absLength = false;
  const turn = (Math.atan2(dA[1], dA[0]) - Math.atan2(eA[1], eA[0])) * (180 / Math.PI);
  const wrapDeg = (x) => ((((x + 180) % 360) + 360) % 360) - 180;
  const at = (deg) => { const z = { ...q, uvAngle: wrapDeg((+P.uvAngle || 0) + deg), offsetU: 0, offsetV: 0 }; const e = d(F(z, 0, 0), F(z, 1, 0)); return [z, Math.hypot(e[0] - dA[0], e[1] - dA[1])]; };
  // Whichever way the engine turns, the sign that lands U on its new edge wins.
  const [p1, e1] = at(turn); const [p2, e2] = at(-turn);
  const z = e1 <= e2 ? p1 : p2;
  const f = (x, y) => F({ ...z, offsetU: x, offsetV: y }, 0, 0);
  const z0 = f(0, 0); const ex = d(z0, f(1, 0)); const ey = d(z0, f(0, 1)); const r = d(z0, o);
  const det = ex[0] * ey[1] - ex[1] * ey[0] || 1;
  return { ...(P.uvFix === 'V' ? { absLength: false } : {}), tileU: z.tileU, tileV: z.tileV, uvAngle: z.uvAngle, uvFix: 'none', offsetU: (r[0] * ey[1] - r[1] * ey[0]) / det, offsetV: (ex[0] * r[1] - ex[1] * r[0]) / det };
}

// Which material a node's tube reads: its own tube material when it has leaves beside it.
export const tubeMatKey = (P) => (meshKinds(P).length > 1 && P.tubeMaterial ? 'tubeMaterial' : 'material');
const hasTube = (n) => meshKinds(n.params || {}).includes('tube');
const dims = (img) => [img.naturalWidth || img.width || 1, img.naturalHeight || img.height || 1];
// The tube settings packing changes, kept as they were so the tube can be packed again.
const TUBE_UV = ['tileU', 'tileV', 'uvAngle', 'uvFix', 'offsetU', 'offsetV', 'absLength'];
const keyOf = (it) => `${it.mat}|${it.tube ? `tube:${it.tube}` : it.cut}`;

// The whole picture as one piece: a rectangle cut like a cutout, masked by the material's opacity when packed.
export const WHOLE = 'whole';
export const wholeCut = (w, h) => ({ id: WHOLE, name: 'Whole texture', outlinePx: [[0, 0], [w, 0], [w, h], [0, h]], basePx: [w / 2, h], tipPx: [w / 2, 0] });
// A piece is packed unless unticked; the whole picture only when ticked, or when the material has nothing else.
// Ticking or unticking is kept, so a whole picture stays as chosen when cutouts are added later.
export const pieceOn = (s, p) => !s.skip?.includes(p.key) && (!p.optIn || !!s.use?.includes(p.key));
export function setPieceOn(s, key, on) {
  s.skip = (s.skip || []).filter((x) => x !== key);
  s.use = (s.use || []).filter((x) => x !== key);
  if (on) s.use.push(key); else s.skip.push(key);
}

function bounds(pts) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return [x0, y0, x1, y1];
}

// A cutout shows its picture once; a tube's box repeats it, as the tube does.
function drawSource(g, img, it, cut, tw, th) {
  if (!it.tube) { g.drawImage(img, 0, 0, tw, th); return; }
  const pat = g.createPattern(img, 'repeat');
  const [w, h] = dims(img);
  pat.setTransform(new DOMMatrix().scale(tw / w, th / h));
  g.fillStyle = pat;
  const [x0, y0, x1, y1] = bounds(cut.outlinePx);
  g.fillRect(x0, y0, x1 - x0, y1 - y0);
}

// A gray picture of one channel of a map, as a canvas for drawing.
async function channelCanvas(name, ch, adj = null) {
  const img = await slotPixels(name, adj, doc.assets);
  if (!img) return null;
  const k = 'RGBA'.indexOf(ch || 'R');
  for (let i = 0; i < img.data.length; i += 4) { const v = img.data[i + k]; img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v; img.data[i + 3] = 255; }
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  c.getContext('2d').putImageData(img, 0, 0);
  return c;
}

export class TexturePacker {
  constructor(root, deps) {
    this.root = root;
    this.deps = deps;
    this.canvas = root.querySelector('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.side = root.querySelector('.pack-body');
    this.view = { x: 0, y: 0, k: 400 };
    this.images = new Map();
    this.outlines = new Map(); // piece key -> its outline in source pixels (not saved)
    this.sel = -1; // the piece whose settings show
    this.picked = new Set(); // keys of every picked piece
    this.touches = new Map();
    root.querySelector('[data-close]').addEventListener('click', () => this.close());
    for (const [label, tip, fn] of [['↶', 'Undo (Ctrl+Z)', () => this.step(undo)], ['↷', 'Redo (Ctrl+Shift+Z)', () => this.step(redo)]]) {
      const b = el('button', 'mini', label); b.title = tip; b.setAttribute('aria-label', tip.split(' (')[0]);
      b.addEventListener('click', fn);
      root.querySelector('[data-pack]').before(b);
    }
    root.querySelector('[data-pack]').addEventListener('click', () => this.packAndSave());
    root.querySelector('[data-pack]').before(snapBar('pack', ['move', 'turn', 'scale'], () => this.draw()));
    // Drag the window by its top bar (not its controls); the place is kept for the session.
    const card = root.querySelector('.pack-card'); const top = root.querySelector('.pack-top');
    let grab = null; let at = [0, 0];
    top.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button, label, input, select, .atlas-tools')) return;
      grab = [e.clientX, e.clientY, ...at]; top.setPointerCapture(e.pointerId);
    });
    top.addEventListener('pointermove', (e) => {
      if (!grab) return;
      const ui = parseFloat(getComputedStyle(root).zoom) || 1;
      place([grab[2] + (e.clientX - grab[0]) / ui, grab[3] + (e.clientY - grab[1]) / ui]);
    });
    top.addEventListener('pointerup', () => { grab = null; });
    // Kept on screen: its top bar never leaves the window, also when the window or tablet turns.
    const place = (xy) => {
      const ui = parseFloat(getComputedStyle(root).zoom) || 1;
      const W = innerWidth / ui; const H = innerHeight / ui; const w = card.offsetWidth; const h = card.offsetHeight;
      const mx = Math.max(0, (W - w) / 2); const my = Math.max(0, (H - h) / 2);
      at = [Math.min(mx, Math.max(-mx, xy[0])), Math.min(my, Math.max(-my, xy[1]))];
      card.style.transform = `translate(${at[0]}px, ${at[1]}px)`;
    };
    addEventListener('resize', () => place(at));
    this.placeCard = () => place(at);
    // A new sheet size reshapes the sheet and lays the pieces out again to fit it.
    this.side.addEventListener('change', async () => {
      if (this.aspect === this.shownAspect) return;
      this.shownAspect = this.aspect;
      await this.sync(true); this.fit(); this.draw();
    });
    for (const [k, d] of [['remap', true], ['prune', false]]) {
      const box = root.querySelector(`[data-${k}]`);
      box.addEventListener('change', () => { this.state[k] = box.checked; });
      this.boxes = { ...this.boxes, [k]: [box, d] };
    }
    root.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.target.tagName === 'INPUT') return;
      const k = e.key.toLowerCase(); const ctrl = e.ctrlKey || e.metaKey;
      if (e.key === 'Escape') this.close();
      else if (ctrl && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); this.step(redo); }
      else if (ctrl && k === 'z') { e.preventDefault(); this.step(undo); }
      else if (k === 'a' && !ctrl) { this.picked = new Set(this.state.items.map(keyOf)); this.sel = this.state.items.length ? 0 : -1; this.render(); this.draw(); }
    });
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => this.down(e));
    c.addEventListener('pointermove', (e) => this.move(e));
    c.addEventListener('pointerup', (e) => this.up(e));
    c.addEventListener('pointercancel', (e) => this.up(e));
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const [sx, sy] = this.screen(e);
      const f = Math.exp(-Math.max(-200, Math.min(200, e.deltaY)) * 0.002);
      const v = this.view; const k = Math.min(8000, Math.max(50, v.k * f));
      v.x = sx - ((sx - v.x) / v.k) * k; v.y = sy - ((sy - v.y) / v.k) * k; v.k = k;
      this.draw();
    }, { passive: false });
    new ResizeObserver(() => { if (this.isOpen()) this.resize(); }).observe(c.parentElement);
  }

  isOpen() { return !this.root.hidden; }

  get state() {
    const p = (doc.graph.pack ||= { mats: null, items: [] });
    p.parked ||= [];
    p.settings = withDefaults(p.settings, { ...EXPORT_DEFAULTS, name: 'Packed' });
    return p;
  }

  // Every material with a picture can be packed: its cutouts, its tubes, or the whole picture.
  get candidates() { return (doc.graph.materials || []).filter((m) => m.texture); }

  // Tubes mapped into trims follow the trims, so they are not pieces of their own.
  // A tube already moved onto the packed material still counts as a piece of the material it came from.
  tubesOf(m) {
    const src = this.state.tubeSrc || {};
    return doc.graph.nodes.filter((n) => hasTube(n) && (n.params.uvTrim || 'off') === 'off' && (this.movedTube(n) ? src[n.id].mat === m.id : n.params[tubeMatKey(n.params)] === m.id));
  }

  movedTube(n) { const s = this.state; return !!(s.tubeSrc?.[n.id] && s.result && n.params[tubeMatKey(n.params)] === s.result); }

  // The tube's UV settings on its own picture (before packing moved them onto the sheet).
  tubeP(n) { return this.movedTube(n) ? { ...n.params, ...this.state.tubeSrc[n.id].uv } : n.params; }

  // Every piece of a material: its enabled cutouts, then each tube that uses it as a box the size of its UV tile,
  // then the whole picture (left out by default when there are other pieces).
  piecesOf(m) {
    const img = this.images.get(m.texture);
    const ps = [
      ...(m.cutouts || []).filter((x) => x.enabled !== false).map((c, i) => ({ key: `${m.id}|${c.id}`, base: { mat: m.id, cut: c.id, ...(c.trim ? { trim: true } : {}) }, name: c.name || `Cutout ${i + 1}`, px: c.outlinePx })),
      ...this.tubesOf(m).map((n) => ({ key: `${m.id}|tube:${n.id}`, base: { mat: m.id, tube: n.id }, name: `${n.name || 'Spline'} tube`, px: img ? tubeRectPx(this.tubeP(n), ...dims(img)) : null })),
    ];
    return [...ps, { key: `${m.id}|${WHOLE}`, base: { mat: m.id, cut: WHOLE }, name: 'Whole texture', px: img ? wholeCut(...dims(img)).outlinePx : null, optIn: ps.length > 0 }];
  }

  get aspect() { const [W, H] = sizeOf(this.state.settings); return W / H; }

  // Opened on a packed material, or on one it was packed from, its saved layout comes back to work on.
  restoreLayout(matId) {
    const mats = doc.graph.materials || [];
    const cur = mats.find((m) => m.id === matId);
    const from = cur?.pack ? cur : mats.find((m) => m.pack?.mats?.includes(matId));
    if (from && doc.graph.pack?.result !== from.id) doc.graph.pack = { ...structuredClone(from.pack), result: from.id };
  }

  async open(matId = primary()?.params?.material) {
    this.root.hidden = false;
    this.placeCard();
    this.restoreLayout(matId);
    this.density = null;
    const s = this.state;
    for (const [k, [box, d]] of Object.entries(this.boxes)) box.checked = s[k] ?? d;
    s.mats ||= this.candidates.map((m) => m.id);
    await this.sync();
    this.shownAspect = this.aspect;
    this.resize();
    this.fit();
    this.render();
  }

  close() { this.root.hidden = true; commit(); }

  // One piece per enabled cutout of the chosen materials. Every piece keeps its own place, turn, scale and locks,
  // also while it is unticked (parked); new pieces go into the free space and the others stay where they are.
  async sync(repack = false) {
    const s = this.state;
    const old = new Map([...s.parked, ...s.items].map((it) => [keyOf(it), it]));
    const items = []; const parked = [];
    for (const m of this.candidates.filter((x) => s.mats.includes(x.id))) {
      if (!this.images.has(m.texture)) this.images.set(m.texture, await textureSource(m.texture, doc.assets));
      for (const p of this.piecesOf(m).filter((x) => x.px)) {
        const [x0, y0, x1, y1] = bounds(p.px);
        const it = old.get(p.key) || { ...p.base, cx: 0.5, cy: 0.5, rot: 0, k: 0 };
        Object.assign(it, { w: x1 - x0, h: y1 - y0, sc: [(x0 + x1) / 2, (y0 + y1) / 2] });
        this.outlines.set(p.key, p.px);
        (pieceOn(s, p) ? items : parked).push(it);
      }
    }
    // Pieces of a material left out stay parked, so ticking it again brings them back as they were.
    for (const it of old.values()) if (!items.includes(it) && !parked.includes(it) && !s.mats.includes(it.mat)) parked.push(it);
    s.items = items; s.parked = parked;
    this.measure();
    const fresh = items.filter((it) => !(it.k > 0));
    this.guessScale(fresh, items.filter((it) => it.k > 0));
    if (repack || fresh.length === items.length) this.packInto(items, []);
    else if (fresh.length) this.packInto(fresh, items.filter((it) => !fresh.includes(it)));
    this.sel = Math.min(this.sel, items.length - 1);
    const live = new Set(items.map(keyOf));
    for (const k of this.picked) if (!live.has(k)) this.picked.delete(k);
  }

  // Picture pixels per metre of each piece, from the plant the 3D view shows (measured again when the plant changed).
  measure() {
    const srcs = (this.deps.view?.meshes || []).map((m) => m.userData?.src).filter(Boolean);
    if (this.density && this.densityOf === srcs[0] && this.densityN === srcs.length) return;
    this.densityOf = srcs[0]; this.densityN = srcs.length;
    try {
      this.density = pictureDensity(srcs, doc.graph.materials || [], (m) => { const img = this.images.get(m.texture); return img ? dims(img) : null; });
    } catch (e) { console.warn('Could not measure the pieces on the plant', e); this.density = new Map(); }
  }

  ppm(it) { return this.density?.get(keyOf(it)) || 0; }

  // New pieces start at the texel density of the others (or of the Density value), so packing keeps them even.
  guessScale(fresh, known) {
    const H = sizeOf(this.state.settings)[1];
    const tds = known.map((it) => (this.ppm(it) ? tdOf(it.k, H, this.ppm(it)) : 0)).filter(Boolean);
    const td = tds.length ? tds.reduce((a, b) => a + b, 0) / tds.length : this.state.td && !this.state.td.rel ? this.state.td.v : TD_UNIT;
    for (const it of fresh) if (this.ppm(it)) it.k = kForTd(td, H, this.ppm(it));
  }

  // Pieces whose place is locked stay put.
  pinned(it) { return !!(it.lockPos || this.partOf(it).c?.lockPos); }

  // Packs `list` around the pieces in `keep`, which stay put. Says so when they do not fit.
  packInto(list, keep) {
    const s = this.state;
    const outline = (it) => this.outlines.get(keyOf(it));
    const pins = list.filter((it) => this.pinned(it));
    const ok = autoPack(list.filter((it) => !pins.includes(it)), s.pad ?? 0.01, this.aspect, { taken: [...keep, ...pins].map((it) => sheetBox(it, outline(it))), outline });
    if (!ok) this.deps.toast?.('They do not fit in the free space. Make room, or lower the padding.');
    else if (ok === 'scaled') this.deps.toast?.('The locked scales did not fit, so those pieces were scaled with the others.', 5000);
    return ok;
  }

  get pickedItems() { return this.state.items.filter((it) => this.picked.has(keyOf(it))); }

  // Undo and Redo of the whole plant, which holds the layout; the packer then shows what came back.
  async step(fn) { fn(); await this.sync(); this.render(); this.draw(); }

  partOf(it) {
    const m = doc.graph.materials.find((x) => x.id === it.mat);
    if (it.cut === WHOLE) { const img = m && this.images.get(m.texture); return { m, c: img ? wholeCut(...dims(img)) : null }; }
    if (!it.tube) return { m, c: m?.cutouts?.find((x) => x.id === it.cut) };
    const n = doc.graph.nodes.find((x) => x.id === it.tube);
    const img = m && this.images.get(m.texture);
    return { m, n, c: n && img ? { name: `${n.name || 'Spline'} tube`, outlinePx: tubeRectPx(this.tubeP(n), ...dims(img)) } : null };
  }

  render() {
    const s = this.state;
    const b = this.side;
    b.replaceChildren();
    const mats = [];
    const cands = this.candidates;
    if (!cands.length) mats.push(el('p', 'empty', 'No materials with a picture yet.'));
    for (const m of cands) {
      const row = el('label', 'field check');
      const box = el('input'); box.type = 'checkbox'; box.checked = s.mats.includes(m.id);
      box.addEventListener('change', async () => { s.mats = box.checked ? [...s.mats, m.id] : s.mats.filter((x) => x !== m.id); await this.sync(); this.render(); this.draw(); });
      row.append(box, el('span', '', `${m.name} (${this.piecesOf(m).length})`));
      mats.push(row);
      // Its cutouts and tubes in a list that drops open; all are packed until one is unticked.
      if (!s.mats.includes(m.id)) continue;
      const cuts = this.piecesOf(m);
      const skipped = cuts.filter((c) => !pieceOn(s, c)).length;
      const drop = el('details', 'pack-cuts');
      drop.append(el('summary', '', `Pieces: ${cuts.length - skipped} of ${cuts.length}`));
      cuts.forEach((p) => {
        const { key, name } = p;
        const line = el('label', 'field check');
        const tick = el('input'); tick.type = 'checkbox'; tick.checked = pieceOn(s, p);
        if (p.base.cut === WHOLE) line.title = 'The whole picture as one rectangle, with all its maps; see-through parts stay see-through';
        tick.addEventListener('change', async () => {
          setPieceOn(s, key, tick.checked);
          await this.sync(); this.render(); this.draw();
          this.side.querySelectorAll('.pack-cuts')[[...cands.filter((x) => s.mats.includes(x.id))].indexOf(m)]?.setAttribute('open', '');
        });
        line.append(tick, el('span', '', name));
        drop.append(line);
      });
      mats.push(drop);
    }
    // One button: the picked pieces when some are picked, otherwise all of them.
    const picked = this.pickedItems;
    const auto = el('button', 'wide', picked.length ? `Auto pack the ${picked.length} picked` : 'Auto pack');
    auto.title = picked.length
      ? 'Packs only the picked pieces into the free space, all scaled together; the others stay where they are. Pick nothing to pack every piece'
      : 'Packs every piece again, all scaled together so they keep their sizes next to each other. Locked turns, scales and places are kept';
    auto.addEventListener('click', async () => {
      if (picked.length) { if (!this.packInto(picked, s.items.filter((x) => !picked.includes(x)))) return; } else await this.sync(true);
      commit(); this.render(); this.draw();
    });
    const layout = [numberField('Padding', (s.pad ?? 0.01) * 100, { min: 0, max: 10, unit: '%' }, (v) => { s.pad = v / 100; }, () => commit()), auto];
    const it = s.items[this.sel];
    layout.push(...this.densityFields(it, picked));
    if (it) {
      const { c } = this.partOf(it);
      const H = sizeOf(s.settings)[1];
      const done = () => { commit(); this.render(); };
      // Edits go to every picked piece: moves and turns about their own middles, scales by the same factor.
      const group = () => (this.picked.has(keyOf(it)) ? this.pickedItems : [it]);
      const turnBy = (d) => { for (const x of group()) if (!x.lockRot) x.rot += d; this.draw(); done(); };
      // A lock beside a field: drags, the ring, the quick buttons and Auto pack leave that part as it is.
      const lock = (k, label, tip, ...fields) => {
        const row = el('div', 'td-row');
        const b = el('button', 'mini', it[k] ? '🔒' : '🔓'); b.title = tip; b.setAttribute('aria-label', label); b.setAttribute('aria-pressed', String(!!it[k]));
        b.addEventListener('click', () => { const on = !it[k]; for (const x of group()) x[k] = on; done(); });
        row.append(...fields, b);
        return row;
      };
      const quick = el('div', 'pack-quick');
      for (const [label, tip, fn] of [
        ['⟲ 90°', 'Turn a quarter to the left', () => turnBy(-Math.PI / 2)],
        ['⟳ 90°', 'Turn a quarter to the right', () => turnBy(Math.PI / 2)],
        ['0°', 'Straighten: no turn', () => { for (const x of group()) if (!x.lockRot) x.rot = 0; this.draw(); done(); }],
        ...(picked.length > 1 ? [['Same density', 'Gives every picked piece the texel density of this one', () => { for (const x of picked) if (!x.lockScale) x.k = it.k; this.draw(); done(); }]] : []),
      ]) { const b = el('button', 'mini', label); b.title = tip; b.addEventListener('click', fn); quick.append(b); }
      const xy = el('div', 'pack-xy');
      xy.append(numberField('X', Math.round(it.cx * H), { unit: 'px' }, (v) => { const d = v / H - it.cx; for (const x of group()) if (!x.lockPos || x === it) x.cx += d; this.draw(); }, done),
        numberField('Y', Math.round(it.cy * H), { unit: 'px' }, (v) => { const d = v / H - it.cy; for (const x of group()) if (!x.lockPos || x === it) x.cy += d; this.draw(); }, done));
      layout.push(el('h4', 'section', picked.length > 1 ? `Transform (${picked.length} picked)` : 'Transform'),
        lock('lockPos', 'Lock place', 'Lock the place: dragging and Auto pack leave it where it is', xy),
        lock('lockRot', 'Lock turn', 'Lock the turn: the ring, the turn buttons and Auto pack keep it',
          numberField('Rotation', Math.round(((it.rot * 180) / Math.PI) * 10) / 10, { unit: '°' }, (v) => { const d = (v * Math.PI) / 180 - it.rot; for (const x of group()) if (!x.lockRot || x === it) x.rot += d; this.draw(); }, done)),
        lock('lockScale', 'Lock scale', 'Lock the scale: the ring, Same density, Set and Auto pack keep it (Auto pack scales it only when it does not fit)',
          numberField('Scale', Math.round(it.k * H * 1e3) / 10, { min: 0.001, unit: '%' }, (v) => { const f = v / 100 / H / it.k; for (const x of group()) if (!x.lockScale || x === it) x.k *= f; this.draw(); }, done)),
        quick,
        el('p', 'hint', this.ppm(it)
          ? `Texel density ${Math.round(tdOf(it.k, H, this.ppm(it)))} px/m. Scale 100% keeps the picture's own resolution.`
          : `Texel density ${(it.k * H).toFixed(2)} sheet pixels per picture pixel (not on the plant, so no size in metres). Scale 100% keeps the picture's own resolution.`));
      if (this.deps.editShape && !it.tube && it.cut !== WHOLE) {
        const eds = el('div', 'row-buttons');
        for (const [label, mode, tip] of [
          ['Edit 2D', 'edit', 'Opens this cutout in the cutout editor, to move its outline points on the picture'],
          ['Edit 3D', 'shape3d', 'Reshape this cutout point by point in 3D, to make it unique; Preserve UVs decides whether the texture stretches with it'],
        ]) { const ed = el('button', 'wide', label); ed.title = tip; ed.addEventListener('click', () => { this.close(); this.deps.editShape(it.mat, it.cut, mode); }); eds.append(ed); }
        layout.push(eds);
      }
    }
    b.append(fold('Materials', mats), fold('Layout', layout), ...exportFields(s.settings, { only: ['color', 'normal', 'roughness', 'ao', 'subsurface'] }));
    this.root.querySelector('[data-pack]').disabled = !s.items.length;
  }

  // Texel density: the sheet's size, a preset, and a value that Get reads from the shown piece and Set gives the picked ones.
  densityFields(it, picked) {
    const s = this.state;
    const [W, H] = sizeOf(s.settings);
    s.td ||= { v: TD_UNIT, rel: false };
    const redo = () => { this.render(); this.draw(); };
    const sizes = SIZES.includes(H) ? SIZES : [...SIZES, H].sort((a, b) => a - b);
    const size = selectField('Texture size', H, sizes.map((v) => [v, `${v} px`]), (v) => {
      s.settings.height = +v; s.settings.width = Math.round((+v * W) / H); commit(); redo();
    });
    size.title = 'The height of the packed textures; the width keeps the sheet shape';
    const preset = selectField('Density preset', s.tdPreset ?? 1, TD_PRESETS.map((p) => [p, `${p} (${p * TD_UNIT} px/m)`]), (v) => { s.tdPreset = +v; s.td = { v: +v * TD_UNIT, rel: false }; redo(); });
    preset.title = 'Sheet pixels per metre on the plant: 1 is 1024 px/m';
    const bar = el('div', 'td-row');
    const get = el('button', 'mini', 'Get');
    get.title = 'Reads the texel density of the shown piece. A piece that is not on the plant has no size in metres, so it reads relative: sheet pixels per picture pixel';
    get.disabled = !it;
    get.addEventListener('click', () => {
      const p = this.ppm(it);
      s.td = p ? { v: Math.round(tdOf(it.k, H, p)), rel: false } : { v: Math.round(it.k * H * 1000) / 1000, rel: true };
      redo();
    });
    const value = numberField('Density', s.td.v, { min: 0.001, unit: s.td.rel ? '×' : 'px/m' }, (v) => { s.td.v = v; });
    value.title = s.td.rel ? 'Relative: sheet pixels per picture pixel, read from a piece that is not on the plant' : 'Sheet pixels per metre on the plant';
    const set = el('button', 'mini', 'Set');
    const targets = picked.length ? picked : it ? [it] : [];
    set.title = 'Gives the picked pieces this texel density (pieces with a locked scale are left as they are). Lock their scale to keep it through Auto pack';
    set.disabled = !targets.length;
    set.addEventListener('click', () => {
      let skipped = 0;
      for (const x of targets) {
        if (x.lockScale) continue;
        const p = this.ppm(x);
        if (s.td.rel) x.k = s.td.v / H; else if (p) x.k = kForTd(s.td.v, H, p); else skipped++;
      }
      if (skipped) this.deps.toast?.(`${skipped} not on the plant kept their scale: they have no size in metres.`, 5000);
      commit(); redo();
    });
    bar.append(get, value, set);
    return [el('h4', 'section', 'Texel density'), size, preset, bar];
  }

  // ---- View ----
  resize() {
    const host = this.canvas.parentElement.getBoundingClientRect();
    if (!host.width) return;
    const r = Math.min(devicePixelRatio || 1, 2);
    this.ratio = r;
    this.canvas.width = host.width * r; this.canvas.height = host.height * r;
    this.canvas.style.width = `${host.width}px`; this.canvas.style.height = `${host.height}px`;
    this.size = [host.width, host.height];
    this.draw();
  }

  fit() {
    if (!this.size) return;
    const a = this.aspect;
    const k = Math.min(this.size[0] / a, this.size[1]) * 0.9;
    this.view = { k, x: (this.size[0] - k * a) / 2, y: (this.size[1] - k) / 2 };
    this.draw();
  }

  screen(e) { const b = this.canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }
  toUnit([sx, sy]) { return [(sx - this.view.x) / this.view.k, (sy - this.view.y) / this.view.k]; }

  ringOf(it) {
    const R = 0.25 * Math.hypot(it.w, it.h) * it.k + 10 / this.view.k;
    const a = it.rot - Math.PI / 2;
    return { R, dot: [it.cx + R * Math.cos(a), it.cy + R * Math.sin(a)] };
  }

  hit(u) {
    const items = this.state.items;
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      const { c } = this.partOf(it);
      if (!c) continue;
      const cs = Math.cos(-it.rot); const sn = Math.sin(-it.rot);
      const x = (u[0] - it.cx) / it.k; const y = (u[1] - it.cy) / it.k;
      if (inPoly(c.outlinePx, x * cs - y * sn + it.sc[0], x * sn + y * cs + it.sc[1])) return i;
    }
    return -1;
  }

  // Mouse: left drags pieces (Shift or Ctrl adds to the pick), left on empty space draws a box that picks, right
  // or middle pans. Touch: one finger as the left button, two fingers pan and pinch-zoom.
  down(e) {
    e.preventDefault();
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* a finger already gone */ }
    const s = this.screen(e); const u = this.toUnit(s);
    if (e.pointerType === 'touch') {
      this.touches.set(e.pointerId, s);
      if (this.touches.size === 2) {
        // A second finger undoes what the first began, then pans and zooms.
        if (this.drag?.undo) this.drag.undo();
        this.drag = { pinch: this.pinch() }; this.draw(); return;
      }
      if (this.touches.size > 2) return;
    }
    if (e.button === 1 || e.button === 2) { this.drag = { pan: s }; return; }
    const near = (matchMedia('(pointer: coarse)').matches ? 18 : 10) / this.view.k;
    const items = this.state.items;
    const it = items[this.sel];
    const add = e.shiftKey || e.ctrlKey || e.metaKey;
    const moveOf = (all) => { const list = all.filter((x) => !x.lockPos); return { items: list, u, c0: list.map((x) => [x.cx, x.cy]), undo() { list.forEach((x, i) => { [x.cx, x.cy] = this.c0[i]; }); } }; };
    if (it && !add) {
      const { dot } = this.ringOf(it);
      if (Math.hypot(dot[0] - u[0], dot[1] - u[1]) < near) {
        const group = this.picked.has(keyOf(it)) ? this.pickedItems : [it];
        const was = group.map((x) => [x.rot, x.k, x.cx, x.cy]);
        this.drag = { ring: it, group, was, a0: Math.atan2(u[1] - it.cy, u[0] - it.cx), d0: Math.hypot(u[0] - it.cx, u[1] - it.cy), undo() { group.forEach((x, i) => { [x.rot, x.k, x.cx, x.cy] = was[i]; }); } };
        return;
      }
      if (Math.hypot(it.cx - u[0], it.cy - u[1]) < near) { this.drag = moveOf(this.picked.has(keyOf(it)) ? this.pickedItems : [it]); return; }
    }
    const i = this.hit(u);
    if (i < 0) {
      if (!add) this.picked.clear();
      this.drag = { box: [u, u], add, before: new Set(this.picked) };
      this.sel = add ? this.sel : -1;
      this.render(); this.draw();
      return;
    }
    const t = items[i]; const key = keyOf(t);
    if (add) { if (this.picked.has(key)) this.picked.delete(key); else this.picked.add(key); } else if (!this.picked.has(key)) this.picked = new Set([key]);
    this.sel = this.picked.has(key) ? i : this.sel;
    if (this.picked.has(key)) this.drag = moveOf(this.pickedItems);
    this.render();
    this.draw();
  }

  pinch() {
    const [a, b] = [...this.touches.values()];
    return { m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1 };
  }

  move(e) {
    const s = this.screen(e);
    if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, s);
    const d = this.drag;
    if (!d) return;
    const u = this.toUnit(s);
    if (d.pinch) {
      if (this.touches.size < 2) return;
      const now = this.pinch(); const v = this.view;
      const k = Math.min(8000, Math.max(50, v.k * (now.d / d.pinch.d)));
      v.x = now.m[0] - ((d.pinch.m[0] - v.x) / v.k) * k; v.y = now.m[1] - ((d.pinch.m[1] - v.y) / v.k) * k; v.k = k;
      d.pinch = now;
    } else if (d.pan) { this.view.x += s[0] - d.pan[0]; this.view.y += s[1] - d.pan[1]; d.pan = s; } else if (d.box) {
      d.box[1] = u;
      const [a, b] = d.box; const x0 = Math.min(a[0], b[0]); const x1 = Math.max(a[0], b[0]); const y0 = Math.min(a[1], b[1]); const y1 = Math.max(a[1], b[1]);
      this.picked = new Set(d.before);
      for (const it of this.state.items) if (it.cx >= x0 && it.cx <= x1 && it.cy >= y0 && it.cy <= y1) this.picked.add(keyOf(it));
    } else if (d.ring) {
      const it = d.ring;
      const turn = Math.atan2(u[1] - it.cy, u[0] - it.cx) - d.a0; const f = Math.hypot(u[0] - it.cx, u[1] - it.cy) / Math.max(d.d0, 1e-6);
      const rot = snapOn('pack', 'turn', e) ? snapTo(d.was[d.group.indexOf(it)][0] + turn, snapStep('pack', 'turn')) - d.was[d.group.indexOf(it)][0] : turn;
      const ss = snapStep('pack', 'scale'); const sc = snapOn('pack', 'scale', e) ? Math.max(ss, snapTo(f, ss)) : f;
      // The group turns and scales about the dragged piece's middle.
      const c = Math.cos(rot); const sn = Math.sin(rot);
      d.group.forEach((x, i) => {
        const [r0, k0, x0, y0] = d.was[i];
        const lockedR = !!x.lockRot; const lockedS = !!x.lockScale;
        if (!lockedR) x.rot = r0 + rot;
        if (!lockedS) x.k = Math.max(1e-6, k0 * sc);
        const dx = (x0 - it.cx) * (lockedS ? 1 : sc); const dy = (y0 - it.cy) * (lockedS ? 1 : sc);
        if (x !== it && !x.lockPos) { x.cx = it.cx + (lockedR ? dx : dx * c - dy * sn); x.cy = it.cy + (lockedR ? dy : dx * sn + dy * c); }
      });
    } else if (d.items?.length) {
      const by = (v) => (snapOn('pack', 'move', e) ? snapTo(v, packStep()) : v);
      const lead = d.c0[0];
      const dx = by(lead[0] + u[0] - d.u[0]) - lead[0]; const dy = by(lead[1] + u[1] - d.u[1]) - lead[1];
      d.items.forEach((x, i) => { x.cx = d.c0[i][0] + dx; x.cy = d.c0[i][1] + dy; });
    }
    this.draw();
  }

  up(e) {
    const wasTouch = this.touches.delete(e?.pointerId);
    const d = this.drag;
    if (d?.pinch) { if (!this.touches.size) this.drag = null; return; }
    if (wasTouch && this.touches.size) return;
    if (d?.box) { const first = this.state.items.findIndex((x) => this.picked.has(keyOf(x))); if (this.sel < 0 || !this.picked.has(keyOf(this.state.items[this.sel]))) this.sel = first; this.render(); } else if (d && !d.pan) { this.render(); commit(); }
    this.drag = null;
    this.draw();
  }

  // ---- Drawing ----
  outline(c, it, cut, S = 1) {
    c.beginPath();
    for (const loop of [cut.outlinePx, ...(cut.holesPx || [])]) {
      loop.forEach((p, i) => { const q = place(it, p, S); if (i) c.lineTo(q[0], q[1]); else c.moveTo(q[0], q[1]); });
      c.closePath();
    }
  }

  draw() {
    const c = this.ctx; const { view, ratio, size } = this;
    if (!size) return;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, size[0], size[1]);
    c.setTransform(ratio * view.k, 0, 0, ratio * view.k, ratio * view.x, ratio * view.y);
    const px = 1 / view.k;
    // The sheet keeps its own shape: square grid cells across its width and height.
    const a = this.aspect;
    c.fillStyle = 'rgba(255,255,255,.04)'; c.fillRect(0, 0, a, 1);
    c.strokeStyle = 'rgba(255,255,255,.08)'; c.lineWidth = px;
    c.beginPath();
    // With move snapping on the grid shows the snap step, doubled while its lines would sit closer than 6 px.
    let g = 1 / 8;
    if (snapOn('pack', 'move')) { g = packStep(); while (g * view.k < 6) g *= 2; }
    for (let x = g; x < a - 1e-9; x += g) { c.moveTo(x, 0); c.lineTo(x, 1); }
    for (let y = g; y < 1 - 1e-9; y += g) { c.moveTo(0, y); c.lineTo(a, y); }
    c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.45)'; c.strokeRect(0, 0, a, 1);
    this.state.items.forEach((it, i) => {
      const { m, c: cut } = this.partOf(it);
      if (!cut) return;
      const img = this.images.get(m.texture);
      c.save();
      this.outline(c, it, cut);
      c.clip('evenodd');
      if (img) {
        c.translate(it.cx, it.cy); c.rotate(it.rot); c.scale(it.k, it.k); c.translate(-it.sc[0], -it.sc[1]);
        drawSource(c, img, it, cut, ...dims(img));
      }
      c.restore();
      this.outline(c, it, cut);
      const on = i === this.sel || this.picked.has(keyOf(it));
      c.strokeStyle = i === this.sel ? '#ffe45c' : on ? '#ffb347' : 'rgba(127,255,106,.8)'; c.lineWidth = (on ? 2 : 1) * px;
      c.stroke();
    });
    if (this.drag?.box) {
      const [a, b] = this.drag.box;
      c.strokeStyle = 'rgba(255,228,92,.9)'; c.lineWidth = px; c.setLineDash([4 * px, 3 * px]);
      c.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); c.setLineDash([]);
    }
    const it = this.state.items[this.sel];
    if (it) {
      const { R, dot } = this.ringOf(it);
      c.strokeStyle = 'rgba(255,228,92,.8)'; c.lineWidth = 1.5 * px;
      c.beginPath(); c.arc(it.cx, it.cy, R, 0, 7); c.stroke();
      c.fillStyle = '#ffe45c';
      c.beginPath(); c.arc(it.cx, it.cy, 6 * px, 0, 7); c.fill();
      c.beginPath(); c.arc(dot[0], dot[1], 7 * px, 0, 7); c.fill();
      c.fillStyle = '#11160f';
      c.beginPath(); c.arc(dot[0], dot[1], 2.5 * px, 0, 7); c.fill();
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
  }

  // ---- Packing ----
  async sources(m) {
    // Map settings on the material are worked in, as the 3D view shows them.
    const adj = (slot) => (m.adjust?.[slot] && !isPlain(kindOfSlot(slot), m.adjust[slot]) ? { kind: kindOfSlot(slot), a: m.adjust[slot], color: slot === 'normalMap' ? m.texture : null, ...(slot === 'normalMap' ? { mask: m.opacityMap, maskCh: m.opacityCh } : {}) } : null);
    const full = async (slot) => { const img = await slotPixels(m[slot], adj(slot), doc.assets); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').putImageData(img, 0, 0); return c; };
    const color = adj('texture') ? await full('texture') : this.images.get(m.texture) || await textureSource(m.texture, doc.assets);
    const tw = color.naturalWidth || color.width; const th = color.naturalHeight || color.height;
    const pix = await atlasPixels(m.texture, doc.assets);
    const ownAlpha = pix.data.some((v, i) => i % 4 === 3 && v < 250);
    const sameAlpha = m.opacityMap === m.texture && (m.opacityCh || 'A') === 'A';
    return {
      tw, th, color,
      opacity: m.opacityMap && !sameAlpha ? await channelCanvas(m.opacityMap, m.opacityCh, adj('opacityMap')) : ownAlpha ? await channelCanvas(m.texture, 'A') : null,
      normal: m.normalMap ? (adj('normalMap') ? await full('normalMap') : await textureSource(m.normalMap, doc.assets)) : null,
      roughness: m.roughMap ? await channelCanvas(m.roughMap, m.roughCh, adj('roughMap')) : null,
      ao: m.aoMap ? await channelCanvas(m.aoMap, m.aoCh, adj('aoMap')) : null,
      subsurface: m.sssMap ? await channelCanvas(m.sssMap, m.sssCh, adj('sssMap')) : null,
    };
  }

  async compose(W, S) {
    const items = this.state.items;
    const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = S; return c.getContext('2d', { willReadFrequently: true }); };
    const ctx = { color: mk(), opacity: mk(), roughness: mk(), ao: mk(), subsurface: mk() };
    const tmp = mk();
    const normal = new ImageData(W, S);
    for (let i = 0; i < W * S; i++) normal.data.set([128, 128, 255, 0], i * 4);
    const src = new Map();
    for (const it of items) {
      const { m, c: cut } = this.partOf(it);
      if (!cut) continue;
      if (!src.has(m.id)) src.set(m.id, await this.sources(m));
      const s = src.get(m.id);
      const paint = (g, img, fill) => {
        g.save();
        this.outline(g, it, cut, S);
        g.clip('evenodd');
        g.translate(it.cx * S, it.cy * S); g.rotate(it.rot); g.scale(it.k * S, it.k * S); g.translate(-it.sc[0], -it.sc[1]);
        if (img) drawSource(g, img, it, cut, s.tw, s.th); else { g.fillStyle = fill; g.fillRect(0, 0, s.tw, s.th); }
        g.restore();
      };
      paint(ctx.color, s.color, m.color || '#ffffff');
      paint(ctx.opacity, s.opacity, '#ffffff');
      paint(ctx.roughness, s.roughness, m.roughColor || '#b3b3b3');
      paint(ctx.ao, s.ao, m.aoColor || '#ffffff');
      paint(ctx.subsurface, s.subsurface, m.sssColor || '#000000');
      // Normals turn with their piece, so the light still comes from the same side.
      const [x0, y0, x1, y1] = bounds(cut.outlinePx.map((p) => place(it, p, S)));
      const bx = Math.max(0, Math.floor(x0)); const by = Math.max(0, Math.floor(y0));
      const bw = Math.min(W, Math.ceil(x1) + 1) - bx; const bh = Math.min(S, Math.ceil(y1) + 1) - by;
      if (bw <= 0 || bh <= 0) continue;
      tmp.clearRect(0, 0, W, S);
      paint(tmp, s.normal, '#8080ff');
      const d = tmp.getImageData(bx, by, bw, bh).data;
      for (let y = 0; y < bh; y++) {
        for (let x = 0; x < bw; x++) {
          const p = (y * bw + x) * 4; const a = d[p + 3] / 255;
          if (!a) continue;
          // The picture turns clockwise on screen (y down), which is the other way for normals (y up).
          const [r, g] = rotateNormal(d[p], d[p + 1], -it.rot);
          const q = ((by + y) * W + bx + x) * 4;
          normal.data[q] = normal.data[q] * (1 - a) + r * a;
          normal.data[q + 1] = normal.data[q + 1] * (1 - a) + g * a;
          normal.data[q + 2] = normal.data[q + 2] * (1 - a) + d[p + 2] * a;
          normal.data[q + 3] = Math.max(normal.data[q + 3], d[p + 3]);
        }
      }
    }
    const read = (g) => g.getImageData(0, 0, W, S);
    const color = read(ctx.color); const op = read(ctx.opacity);
    for (let i = 0; i < W * S; i++) color.data[i * 4 + 3] = Math.round((op.data[i * 4] * op.data[i * 4 + 3]) / 255);
    return { color, normal, roughness: read(ctx.roughness), ao: read(ctx.ao), subsurface: read(ctx.subsurface) };
  }

  // Packs into the textures, kept inside the plant file. Packing again updates the same packed material, whose
  // cutouts keep their ids, so what uses it stays right. Without Replace, the layout is saved with the packed
  // material: opening Texture Pack on it (or on one it came from) brings the layout back to change and pack again.
  async packAndSave() {
    const s = this.state;
    const o = { ...s.settings };
    const [W, S] = sizeOf(o);
    const prune = !!s.prune;
    const prev = s.result && !s.mats.includes(s.result) ? doc.graph.materials.find((m) => m.id === s.result) : null;
    this.deps.toast('Packing…', 1500);
    let packed;
    try {
      packed = await saveMaps(await this.compose(W, S), o, this.deps.toast, { findCutouts: false, into: prev });
    } catch (e) {
      console.error(e);
      this.deps.toast(`Could not pack: ${e.message}`, 6000);
      return;
    }
    if (!packed) return;
    // The packed material's cutouts are the pieces, where they now sit; ids map old to new for the plant.
    const ids = new Map();
    s.ids ||= {};
    packed.cutouts = s.items.filter((it) => !it.tube).map((it) => {
      const { m, c } = this.partOf(it);
      const T = (p) => place(it, p, S);
      const made = meshCutout({
        name: `${m.name} ${c.name || ''}`.trim(), auto: false, enabled: c.enabled, ...(c.trim ? { trim: true } : {}),
        basePx: T(c.basePx), tipPx: T(c.tipPx), outlinePx: c.outlinePx.map(T), innerPx: (c.innerPx || []).map(T),
        holesPx: (c.holesPx || []).map((h) => h.map(T)), faces: c.faces, sprouts: [],
      }, W, S);
      made.id = s.ids[keyOf(it)] || made.id;
      s.ids[keyOf(it)] = made.id;
      made.sprouts = (c.sprouts || []).map((sp) => {
        const a = T(sp.px); const b = T([sp.px[0] + sp.dir[0], sp.px[1] + sp.dir[1]]);
        return sproutFromPixels(made, a, [b[0] - a[0], b[1] - a[1]], sp.level);
      });
      ids.set(`${m.id}|${c.id}`, made.id);
      return made;
    });
    s.result = packed.id;
    const used = new Set(s.items.map((it) => it.mat));
    used.delete(packed.id);
    const leaves = doc.graph.nodes.filter((n) => String(n.params?.meshType).split('+').includes('cutout') && used.has(n.params.material));
    // Ticked boxes do the switch and the clean-up straight away, without asking. Replacing always switches.
    if (s.remap ?? true) {
      // Tubes read their box where it now sits on the sheet; their own UVs are kept to pack again from.
      s.tubeSrc ||= {};
      for (const it of s.items.filter((x) => x.tube)) {
        const { m, n } = this.partOf(it);
        const img = m && this.images.get(m.texture);
        if (!n || !img) continue;
        const P = this.tubeP(n);
        if (!this.movedTube(n)) s.tubeSrc[n.id] = { mat: m.id, uv: Object.fromEntries(TUBE_UV.filter((k) => k in n.params).map((k) => [k, n.params[k]])) };
        Object.assign(n.params, remapTubeUv(P, sheetMap(it, ...dims(img), W / S)));
        n.params[tubeMatKey(n.params)] = packed.id;
      }
      for (const n of leaves) {
        const old = doc.graph.materials.find((x) => x.id === n.params.material);
        const picked = n.params.cutoutPick || (old.cutouts || []).map((c) => c.id);
        const next = picked.map((id) => ids.get(`${old.id}|${id}`)).filter(Boolean);
        n.params.material = packed.id;
        n.params.cutoutPick = next.length ? next : null;
      }
      // Tubes mapped into trims follow the trims, which the packed material carries too.
      for (const n of doc.graph.nodes.filter((x) => hasTube(x) && (x.params.uvTrim || 'off') !== 'off' && used.has(x.params[tubeMatKey(x.params)]))) n.params[tubeMatKey(n.params)] = packed.id;
    }
    if (prune) {
      // Replace: the packed material takes the place of the ones it came from everywhere, and they go.
      for (const n of doc.graph.nodes) for (const k of ['material', 'tubeMaterial']) if (used.has(n.params?.[k])) n.params[k] = packed.id;
      doc.graph.materials = doc.graph.materials.filter((x) => !used.has(x.id));
      s.mats = s.mats.filter((id) => !used.has(id));
      s.parked = s.parked.filter((it) => !used.has(it.mat)); s.items = [];
      s.tubeSrc = {}; s.ids = {}; s.result = null;
      delete packed.pack;
    } else {
      const { result, ...layout } = s;
      packed.pack = structuredClone(layout);
    }
    changed({ layout: true });
    commit();
    await this.sync();
    this.render();
    this.draw();
  }
}
