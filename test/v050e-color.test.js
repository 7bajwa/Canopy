// v0.50: the color popup's recent colors and its swatch rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addRecent, SWATCHES } from '../src/app/colorpop.js';

test('recent colors: newest first, each once, capped', () => {
  let r = [];
  for (const c of ['#112233', '#445566', '#112233']) r = addRecent(r, c);
  assert.deepEqual(r, ['#112233', '#445566']);
  assert.deepEqual(addRecent(r, '#AABBCC'), ['#aabbcc', '#112233', '#445566']);
  assert.deepEqual(addRecent(r, '#445566'), ['#445566', '#112233']);
  for (let i = 0; i < 20; i++) r = addRecent(r, `#0000${i.toString(16).padStart(2, '0')}`);
  assert.equal(r.length, 9); assert.equal(r[0], '#000013');
  assert.equal(addRecent(['#000000'], '#000001', 1).length, 1);
});

test('recent colors: anything not #rrggbb is left out', () => {
  const r = ['#112233'];
  for (const bad of ['', 'red', '#123', null, undefined, '#12345g']) assert.equal(addRecent(r, bad), r);
});

test('swatches: three named rows of valid colors', () => {
  assert.equal(SWATCHES.length, 3);
  for (const row of SWATCHES) {
    assert.ok(row.length >= 8);
    for (const [name, c] of row) { assert.ok(name); assert.match(c, /^#[0-9a-f]{6}$/); }
  }
});
