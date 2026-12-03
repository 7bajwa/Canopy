// v0.50: copy, paste and reset a whole section of a node's settings, with variation and curves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sectionOf, takeSection, putSection, resetSection } from '../src/app/sectionclip.js';
import { NODE_TYPES, defaultParams } from '../src/graph/schema.js';

const LIST = [
  { k: 'a', t: 'section', tab: 'shape' },
  { k: 'len', t: 'num', tab: 'shape', d: 1 },
  { k: 'curves', t: 'data', tab: 'shape', d: {} },
  { k: 'dir', t: 'vec', tab: 'shape', d: [0, 1, 0] },
  { k: 'b', t: 'section', tab: 'shape' },
  { k: 'other', t: 'num', tab: 'shape', d: 5 },
];

test('a section is the values up to the next heading, skipping data', () => {
  assert.deepEqual(sectionOf(LIST, 'a').map((p) => p.k), ['len', 'dir']);
  assert.deepEqual(sectionOf(LIST, 'b').map((p) => p.k), ['other']);
  assert.deepEqual(sectionOf(LIST, 'nope'), []);
  // Stops where the tab changes too.
  assert.deepEqual(sectionOf([{ k: 's', t: 'section', tab: 'x' }, { k: 'p', t: 'num', tab: 'x' }, { k: 'q', t: 'num', tab: 'y' }], 's').map((p) => p.k), ['p']);
});

test('copy takes values, variation and every curve level, deep-copied', () => {
  const params = { len: 2, dir: [1, 0, 0], other: 9, vary: { len: 10, other: 3 }, varyMode: { len: 'abs' }, curves: { len: { pts: [[0, 1]] }, 'len@global': { pts: [[0, 2]] }, other: { pts: [] } } };
  const c = takeSection(params, ['len', 'dir']);
  assert.deepEqual(c.v, { len: 2, dir: [1, 0, 0] });
  assert.deepEqual(c.vary, { len: 10 });
  assert.deepEqual(c.varyMode, { len: 'abs' });
  assert.deepEqual(Object.keys(c.curves).sort(), ['len', 'len@global']);
  params.dir[0] = 7; params.curves.len.pts[0][1] = 9;
  assert.equal(c.v.dir[0], 1);
  assert.equal(c.curves.len.pts[0][1], 1);
});

test('paste swaps the section whole and leaves the rest alone', () => {
  const copy = takeSection({ len: 3, dir: [0, 0, 1], vary: { len: 20 }, curves: { 'len@parent': { pts: [] } } }, ['len', 'dir']);
  const to = { len: 1, dir: [0, 1, 0], other: 5, vary: { other: 4 }, curves: { len: { pts: [[1, 1]] }, other: { pts: [] } } };
  assert.equal(putSection(to, copy, ['len', 'dir']), 2);
  assert.deepEqual(to.dir, [0, 0, 1]);
  assert.equal(to.len, 3);
  assert.deepEqual(to.vary, { other: 4, len: 20 });
  // The old 'len' curve goes: the copy had only the parent level.
  assert.deepEqual(Object.keys(to.curves).sort(), ['len@parent', 'other']);
  assert.equal(to.varyMode, undefined);
  to.dir[2] = 5;
  assert.equal(copy.v.dir[2], 1);
});

test('paste only writes keys this node has', () => {
  const copy = takeSection({ len: 3, extra: 8 }, ['len', 'extra']);
  const to = { len: 1 };
  assert.equal(putSection(to, copy, ['len', 'dir']), 1);
  assert.deepEqual(to, { len: 3 });
});

test('reset puts values and their extras back to defaults', () => {
  const params = { len: 9, dir: [5, 5, 5], other: 1, vary: { len: 30 }, curves: { len: { pts: [] }, 'len@global': { pts: [] }, other: { pts: [] } } };
  resetSection(params, { len: 1, dir: [0, 1, 0], curves: {} }, ['len', 'dir']);
  assert.equal(params.len, 1);
  assert.deepEqual(params.dir, [0, 1, 0]);
  assert.deepEqual(params.vary, {});
  assert.deepEqual(Object.keys(params.curves), ['other']);
  assert.equal(params.other, 1);
});

test('real node types: every section resets to its defaults', () => {
  for (const [type, def] of Object.entries(NODE_TYPES)) {
    for (const s of def.params.filter((p) => p.t === 'section')) {
      const keys = sectionOf(def.params, s.k).map((p) => p.k);
      const params = defaultParams(type);
      for (const k of keys) if (typeof params[k] === 'number') params[k] += 1;
      resetSection(params, defaultParams(type), keys);
      assert.deepEqual(params, defaultParams(type), `${type}/${s.k}`);
    }
  }
});
