// v0.50: the painter's pixel work and vector shapes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ADJ, adjPlain, applyAdjust, blurChannel, floodMask, mixMask, removeLighting } from '../src/app/painter/ops.js';
import { ellipsePts, rectPts, leafPts, simplify, smoothPts, transformPts, rotateM, scaleM, bounds, pathOps } from '../src/app/painter/shapes.js';

const img = (w, h, f) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(f(x, y), (y * w + x) * 4);
  return { width: w, height: h, data };
};
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);

test('painter: blur keeps a flat picture flat', () => {
  const out = blurChannel(new Float32Array(64).fill(0.4), 8, 8, 3);
  for (const v of out) near(v, 0.4, 1e-5);
});

test('painter: remove lighting evens out a shaded picture', () => {
  // Green leaf lit from the left: bright on one side, dark on the other.
  const shaded = img(64, 16, (x) => { const k = 0.3 + (x / 63) * 0.7; return [60 * k, 200 * k, 40 * k, 255]; });
  const spread = (im) => { let lo = 255; let hi = 0; for (let i = 0; i < im.data.length; i += 4) { lo = Math.min(lo, im.data[i + 1]); hi = Math.max(hi, im.data[i + 1]); } return hi - lo; };
  const flat = removeLighting(shaded, 1, 8);
  assert.ok(spread(flat) < spread(shaded) * 0.5, `${spread(flat)} vs ${spread(shaded)}`);
  assert.equal(removeLighting(shaded, 0, 8).data.join(), shaded.data.join(), 'strength 0 changes nothing');
  assert.equal(shaded.data[1], Math.round(200 * 0.3), 'input untouched');
});

test('painter: adjustments, plain settings and the selection limit', () => {
  const a = img(4, 1, () => [100, 50, 25, 255]);
  assert.ok(adjPlain(ADJ) && adjPlain(null));
  assert.equal(applyAdjust(a, { ...ADJ }), a);
  const inv = applyAdjust(a, { ...ADJ, invert: true });
  assert.deepEqual([...inv.data.slice(0, 4)], [155, 205, 230, 255]);
  const half = applyAdjust(a, { ...ADJ, invert: true }, Uint8Array.from([255, 255, 0, 0]));
  assert.deepEqual([...half.data.slice(0, 4)], [155, 205, 230, 255]);
  assert.deepEqual([...half.data.slice(8, 12)], [100, 50, 25, 255]);
  const mid = mixMask(a, inv, Uint8Array.from([128, 128, 128, 128]));
  assert.ok(Math.abs(mid.data[0] - 128) <= 1);
});

test('painter: flood fill stays inside its area and follows tolerance', () => {
  // A white picture split by a black wall at x = 4.
  const p = img(9, 5, (x) => (x === 4 ? [0, 0, 0, 255] : [250, 250, 250, 255]));
  const m = floodMask(p, 1, 1, 10);
  assert.equal(m.filter(Boolean).length, 4 * 5);
  assert.equal(m[2 * 9 + 6], 0, 'the other side is not reached');
  assert.equal(floodMask(p, 1, 1, 255).filter(Boolean).length, 45, 'full tolerance fills everything');
  assert.equal(floodMask(p, -1, 0, 10).filter(Boolean).length, 0, 'outside the picture fills nothing');
});

test('painter: ellipse, box and leaf shapes', () => {
  const e = ellipsePts(50, 40, 20, 10);
  assert.equal(e.length, 4);
  const b = bounds(e); near(b.x0, 30); near(b.x1, 70); near(b.y0, 30); near(b.y1, 50);
  assert.equal(rectPts(0, 0, 10, 5).length, 4);
  const leaf = leafPts(0, 0, 100, 0, { width: 0.4, widest: 0.5, tip: 0, base: 0 });
  near(leaf[0].x, 0); near(leaf[2].x, 100); near(leaf[2].y, 0);
  near(leaf[1].y, 20); near(leaf[3].y, -20); near(leaf[1].x, 50);
  near(leaf[2].ix, 100); near(leaf[2].iy, 0, 1e-9); // sharp tip: no handles
  // Base to tip pointing down turns the whole leaf.
  const down = leafPts(10, 10, 10, 110, { width: 0.4, widest: 0.5 });
  near(down[2].x, 10); near(down[2].y, 110); near(down[1].x, -10);
});

test('painter: freehand lines become fewer smooth points', () => {
  const raw = Array.from({ length: 200 }, (_, i) => ({ x: i, y: Math.round(Math.sin(i / 30) * 20) }));
  const s = simplify(raw, 1);
  assert.ok(s.length < 40 && s.length >= 3);
  assert.deepEqual(s[0], raw[0]); assert.deepEqual(s.at(-1), raw.at(-1));
  const c = smoothPts(raw, 1, false);
  assert.equal(c.length, s.length);
  assert.ok(c.slice(1, -1).some((p) => p.ox !== p.x), 'middle points get handles');
  assert.deepEqual(simplify([{ x: 0, y: 0 }, { x: 1, y: 1 }], 1).length, 2);
});

test('painter: moving, turning and scaling shapes', () => {
  const r = rectPts(0, 0, 10, 10);
  const t = transformPts(r, rotateM(Math.PI / 2, 5, 5));
  near(t[0].x, 10); near(t[0].y, 0);
  const s = transformPts(r, scaleM(2, 3, 0, 0));
  near(s[2].x, 20); near(s[2].y, 30);
  assert.equal(r[2].x, 10, 'input untouched');
  const ops = pathOps(r, true);
  assert.deepEqual(ops.map((o) => o[0]).join(''), 'MCCCCZ');
  assert.equal(pathOps(r, false).length, 4);
});
