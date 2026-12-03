// v0.50, seventh round: a leaf can have 0 width segments (no midrib), and soft canopy normals lean a whole leaf
// one way, so a leaf seen from one side shades smoothly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Evaluator } from '../src/engine/evaluate.js';
import { defaultParams, NODE_TYPES } from '../src/graph/schema.js';

const node = (id, type, params = {}) => ({ id, type, x: 0, y: 0, on: true, params: { ...defaultParams(type), ...params } });
const leaf = (p = {}) => {
  const ev = new Evaluator({ nodes: [node('l', 'Spline', { meshType: 'leaf', length: 30, width: 8, mods: [], ...p })], links: [], groups: [], settings: { seed: 1 } });
  return ev.run().meshes.find((m) => m.kind === 'leaf');
};
const dot = (n, a, b) => n[a * 3] * n[b * 3] + n[a * 3 + 1] * n[b * 3 + 1] + n[a * 3 + 2] * n[b * 3 + 2];

test('Width segments can be 0: each row is just its two edges, no midrib', () => {
  const p = NODE_TYPES.Spline.params.find((x) => x.k === 'sideSteps');
  assert.equal(p.min, 0);
  const one = leaf({ sideSteps: 1 }); const none = leaf({ sideSteps: 0 });
  const rows = one.position.length / 3 / 3;
  assert.equal(none.position.length / 3, rows * 2, 'two points per row');
  assert.equal(none.index.length / 3, (rows - 1) * 2, 'one quad per row gap');
  // Each row is the 1-segment leaf's row without its middle point: the two edges, left then right.
  const same = (A, i, B, j) => [0, 1, 2].every((k) => Math.abs(A[i * 3 + k] - B[j * 3 + k]) < 1e-5);
  for (let r = 0; r < rows; r++) {
    assert.ok(same(none.position, r * 2, one.position, r * 3), `row ${r} left edge`);
    assert.ok(same(none.position, r * 2 + 1, one.position, r * 3 + 2), `row ${r} right edge`);
  }
});

test('soft normals keep a leaf facing one way, so its points shade smoothly', () => {
  for (const sideSteps of [0, 1, 2, 4]) {
    const m = leaf({ sideSteps, softNormals: 0.35 });
    const n = m.normal; const I = m.index;
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [I[t], I[t + 1], I[t + 2]];
      assert.ok(Math.min(dot(n, a, b), dot(n, b, c), dot(n, a, c)) > 0.9, `steps ${sideSteps}: no crease inside triangle ${t / 3}`);
    }
  }
});

test('a 2-sided leaf is the 1-sided leaf plus its exact reverse', () => {
  const one = leaf({ sideSteps: 2 }); const two = leaf({ sideSteps: 2, twoSided: true });
  const count = one.position.length / 3;
  assert.equal(two.position.length / 3, count * 2);
  for (let i = 0; i < count * 3; i++) {
    assert.ok(Math.abs(two.normal[i] - one.normal[i]) < 1e-6, 'front unchanged');
    assert.ok(Math.abs(two.normal[count * 3 + i] + one.normal[i]) < 1e-6, 'back reversed');
  }
});
