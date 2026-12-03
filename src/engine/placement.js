// The Placement tab: where each line starts, which way it leaves, and how big it is.
import { hash, DEG, cross, norm, rotate, perpendicular, add, mul, clamp, mix3, dot, sub, bakeCurve, sampleCurve, ZUP, turnXYZ, shapeXf } from './math.js';
import { sampleLine, newSample, tOf } from './line.js';
import { softNoise, bakeShape } from './primitive.js';
import { makeShape } from './shapes.js';
import { sproutFrames } from './leaves.js';
import { NODE_TYPES } from '../graph/schema.js';

const GOLDEN = 137.50776 * DEG;
const S = newSample();

// Everything one entity needs from its surroundings; the mode only decides where and which way.
function emitter(ev, dn, q, out) {
  const seed = ev.h(dn);
  const c = ev.ctx;
  const align = clamp(+(dn.params.alignParent ?? 100) / 100, 0, 1);
  const follow = clamp(+(dn.params.scaleParent ?? 0) / 100, 0, 1);
  const identity = !!dn.params.identity;
  const localXf = dn.params.xfSpace !== 'world';
  // Align with parent: its side runs round the parent (square to the parent and to the way it leaves), like an
  // umbrella's ribs, so blades lie flat across the parent at whatever angle the parent has. Off: its side lies level.
  const alignWith = dn.params.alignWith !== false;
  // Per-copy edits from the Transform gizmo, keyed by the copy's key: t a move (world), q a turn (world quaternion
  // about the copy's base), s a scale on the copy's own axes, hide when it was deleted.
  // shortcut: keys follow the parent line ids, so a copy's edit can move to another copy when the parents' counts change; store a stable path if that bites.
  const inst = dn.params.inst || null;
  // A Mesh copy's own size and UV values (expand.js perCopy), read per copy like its transform.
  const own = identity ? copyReaders(ev, dn.params.shapeOf) : null;
  // `mirror` is the second side of a pair (or every other one): its turns run the other way, so pairs open
  // and close like wings, and its transform is reflected across the plane through the parent line.
  // rel: where it sits between Start and End on its parent (Spline placement), which its curves read instead of t.
  // onCopy: it stands on a Mesh copy and already takes that copy's size in sizeK, so Follow parent scale adds nothing.
  return function emit({ p, axis, radial, t, rel = null, key, line = null, s = 0, tilt = null, sizeK = 1, onCopy = false, mirror = false, spinAdd = 0, rollAdd = 0, tip = false, n = null }) {
    const at = rel ?? t;
    c.line = line; c.lineId = key; c.t = at; c.pos = at; c.level = line ? line.level + 1 : 0; c.chainPos = at;
    if (!ev.chainV1) c.parentLine = null;
    const rnd = (salt) => hash(seed, key, salt);
    const sgn = mirror ? -1 : 1;
    const M = mirror ? (v) => { const k = 2 * dot(v, radial); return [v[0] - radial[0] * k, v[1] - radial[1] * k, v[2] - radial[2] * k]; } : (v) => v;
    const spin = (q.rotation(c) + spinAdd) * DEG * sgn;
    const r0 = spin ? rotate(radial, axis, spin) : radial;
    const side = norm(cross(axis, r0));
    const a = (tilt ?? q.tilt(c)) * DEG;
    const d = a ? norm(rotate(axis, side, a)) : axis;
    // A line's own X lies level and to the right of where it heads (Z), so leaves sit flat side by side.
    const levelW = identity ? null : cross([0, 1, 0], d);
    const level = identity ? null : alignWith && line ? side : levelW;
    const flat = level && Math.hypot(...level) > 1e-3 ? norm(level) : side;
    const up0 = identity ? r0 : align < 1 ? rotate(flat, d, (1 - align) * (rnd(2) - 0.5) * Math.PI * 2) : flat;
    // Transform: each value read per entity, so its variation and curve apply. Its axes are the gizmo's
    // (Z up), either the world's or the entity's own: X to its side, Z the way it heads.
    const rot = [(q.rotX?.(c) || 0) * DEG, (q.rotY?.(c) || 0) * DEG, (q.rotZ?.(c) || 0) * DEG];
    const u = q.sclU ? q.sclU(c) : 1;
    const axes = [q.sclX ? q.sclX(c) : 1, q.sclY ? q.sclY(c) : 1, q.sclZ ? q.sclZ(c) : 1];
    // Worked out on the first side of a pair, then mirrored, so both sides move like wings.
    let dP = M(d); let uP = M(up0);
    // The entity's X: its own, except straight up or down, where it lines up with the world's around it.
    let xP = (alignWith && line) || (levelW && Math.hypot(...levelW) > 1e-3) ? uP : M(r0);
    const ownFrame = (z, x) => { const xs = norm(add(x, mul(z, -dot(x, z)))); return [xs, norm(cross(z, xs)), z]; };
    const F0 = localXf ? ownFrame(dP, xP) : ZUP;
    // A copy of a Mesh turns in its own shape (xf below); a line turns the way it leaves.
    if (!identity && rot.some(Boolean)) { dP = norm(turnXYZ(dP, F0, rot)); uP = norm(turnXYZ(uP, F0, rot)); xP = turnXYZ(xP, F0, rot); }
    // Roll turns it on its own axis, the way it heads.
    const roll = ((q.roll?.(c) || 0) + rollAdd) * DEG;
    if (roll) { uP = rotate(uP, dP, roll); xP = rotate(xP, dP, roll); }
    const ov = inst?.[key];
    if (ov?.q) { dP = norm(rotQ(dP, ov.q)); uP = norm(rotQ(uP, ov.q)); xP = rotQ(xP, ov.q); }
    if (ov?.s) for (let i = 0; i < 3; i++) axes[i] *= ov.s[i];
    const F = localXf ? ownFrame(dP, xP) : ZUP;
    const o = [q.posX?.(c) || 0, q.posY?.(c) || 0, q.posZ?.(c) || 0];
    const off = M([0, 1, 2].map((i) => F[0][i] * o[0] + F[1][i] * o[1] + F[2][i] * o[2]));
    const pos = [p[0] + off[0], p[1] + off[1], p[2] + off[2]];
    if (ov?.t) for (let i = 0; i < 3; i++) pos[i] += ov.t[i];
    // Follow parent scale: the parent line's own size carries over, by the share asked.
    const inherit = line && !onCopy ? 1 + ((line.sizeScale ?? 1) - 1) * follow : 1;
    const scale = Math.max(0, (q.scale(c) / 100) * u) * sizeK * inherit;
    out.push({
      p: pos, d: M(dP), up: M(uP), parent: line, s, pos: at, rel, level: c.level, lengthScale: scale, scale,
      xf: identity ? shapeXf(rot, axes) : null, shape: own && copyValues(own, c),
      axisScale: !identity && axes.some((a) => a !== 1) ? { k: axes, f: F.map(M) } : null,
      // The entity editor's scale alone, on the entity's own axes: a grown plant (growth.js) scales by it whole.
      instXf: ov?.s ? { k: ov.s, f: F.map(M) } : null, gone: !!ov?.hide,
      angleDiv: a / DEG, angleBend: 0, offset: 0, distance: 0, key,
      // Deleted in the entity editor: it keeps its place in the count, so the others stay as they are.
      hide: !!ov?.hide || (line?.youngFrom > 0 && t < line.youngFrom),
      tip,
      // Which way it first leans out from the parent, and the normal of the surface it stands on (Mesh parents).
      out: M(r0), surfN: n ? M(norm(n)) : null,
    });
  };
}

