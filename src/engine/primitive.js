// Builds the Mesh node's shape as a plain triangle list, with its modifiers and transform applied.
import { DEG, noise3, applyXf, bakeCurve, sampleCurve } from './math.js';

// Each shape also gives its UVs two ways: uf fits the texture once over the shape (once per side on a box), uc runs
// in cm over the surface so the texture keeps its size, and ax holds the local directions U and V run in, per point,
// so a copy's own scale per axis can stretch uc to match (meshUvs).
const ROUND = [Math.SQRT1_2, 0, Math.SQRT1_2]; const UP = [0, 1, 0]; const X = [1, 0, 0]; const Z = [0, 0, 1];
const uvSet = () => ({ uf: [], uc: [], ax: [] });
const uvPush = (t, fu, fv, cu, cv, aU, aV) => { t.uf.push(fu, fv); t.uc.push(cu, cv); t.ax.push(...aU, ...aV); };

function sphere(R, seg) {
  const v = []; const idx = []; const t = uvSet();
  const rings = Math.max(3, Math.round(seg * 0.75));
  for (let r = 0; r <= rings; r++) {
    const a = (r / rings) * Math.PI;
    for (let s = 0; s <= seg; s++) {
      const b = (s / seg) * Math.PI * 2;
      v.push(Math.sin(a) * Math.cos(b) * R, Math.cos(a) * R, Math.sin(a) * Math.sin(b) * R);
      uvPush(t, s / seg, 1 - r / rings, (s / seg) * Math.PI * 2 * R, (1 - r / rings) * Math.PI * R, ROUND, UP);
    }
  }
  for (let r = 0; r < rings; r++) for (let s = 0; s < seg; s++) {
    const a = r * (seg + 1) + s; const d = a + seg + 1;
    idx.push(a, a + 1, d, a + 1, d + 1, d);
  }
  return { v, idx, ...t };
}

// A subdivided box whose points are pulled onto a smaller box plus the bevel radius, which rounds the corners.
function rectangle(size, bevel, seg) {
  const [sx, sy, sz] = size.map((x) => Math.max(x, 0.01) / 2);
  const b = Math.max(0, Math.min(bevel, sx, sy, sz));
  const n = Math.max(1, Math.round(seg / 2));
  const v = []; const idx = []; const t = uvSet();
  const faces = [[[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]];
  for (const [N, U, V] of faces) {
    const base = v.length / 3;
    const ext = (A) => A.reduce((e, x, k) => e + Math.abs(x) * [sx, sy, sz][k], 0);
    const eu = ext(U); const ev = ext(V); const aU = U.map(Math.abs); const aV = V.map(Math.abs);
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const a = (i / n) * 2 - 1; const c = (j / n) * 2 - 1;
      const p = [0, 1, 2].map((k) => (N[k] + U[k] * a + V[k] * c) * [sx, sy, sz][k]);
      const inner = [Math.max(-sx + b, Math.min(sx - b, p[0])), Math.max(-sy + b, Math.min(sy - b, p[1])), Math.max(-sz + b, Math.min(sz - b, p[2]))];
      const d = [p[0] - inner[0], p[1] - inner[1], p[2] - inner[2]];
      const l = Math.hypot(d[0], d[1], d[2]) || 1;
      v.push(inner[0] + (d[0] / l) * b, inner[1] + (d[1] / l) * b, inner[2] + (d[2] / l) * b);
      uvPush(t, (a + 1) / 2, (c + 1) / 2, (a + 1) * eu, (c + 1) * ev, aU, aV);
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = base + j * (n + 1) + i;
      idx.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1);
    }
  }
  return { v, idx, ...t };
}

