// v0.50: children on the last iteration, Bend over the whole line, 3D noise, crumple's new folds, older files kept.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Evaluator } from '../src/engine/evaluate.js';
import { defaultParams } from '../src/graph/schema.js';
import { noise3 } from '../src/engine/math.js';
import { softNoise } from '../src/engine/primitive.js';
import { migrateGraph } from '../src/graph/materials.js';

let ids = 0;
const node = (type, params = {}) => ({ id: `v${++ids}`, type, x: 0, y: 0, on: true, params: { ...defaultParams(type), ...params } });
const graph = (nodes, links = []) => ({ nodes, links: links.map(([a, b], i) => ({ id: `l${i}`, from: a.id, fromSock: 'children', to: b.id, toSock: 'parent' })), groups: [], settings: { seed: 1 } });
const build = (g) => new Evaluator(g).run();

test('children can grow on the last iteration only', () => {
  const lines = (childLast) => {
    const trunk = node('Spline', { length: 300 });
    const br = node('Spline', { length: 120, place: 'spline', amountBy: 'count', splineCount: 4, levels: 3, childLast });
    const leaf = node('Spline', { length: 20, place: 'spline', amountBy: 'count', splineCount: 2 });
    return build(graph([trunk, br, leaf], [[trunk, br], [br, leaf]])).stats.lines;
  };
  const all = lines(false); const last = lines(true);
  assert.ok(last < all, `${last} lines should be fewer than ${all}`);
});

test('Bend over the line turns short and long lines by the same angle', () => {
  const tipDir = (length, lengthBy) => {
    const mods = [{ id: 'b', type: 'Dir_Radial', on: true, open: false, params: { ...defaultParams('Dir_Radial'), angle: 90, lengthBy } }];
    const m = build(graph([node('Spline', { length, mods })])).meshes.find((x) => x.kind === 'bark');
    let x = 0;
    for (let i = 0; i < m.position.length; i += 3) if (Math.abs(m.position[i]) > Math.abs(x)) x = m.position[i];
    return Math.abs(x) / Math.max(1, length);
  };
  // Over the whole line the reach sideways scales with the length; over a fixed length it does not.
  assert.ok(tipDir(200, 'line') > 0.3, 'it bends');
  assert.ok(Math.abs(tipDir(100, 'line') - tipDir(400, 'line')) < 0.15);
  assert.ok(Math.abs(tipDir(400, 'length') - tipDir(100, 'length')) > 0.1, 'a fixed bend length turns a long line further round');
});

test('noise is 3D: it changes along every axis, not in bands', () => {
  let dx = 0; let dz = 0;
  for (let i = 0; i < 50; i++) { dx += Math.abs(noise3(i * 0.37, 0.5, 0.5) - noise3(i * 0.37, 0.5, 2.5)); dz += Math.abs(softNoise(i, 3, 7, 5) - softNoise(i, 3, 9, 5)); }
  assert.ok(dx > 1 && dz > 1);
  for (let i = 0; i < 200; i++) { const v = noise3(i * 0.13, i * 0.29, i * 0.07, 3); assert.ok(v >= -1 && v <= 1); }
});

test('older files keep their look: Radial bends over its length, crumples get no new folds, noise is unpinned', () => {
  const s = { id: 'a', type: 'Spline', params: { mods: [{ id: 'r', type: 'Dir_Radial', params: { angle: 30 } }], meshMods: [{ id: 'noise', type: 'noise', fixed: true, params: {} }, { id: 'c', type: 'crumple', params: { amount: 1 } }] } };
  const g = migrateGraph({ nodes: [s], links: [] });
  const P = g.nodes[0].params;
  assert.equal(P.mods[0].params.lengthBy, 'length');
  assert.equal(P.meshMods[0].fixed, undefined);
  assert.equal(P.meshMods[1].params.cornerFold, 0);
  assert.equal(P.meshMods[1].params.foldSize, 0);
});

test('a gradient in the material Color box colors the line from base to tip', () => {
  const mat = { id: 'm1', name: 'g', color: '#ff0000', colorGrad: [[0, '#000000'], [1, '#ffffff']], colorGradBy: 'length' };
  const s = node('Spline', { length: 200, material: 'm1' });
  const r = new Evaluator({ ...graph([s]), materials: [mat] }).run();
  const m = r.meshes.find((x) => x.kind === 'bark');
  let lo = 1; let hi = 0;
  for (let i = 0; i < m.color.length; i += 3) { lo = Math.min(lo, m.color[i]); hi = Math.max(hi, m.color[i]); }
  assert.ok(lo < 0.1 && hi > 0.9, `${lo}..${hi}`);
  assert.equal(m.material.color, '#ffffff', 'the gradient replaces the box color');
});