// Readers for the values a Mesh copy reads on its own, as [key, fn(ctx), min], or null.
function copyReaders(ev, shapeOf) {
  if (!shapeOf) return null;
  const node = { id: shapeOf.id, type: 'Mesh', params: shapeOf.params };
  return NODE_TYPES.Mesh.params.filter((p) => p.k in shapeOf.params && p.t === 'num').map((p) => [p.k, ev.param(node, p), p.min ?? 0]);
}

// shortcut: sizes snap to 1% steps, so copies share a few baked shapes (leaves.js) instead of one each; finer if steps show.
const snap = (v) => (v > 0 ? Math.exp(Math.round(Math.log(v) * 100) / 100) : 0);
const DIMS = new Set(['radius', 'topRadius', 'height', 'bevel']);
function copyValues(own, c) {
  const out = {};
  for (const [k, f, min] of own) out[k] = DIMS.has(k) ? Math.max(min, snap(f(c))) : f(c);
  return out;
}

// A grown plant's points (each { p, r }) scaled about its base o by an entity edit's xf ({ k per axis, f its axes});
// the thickness by the average of the three.
export function instScale(pts, o, xf) {
  const { k, f } = xf; const kr = Math.cbrt(Math.abs(k[0] * k[1] * k[2]));
  for (const n of pts) {
    const d = sub(n.p, o); const c = f.map((e, j) => dot(d, e) * k[j]);
    n.p = [0, 1, 2].map((i) => o[i] + f[0][i] * c[0] + f[1][i] * c[1] + f[2][i] * c[2]);
    if (n.r !== undefined) n.r *= kr;
  }
}

// v turned by the unit quaternion q = [x, y, z, w].
function rotQ(v, q) {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]); const ty = 2 * (z * v[0] - x * v[2]); const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
}