function cone(R, top, h, seg) {
  const v = []; const idx = []; const uv = uvSet();
  const add = (x, y, z) => { v.push(x, y, z); return v.length / 3 - 1; };
  const stacks = Math.max(2, Math.round(seg / 2));
  const slant = Math.hypot(h, R - top);
  for (let j = 0; j <= stacks; j++) {
    const t = j / stacks; const r = R + (top - R) * t;
    for (let s = 0; s <= seg; s++) {
      const b = (s / seg) * Math.PI * 2; add(Math.cos(b) * r, h * t, Math.sin(b) * r);
      uvPush(uv, s / seg, t, (s / seg) * Math.PI * 2 * r, t * slant, ROUND, UP);
    }
  }
  for (let j = 0; j < stacks; j++) for (let s = 0; s < seg; s++) {
    const a = j * (seg + 1) + s; const d = a + seg + 1;
    idx.push(a, d, a + 1, a + 1, d, d + 1);
  }
  const cap = (y, r, flip) => {
    const c = add(0, y, 0);
    uvPush(uv, 0.5, 0.5, r, r, X, Z);
    const first = v.length / 3;
    for (let s = 0; s <= seg; s++) {
      const b = (s / seg) * Math.PI * 2; const x = Math.cos(b) * r; const z = Math.sin(b) * r; add(x, y, z);
      uvPush(uv, (x / r + 1) / 2, (z / r + 1) / 2, x + r, z + r, X, Z);
    }
    for (let s = 0; s < seg; s++) { if (flip) idx.push(c, first + s, first + s + 1); else idx.push(c, first + s + 1, first + s); }
  };
  cap(0, R, true);
  if (top > 0) cap(h, top, false);
  return { v, idx, ...uv };
}

function disk(R, seg) {
  const v = [0, 0, 0]; const idx = []; const t = uvSet();
  uvPush(t, 0.5, 0.5, R, R, X, Z);
  const rings = Math.max(2, Math.round(seg / 3));
  const n = seg * 2;
  for (let r = 1; r <= rings; r++) for (let s = 0; s < n; s++) {
    const a = (s / n) * Math.PI * 2; const rr = (r / rings) * R;
    const x = Math.cos(a) * rr; const z = Math.sin(a) * rr;
    v.push(x, 0, z);
    uvPush(t, (x / R + 1) / 2, (z / R + 1) / 2, x + R, z + R, X, Z);
  }
  const at = (r, s) => 1 + (r - 1) * n + ((s + n) % n);
  for (let s = 0; s < n; s++) idx.push(0, at(1, s + 1), at(1, s));
  for (let r = 1; r < rings; r++) for (let s = 0; s < n; s++) {
    const a = at(r, s); const b = at(r, s + 1); const c = at(r + 1, s); const d = at(r + 1, s + 1);
    idx.push(a, b, c, b, d, c);
  }
  return { v, idx, ...t };
}

// Smooth normals from the triangles, welded by position so seams and box edges don't show.
export function computeNormals(v, idx) {
  const n = new Float32Array(v.length);
  const weld = new Map();
  const keyOf = (i) => `${Math.round(v[i * 3] * 100)},${Math.round(v[i * 3 + 1] * 100)},${Math.round(v[i * 3 + 2] * 100)}`;
  const rep = new Int32Array(v.length / 3);
  for (let i = 0; i < rep.length; i++) {
    const k = keyOf(i);
    if (!weld.has(k)) weld.set(k, i);
    rep[i] = weld.get(k);
  }
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3; const b = idx[t + 1] * 3; const c = idx[t + 2] * 3;
    const ux = v[b] - v[a]; const uy = v[b + 1] - v[a + 1]; const uz = v[b + 2] - v[a + 2];
    const wx = v[c] - v[a]; const wy = v[c + 1] - v[a + 1]; const wz = v[c + 2] - v[a + 2];
    const nx = uy * wz - uz * wy; const ny = uz * wx - ux * wz; const nz = ux * wy - uy * wx;
    for (const i of [idx[t], idx[t + 1], idx[t + 2]]) {
      const r = rep[i] * 3;
      n[r] += nx; n[r + 1] += ny; n[r + 2] += nz;
    }
  }
  for (let i = 0; i < rep.length; i++) {
    const r = rep[i] * 3;
    const l = Math.hypot(n[r], n[r + 1], n[r + 2]) || 1;
    n[i * 3] = n[r] / l; n[i * 3 + 1] = n[r + 1] / l; n[i * 3 + 2] = n[r + 2] / l;
  }
  return n;
}

// Soft value noise in 3D from three 1D runs: cheap, and smooth enough for bumps.
// Soft 3D noise: lumps of about Scale with finer ones on top. (Three 1D noises added up once made it look like bands.)
export const softNoise = (x, y, z, scale, seed = 1) => {
  const a = x / scale; const b = y / scale; const c = z / scale;
  return (noise3(a, b, c, seed) + 0.5 * noise3(a * 2.03 + 5.2, b * 2.03 + 1.3, c * 2.03 + 7.7, seed + 17)) / 1.5;
};

