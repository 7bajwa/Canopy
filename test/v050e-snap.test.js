// v0.50e: snap step sizes per editor, with defaults matching the old fixed steps, kept with the snap toggles.
import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
const snap = await import('../src/app/snap.js');

test('snap steps: defaults match how each editor snapped before', () => {
  assert.equal(snap.snapStep('uv', 'move'), 1 / 16);
  assert.equal(snap.snapStep('cut', 'move'), 0.25);
  assert.equal(snap.snapStep('pack', 'move'), 0.25);
  for (const w of ['cut', 'pack', 'uv']) {
    assert.ok(Math.abs(snap.snapStep(w, 'turn') - snap.TURN_STEP) < 1e-12);
    assert.equal(snap.snapValue(w, 'turn'), 15);
    assert.equal(snap.snapStep(w, 'scale'), snap.SCALE_STEP);
  }
});

test('snap steps: set per editor, bad values refused, kept in storage', async () => {
  assert.equal(snap.setSnapStep('uv', 'turn', 5), true);
  assert.ok(Math.abs(snap.snapStep('uv', 'turn') - Math.PI / 36) < 1e-12);
  assert.equal(snap.snapValue('cut', 'turn'), 15, 'other editors keep theirs');
  for (const bad of [0, -1, NaN, Infinity, 'x', '']) assert.equal(snap.setSnapStep('pack', 'move', bad), false);
  assert.equal(snap.snapStep('pack', 'move'), 0.25);
  assert.equal(snap.setSnapStep('pack', 'move', '0.5'), true);
  assert.equal(snap.snapStep('pack', 'move'), 0.5);
  const saved = JSON.parse(store.get('canopy.snap'));
  assert.equal(saved['uv.step.turn'], 5);
  assert.equal(saved['pack.step.move'], 0.5);
  // A fresh load reads them back; a broken stored value falls back to the default.
  store.set('canopy.snap', JSON.stringify({ ...saved, 'cut.step.scale': 'junk', 'cut.move': true }));
  const again = await import('../src/app/snap.js?reload');
  assert.equal(again.snapStep('pack', 'move'), 0.5);
  assert.equal(again.snapValue('uv', 'turn'), 5);
  assert.equal(again.snapStep('cut', 'scale'), 0.1);
  assert.equal(again.snapOn('cut', 'move'), true);
  assert.equal(again.snapOn('cut', 'move', { ctrlKey: true }), false);
});

test('snapTo: rounds to the step, leaves values alone without one', () => {
  assert.equal(snap.snapTo(0.3, 0.25), 0.25);
  assert.equal(snap.snapTo(0.3, 0), 0.3);
});
