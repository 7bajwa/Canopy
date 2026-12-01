import test from 'node:test';
import assert from 'node:assert/strict';
import { mapChoices, slotAdj } from '../src/app/uvwire.js';

test('mapChoices lists only the maps the material has, Color first', () => {
  assert.deepEqual(mapChoices({ texture: 'a', roughMap: 'b' }).map(([k]) => k), ['texture', 'roughMap']);
  assert.deepEqual(mapChoices(null), []);
});

test('slotAdj passes Map settings as the 3D view does, null when plain', () => {
  const m = { texture: 'c', normalMap: 'n', opacityMap: 'o', adjust: { texture: { hue: 30 }, normalMap: { strength: 2 }, roughMap: {} } };
  assert.deepEqual(slotAdj(m, 'texture'), { kind: 'color', a: { hue: 30 }, color: null });
  assert.equal(slotAdj(m, 'roughMap'), null);
  assert.equal(slotAdj(m, 'aoMap'), null);
  const n = slotAdj(m, 'normalMap');
  assert.deepEqual([n.kind, n.color, n.mask, n.maskCh], ['normal', 'c', 'o', 'A']);
});
