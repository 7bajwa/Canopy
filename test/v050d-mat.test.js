// v0.50, fourth round of the material editor: maps made live from the Color picture (m.adjust[slot].gen) and
// painted pictures keeping the painter's layers (asset.paint) through saving.
import test from 'node:test';
import assert from 'node:assert/strict';
import { adjustPixels, isPlain } from '../src/leaf/mapadjust.js';
import { makeMap } from '../src/leaf/imgops.js';
import { usedAssets } from '../src/app/doc.js';

const ramp = (w, h) => { const d = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) d.set([(i % w) * 30, 80, 200, 255], i * 4); return { width: w, height: h, data: d }; };

test('a map made from the Color picture is made on the fly, then the map settings work on it', () => {
  const img = ramp(8, 4);
  const gen = { source: 'luminance', invert: true };
  assert.equal(isPlain('gray', { gen }), false);
  assert.equal(isPlain('gray', { gen: undefined }), true, 'a cleared recipe is plain again');
  const made = adjustPixels(img, 'gray', { gen });
  assert.deepEqual([...made.data], [...makeMap(img, gen).data]);
  assert.notDeepEqual([...made.data], [...img.data], 'the color picture itself is not passed through');
  const darker = adjustPixels(img, 'gray', { gen, brightness: -0.2 });
  assert.ok(darker.data[0] < made.data[0], 'the slot settings come after the making');
  // A normal map made from color reads as normals: the recipe's own output.
  const n = adjustPixels(img, 'normal', { gen: { source: 'luminance', output: 'normal', strength: 2 } });
  assert.equal(n.width, 8);
  assert.ok(n.data[2] > 128, 'blue up');
  // The input is left alone.
  assert.deepEqual([...img.data.slice(0, 4)], [0, 80, 200, 255]);
});

test('painted pictures keep their layers in the saved assets', () => {
  const assets = { 'img:paint1': { name: 'leaf_Color.png', url: 'data:image/png;base64,AAAA', paint: { layers: [{ name: 'Layer 1', url: 'data:image/png;base64,BBBB' }] } }, 'img:old': { name: 'x', url: 'data:,' } };
  const graph = { nodes: [], materials: [{ id: 'm1', texture: 'img:paint1' }] };
  const kept = usedAssets(assets, graph);
  assert.deepEqual(Object.keys(kept), ['img:paint1']);
  assert.deepEqual(JSON.parse(JSON.stringify(kept))['img:paint1'].paint, assets['img:paint1'].paint);
});
