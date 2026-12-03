// v0.50, sixth round: a Mesh's size and UV values vary per copy, what grows on a copy follows that copy's own shape
// and scale (down the chain), and Count reads its curves per copy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Evaluator } from '../src/engine/evaluate.js';
import { defaultParams } from '../src/graph/schema.js';
import { migrateGraph } from '../src/graph/materials.js';
import { sampleLine, newSample } from '../src/engine/line.js';

const node = (id, type, params = {}) => ({ id, type, x: 0, y: 0, on: true, params: { ...defaultParams(type), ...params } });
const link = (a, b) => ({ id: `${a}>${b}`, from: a, fromSock: 'children', to: b, toSock: 'parent' });
const run = (nodes, links = []) => { const ev = new Evaluator({ nodes, links, groups: [], settings: { seed: 1 } }); const res = ev.run(); return [ev, res]; };
const linesOf = (ev, id) => ev.lines.filter((l) => l.node.id === `${id}#path`);
const start = (l) => [l.pts[0], l.pts[1], l.pts[2]];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const near = (a, b, msg, eps = 1e-2) => assert.ok(Math.abs(a - b) < eps, `${msg}: ${a} vs ${b}`);
// A sampled point lies on a flat facet, a little inside the round surface the vertices sit on.
const onSurface = (d, r, msg) => assert.ok(d <= r + 0.05 && d >= r * 0.97, `${msg}: ${d} vs ${r}`);
const ramp = { pts: [[0, 0.1, 'c'], [1, 1, 'c']] };
const twig = (p = {}) => node('s', 'Spline', { place: 'mesh', count: 30, length: 100, onSurface: false, blendBase: false, ...p });

test('a Mesh radius varies per copy: each copy is drawn at its own size and children sit on it', () => {
  const m = node('m', 'Mesh', { place: 'line', count: 4, lineLen: 900, radius: 50, vary: { radius: 50 } });
  const [ev, res] = run([m, twig()], [link('m', 's')]);
  const copies = linesOf(ev, 'm');
  const radii = copies.map((l) => l.shape.radius);
  assert.ok(new Set(radii.map((r) => r.toFixed(1))).size > 2, 'copies differ');
  // Each copy's points reach out to its own radius.
  const P = res.meshes[0].position; const c = res.meshes[0].copies;
  copies.forEach((l, i) => {
    let far = 0;
    for (let v = c[i * 2]; v < (c[i * 2 + 2] ?? P.length / 3); v++) far = Math.max(far, dist([P[v * 3], P[v * 3 + 1], P[v * 3 + 2]], start(l)));
    near(far, radii[i], 'drawn radius', 0.5);
  });
  for (const l of linesOf(ev, 's')) onSurface(dist(start(l), start(l.parent)), l.parent.shape.radius, 'child on its copy');
});

test('cone sizes and UV tile vary per copy too, and children follow the cone', () => {
  const m = node('m', 'Mesh', { shape: 'cone', place: 'line', count: 5, lineLen: 900, radius: 50, topRadius: 10, vary: { height: 60, topRadius: 80, tileU: 80 } });
  const [ev, res] = run([m, twig({ count: 60 })], [link('m', 's')]);
  const hs = linesOf(ev, 'm').map((l) => l.shape.height);
  assert.ok(Math.max(...hs) - Math.min(...hs) > 10, 'heights differ');
  assert.ok(new Set(linesOf(ev, 'm').map((l) => l.shape.tileU.toFixed(2))).size > 2, 'tiles differ');
  assert.ok(res.meshes[0].uv.length > 0);
  // On the side, a child is as far from the axis as its copy's cone is wide at that height.
  let side = 0;
  for (const l of linesOf(ev, 's')) {
    const { height: h, topRadius: top } = l.parent.shape;
    const d = [0, 1, 2].map((i) => start(l)[i] - start(l.parent)[i]);
    assert.ok(d[1] > -1e-3 && d[1] < h + 1e-3, 'within its copy height');
    if (d[1] < 1 || d[1] > h - 1) continue;
    side++;
    onSurface(Math.hypot(d[0], d[2]), 50 + (top - 50) * (d[1] / h), 'on its cone');
  }
  assert.ok(side > 10);
});