// Where the local modes start: the origin, or the tip of each parent line.
function framesOf(dn, parents) {
  if (!parents) return [{ p: [0, 0, 0], T: [0, 1, 0], U: [1, 0, 0], V: [0, 0, -1], key: 1, line: null }];
  return parents.map((line) => {
    sampleLine(line, line.length, S);
    return { p: [S.px, S.py, S.pz], T: [S.tx, S.ty, S.tz], U: [S.ux, S.uy, S.uz], V: [S.vx, S.vy, S.vz], line, s: line.length, key: line.id * 4099 };
  });
}

const around = (f, a) => norm(add(mul(f.U, Math.cos(a)), mul(f.V, Math.sin(a))));
// The count (and the values read before each copy) belong to the frame's parent line; a stale one made a curve along
// the parent read the line placed before, so its 0 never reached 0. Files before 0.50 keep that.
const countOf = (ev, q, f, seed) => {
  const c = ev.ctx;
  if (!ev.chainV1 && 'line' in f) { c.line = f.line || null; c.parentLine = null; c.level = f.line ? f.line.level + 1 : 0; }
  c.t = 0; c.pos = 0; c.lineId = (seed ^ f.key) | 0;
  return Math.max(0, Math.round(q.count(c)));
};
const keyOf = (f, i) => (f.key + i * 31) | 0;
const place = (f, x, y, z) => [f.p[0] + f.U[0] * x + f.T[0] * y + f.V[0] * z, f.p[1] + f.U[1] * x + f.T[1] * y + f.V[1] * z, f.p[2] + f.U[2] * x + f.T[2] * y + f.V[2] * z];

function pointMode(ev, dn, q, f, emit, seed) {
  const n = countOf(ev, q, f, seed);
  for (let i = 0; i < n; i++) {
    emit({ p: f.p, axis: f.T, radial: around(f, n > 1 ? (i / n) * Math.PI * 2 : 0), t: n > 1 ? i / (n - 1) : 0, key: keyOf(f, i), line: f.line, s: f.s });
  }
}

function lineMode(ev, dn, q, f, emit, seed) {
  const n = countOf(ev, q, f, seed);
  const raw = dn.params.lineDir || [1, 0, 0];
  const dir = norm([+raw[0], +raw[1], +raw[2]]);
  const random = dn.params.spacing === 'random';
  for (let i = 0; i < n; i++) {
    const key = keyOf(f, i);
    const t = random ? hash(seed, key, 7) : n > 1 ? i / (n - 1) : 0;
    ev.ctx.t = t; ev.ctx.pos = t; ev.ctx.lineId = key;
    const len = q.lineLen(ev.ctx) * t;
    const p = place(f, dir[0] * len, dir[1] * len, dir[2] * len);
    emit({ p, axis: f.T, radial: around(f, i * GOLDEN), t, key, line: f.line, s: f.s });
  }
}

function ringMode(ev, dn, q, f, emit, seed) {
  const n = countOf(ev, q, f, seed);
  const inside = dn.params.ringFill === 'inside';
  const random = dn.params.spacing === 'random';
  for (let i = 0; i < n; i++) {
    const key = keyOf(f, i);
    let a; let k; let t;
    if (inside) {
      // Sunflower spacing keeps the same distance between neighbours, from the center out.
      k = random ? Math.sqrt(hash(seed, key, 7)) : Math.sqrt((i + 0.5) / n);
      a = random ? hash(seed, key, 8) * Math.PI * 2 : i * GOLDEN;
      t = k;
    } else {
      k = 1;
      a = random ? hash(seed, key, 8) * Math.PI * 2 : (i / n) * Math.PI * 2;
      // First to last round the ring, so the last one reads the end of a curve.
      t = random ? a / (Math.PI * 2) : n > 1 ? i / (n - 1) : 0;
    }
    ev.ctx.t = t; ev.ctx.pos = t; ev.ctx.lineId = key;
    const R = q.ringRadius(ev.ctx) * k;
    const radial = around(f, a);
    const p = add(f.p, mul(radial, R));
    emit({ p, axis: f.T, radial, t, key, line: f.line, s: f.s });
  }
}

function urchinMode(ev, dn, q, f, emit, seed) {
  const n = countOf(ev, q, f, seed);
  const st = clamp(+dn.params.sproutStart / 100, 0, 1); const en = clamp(+dn.params.sproutEnd / 100, 0, 1);
  const mode = dn.params.sproutAlign;
  for (let i = 0; i < n; i++) {
    const key = keyOf(f, i);
    const u = (i + 0.5) / n;
    const t = st + (en - st) * u;
    const y = t * 2 - 1;
    // Its curves run from the first (Start) to the last (End).
    ev.ctx.t = n > 1 ? i / (n - 1) : 0; ev.ctx.pos = ev.ctx.t; ev.ctx.lineId = key; const rr = Math.sqrt(Math.max(0, 1 - y * y));
    const a = i * GOLDEN;
    const R = q.sproutRadius(ev.ctx); const H = q.sproutHeight(ev.ctx);
    const radial = around(f, a);
    const p = add(add(f.p, mul(radial, rr * R)), mul(f.T, ((y + 1) / 2) * H));
    const nrm = norm(add(mul(radial, rr), mul(f.T, y)));
    const axis = mode === 'axis' ? f.T : mode === 'orthogonal' ? radial : nrm;
    // Tilting needs a direction square to the axis, which the ball's poles don't supply by themselves.
    const side = Math.abs(dot(axis, f.T)) < 0.98 ? f.T : radial;
    emit({ p, axis, radial: norm(add(side, mul(axis, -dot(side, axis)))), t, rel: n > 1 ? i / (n - 1) : 0, key, line: f.line, s: f.s });
  }
}