export function applyMods(v, idx, mods, height) {
  for (const m of mods || []) {
    if (m.on === false) continue;
    const P = m.params || {};
    if (m.type === 'noise') {
      const amp = +P.amp || 0;
      if (!amp) continue;
      const nor = computeNormals(v, idx);
      const s = Math.max(+P.scale || 30, 0.1);
      for (let i = 0; i < v.length; i += 3) {
        const d = softNoise(v[i], v[i + 1], v[i + 2], s) * amp * 2;
        v[i] += nor[i] * d; v[i + 1] += nor[i + 1] * d; v[i + 2] += nor[i + 2] * d;
      }
    } else if (m.type === 'inflate') {
      const amt = +P.amount || 0;
      const nor = computeNormals(v, idx);
      for (let i = 0; i < v.length; i += 3) { v[i] += nor[i] * amt; v[i + 1] += nor[i + 1] * amt; v[i + 2] += nor[i + 2] * amt; }
    } else if (m.type === 'wave') {
      const amp = +P.amp || 0; const w = Math.max(+P.length || 40, 0.1);
      const nor = computeNormals(v, idx);
      for (let i = 0; i < v.length; i += 3) {
        const d = Math.sin((v[i + 1] / w) * Math.PI * 2) * amp;
        v[i] += nor[i] * d; v[i + 1] += nor[i + 1] * d; v[i + 2] += nor[i + 2] * d;
      }
    } else if (m.type === 'twist') {
      const a = (+P.angle || 0) * DEG;
      for (let i = 0; i < v.length; i += 3) {
        const t = a * (v[i + 1] / height);
        const c = Math.cos(t); const s = Math.sin(t);
        const x = v[i]; const z = v[i + 2];
        v[i] = x * c - z * s; v[i + 2] = x * s + z * c;
      }
    } else if (m.type === 'taper') {
      const k = (+P.amount || 0) / 100;
      for (let i = 0; i < v.length; i += 3) {
        const f = Math.max(0, 1 - k * ((v[i + 1] / height) * 0.5 + 0.5));
        v[i] *= f; v[i + 2] *= f;
      }
    } else if (m.type === 'bend') {
      const a = (+P.angle || 0) * DEG;
      if (Math.abs(a) < 1e-4) continue;
      const dir = (+P.direction || 0) * DEG;
      const cd = Math.cos(dir); const sd = Math.sin(dir);
      const R = height / a;
      for (let i = 0; i < v.length; i += 3) {
        // Bends in the plane of Direction: y becomes an angle around a circle of radius R.
        const along = v[i] * cd + v[i + 2] * sd;
        const across = -v[i] * sd + v[i + 2] * cd;
        const t = (v[i + 1] / height) * a;
        const r = R - along;
        const na = R - r * Math.cos(t);
        v[i + 1] = r * Math.sin(t);
        v[i] = na * cd - across * sd;
        v[i + 2] = na * sd + across * cd;
      }
    }
  }
}

function rotateEuler(v, rot) {
  const [rx, ry, rz] = rot.map((a) => (+a || 0) * DEG);
  if (!rx && !ry && !rz) return;
  const cx = Math.cos(rx); const sx = Math.sin(rx); const cy = Math.cos(ry); const sy = Math.sin(ry); const cz = Math.cos(rz); const sz = Math.sin(rz);
  for (let i = 0; i < v.length; i += 3) {
    const x0 = v[i]; const y0 = v[i + 1]; const z0 = v[i + 2];
    const y1 = y0 * cx - z0 * sx; const z1 = y0 * sx + z0 * cx;
    const x2 = x0 * cy + z1 * sy; const z2 = -x0 * sy + z1 * cy;
    v[i] = x2 * cz - y1 * sz; v[i + 1] = x2 * sz + y1 * cz; v[i + 2] = z2;
  }
}

