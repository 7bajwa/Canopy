// Texture Pack 0.50c: packing keeps the pieces' sizes next to each other, locked scales pack, texel density math.
import test from 'node:test';
import assert from 'node:assert/strict';
import { maxRects } from '../src/app/maxrects.js';

const { autoPack, sheetBox, tdOf, kForTd, TD_PRESETS, TD_UNIT, pictureDensity } = await import('../src/app/pack.js').catch(() => ({}));
const skip = !autoPack && 'needs the page';
const piece = (w, h, k = 0) => ({ w, h, sc: [w / 2, h / 2], k });
const inside = (it) => { const b = sheetBox(it); return b.x >= -1e-9 && b.y >= -1e-9 && b.x + b.w <= 1 + 1e-9 && b.y + b.h <= 1 + 1e-9; };

test('MaxRects scales boxes by one factor times their own relative scale', () => {
  const at = maxRects([{ turns: [{ w: 1, h: 1 }], rel: 1 }, { turns: [{ w: 1, h: 1 }], rel: 0.5 }], { pad: 0 });
  assert.ok(at);
  assert.ok(Math.abs(at[1].k / at[0].k - 0.5) < 1e-9);
});

test('auto pack keeps the scales the pieces have next to each other', { skip }, () => {
  const items = [piece(200, 200, 0.001), piece(200, 200, 0.002), piece(100, 300, 0.0015)];
  assert.equal(autoPack(items, 0.01), true);
  assert.ok(Math.abs(items[1].k / items[0].k - 2) < 1e-6);
  assert.ok(Math.abs(items[2].k / items[0].k - 1.5) < 1e-6);
  assert.ok(items.every(inside));
});

test('a locked scale packs: kept when it fits, scaled with the rest when not', { skip }, () => {
  const a = [piece(200, 200, 0.001), piece(200, 200, 0.001)];
  a[0].lockScale = true;
  assert.equal(autoPack(a, 0.01), true);
  assert.equal(a[0].k, 0.001);
  // Every piece locked: still packs.
  const b = [piece(200, 200, 0.001), piece(300, 100, 0.001)];
  b.forEach((it) => { it.lockScale = true; });
  assert.equal(autoPack(b, 0.01), true);
  assert.ok(b.every((it) => it.k === 0.001) && b.every(inside));
  // Too big to fit: all scaled together, keeping their sizes next to each other.
  const c = [piece(200, 200, 0.01), piece(200, 200, 0.005)];
  c[0].lockScale = true;
  assert.equal(autoPack(c, 0.01), 'scaled');
  assert.ok(c.every(inside));
  assert.ok(Math.abs(c[1].k / c[0].k - 0.5) < 1e-6);
});

test('texel density presets and math', { skip }, () => {
  assert.deepEqual(TD_PRESETS.map((p) => p * TD_UNIT), [256, 512, 1024, 2048, 4096]);
  // 500 picture px per metre on a 2048 sheet: TD 1024 px/m needs one sheet pixel per picture pixel.
  const k = kForTd(1024, 2048, 500);
  assert.ok(Math.abs(k * 2048 * 500 - 1024) < 1e-9);
  assert.ok(Math.abs(tdOf(k, 2048, 500) - 1024) < 1e-9);
});

test('picture density: picture pixels per metre from a leaf on the plant', { skip }, () => {
  // A 10 cm square leaf showing a 100 px square of a 200 px picture: 1000 px per metre.
  const mat = { id: 'm', texture: 'img:a', cutouts: [{ id: 'c', outlinePx: [[0, 0], [100, 0], [100, 100], [0, 100]] }] };
  const src = { nodeId: 'n', kind: 'leaf', material: { texture: 'img:a' }, position: [0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0], uv: [0, 1, 0.5, 1, 0.5, 0.5, 0, 0.5], index: [0, 1, 2, 0, 2, 3] };
  const d = pictureDensity([src], [mat], () => [200, 200]);
  assert.ok(Math.abs(d.get('m|c') - 1000) < 1e-6);
});