function splineMode(ev, dn, q, parents, emit, seed) {
  const P = dn.params;
  const c = ev.ctx;
  const curved = q.density.linked;
  const baseDensity = +P.density || 1;
  for (const line of parents) {
    // A trimmed line keeps its children where they were on the whole line; those beyond the cut are gone.
    const L = line.cut ? Math.max(line.length, (line.nominal || 0) - (line.tOff || 0)) : line.length;
    if (L <= 0) continue;
    const key0 = (line.id * 4099) | 0;
    c.line = line; c.t = 0; c.pos = 0; c.lineId = key0; c.level = line.level + 1;
    // Start and end can vary per parent line, and follow a curve up the chain.
    const start = clamp(q.start(c) / 100, 0, 1); const end = clamp(q.end(c) / 100, 0, 1);
    const span = (end - start) * L;
    const byCount = P.amountBy === 'count';
    const n = span <= 0 ? 0 : byCount ? Math.max(0, Math.round(q.splineCount ? q.splineCount(c) : +P.splineCount || 0)) : Math.round(((curved ? baseDensity : q.density(c)) * span) / ev.unit);
    // Opposite and alternate kinds start level, out to the line's sides; spirals and whorls start anywhere.
    const sided = P.pattern === 'alternate' || P.pattern === 'pairs' || P.pattern === 'alternate pairs';
    const phi0 = sided ? 0 : hash(seed, line.id, 2) * Math.PI * 2;
    const turn = q.turn(c) * DEG;
    const whorl = Math.max(1, Math.round(+P.whorl || 1));
    const nodes = [];
    for (let i = 0; i < n; i++) {
      const s = start * L + ((i + 0.5 + (hash(seed, line.id, 3 + i) - 0.5) * 0.7) / n) * span;
      if (P.pattern === 'pairs') nodes.push([s, phi0], [s, phi0 + Math.PI, true]);
      else if (P.pattern === 'alternate pairs') nodes.push([s, phi0 + i * (Math.PI / 2)], [s, phi0 + i * (Math.PI / 2) + Math.PI, true]);
      else if (P.pattern === 'alternate') nodes.push([s, phi0 + (i % 2) * Math.PI, i % 2 === 1]);
      else if (P.pattern === 'whorl') for (let w = 0; w < whorl; w++) nodes.push([s, phi0 + i * 0.6 + (w / whorl) * Math.PI * 2]);
      else nodes.push([s, phi0 + i * turn]);
    }
    // Curves on this placement run from its first point (0) to its last (1), not over the whole parent
    // (files before 0.50: from Start to End).
    const kept = nodes.filter(([s]) => s <= line.length + 1e-4).map(([s]) => s);
    const s0 = Math.min(...kept); const s1 = Math.max(...kept);
    nodes.forEach(([s, a, mirror], i) => {
      if (s > line.length + 1e-4) return;
      const t = tOf(line, s);
      const key = (key0 + i * 31) | 0;
      const rel = ev.chainV1 ? clamp((s - start * L) / span, 0, 1) : s1 > s0 ? clamp((s - s0) / (s1 - s0), 0, 1) : 0;
      c.line = line; c.t = rel; c.pos = rel; c.lineId = key;
      if (curved && !byCount && hash(seed, key, 5) > q.density(c) / baseDensity) return;
      sampleLine(line, s, S);
      const f = { U: [S.ux, S.uy, S.uz], V: [S.vx, S.vy, S.vz] };
      emit({ p: [S.px, S.py, S.pz], axis: [S.tx, S.ty, S.tz], radial: around(f, a), t, rel, key, line, s, mirror: !!mirror });
    });
    // Without this a line just stops, which reads as a cut branch.
    if (P.tipOn && !line.cut) {
      c.line = line; c.t = 1; c.pos = 1; c.lineId = key0;
      const count = Math.max(1, Math.round(q.tipCount ? q.tipCount(c) : +P.tipCount || 1));
      sampleLine(line, L, S);
      const p = [S.px, S.py, S.pz]; const axis = [S.tx, S.ty, S.tz];
      const f = { U: [S.ux, S.uy, S.uz], V: [S.vx, S.vy, S.vz] };
      for (let i = 0; i < count; i++) {
        // Each tip reads its own angle, scale, turn and roll, so their variation makes the tips differ.
        const key = (key0 + 1000003 + i * 31) | 0;
        c.line = line; c.t = 1; c.pos = 1; c.lineId = key;
        const tilt = q.tipTilt(c); const sizeK = q.tipScale(c) / 100;
        const spinAdd = q.tipRot ? q.tipRot(c) : 0; const rollAdd = q.tipRoll ? q.tipRoll(c) : 0;
        emit({ p, axis, radial: around(f, phi0 + (i / count) * Math.PI * 2), t: 1, key, line, s: L, tilt, sizeK, spinAdd, rollAdd, tip: true });
      }
    }
  }
}

