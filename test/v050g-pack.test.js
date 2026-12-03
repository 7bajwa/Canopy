// Texture Pack 0.50g: the whole picture of a material packs as one rectangle piece, ticked as chosen.
import test from 'node:test';
import assert from 'node:assert/strict';

const { WHOLE, wholeCut, pieceOn, setPieceOn, autoPack } = await import('../src/app/pack.js').catch(() => ({}));
const skip = !wholeCut && 'needs the page';

test('the whole picture is a rectangle the size of the picture', { skip }, () => {
  const c = wholeCut(512, 256);
  assert.equal(c.id, WHOLE);
  assert.deepEqual(c.outlinePx, [[0, 0], [512, 0], [512, 256], [0, 256]]);
  // Base at the bottom middle, tip at the top middle, so a packed cutout made from it stands upright.
  assert.deepEqual(c.basePx, [256, 256]);
  assert.deepEqual(c.tipPx, [256, 0]);
});

test('pieces pack unless unticked; the whole picture only when ticked or alone', { skip }, () => {
  const s = {};
  const cut = { key: 'm|c1' }; const whole = { key: 'm|whole', optIn: true }; const alone = { key: 'n|whole', optIn: false };
  assert.equal(pieceOn(s, cut), true);
  assert.equal(pieceOn(s, whole), false);
  assert.equal(pieceOn(s, alone), true);
  setPieceOn(s, whole.key, true);
  assert.equal(pieceOn(s, whole), true);
  setPieceOn(s, cut.key, false);
  assert.equal(pieceOn(s, cut), false);
  setPieceOn(s, alone.key, false);
  assert.equal(pieceOn(s, alone), false);
  // Once chosen it stays, also when the material later gets cutouts (optIn flips to true).
  assert.equal(pieceOn(s, { key: 'm|whole', optIn: false }), true);
  setPieceOn(s, whole.key, false);
  assert.deepEqual([s.use.includes('m|whole'), s.skip.includes('m|whole')], [false, true]);
});

test('older packs (skip only, no use list) keep their pieces as they were', { skip }, () => {
  const s = { skip: ['m|c2'] };
  assert.equal(pieceOn(s, { key: 'm|c1' }), true);
  assert.equal(pieceOn(s, { key: 'm|c2' }), false);
  assert.equal(pieceOn(s, { key: 'm|whole', optIn: true }), false);
});

test('a whole picture packs on the sheet next to a cutout', { skip }, () => {
  const w = wholeCut(200, 100).outlinePx;
  const list = [{ w: 200, h: 100, sc: [100, 50], k: 0 }, { w: 50, h: 80, sc: [25, 40], k: 0 }];
  assert.ok(autoPack(list, 0.01, 1, { outline: (it) => (it === list[0] ? w : null) }));
  for (const it of list) assert.ok(it.k > 0 && it.cx > 0 && it.cx < 1 && it.cy > 0 && it.cy < 1);
});