test('Mesh, Mesh, Spline: Count on the Spline reads its curves and variation per copy', () => {
  const m1 = node('m1', 'Mesh', { place: 'line', count: 2, lineLen: 600 });
  const m2 = node('m2', 'Mesh', { place: 'mesh', count: 4, radius: 10 });
  const per = (p) => {
    const [ev] = run([m1, m2, twig(p)], [link('m1', 'm2'), link('m2', 's')]);
    const by = new Map(linesOf(ev, 'm2').map((l) => [l, 0]));
    for (const l of linesOf(ev, 's')) by.set(l.parent, by.get(l.parent) + 1);
    return [...by].map(([l, n]) => [l.pos, n]).sort((a, b) => a[0] - b[0]);
  };
  const flat = per({});
  assert.equal(flat.reduce((a, [, n]) => a + n, 0), 30, 'a plain Count is still the total');
  // Along the second Mesh: copies higher on the first Mesh carry more.
  const curved = per({ curves: { 'count@m2': ramp } });
  assert.ok(curved[curved.length - 1][1] > curved[0][1] * 2, `more at the top: ${JSON.stringify(curved)}`);
  const varied = per({ vary: { count: 90 } }).map(([, n]) => n);
  assert.ok(new Set(varied).size > 1, 'variation per copy');
});

test('scaling a Mesh copy scales what grows on it, down a Mesh, Mesh, Spline chain', () => {
  const m1 = node('m1', 'Mesh', { place: 'line', count: 2, lineLen: 600 });
  const m2 = node('m2', 'Mesh', { place: 'mesh', count: 6, radius: 10 });
  const graph = () => run([m1, m2, twig({ count: 24 })], [link('m1', 'm2'), link('m2', 's')])[0];
  const ev0 = graph();
  const key = linesOf(ev0, 'm1')[1].inst;
  m1.params.inst = { [key]: { s: [0.5, 0.5, 0.5] } };
  const ev = graph();
  const [a, b] = linesOf(ev, 'm1');
  for (const l of linesOf(ev, 'm2')) {
    const half = l.parent === b;
    near(l.sizeScale, half ? 0.5 : 1, 'the second Mesh follows its copy');
    onSurface(dist(start(l), start(l.parent)), half ? 25 : 50, 'and sits on its scaled surface');
  }
  for (const l of linesOf(ev, 's')) {
    const half = l.parent.parent === b;
    near(l.length, half ? 50 : 100, 'grandchildren too');
    onSurface(dist(start(l), start(l.parent)), half ? 5 : 10, 'on the scaled second Mesh');
  }
  assert.ok(linesOf(ev, 's').some((l) => l.parent.parent === a));
  // Variation on the copy's Scale carries the same way.
  m1.params.inst = null; m1.params.vary = { sclU: 60 };
  for (const l of linesOf(graph(), 's')) near(l.length, 100 * l.parent.parent.sizeScale, 'scale variation');
});

test('a copy turned or stretched per axis keeps its children on its surface', () => {
  const m = node('m', 'Mesh', { place: 'line', count: 3, lineLen: 600, sclY: 2, vary: { sclY: 40, rotX: 90 } });
  const [ev] = run([m, twig()], [link('m', 's')]);
  const S = newSample();
  for (const l of linesOf(ev, 's')) {
    // Back in the copy's own frame, then unturned and unstretched: a point of the radius 50 ball.
    sampleLine(l.parent, 0, S);
    const d = [0, 1, 2].map((i) => start(l)[i] - start(l.parent)[i]);
    const loc = [S.ux * d[0] + S.uy * d[1] + S.uz * d[2], S.tx * d[0] + S.ty * d[1] + S.tz * d[2], -(S.vx * d[0] + S.vy * d[1] + S.vz * d[2])];
    const { r, k } = l.parent.xf;
    onSurface(Math.hypot(...r.map((e, j) => (e[0] * loc[0] + e[1] * loc[1] + e[2] * loc[2]) / k[j])), 50, 'on the turned, stretched copy');
  }
});

test('files from before keep children on the first copy\'s shape, sized as placed', () => {
  const g = migrateGraph({ nodes: [{ id: 'm', type: 'Mesh', params: { shape: 'sphere' } }], links: [] });
  assert.equal(g.nodes[0].params.childFit, false);
  assert.equal(migrateGraph({ nodes: [node('m', 'Mesh')], links: [] }).nodes[0].params.childFit, true);
  const m = node('m', 'Mesh', { place: 'line', count: 2, lineLen: 600, childFit: false });
  const graph = () => run([m, twig()], [link('m', 's')])[0];
  const key = linesOf(graph(), 'm')[1].inst;
  m.params.inst = { [key]: { s: [0.5, 0.5, 0.5] } };
  for (const l of linesOf(graph(), 's')) near(l.length, 100, 'old: size as placed');
});