// A point of a Mesh's surface (baked as its first copy) moved onto another copy, by that copy's own frame.
// Files from before (fit off) follow only the copy's place, turn and size; now the copy's own shape (its radius,
// height...), rotation and scale per axis carry over too, and k is how much bigger the copy is than the first one,
// for the size of what grows on it.
function onCopy(pt, line, from) {
  if (from.fit) return onCopyFit(pt, line, from);
  sampleLine(line, 0, S);
  const k = (line.sizeScale ?? 1) / (+from.sclU || 1);
  const f = { p: [S.px, S.py, S.pz], U: [S.ux, S.uy, S.uz], T: [S.tx, S.ty, S.tz], V: [S.vx, S.vy, S.vz] };
  const l = [0, 1, 2].map((i) => (pt.p[i] - from.pos[i]) * k);
  const n = place({ ...f, p: [0, 0, 0] }, pt.n[0], pt.n[1], -pt.n[2]);
  return { p: place(f, l[0], l[1], -l[2]), n: norm(n) };
}

// a turned by r (r's rows are where x, y and z go), or turned back (by r's transpose).
const turnBy = (r, a) => [0, 1, 2].map((i) => r[0][i] * a[0] + r[1][i] * a[1] + r[2][i] * a[2]);
const turnBack = (r, a) => r.map((e) => dot(e, a));

// How a Mesh copy's own size values (line.shape) stretch the first copy's shape at raw point d, per axis: exact on
// spheres, disks and cones. A rectangle's bevel only rounds its edges, so points stay where they are.
function dimScale(d, base, own) {
  if (!own) return [1, 1, 1];
  const v = (k) => own[k] ?? base[k];
  const r0 = base.radius || 50; const r = v('radius') || 50;
  if (base.shape === 'sphere') return [r / r0, r / r0, r / r0];
  if (base.shape === 'disk') return [r / r0, 1, r / r0];
  if (base.shape !== 'cone') return [1, 1, 1];
  const h0 = base.height || 100; const t = clamp(d[1] / h0, 0, 1);
  const R0 = r0 + (base.topRadius - r0) * t; const R = r + (v('topRadius') - r) * t;
  const sxz = R0 > 1e-6 ? R / R0 : 1;
  return [sxz, (v('height') || 100) / h0, sxz];
}

function onCopyFit(pt, line, from) {
  sampleLine(line, 0, S);
  const f = { p: [S.px, S.py, S.pz], U: [S.ux, S.uy, S.uz], T: [S.tx, S.ty, S.tz], V: [S.vx, S.vy, S.vz] };
  // Back to the raw shape: before the Mesh's own turn and scale (its xf, with Scale in it).
  let d = sub(pt.p, from.pos); let n = pt.n;
  if (from.xf) { const { r, k } = from.xf; d = turnBack(r, d).map((x, i) => x / (k[i] || 1)); n = turnBack(r, n).map((x, i) => x * k[i]); }
  // This copy's own shape, then its own turn and scale per axis, then its size.
  const ds = dimScale(d, from.dims, line.shape);
  d = d.map((x, i) => x * ds[i]); n = n.map((x, i) => x / (ds[i] || 1));
  if (line.xf) { const { r, k } = line.xf; d = turnBy(r, d.map((x, i) => x * k[i])); n = turnBy(r, n.map((x, i) => x / (k[i] || 1))); }
  const size = line.sizeScale ?? 1;
  const ax = line.xf ? Math.abs(line.xf.k[0] * line.xf.k[1] * line.xf.k[2]) : 1;
  const ax0 = Math.abs(from.axes[0] * from.axes[1] * from.axes[2]);
  const k = (size / (+from.sclU || 1)) * (ax0 > 1e-12 ? Math.cbrt(ax / ax0) : 1);
  const nw = place({ ...f, p: [0, 0, 0] }, n[0], n[1], -n[2]);
  return { p: place(f, d[0] * size, d[1] * size, -d[2] * size), n: norm(nw), k };
}

