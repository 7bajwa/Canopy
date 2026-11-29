// v0.50, third round (engine): Whole plant curves read once per entity, Remove, counts that reach 0 along a
// parent, urchin defaults, cutouts fitted base to tip, and older files kept as they were.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Evaluator } from '../src/engine/evaluate.js';
import { defaultParams, newMod } from '../src/graph/schema.js';
import { migrateGraph } from '../src/graph/materials.js';

const node = (id, type, params = {}) => ({ id, type, x: 0, y: 0, on: true, params: { ...defaultParams(type), ...params } });
const link = (a, b) => ({ id: `${a}-${b}`, from: a, fromSock: 'children', to: b, toSock: 'parent' });
const up = { pts: [[0, 0, 'l'], [1, 1, 'l']] };
const flat = { pts: [[0, 1, 'l'], [1, 1, 'l']] };
const run = (nodes, links = [], settings = {}) => { const ev = new Evaluator({ nodes, links, groups: [], settings: { seed: 1, ...settings } }); ev.run(); return ev; };
const of = (ev, id) => ev.lines.filter((l) => l.node.id === `${id}#path`).sort((a, b) => a.pos - b.pos);

test('a Whole plant curve on thickness scales each first-node line as a whole, first to last', () => {
  const s = node('s', 'Spline', { place: 'line', count: 3, length: 100, radius: 10, curves: { radius: flat, 'radius@global': up } });
  const L = of(run([s]), 's');
  assert.equal(L.length, 3);
  for (const l of L) assert.ok(Math.max(...l.radii) - Math.min(...l.radii) < 1e-3, `one thickness along the line (pos ${l.pos})`);
  assert.ok(L[0].radii[0] < 0.01 && Math.abs(L[2].radii[0] - 10) < 1e-3, 'first thin, last full');
  // Older files read it along the line.
  const old = of(run([s], [], { chainCurves: 'v1' }), 's');
  assert.ok(Math.max(...old[2].radii) - Math.min(...old[2].radii) > 5);
});

test('a curve read per entity keeps the tube taper', () => {
  const s = node('s', 'Spline', { place: 'line', count: 2, length: 100, radius: 10, curves: { 'radius@global': up } });
  const L = of(run([s]), 's');
  const r = L[1].radii;
  assert.ok(r[0] > r[r.length - 1] * 1.5, `tapers: ${r[0]} to ${r[r.length - 1]}`);
});

test('gravity with a Whole plant curve works on the first node, by its own place', () => {
  const g = newMod('g', 'Dir_Vector', { ...defaultParams('Dir_Vector'), vector: [1, 0, 0], strength: 3, curves: { 'strength@global': up } });
  const s = node('s', 'Spline', { place: 'line', count: 2, length: 100, meshType: 'none', mods: [g] });
  const L = of(run([s]), 's');
  const lean = (l) => l.pts[(l.n - 1) * 3] - l.pts[0];
  assert.ok(Math.abs(lean(L[0])) < 1e-3, `first stays straight: ${lean(L[0])}`);
  assert.ok(lean(L[1]) > 20, `last bends: ${lean(L[1])}`);
});

test('a count curve along the parent at 0 gives none there', () => {
  const stems = node('st', 'Spline', { meshType: 'none', length: 50, place: 'spline', amountBy: 'count', splineCount: 5, tipOn: false });
  const leaves = node('lf', 'Spline', { meshType: 'none', length: 5, place: 'point', count: 10, curves: { 'count@st': up } });
  const trunk = node('t', 'Spline', { meshType: 'none', length: 200 });
  const ev = run([trunk, stems, leaves], [link('t', 'st'), link('st', 'lf')]);
  const per = new Map(of(ev, 'st').map((l) => [l, 0]));
  for (const l of of(ev, 'lf')) per.set(l.parent, per.get(l.parent) + 1);
  const counts = [...per.values()];
  assert.equal(counts[0], 0, `first stem: none (${counts})`);
  assert.equal(counts.at(-1), 10, 'last stem: all');
});

