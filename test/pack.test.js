// Texture packing layout: pieces fit the square without overlapping, at one scale, and points follow their piece.
import test from 'node:test';
import assert from 'node:assert/strict';

const { autoPack, place, sheetBox } = await import('../src/app/pack.js').catch(() => ({}));

test('auto pack fits every piece inside the square without overlaps', { skip: !autoPack && 'needs the page' }, () => {
  const items = [[300, 600], [200, 200], [500, 250], [120, 400], [90, 90]].map(([w, h], i) => ({ id: i, w, h, sc: [w / 2, h / 2] }));
  assert.ok(autoPack(items, 0.01));
  const boxes = items.map((it) => { const b = sheetBox(it); return [b.x, b.y, b.x + b.w, b.y + b.h]; });
  for (const b of boxes) assert.ok(b[0] >= 0 && b[1] >= 0 && b[2] <= 1 && b[3] <= 1, 'inside the square');
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const [a, b] = [boxes[i], boxes[j]];
    assert.ok(a[2] <= b[0] + 1e-9 || b[2] <= a[0] + 1e-9 || a[3] <= b[1] + 1e-9 || b[3] <= a[1] + 1e-9, `pieces ${i} and ${j} overlap`);
  }
  assert.ok(items.every((it) => it.k === items[0].k) && items[0].k > 0);
  // Turned a quarter, a point to the right of the piece's middle lands below it.
  const it = { cx: 0.5, cy: 0.5, k: 0.001, rot: Math.PI / 2, sc: [100, 100] };
  const [x, y] = place(it, [200, 100], 1000);
  assert.ok(Math.abs(x - 500) < 1e-6 && Math.abs(y - 600) < 1e-6);
});

test('packing keeps locks, keeps other pieces clear, and fills the sheet well', { skip: !autoPack && 'needs the page' }, () => {
  const sizes = [[300, 600], [200, 200], [500, 250], [120, 400], [90, 90], [400, 120], [60, 300]];
  const items = sizes.map(([w, h], i) => ({ id: i, w, h, sc: [w / 2, h / 2] }));
  items[0].lockRot = true; items[0].rot = 0.3;
  assert.ok(autoPack(items, 0.01));
  assert.equal(items[0].rot, 0.3, 'a locked turn stays');
  // MaxRects packs tighter than rows: most of the sheet holds pieces.
  const used = items.reduce((a, it) => a + it.w * it.h * it.k * it.k, 0);
  assert.ok(used > 0.5, `only ${used.toFixed(2)} of the sheet used`);
  // A fixed scale stays, and new pieces keep off the ones already placed.
  const keep = items.slice(0, 3); const add = items.slice(3).map((it) => ({ ...it, k: 0 }));
  add[0].lockScale = true; add[0].k = 0.0005;
  assert.ok(autoPack(add, 0.01, 1, { taken: keep.map((it) => sheetBox(it)) }));
  assert.equal(add[0].k, 0.0005);
  const box = (it) => { const b = sheetBox(it); return [b.x, b.y, b.x + b.w, b.y + b.h]; };
  for (const a of add.map(box)) for (const b of keep.map(box)) assert.ok(a[2] <= b[0] + 1e-9 || b[2] <= a[0] + 1e-9 || a[3] <= b[1] + 1e-9 || b[3] <= a[1] + 1e-9, 'new pieces overlap kept ones');
});