// Each copy's share of Count, read on that copy (its curves along the parents, its variation), rounded so the shares
// add up to the rounded total.
function copyShares(ev, q, copies, seed) {
  const raw = copies.map((line) => {
    const c = ev.ctx;
    c.line = line; c.parentLine = null; c.level = line.level + 1; c.t = 0; c.pos = 0; c.lineId = (seed ^ (line.id * 4099)) | 0;
    return Math.max(0, q.count(c)) / copies.length;
  });
  const out = raw.map(Math.floor);
  let left = Math.round(raw.reduce((a, b) => a + b, 0)) - out.reduce((a, b) => a + b, 0);
  for (const i of raw.map((x, j) => j).sort((a, b) => (raw[b] - out[b]) - (raw[a] - out[a]))) { if (left-- <= 0) break; out[i]++; }
  return out;
}

function meshMode(ev, dn, q, emit, seed, parents) {
  const P = dn.params;
  const shape = ev.shapeLinked(dn);
  const ol = ev.in(dn.id, 'object')[0];
  const from = ol && ev.nodes.get(ol.from)?.params.copyFrom;
  const copies = from && parents?.length ? parents : null;
  if (!shape) { ev.warnings.add('A Placement set to Mesh needs a Mesh node connected as its parent.'); return; }
  // Read off any line: a stale one from the last placement made a curve along a parent read that line instead.
  const n = countOf(ev, q, { key: 7, line: null }, seed);
  const lo = shape.bounds[0][1]; const hi = shape.bounds[1][1];
  const h0 = lo + (hi - lo) * (+P.heightStart / 100); const h1 = lo + (hi - lo) * (+P.heightEnd / 100);
  const follow = clamp(+P.meshAlign / 100, 0, 1);
  const prune = clamp(+P.prune / 100, 0, 1);
  const minCos = Math.cos(clamp(+P.slope, 0, 180) * DEG);
  const even = P.spacing === 'even';
  const cell = Math.max(+P.minDist || 5, 0.01);
  // The factor its curves read: bottom to top between Height from and to, or the order they are placed in.
  const byOrder = P.meshFactor === 'order';
  const up = (y, a, b) => (b > a ? clamp((y - a) / (b - a), 0, 1) : 0);
  // Placed points in the order given (faces, vertices, layers), with the same height, slope and prune limits.
  function fixedPoints(list) {
    const blo = shape.bounds[0][1]; const bhi = shape.bounds[1][1];
    const f0 = blo + (bhi - blo) * (+P.heightStart / 100); const f1 = blo + (bhi - blo) * (+P.heightEnd / 100);
    const last = Math.max(1, list.length - 1);
    list.forEach((local, i) => {
      if (local.p[1] < f0 - 1e-3 || local.p[1] > f1 + 1e-3 || local.n[1] < minCos) return;
      const line = copies ? copies[i % copies.length] : null;
      const pt = line ? onCopy(local, line, from) : local;
      if (prune && softNoise(pt.p[0], pt.p[1], pt.p[2], +P.pruneScale || 50, seed) * 0.5 + 0.5 < prune) return;
      const axis = norm(mix3([0, 1, 0], norm(pt.n), follow));
      const k = (seed + i * 31 + 1) | 0;
      emit({ p: pt.p, axis, radial: rotate(perpendicular(axis), axis, hash(seed, k, 9) * Math.PI * 2), t: byOrder ? i / last : up(local.p[1], f0, f1), key: k, line, s: 0, n: pt.n, sizeK: pt.k ?? 1, onCopy: pt.k !== undefined });
    });
  }
  // Faces and vertices need the shape as triangles: a drawn primitive is baked into one.
  const mode = P.meshOn || 'random';
  let surf = shape;
  if ((mode === 'faces' || mode === 'vertices' || mode === 'layers') && !shape.triangles && ol) {
    const b = bakeShape(ev.nodes.get(ol.from).params);
    surf = makeShape({ shape: 'imported', obj: { v: b.v, idx: b.idx }, sizeX: 100, pos: [0, 0, 0] });
  }
  if (mode === 'faces' || mode === 'vertices') {
    const pts = mode === 'faces'
      ? surf.triangles.map((t) => ({ p: [0, 1, 2].map((c) => (t.a[c] + t.b[c] + t.c[c]) / 3), n: t.n }))
      : vertexPoints(surf.triangles);
    return fixedPoints(pts);
  }
  if (mode === 'layers') {
    const layers = Math.max(1, Math.round(+P.layers || 8));
    const per = Math.max(1, Math.round(+P.layerPer || countOf(ev, q, { key: 7, line: null }, seed) / layers));
    return fixedPoints(layerPoints(surf, seed, layers, per, P.layerStagger !== false, { X: 0, Y: 2, Z: 1 }[P.layerAxis] ?? 1));
  }
  const grid = new Map();
  let made = 0;
  // Each copy reads Count on its own (its curves along the parents, its variation) and takes its share of it, so the
  // copies can carry more or fewer. Files from before shared one Count over all copies, unless its curve runs along a
  // parent: one shared Count could not follow it.
  const alongParent = Object.keys(P.curves || {}).some((k) => k.startsWith('count@'));
  const share = copies && (from.fit || alongParent) ? copyShares(ev, q, copies, seed) : null;
  const total = share ? share.reduce((a, b) => a + b, 0) : n;
  const got = share && share.map(() => 0);
  // Tries more points than asked, so spacing and pruning still reach the count when they can.
  for (let i = 0; i < total * 12 && made < total; i++) {
    if (share && got[i % copies.length] >= share[i % copies.length]) continue;
    const local = shape.sample(seed, i + 1);
    if (local.p[1] < h0 - 1e-3 || local.p[1] > h1 + 1e-3 || local.n[1] < minCos) continue;
    const line = copies ? copies[i % copies.length] : null;
    const pt = line ? onCopy(local, line, from) : local;
    if (prune && softNoise(pt.p[0], pt.p[1], pt.p[2], +P.pruneScale || 50, seed) * 0.5 + 0.5 < prune) continue;
    if (even) {
      const key = (x, y, z) => `${x},${y},${z}`;
      const cx = Math.floor(pt.p[0] / cell); const cy = Math.floor(pt.p[1] / cell); const cz = Math.floor(pt.p[2] / cell);
      let near = false;
      for (let x = cx - 1; x <= cx + 1 && !near; x++) for (let y = cy - 1; y <= cy + 1 && !near; y++) for (let z = cz - 1; z <= cz + 1 && !near; z++) {
        const o = grid.get(key(x, y, z));
        if (o && Math.hypot(o[0] - pt.p[0], o[1] - pt.p[1], o[2] - pt.p[2]) < cell) near = true;
      }
      if (near) continue;
      grid.set(key(cx, cy, cz), pt.p);
    }
    const axis = norm(mix3([0, 1, 0], norm(pt.n), follow));
    const k = (seed + made * 31 + 1) | 0;
    const radial = rotate(perpendicular(axis), axis, hash(seed, k, 9) * Math.PI * 2);
    emit({ p: pt.p, axis, radial, t: byOrder ? made / Math.max(1, total - 1) : up(local.p[1], h0, h1), key: k, line, s: 0, n: pt.n, sizeK: pt.k ?? 1, onCopy: pt.k !== undefined });
    if (got) got[i % copies.length]++;
    made++;
  }
}

