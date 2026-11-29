// v0.50, third round of the material editor: map names anywhere in the file name, detail bands, edges and
// puffiness from the opacity map, the edge curve, and the old outside normal Strength folded into Map settings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { slotOfName, sortMaps } from '../src/app/mapnames.js';
import { adjustPixels, isPlain, EDGE_ROUND } from '../src/leaf/mapadjust.js';
import { migrateGraph } from '../src/graph/materials.js';

test('map names are found among the words of a file name, sizes ignored', () => {
  const slot = (n) => slotOfName(n)?.slot;
  assert.equal(slot('Leaf_01_4K_BaseColor.png'), 'texture');
  assert.equal(slot('leaf01_nor_gl_4k.jpg'), 'normalMap');
  assert.equal(slot('T_Leaf_D.png'), 'texture');
  assert.equal(slot('T_Leaf_N.png'), 'normalMap');
  assert.equal(slot('aerial_rocks_diff_4k.jpg'), 'texture');
  assert.equal(slot('aerial_rocks_rough_4k.jpg'), 'roughMap');
  assert.equal(slot('aerial_rocks_disp_4k.png'), 'dispMap');
  assert.equal(slot('leaf_specular.png'), 'gloss');
  assert.equal(slot('leaf_spec_2k.png'), 'gloss');
  assert.equal(slotOfName('rocks_nor_dx_4k.exr').flipG, true);
  assert.equal(slotOfName('rocks_nor_gl_4k.exr').flipG, false);
  assert.equal(slot('leafnrm.png'), undefined, 'glued names still do not count');
  // The size and the map word drop out of the base, so a set groups together.
  assert.equal(slotOfName('aerial_rocks_nor_gl_4k.jpg').base, 'aerial_rocks');
  assert.equal(slotOfName('Leaf_01_4K_BaseColor.png').base, 'leaf_01');
  const got = sortMaps(['aerial_rocks_diff_4k.jpg', 'aerial_rocks_nor_gl_4k.jpg', 'aerial_rocks_rough_4k.jpg', 'aerial_rocks_ao_4k.jpg', 'other_diff_4k.jpg'].map((name) => ({ name })));
  assert.deepEqual(got.map((x) => x.slot).sort(), ['aoMap', 'normalMap', 'roughMap', 'texture']);
});

const flat = (w, h) => { const d = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) d.set([128, 128, 255, 255], i * 4); return { width: w, height: h, data: d }; };
const lean = (img) => { let s = 0; for (let i = 0; i < img.data.length; i += 4) s += Math.abs(img.data[i] - 128) + Math.abs(img.data[i + 1] - 128); return s; };

test('normals take large, medium and small detail from the color picture', () => {
  const w = 128;
  const color = { width: w, height: w, data: new Uint8ClampedArray(w * w * 4) };
  // Fine stripes plus a broad wave.
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) { const v = 128 + 60 * Math.sin(x / 2) + 60 * Math.sin(y / 20); color.data.set([v, v, v, 255], (y * w + x) * 4); }
  const base = flat(w, w);
  const small = lean(adjustPixels(base, 'normal', { small: 2 }, { color }));
  const large = lean(adjustPixels(base, 'normal', { large: 2 }, { color }));
  assert.ok(small > 1000 && large > 1000, `both bands show: ${small}, ${large}`);
  assert.equal(lean(adjustPixels(base, 'normal', { small: 2 }, {})), 0, 'no color picture, no detail');
});

test('edges and puffiness come from the opacity map, shaped by the edge curve', () => {
  const w = 32;
  const mask = { width: w, height: w, data: new Uint8ClampedArray(w * w * 4) };
  // A gray mask with no alpha: a square in the red channel.
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) { const on = x > 6 && x < 25 && y > 6 && y < 25 ? 255 : 0; mask.data.set([on, on, on, 255], (y * w + x) * 4); }
  const color = { width: w, height: w, data: new Uint8ClampedArray(w * w * 4).fill(255) };
  const base = flat(w, w);
  const e = adjustPixels(base, 'normal', { edge: 4, edgeWidth: 4 }, { color, mask, maskCh: 'R' });
  assert.ok(Math.abs(e.data[(16 * w + 8) * 4] - 128) > 10, 'the square edge leans');
  // Reading the mask's alpha (all opaque) finds no edge inside.
  const none = adjustPixels(base, 'normal', { edge: 4, edgeWidth: 4 }, { color, mask, maskCh: 'A' });
  assert.ok(Math.abs(none.data[(16 * w + 8) * 4] - 128) < 3);
  // A flat edge curve makes no bevel.
  const flatCurve = adjustPixels(base, 'normal', { edge: 4, edgeWidth: 4, edgeCurve: { pts: [[0, 0.5, 's'], [1, 0.5, 's']] } }, { color, mask, maskCh: 'R' });
  assert.ok(Math.abs(flatCurve.data[(16 * w + 9) * 4] - 128) < 3);
  assert.ok(isPlain('normal', { edgeCurve: { pts: EDGE_ROUND } }), 'a curve with no edge changes nothing');
  // Puffiness domes the square: the left side leans left, the right side right; Flip green turns the green over.
  const p = adjustPixels(base, 'normal', { round: 6 }, { color, mask, maskCh: 'R' });
  const at = (img, x, y, c) => img.data[(y * w + x) * 4 + c];
  assert.ok(at(p, 9, 16, 0) < 120 && at(p, 22, 16, 0) > 136, `dome: ${at(p, 9, 16, 0)} ${at(p, 22, 16, 0)}`);
  const pf = adjustPixels(base, 'normal', { round: 6, invertG: true }, { color, mask, maskCh: 'R' });
  assert.ok((at(p, 16, 9, 1) - 128) * (at(pf, 16, 9, 1) - 128) < 0, 'flipped green');
});

test('the old normal Strength beside the slot becomes the map\'s Strength in Map settings', () => {
  const g = migrateGraph({ nodes: [], links: [], materials: [
    { id: 'a', normalMap: 'img:n', normalScale: 2, adjust: null },
    { id: 'b', normalMap: 'img:n', normalScale: 0.5, adjust: { normalMap: { strength: 2, edge: 1 } } },
    { id: 'c', normalMap: null, normalScale: 2 },
  ] });
  const [a, b, c] = g.materials;
  assert.equal(a.adjust.normalMap.strength, 2); assert.equal(a.normalScale, 1);
  assert.equal(b.adjust.normalMap.strength, 1); assert.equal(b.adjust.normalMap.edge, 1);
  assert.equal(c.normalScale, 2, 'no normal map, nothing to fold');
});
