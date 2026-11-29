// v0.50 cutout detection: point counts, vertical middle row on its vein, holes off by default, pivot moves, speed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { contourCutouts, relayMidline } from '../src/leaf/contour.js';
import { removeCutoutPoint } from '../src/leaf/cutout.js';

const image = (w, h, inside, color = () => [60, 140, 40]) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x + 0.5, y + 0.5)) data.set([...color(x, y), 255], (y * w + x) * 4);
  return { width: w, height: h, data };
};
const ellipse = (cx, cy, rx, ry) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const inPoly = (poly, x, y) => {
  let on = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[i]; const [bx, by] = poly[j];
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) on = !on;
  }
  return on;
};

test('outer and inner point counts are honored', () => {
  for (const [outer, inner] of [[8, 0], [16, 3], [40, 10]]) {
    const [c] = contourCutouts(image(200, 300, ellipse(100, 150, 60, 130)), { outer, inner });
    assert.equal(c.outlinePx.length, outer);
    assert.equal(c.innerPx.length, inner);
    assert.equal(c.midPts, inner);
  }
});

test('a tall leaf gets a vertical middle: pivot at the bottom, tip at the top', () => {
  const [c] = contourCutouts(image(200, 400, ellipse(100, 200, 50, 180)), { inner: 6 });
  assert.ok(c.basePx[1] > 360 && c.tipPx[1] < 40, `${c.basePx} ${c.tipPx}`);
  assert.ok(Math.abs(c.basePx[0] - 100) < 4 && Math.abs(c.tipPx[0] - 100) < 4);
  assert.ok(c.innerPx.every(([x]) => Math.abs(x - 100) < 4), 'on the middle');
  const ys = c.innerPx.map((p) => p[1]);
  assert.ok(ys.every((y, i) => !i || y < ys[i - 1]), 'from base to tip');
});

test('horizontal puts the pivot on the left; auto follows the longest side', () => {
  const img = image(400, 200, ellipse(200, 100, 180, 50));
  const [h] = contourCutouts(img, { axis: 'horizontal' });
  assert.ok(h.basePx[0] < 40 && h.tipPx[0] > 360);
  assert.ok(h.innerPx.every(([, y]) => Math.abs(y - 100) < 4));
  const [a] = contourCutouts(img, { axis: 'auto' });
  assert.ok(Math.abs(a.basePx[1] - a.tipPx[1]) < 10 && Math.abs(a.basePx[0] - a.tipPx[0]) > 300);
});

test('the middle row moves onto a vein seen in the color picture', () => {
  const vein = (x) => (Math.abs(x - 112) < 3 ? [200, 230, 150] : [60, 140, 40]);
  const [c] = contourCutouts(image(200, 400, ellipse(100, 200, 50, 180), vein), { inner: 6 });
  assert.ok(c.innerPx.every(([x]) => Math.abs(x - 112) < 4), `${c.innerPx.map((p) => Math.round(p[0]))}`);
  const [off] = contourCutouts(image(200, 400, ellipse(100, 200, 50, 180), vein), { inner: 6, veins: false });
  assert.ok(off.innerPx.every(([x]) => Math.abs(x - 100) < 4));
});

test('holes are off by default, kept with their own point count when on', () => {
  const ring = image(200, 200, (x, y) => ellipse(100, 100, 80, 80)(x, y) && !ellipse(100, 100, 35, 35)(x, y));
  const [plain] = contourCutouts(ring);
  assert.equal(plain.holesPx.length, 0);
  const [holed] = contourCutouts(ring, { holes: true, holePts: 7 });
  assert.equal(holed.holesPx.length, 1);
  assert.equal(holed.holesPx[0].length, 7);
  // The hole never grows into the leaf.
  for (let k = 0; k < 32; k++) { const a = (k / 32) * Math.PI * 2; assert.ok(!inPoly(holed.holesPx[0], 100 + Math.cos(a) * 37, 100 + Math.sin(a) * 37)); }
});

test('the outline covers the leaf even with few points, and the mesh is light', () => {
  const [c] = contourCutouts(image(300, 300, ellipse(150, 150, 120, 100)), { outer: 12, inner: 3, padding: 0 });
  for (let k = 0; k < 64; k++) { const a = (k / 64) * Math.PI * 2; assert.ok(inPoly(c.outlinePx, 150 + Math.cos(a) * 119, 150 + Math.sin(a) * 99), 'covers'); }
  assert.ok(c.mesh.tris.length / 3 <= 2 * (12 + 3), `${c.mesh.tris.length / 3} triangles`);
});

test('moving the pivot and tip lays the middle row again; other inner points stay', () => {
  const img = image(400, 400, ellipse(200, 200, 180, 180));
  const [c] = contourCutouts(img, { inner: 4 });
  const extra = [250, 150];
  const moved = relayMidline(img, { ...c, innerPx: [...c.innerPx, extra], basePx: [40, 200], tipPx: [360, 200] }, { inner: 4 });
  assert.equal(moved.midPts, 4);
  assert.equal(moved.innerPx.length, 5);
  assert.ok(moved.innerPx.slice(0, 4).every(([, y]) => Math.abs(y - 200) < 4), 'now across');
  assert.deepEqual(moved.innerPx[4], extra);
  // Removing a middle point keeps the count right.
  assert.equal(removeCutoutPoint(moved, 'inner', 0).midPts, 3);
  assert.equal(removeCutoutPoint(moved, 'inner', 4).midPts, 4);
});

test('a 2048 picture is detected quickly', () => {
  const blobs = Array.from({ length: 12 }, (_, i) => ellipse(170 + (i % 4) * 500, 300 + Math.floor(i / 4) * 700, 150, 300));
  const img = image(2048, 2048, (x, y) => blobs.some((f) => f(x, y)));
  const t0 = performance.now();
  const cuts = contourCutouts(img, { outer: 24, inner: 6 });
  const ms = performance.now() - t0;
  assert.equal(cuts.length, 12);
  assert.ok(cuts.every((c) => c.outlinePx.length === 24));
  assert.ok(ms < 1500, `${Math.round(ms)} ms`);
});