// One point per mesh position with the average normal of the faces around it. Matched by position, since
// the triangles hold their own copies of the points and a baked mesh splits points along its seams.
export function vertexPoints(tris) {
  const map = new Map();
  for (const t of tris) {
    // A sphere's poles have flat triangles with no normal of their own.
    if (Math.hypot(...cross(sub(t.b, t.a), sub(t.c, t.a))) < 1e-9) continue;
    for (const p of [t.a, t.b, t.c]) {
      const k = `${Math.round(p[0] * 1e3)},${Math.round(p[1] * 1e3)},${Math.round(p[2] * 1e3)}`;
      const v = map.get(k) || map.set(k, { p, n: [0, 0, 0] }).get(k);
      v.n[0] += t.n[0]; v.n[1] += t.n[1]; v.n[2] += t.n[2];
    }
  }
  return [...map.values()].map((v) => ({ p: v.p, n: Math.hypot(...v.n) > 1e-9 ? norm(v.n) : [0, 1, 0] }));
}

// The first triangle a ray from o along d meets (Moller-Trumbore), or null.
function rayHit(tris, o, d) {
  let best = Infinity; let tri = null;
  for (const t of tris) {
    const e1 = sub(t.b, t.a); const e2 = sub(t.c, t.a);
    const pv = cross(d, e2); const det = dot(e1, pv);
    if (Math.abs(det) < 1e-12) continue;
    const tv = sub(o, t.a); const u = dot(tv, pv) / det;
    if (u < 0 || u > 1) continue;
    const qv = cross(tv, e1); const v = dot(d, qv) / det;
    if (v < 0 || u + v > 1) continue;
    const k = dot(e2, qv) / det;
    if (k > 0 && k < best) { best = k; tri = t; }
  }
  return tri ? { p: add(o, mul(d, best)), n: tri.n } : null;
}

