// A value's curve has two choices: the level of its chain (own line, a parent, whole plant) and the factor its
// left-to-right runs over (length or distribution, params.curveBy). Defaults read as before, so old files match.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Evaluator, curveFactor } from '../src/engine/evaluate.js';
import { takeSection } from '../src/app/sectionclip.js';

const up = { pts: [[0, 0, 's'], [1, 1, 's']] };
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.02, `${a} vs ${b}`);

// A trunk (root) with a branch on it 30% up, and a twig on the branch 60% along it.
const trunk = { id: 1, node: { id: 'T#path' }, parent: null, parentS: 0, pos: 0.25, length: 100, rootDist: 0 };
const branch = { id: 2, node: { id: 'B#path' }, parent: trunk, parentS: 30, pos: 0.75, length: 50, rootDist: 30 };
const twig = { id: 3, node: { id: 'W#path' }, parent: branch, parentS: 30, pos: 0.5, length: 20, rootDist: 60 };
// Reading a value on the twig, 40% along it.
const ctx = { line: twig, t: 0.4, pos: twig.pos, lineId: twig.id, parentLine: null };

function read(curves, curveBy, { along, v1 } = {}) {
  const ev = new Evaluator({ nodes: [], links: [], groups: [], settings: { seed: 1, chainCurves: v1 ? 'v1' : 'v2' } });
  const node = { id: 'W', type: 'Spline', params: { radius: 1, curves, curveBy } };
  return ev.param(node, { k: 'radius', d: 1, along })(ctx);
}

test('defaults per level read as before: own along its length, a parent by distribution, whole plant per file', () => {
  assert.equal(curveFactor('', {}), 'len');
  assert.equal(curveFactor('', { along: 'pos' }), 'dist');
  assert.equal(curveFactor('B', {}), 'dist');
  assert.equal(curveFactor('global', {}, false), 'dist');
  assert.equal(curveFactor('global', {}, true), 'len');
  near(read({ radius: up }), 0.4);
  near(read({ radius: up }, undefined, { along: 'pos' }), 0.5);
  near(read({ 'radius@B': up }), 0.75);
  near(read({ 'radius@T': up }), 0.25);
  near(read({ 'radius@global': up }), 0.75); // the branch's place on the trunk
  near(read({ 'radius@global': up }, undefined, { v1: true }), (60 + 0.4 * 20) / 80);
});

test('own line: Distribution reads its place among its siblings, Length along it', () => {
  near(read({ radius: up }, { radius: 'dist' }), 0.5);
  near(read({ radius: up }, { radius: 'len' }, { along: 'pos' }), 0.4);
});

test('a parent: Length reads where the chain leaves that parent, base to tip', () => {
  near(read({ 'radius@B': up }, { 'radius@B': 'len' }), 30 / 50);
  near(read({ 'radius@T': up }, { 'radius@T': 'len' }), 30 / 100);
  near(read({ 'radius@B': up }, { 'radius@B': 'dist' }), 0.75);
});

test('whole plant: Length is distance from the root, Distribution where the chain leaves the first node',() => {
  near(read({ 'radius@global': up }, { 'radius@global': 'len' }), (60 + 0.4 * 20) / 80);
  near(read({ 'radius@global': up }, { 'radius@global': 'dist' }, { v1: true }), 0.75);
});

test('two levels with different factors multiply', () => {
  near(read({ radius: up, 'radius@B': up }, { 'radius@B': 'len' }), 0.4 * 0.6);
});

test('copying a section takes the factors with the curves', () => {
  const s = takeSection({ radius: 1, curves: { 'radius@B': up }, curveBy: { 'radius@B': 'len', 'other@B': 'len' } }, ['radius']);
  assert.deepEqual(s.curveBy, { 'radius@B': 'len' });
});
