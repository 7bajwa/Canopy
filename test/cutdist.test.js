// Cutouts spread by the Spread curve along the parent: the first in the list at the base, the last at the tip;
// a flat curve picks at random. Actual scale keeps their sizes from the picture.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Evaluator } from '../src/engine/evaluate.js';
import { defaultParams } from '../src/graph/schema.js';
import { meshCutout } from '../src/leaf/cutout.js';

const square = { id: 'sq', ...meshCutout({ name: 'A', basePx: [50, 100], tipPx: [50, 0], outlinePx: [[0, 100], [100, 100], [100, 0], [0, 0]] }, 200, 200) };
const hex = { id: 'hx', ...meshCutout({ name: 'B', basePx: [50, 100], tipPx: [50, 0], outlinePx: [[30, 100], [70, 100], [100, 50], [70, 0], [30, 0], [0, 50]] }, 200, 200) };
let ids = 0;
const node = (params) => ({ id: `c${++ids}`, type: 'Spline', x: 0, y: 0, on: true, params: { ...defaultParams('Spline'), ...params } });

// Vertex count of each leaf (grouped by the line it sways with), from base to tip of the stem.
function leaves(p) {
  const stem = node({ length: 200 });
  const leaf = node({ meshType: 'cutout', length: 20, count: 12, cutouts: [square, hex], texture: null, ...p });
  const g = { nodes: [stem, leaf], links: [{ id: 'l', from: stem.id, fromSock: 'children', to: leaf.id, toSock: 'parent' }], groups: [], settings: { seed: 1 } };
  const m = new Evaluator(g).run().meshes.find((x) => x.kind === 'leaf');
  const by = new Map();
  for (let v = 0; v < m.position.length / 3; v++) {
    const k = m.wind[v * 3]; const e = by.get(k) || { n: 0, y: Infinity };
    e.n++; e.y = Math.min(e.y, m.position[v * 3 + 1]); by.set(k, e);
  }
  return [...by.values()].sort((a, b) => a.y - b.y).map((e) => e.n);
}

test('a rising Spread curve puts the first cutout at the base and the last at the tip', () => {
  const n = leaves({});
  assert.ok(n.length >= 4, `${n.length} leaves`);
  assert.notEqual(n[0], n[n.length - 1], 'base and tip leaves use different cutouts');
  const flip = leaves({ cutCurve: { pts: [[0, 1, 's'], [1, 0, 's']] } });
  assert.equal(flip[0], n[n.length - 1], 'a falling curve swaps them');
  assert.deepEqual(leaves({}), n, 'same result every build');
});

test('a flat Spread curve picks cutouts at random', () => {
  const n = leaves({ cutCurve: { pts: [[0, 0.5, 's'], [1, 0.5, 's']] } });
  assert.ok(new Set(n).size > 1, 'both cutouts show up');
  const sorted = [...n].sort((a, b) => a - b);
  assert.notDeepEqual(n, sorted, 'not ordered base to tip');
});

test('Actual scale measures cutouts by their real area, along their own axis', async () => {
  const { measureCutout } = await import('../src/engine/leaves.js');
  const big = { basePx: [50, 100], tipPx: [50, 0], outlinePx: [[0, 100], [100, 100], [100, 0], [0, 0]] };
  const tilted = { basePx: [0, 0], tipPx: [35.36, 35.36], outlinePx: [[0, 0], [35.36, -35.36], [70.71, 0], [35.36, 35.36]] };
  assert.equal(measureCutout(big).area, 10000);
  assert.ok(Math.abs(measureCutout(tilted).area - 2500) < 1, 'a tilted square is measured by its real area');
  assert.ok(Math.abs(measureCutout(tilted).span - 50) < 1, 'and along its own axis');
});