// Rows around a shape along an axis (engine index, 1 is up), like roof tiles: each row is a ring of per points
// on the surface at one height, spread evenly around, every other row turned half a step.
export function layerPoints(shape, seed, layers, per, stagger = true, axis = 1) {
  const [b, c] = [[1, 2], [2, 0], [0, 1]][axis];
  const [lo, hi] = [shape.bounds[0][axis], shape.bounds[1][axis]];
  const mid = [0, 1, 2].map((k) => (shape.bounds[0][k] + shape.bounds[1][k]) / 2);
  const R = Math.max(shape.bounds[1][b] - shape.bounds[0][b], shape.bounds[1][c] - shape.bounds[0][c]) * 2 + 1;
  const out = [];
  for (let l = 0; l < layers; l++) {
    const h = lo + (hi - lo) * ((l + 0.5) / layers);
    for (let i = 0; i < per; i++) {
      const a = ((i + (stagger && l % 2 ? 0.5 : 0)) / per) * Math.PI * 2;
      // From far outside toward the axis: the outermost surface the ray meets at that height.
      const dir = [0, 0, 0]; dir[b] = Math.cos(a); dir[c] = Math.sin(a);
      const q = [0, 0, 0]; q[axis] = h; q[b] = mid[b] + dir[b] * R; q[c] = mid[c] + dir[c] * R;
      const hit = (shape.triangles && rayHit(shape.triangles, q, [-dir[0], -dir[1], -dir[2]])) || shape.closest(q);
      out.push({ p: hit.p, n: hit.n });
    }
  }
  return out;
}

// Grid: columns and rows on the frame's ground plane, around its start, with optional stagger and jitter.
function gridMode(ev, dn, q, f, emit, seed) {
  const P = dn.params;
  const nx = Math.max(1, Math.round(+P.gridX || 1)); const nz = Math.max(1, Math.round(+P.gridZ || 1));
  const sx = +P.gridStep || 100; const sz = +P.gridStepZ || sx; const jit = (+P.gridJitter || 0) / 100;
  for (let r = 0; r < nz; r++) {
    for (let c = 0; c < nx; c++) {
      const i = r * nx + c; const key = keyOf(f, i);
      const shift = P.gridStagger && r % 2 ? 0.5 : 0;
      const x = (c + shift - (nx - 1) / 2) * sx + (hash(seed, key, 21) - 0.5) * 2 * jit * sx;
      const z = (r - (nz - 1) / 2) * sz + (hash(seed, key, 22) - 0.5) * 2 * jit * sz;
      const t = nx * nz > 1 ? i / (nx * nz - 1) : 0;
      ev.ctx.t = t; ev.ctx.pos = t; ev.ctx.lineId = key;
      emit({ p: place(f, x, 0, z), axis: f.T, radial: around(f, i * GOLDEN), t, key, line: f.line, s: f.s });
    }
  }
}

function sproutsMode(ev, dn, parents, emit) {
  let found = false;
  for (const line of parents) {
    // The points sit on the parent leaf as it is folded and curled, so children start on its surface.
    const level = Math.round(+dn.params.sproutLevel || 0);
    const spots = sproutFrames(ev, line);
    const kept = spots.map((sp, i) => [sp, i]).filter(([sp]) => !level || sp.level === level);
    // The factor its curves read: along the leaf, the order they were placed in, or from their middle outward.
    const by = dn.params.sproutFactor || 'along';
    const mid = [0, 1, 2].map((k) => kept.reduce((a, [sp]) => a + sp.p[k], 0) / Math.max(1, kept.length));
    const far = kept.reduce((a, [sp]) => Math.max(a, Math.hypot(sp.p[0] - mid[0], sp.p[1] - mid[1], sp.p[2] - mid[2])), 0);
    kept.forEach(([sp, i], j) => {
      found = true;
      const L = line.length;
      const f = by === 'order' ? j / Math.max(1, kept.length - 1) : by === 'outward' ? (far > 0 ? Math.hypot(sp.p[0] - mid[0], sp.p[1] - mid[1], sp.p[2] - mid[2]) / far : 0) : clamp(sp.t, 0, 1);
      emit({ p: sp.p, axis: sp.axis, radial: sp.normal, t: clamp(sp.t, 0, 1), rel: f, key: (line.id * 4099 + i * 31) | 0, line, s: clamp(sp.t * L, 0, L) });
    });
  }
  if (!found) ev.warnings.add('Sprout placement needs a parent cutout leaf with sprout points. Add them with the Sprout tool in the cutout editor.');
}

export function placementSpawns(ev, dn, parents) {
  const out = [];
  const q = ev.q(dn);
  const seed = ev.h(dn);
  const mode = dn.params.place;
  const emit = emitter(ev, dn, q, out);
  if (mode === 'mesh') { meshMode(ev, dn, q, emit, seed, parents); return out; }
  if (mode === 'spline') { if (parents) splineMode(ev, dn, q, parents, emit, seed); return out; }
  if (mode === 'sprouts') { if (parents) sproutsMode(ev, dn, parents, emit); return out; }
  const run = { line: lineMode, ring: ringMode, grid: gridMode, urchin: urchinMode }[mode] || pointMode;
  for (const f of framesOf(dn, parents)) run(ev, dn, q, f, emit, seed);
  return out;
}
