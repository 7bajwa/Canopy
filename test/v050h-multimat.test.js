// v0.50: several materials on one node; each line, leaf or copy picks one, at random or by Material pick.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Evaluator } from '../src/engine/evaluate.js';
import { expandGraph } from '../src/engine/expand.js';
import { defaultParams } from '../src/graph/schema.js';

let ids = 0;
const node = (type, params = {}) => ({ id: `mm${++ids}`, type, x: 0, y: 0, on: true, params: { ...defaultParams(type), ...params } });
const graph = (nodes, links = []) => ({
  nodes, links: links.map(([a, b], i) => ({ id: `l${i}`, from: a.id, fromSock: 'children', to: b.id, toSock: 'parent' })),
  groups: [], settings: { seed: 1 },
  materials: [{ id: 'm1', name: 'a', color: '#ff0000' }, { id: 'm2', name: 'b', color: '#00ff00' }, { id: 'm3', name: 'c', color: '#0000ff' }],
});
// The twigs' meshes by material color, with their triangle counts.
const byColor = (g, owner) => {
  const out = {};
  for (const m of new Evaluator(g).run().meshes) if (m.nodeId === owner.id) out[m.material.color] = (out[m.material.color] || 0) + m.index.length / 3;
  return out;
};
const twigs = (params) => {
  const trunk = node('Spline', { length: 300 });
  const twig = node('Spline', { length: 40, place: 'spline', amountBy: 'count', splineCount: 40, material: 'm1', ...params });
  return [graph([trunk, twig], [[trunk, twig]]), twig];
};

test('one material: nothing changes, no pick part', () => {
  const [g, twig] = twigs({});
  const ex = expandGraph(g);
  assert.ok(!ex.nodes.some((n) => n.type === 'PickMaterial'));
  assert.ok(ex.nodes.some((n) => n.id === `${twig.id}#mesh`));
  assert.deepEqual(Object.keys(byColor(g, twig)), ['#ff0000']);
});

test('several materials are picked at random per line, the same every time', () => {
  const [g, twig] = twigs({ moreMaterials: ['m2', 'm3'] });
  const a = byColor(g, twig);
  assert.deepEqual(Object.keys(a).sort(), ['#0000ff', '#00ff00', '#ff0000'], 'each material gets some lines');
  assert.deepEqual(byColor(g, twig), a, 'stable');
  const one = byColor(...twigs({}));
  assert.equal(Object.values(a).reduce((s, v) => s + v, 0), Object.values(one)[0], 'the lines are shared out, none lost or doubled');
});

test('by value: 0 is the first material, 1 the last, a curve spreads them', () => {
  const keys = (params) => Object.keys(byColor(...twigs({ moreMaterials: ['m2', 'm3'], matPickBy: 'value', ...params }))).sort();
  assert.deepEqual(keys({ matPick: 0 }), ['#ff0000']);
  assert.deepEqual(keys({ matPick: 1 }), ['#0000ff']);
  assert.deepEqual(keys({ matPick: 0.5 }), ['#00ff00']);
  const curves = { ...defaultParams('Spline').curves, matPick: { pts: [[0, 0, 'c'], [1, 1, 'c']] } };
  assert.deepEqual(keys({ matPick: 0.999, curves }), ['#0000ff', '#00ff00', '#ff0000'], 'along the parent, first to last');
});

test('an empty extra slot is plain gray, tube+leaf keeps its own tube material', () => {
  const [g, twig] = twigs({ moreMaterials: [null], meshType: 'tube+leaf', tubeMaterial: 'm3' });
  const ex = expandGraph(g);
  assert.ok(ex.nodes.some((n) => n.id === `${twig.id}#mesh~1`), 'a second leaf builder');
  assert.ok(!ex.nodes.some((n) => n.id === `${twig.id}#tube~1`), 'the tube stays one');
  assert.ok(ex.links.some((l) => l.from === `${twig.id}#path` && l.to === `${twig.id}#tube`));
});

test('Mesh copies pick their material too', () => {
  const trunk = node('Spline', { length: 300 });
  const fruit = node('Mesh', { place: 'spline', amountBy: 'count', splineCount: 30, radius: 5, material: 'm1', moreMaterials: ['m2'] });
  const got = byColor(graph([trunk, fruit], [[trunk, fruit]]), fruit);
  assert.deepEqual(Object.keys(got).sort(), ['#00ff00', '#ff0000']);
});
