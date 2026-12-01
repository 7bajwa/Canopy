// v0.50, fourth round: Mesh UVs that follow size and scale, and the entity editor on Mesh and Growth nodes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Evaluator } from '../src/engine/evaluate.js';
import { defaultParams } from '../src/graph/schema.js';
import { migrateGraph } from '../src/graph/materials.js';
import { GROWTH_PRESETS } from '../src/engine/growth.js';

const node = (id, type, params = {}) => ({ id, type, x: 0, y: 0, on: true, params: { ...defaultParams(type), ...params } });
const run = (nodes) => { const ev = new Evaluator({ nodes, links: [], groups: [], settings: { seed: 1 } }); return [ev, ev.run()]; };
const box = (p = {}) => node('m', 'Mesh', { shape: 'rectangle', size: [100, 100, 100], bevel: 0, ...p });
const uvSpan = (p) => {
  const uv = run([box(p)])[1].meshes[0].uv;
  let u = -Infinity; let v = -Infinity;
  for (let i = 0; i < uv.length; i += 2) { u = Math.max(u, Math.abs(uv[i])); v = Math.max(v, Math.abs(uv[i + 1])); }
  return [u, v];
};
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-3, `${msg}: ${a} vs ${b}`);

test('Real size UVs repeat more on a longer or taller box, and with its scale', () => {
  assert.equal(defaultParams('Mesh').uvMap, 'real size');
  const [u0, v0] = uvSpan({});
  near(u0, 1, 'a 100 cm side is one repeat'); near(v0, 1, 'tall');
  near(uvSpan({ size: [200, 100, 100] })[0], 2, 'twice as long');
  near(uvSpan({ size: [100, 300, 100] })[1], 3, 'three times as tall');
  near(uvSpan({ sclY: 2 })[1], 2, 'scaled taller');
  near(uvSpan({ sclU: 2 })[0], 2, 'scaled all over');
  near(uvSpan({ uvSize: 50 })[0], 2, 'smaller repeat');
});

test('Fit lays the texture once, whatever the size; tile and flip still apply', () => {
  near(uvSpan({ uvMap: 'fit', size: [400, 100, 100] })[0], 1, 'fit');
  near(uvSpan({ uvMap: 'fit', tileU: 3 })[0], 3, 'tiled');
  for (const shape of ['sphere', 'cone', 'disk']) {
    const uv = run([node('m', 'Mesh', { shape, uvMap: 'fit' })])[1].meshes[0].uv;
    assert.ok(uv.every((x) => x >= -1e-6 && x <= 1 + 1e-6), `${shape} fits 0..1`);
  }
});

test('files from before keep their Mesh UVs', () => {
  const g = migrateGraph({ nodes: [{ id: 'm', type: 'Mesh', params: { shape: 'rectangle' } }], links: [] });
  assert.equal(g.nodes[0].params.uvMap, 'old');
  const fresh = migrateGraph({ nodes: [box()], links: [] });
  assert.equal(fresh.nodes[0].params.uvMap, 'real size');
  const old = run([box({ uvMap: 'old' })])[1].meshes[0].uv; const now = run([box()])[1].meshes[0].uv;
  // The old mapping ran U by the point's number: up to near 1 over the whole mesh.
  assert.ok(old.some((x, i) => i % 2 === 0 && x > 0.9) && old.some((x, i) => Math.abs(x - now[i]) > 1e-3));
});

test('a Mesh copy body maps back to its entity key, and an edit moves only that copy', () => {
  const m = box({ place: 'line', count: 3, lineLen: 600 });
  const [ev, res] = run([m]);
  const keys = ev.lines.filter((l) => l.node.id === 'm#path').map((l) => l.inst);
  const c = res.meshes[0].copies;
  assert.deepEqual([...c].filter((_, i) => i % 2), keys, 'one range per copy, in order');
  const P0 = Array.from(res.meshes[0].position);
  m.params.inst = { [keys[1]]: { t: [0, 500, 0] } };
  const P1 = run([m])[1].meshes[0].position;
  const moved = (from, to) => { let d = 0; for (let i = from * 3; i < to * 3; i++) d = Math.max(d, Math.abs(P1[i] - P0[i])); return d; };
  near(moved(c[2], c[4]), 500, 'the picked copy moved');
  near(moved(c[0], c[2]), 0, 'the others stayed');
});

test('a Growth entity is a whole grown plant: it moves, scales and deletes as one', () => {
  const g = node('g', 'Growth', { ...GROWTH_PRESETS.Oak, growYears: 5 });
  const grow = () => run([g])[0].lines.filter((l) => l.node.id === 'g#path');
  const L0 = grow();
  const key = L0[0].inst;
  assert.ok(key && L0.every((l) => l.inst === key), 'every line carries the plant\'s key');
  const top = (L) => Math.max(...L.flatMap((l) => Array.from(l.pts).filter((_, i) => i % 3 === 1)));
  g.params.inst = { [key]: { t: [300, 0, 0] } };
  near(grow()[0].pts[0], L0[0].pts[0] + 300, 'moved');
  g.params.inst = { [key]: { s: [2, 2, 2] } };
  near(top(grow()), top(L0) * 2, 'scaled from its base');
  g.params.inst = { [key]: { hide: true } };
  assert.equal(grow().length, 0, 'deleted');
});