export function bakeShape(P) {
  const seg = Math.max(3, Math.min(64, Math.round(+P.segments || 16)));
  let mesh;
  if (P.shape === 'rectangle') mesh = rectangle(P.size || [100, 100, 100], +P.bevel || 0, seg);
  else if (P.shape === 'cone') mesh = cone(+P.radius || 50, +P.topRadius || 0, +P.height || 100, seg);
  else if (P.shape === 'disk') mesh = disk(+P.radius || 50, seg);
  else if (P.shape === 'imported' && P.obj?.v?.length) mesh = { v: [...P.obj.v], idx: [...P.obj.idx], uv: P.obj.uv?.length === (P.obj.v.length / 3) * 2 ? P.obj.uv : null };
  else mesh = sphere(+P.radius || 50, seg);
  const { v, idx } = mesh;
  // The sphere's Profile: its width at each height, from its curve (bottom 0 to top 1).
  if ((P.shape || 'sphere') === 'sphere' && (P.curves?.profile || (P.profile ?? 1) !== 1)) {
    const r = +P.radius || 50; const table = P.curves?.profile ? bakeCurve(P.curves.profile) : null; const k0 = +(P.profile ?? 1);
    for (let i = 0; i < v.length; i += 3) {
      const k = k0 * (table ? sampleCurve(table, (v[i + 1] + r) / (2 * r)) : 1);
      v[i] *= k; v[i + 2] *= k;
    }
  }
  let top = 0;
  for (let i = 1; i < v.length; i += 3) top = Math.max(top, Math.abs(v[i]));
  applyMods(v, idx, P.mods, Math.max(top, 1));
  const scl = P.scl || [1, 1, 1];
  for (let i = 0; i < v.length; i += 3) { v[i] *= +scl[0]; v[i + 1] *= +scl[1]; v[i + 2] *= +scl[2]; }
  rotateEuler(v, P.rot || [0, 0, 0]);
  if (P.xf) applyXf(v, P.xf);
  const pos = P.pos || [0, 0, 0];
  for (let i = 0; i < v.length; i += 3) { v[i] += +pos[0]; v[i + 1] += +pos[1]; v[i + 2] += +pos[2]; }
  return { v, idx, n: Array.from(computeNormals(v, idx)), ...(mesh.uv ? { uv: mesh.uv } : {}), ...(mesh.uf ? { uf: mesh.uf, uc: mesh.uc, ax: mesh.ax } : {}) };
}

// A Mesh copy's UVs (P: uvMap, uvSize, tileU/V, offsetU/V, uvAngle, flipU/V) into out from vertex `base`. Real size
// runs the texture by the cm on the surface, times the copy's size `scale` and its scale per axis k, so a longer box
// repeats it more; Fit lays it once over the shape. Imported shapes use their own UVs. False: nothing to map from.
// shortcut: on round shapes a scale per axis stretches by its average across, not exactly; fine unless squashed a lot.
export function meshUvs(out, base, mesh, P, scale = 1, k = [1, 1, 1]) {
  const real = P.uvMap !== 'fit' && mesh.uc;
  const src = real ? mesh.uc : mesh.uf || mesh.uv;
  if (!src) return false;
  const size = Math.max(+P.uvSize || 100, 1e-3);
  const tu = (P.flipU ? -1 : 1) * +(P.tileU ?? 1); const tv = (P.flipV ? -1 : 1) * +(P.tileV ?? 1);
  const ou = +P.offsetU || 0; const ov = +P.offsetV || 0;
  const ang = (+P.uvAngle || 0) * DEG; const cs = Math.cos(ang); const sn = Math.sin(ang);
  const ax = mesh.ax;
  for (let i = 0; i < src.length / 2; i++) {
    let u = src[i * 2]; let v = src[i * 2 + 1];
    if (real) {
      const a = i * 6;
      u *= (scale / size) * (ax ? Math.hypot(ax[a] * k[0], ax[a + 1] * k[1], ax[a + 2] * k[2]) : 1);
      v *= (scale / size) * (ax ? Math.hypot(ax[a + 3] * k[0], ax[a + 4] * k[1], ax[a + 5] * k[2]) : 1);
    }
    u = u * tu + ou; v = v * tv + ov;
    // Turned about the middle of the tile, as the tube's UV angle is.
    if (ang) { const du = u - 0.5; const dv = v - 0.5; u = 0.5 + du * cs - dv * sn; v = 0.5 + du * sn + dv * cs; }
    out[(base + i) * 2] = u; out[(base + i) * 2 + 1] = v;
  }
  return true;
}