test('Remove takes a share of the lines with their children, and its curve picks which', () => {
  const trunk = node('t', 'Spline', { meshType: 'none', length: 300 });
  const kids = (amount, curves) => node('b', 'Spline', { meshType: 'none', length: 50, place: 'spline', amountBy: 'count', splineCount: 20, tipOn: false,
    mods: [newMod('r', 'Dir_Remove', { amount, ...(curves ? { curves } : {}) })] });
  const twig = node('w', 'Spline', { meshType: 'none', length: 5, place: 'point', count: 1 });
  const go = (b) => run([trunk, b, twig], [link('t', 'b'), link('b', 'w')]);
  assert.equal(of(go(kids(0)), 'b').length, 20);
  const none = go(kids(100));
  assert.equal(of(none, 'b').length, 0);
  assert.equal(of(none, 'w').length, 0, 'their children go too');
  const half = go(kids(100, { amount: { pts: [[0, 0, 'c'], [0.5, 0, 'c'], [0.52, 1, 'c'], [1, 1, 'c']] } }));
  const kept = of(half, 'b');
  assert.ok(kept.length >= 9 && kept.length <= 11 && kept.every((l) => l.pos <= 0.53), `first half kept: ${kept.map((l) => l.pos.toFixed(2))}`);
  assert.equal(of(half, 'w').length, kept.length);
});

test('urchins start at Height 0 and Start 70; files without those keep 100 and 0', () => {
  const d = defaultParams('Spline');
  assert.equal(d.sproutHeight, 0);
  assert.equal(d.sproutStart, 70);
  const P = { place: 'urchin' };
  migrateGraph({ nodes: [{ id: 'a', type: 'Spline', params: P }], links: [] });
  assert.equal(P.sproutHeight, 100);
  assert.equal(P.sproutStart, 0);
});

test('files with cutouts keep the old fit; new ones fit base to tip', () => {
  assert.equal(migrateGraph({ nodes: [{ id: 'a', type: 'Spline', params: { meshType: 'tube+cutout' } }], links: [] }).settings.cutoutFit, 'span');
  assert.equal(migrateGraph({ nodes: [], links: [] }).settings.cutoutFit, 'tip');
});

test('a cutout sits base on the line start and tip on its end; the rest overshoots', () => {
  // A 100 px tall leaf with its base 20 px up from the bottom and its tip 20 px down from the top.
  const outlinePx = [[40, 100], [60, 100], [60, 0], [40, 0]];
  const cut = { id: 'c1', basePx: [50, 80], tipPx: [50, 20], outlinePx, mesh: null };
  const span = 100;
  const T = (y) => (80 - y) / span;
  cut.mesh = { pts: outlinePx.map(([x, y]) => ({ t: T(y), x: (x - 50) / span, u: x / 100, v: 1 - y / 100 })), tris: [0, 1, 2, 0, 2, 3] };
  const s = node('s', 'Spline', { length: 100, meshType: 'cutout', angleAlong: 0, angleAcross: 0, incAcross: 0, incAlong: 0, leafTwist: 0, cutouts: [cut], curves: {} });
  const ys = (settings) => {
    const r = new Evaluator({ nodes: [s], links: [], groups: [], settings: { seed: 1, ...settings } }).run();
    const m = r.meshes.find((x) => x.kind !== 'bark' && x.position.length);
    const y = []; for (let i = 1; i < m.position.length; i += 3) y.push(m.position[i]);
    return [Math.min(...y), Math.max(...y)];
  };
  const [lo, hi] = ys({ cutoutFit: 'tip' });
  // Base to tip is 60 px, fitted to 100 cm: 20 px each side overshoot by about 33 cm.
  assert.ok(Math.abs(lo + 33.3) < 1.5 && Math.abs(hi - 133.3) < 1.5, `overshoots both ends: ${lo}..${hi}`);
  const [lo1, hi1] = ys({ cutoutFit: 'span' });
  assert.ok(Math.abs(lo1 + 20) < 1.5 && Math.abs(hi1 - 80) < 1.5, `old fit: ${lo1}..${hi1}`);
});
