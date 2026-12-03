// v0.50, seventh round: a curve along a parent drives a value by where each child's parent sits among the ones
// its placement made, for every kind of value and down Mesh, Mesh, Spline chains.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Evaluator } from '../src/engine/evaluate.js';
import { defaultParams } from '../src/graph/schema.js';
import { inlineColors } from '../src/engine/builtins.js';

const node = (id, type, params = {}) => ({ id, type, x: 0, y: 0, on: true, params: { ...defaultParams(type), ...params } });
const link = (a, b) => ({ id: `${a}>${b}`, from: a, fromSock: 'children', to: b, toSock: 'parent' });
const run = (nodes, links = []) => { const ev = new Evaluator({ nodes, links, groups: [], settings: { seed: 1 } }); const res = ev.run(); return [ev, res]; };
const linesOf = (ev, id) => ev.lines.filter((l) => l.node.id === `${id}#path`);
const ramp = { pts: [[0, 0.1, 'c'], [1, 1, 'c']] };
// Per parent (sorted by the parent's own factor): how many children, and their average of f.
const byParent = (ev, id, f = () => 1, up = (l) => l.parent) => {
  const m = new Map();
  for (const l of linesOf(ev, id)) { const p = up(l); const e = m.get(p) || m.set(p, []).get(p); e.push(f(l)); }
  return [...m].sort((a, b) => a[0].pos - b[0].pos).map(([, v]) => ({ n: v.length, avg: v.reduce((a, b) => a + b, 0) / v.length }));
};

const trunk = () => node('t', 'Spline', { meshType: 'none', length: 300 });
const stems = () => node('st', 'Spline', { meshType: 'none', length: 100, place: 'spline', amountBy: 'count', splineCount: 4, tipOn: false });

test('Spline values along the parent: Length, Count, Start and Scale follow each stem', () => {
  const kid = (curves) => node('c', 'Spline', { meshType: 'none', length: 40, place: 'spline', amountBy: 'count', splineCount: 6, tipOn: false, curves });
  const go = (curves) => byParent(run([trunk(), stems(), kid(curves)], [link('t', 'st'), link('st', 'c')])[0], 'c', (l) => l.length);
  const len = go({ 'length@st': ramp });
  assert.ok(len[0].avg < len.at(-1).avg * 0.3, `length: ${JSON.stringify(len)}`);
  const cnt = go({ 'splineCount@st': ramp });
  assert.ok(cnt[0].n < cnt.at(-1).n, `count: ${JSON.stringify(cnt)}`);
  const sc = go({ 'scale@st': ramp });
  assert.ok(sc[0].avg < sc.at(-1).avg * 0.3, `scale: ${JSON.stringify(sc)}`);
  // Start along the parent: the first stem's children start low, the last stem's high.
  const [ev] = run([trunk(), stems(), kid({ 'start@st': { pts: [[0, 0, 'l'], [1, 5, 'l']] } })], [link('t', 'st'), link('st', 'c')]);
  const first = byParent(ev, 'c', (l) => l.parentS / l.parent.length);
  assert.ok(first[0].avg < first.at(-1).avg, `start: ${JSON.stringify(first)}`);
});

test('Mesh, Mesh, Spline: a curve along either Mesh drives the Spline per copy', () => {
  const m1 = () => node('m1', 'Mesh', { place: 'line', count: 3, lineLen: 600 });
  const m2 = () => node('m2', 'Mesh', { place: 'mesh', count: 4, radius: 10 });
  const s = (p) => node('s', 'Spline', { place: 'mesh', count: 36, length: 100, onSurface: false, blendBase: false, ...p });
  const go = (p) => run([m1(), m2(), s(p)], [link('m1', 'm2'), link('m2', 's')])[0];
  // Scale along the first Mesh: grandchildren on its last copy are bigger.
  const big = byParent(go({ curves: { 'scale@m1': ramp } }), 's', (l) => l.length, (l) => l.parent.parent);
  assert.ok(big[0].avg < big.at(-1).avg * 0.3, `scale@m1: ${JSON.stringify(big)}`);
  // Length along the second Mesh: by the height of each copy on its own first-Mesh copy.
  const ev = go({ curves: { 'length@m2': ramp } });
  for (const l of linesOf(ev, 's')) assert.ok(Math.abs(l.length - 100 * (0.1 + 0.9 * l.parent.pos)) < 1, 'length follows its copy');
});

test('Mesh copies without fit (files from before): Count along the parent still splits per copy', () => {
  const m = node('m', 'Mesh', { place: 'line', count: 4, lineLen: 900, childFit: false });
  const s = (curves) => node('s', 'Spline', { place: 'mesh', count: 40, length: 50, onSurface: false, blendBase: false, curves });
  const plain = byParent(run([m, s({})], [link('m', 's')])[0], 's');
  assert.equal(plain.reduce((a, b) => a + b.n, 0), 40, 'a plain Count is the total, as before');
  const curved = byParent(run([m, s({ 'count@m': ramp })], [link('m', 's')])[0], 's');
  assert.ok(curved.at(-1).n > curved[0].n * 3, `more on the last copy: ${JSON.stringify(curved)}`);
});

test('Tint amount keeps its curves along the parents and the whole plant', () => {
  const tint = inlineColors({ id: 'b', params: { tintOn: true, tintAmount: 50, tintColor: '#ff0000', tintCurve: ramp, tintCurves: { 'weight@st': ramp } } })[0];
  assert.deepEqual(Object.keys(tint.params.curves).sort(), ['weight', 'weight@st']);
  // And the leaves on the first stem take less tint than on the last.
  const kid = (curves) => node('c', 'Spline', { meshType: 'tube', radius: 2, length: 30, place: 'spline', amountBy: 'count', splineCount: 2, tipOn: false, tintAmount: 100, tintColor: '#000000', curves });
  const [, res] = run([trunk(), stems(), kid({ 'tintAmount@st': ramp })], [link('t', 'st'), link('st', 'c')]);
  const [, flat] = run([trunk(), stems(), kid({})], [link('t', 'st'), link('st', 'c')]);
  const sum = (r) => r.meshes.filter((m) => m.nodeId === 'c').reduce((a, m) => a + m.color.reduce((x, y) => x + y, 0), 0);
  assert.ok(sum(res) > sum(flat) * 1.05, 'less tint where the curve is low');
});
