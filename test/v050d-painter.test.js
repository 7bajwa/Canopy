// v0.50: painter brushes (tips, pressure, spacing, effects, pixel modes), moving the view and the saved document.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tipMask, alphaFromPixels, sampleMask, pressureCurve, dabParams, spaceDabs, steady, shiftColor, modeDab, TIPS } from '../src/app/painter/brush.js';
import { zoomAround, clampView, wheelIntent } from '../src/app/painter/view.js';
import { normState } from '../src/app/painter/doc.js';
import { ADJ } from '../src/app/painter/ops.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);
const sum = (m) => m.reduce((s, v) => s + v, 0);
const O = { size: 20, soft: 0.3, flow: 0.5, opacity: 1, spacing: 0.1, angle: 0, follow: false, pSize: true, pOpacity: false, pFlow: false, pSoft: false, pCurve: 0, pMin: 0, scatter: 0, sizeJit: 0, angleJit: 0, hueJit: 0, valJit: 0 };

test('brush: softness fades the round tip edge, every tip has paint', () => {
  const hard = tipMask('round', 32, 0); const soft = tipMask('round', 32, 1);
  near(hard[16 * 32 + 16], 1, 1e-3); near(hard[0], 0);
  assert.ok(sum(soft) < sum(hard) * 0.7, 'soft tip lays down less paint');
  assert.ok(soft[16 * 32 + 16] > 0.9, 'centre stays full');
  for (const [k] of TIPS) if (k !== 'picture') assert.ok(sum(tipMask(k, 32, 0.2)) > 5, k);
  const leaf = tipMask('leaf', 32, 0); assert.ok(leaf[16 * 32 + 16] > 0.9 && leaf[16 * 32 + 1] === 0, 'leaf is narrow and upright');
});

test('brush: picture alpha from transparency or brightness, and sampling turns the tip', () => {
  const grey = { width: 2, height: 1, data: Uint8ClampedArray.from([255, 255, 255, 255, 0, 0, 0, 255]) };
  assert.deepEqual([...alphaFromPixels(grey).a], [1, 0]);
  assert.deepEqual([...alphaFromPixels(grey, true).a], [0, 1]);
  const clear = { width: 2, height: 1, data: Uint8ClampedArray.from([0, 0, 0, 255, 0, 0, 0, 0]) };
  assert.deepEqual([...alphaFromPixels(clear).a], [1, 0], 'transparency wins over brightness');
  const pic = tipMask('picture', 4, 0, { w: 2, h: 1, a: Float32Array.from([1, 0]) });
  assert.ok(pic[1 * 4 + 0] === 1 && pic[1 * 4 + 3] === 0, 'left half paints');
  // A tip painted only on its top half, turned half a turn, paints the bottom half.
  const m = new Float32Array(16); for (let i = 0; i < 8; i++) m[i] = 1;
  const t = sampleMask(m, 4, 8, Math.PI);
  assert.ok(sum(t.slice(0, 24)) < 1 && sum(t.slice(40)) > 20);
});

test('brush: pressure curve, minimum and dab settings', () => {
  near(pressureCurve(1, 0, 0), 1); near(pressureCurve(0.5, 0, 0), 0.5);
  assert.ok(pressureCurve(0.5, 1, 0) > 0.75, 'a soft curve gives a lot for a light touch');
  assert.ok(pressureCurve(0.5, -1, 0) < 0.2);
  near(pressureCurve(0, 0, 0.3), 0.3);
  const r = () => 0.5;
  near(dabParams(O, 0.5, r).size, 10); near(dabParams({ ...O, pSize: false }, 0.5, r).size, 20);
  near(dabParams({ ...O, pFlow: true }, 0.5, r).alpha, 0.25);
  near(dabParams({ ...O, pSoft: true }, 0, r).soft, 1); near(dabParams({ ...O, pSoft: true }, 1, r).soft, 0.3);
  near(dabParams({ ...O, follow: true }, 1, r, 0).angle, Math.PI / 2);
  const j = dabParams({ ...O, scatter: 1, sizeJit: 1 }, 1, () => 1);
  near(j.size, 0.5); near(Math.hypot(j.dx, j.dy), 0.5);
});

test('brush: dabs are evenly spaced across moves; the stabilizer trails', () => {
  let last = { x: 0, y: 0, rest: 0 }; const pts = [];
  for (const x of [3, 7, 10, 25]) { const r = spaceDabs(last, { x, y: 0 }, 5); pts.push(...r.pts); last = r.last; }
  assert.deepEqual(pts.map((p) => Math.round(p.x)), [5, 10, 15, 20, 25]);
  assert.equal(spaceDabs(last, { x: 25, y: 0 }, 5).pts.length, 0, 'no move, no dabs');
  near(spaceDabs({ x: 0, y: 0, rest: 5 }, { x: 0, y: 4 }, 5).pts[0].y, 0, 1e-9);
  near(spaceDabs({ x: 0, y: 0, rest: 0 }, { x: 0, y: 9 }, 5).dir, Math.PI / 2);
  assert.deepEqual(steady({ x: 0, y: 0 }, { x: 10, y: 0 }, 0), { x: 10, y: 0 });
  const s = steady({ x: 0, y: 0 }, { x: 10, y: 0 }, 1); assert.ok(s.x > 0 && s.x < 2);
});

test('brush: colour jitter turns hue and value', () => {
  assert.deepEqual(shiftColor([255, 0, 0], 120, 0), [0, 255, 0]);
  assert.deepEqual(shiftColor([200, 100, 50], 0, 0), [200, 100, 50]);
  assert.ok(shiftColor([100, 100, 100], 0, 0.2)[0] > 140);
});

test('brush modes: blur, smudge, lighten and darken', () => {
  const D = 8; const mk = (f) => { const d = new Uint8ClampedArray(D * D * 4); for (let i = 0; i < D * D; i++) d.set(f(i % D, Math.floor(i / D)), i * 4); return { width: D, height: D, data: d }; };
  const full = new Float32Array(D * D).fill(1);
  const edge = mk((x) => (x < 4 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
  modeDab(edge, full, 1, 'blur');
  assert.ok(edge.data[(3 * D + 3) * 4] > 20 && edge.data[(3 * D + 4) * 4] < 235, 'the hard edge softens');
  const grey = () => mk(() => [100, 100, 100, 255]);
  const l = grey(); modeDab(l, full, 1, 'lighten'); assert.ok(l.data[0] > 100 && l.data[3] === 255);
  const k = grey(); modeDab(k, full, 1, 'darken'); assert.ok(k.data[0] < 100);
  const none = grey(); modeDab(none, new Float32Array(D * D), 1, 'darken'); assert.equal(none.data[0], 100, 'outside the tip nothing changes');
  // Smudge picks up red, then drags it onto blue.
  const carry = modeDab(mk(() => [255, 0, 0, 255]), full, 0.8, 'smudge');
  const blue = mk(() => [0, 0, 255, 255]); modeDab(blue, full, 0.8, 'smudge', carry);
  assert.ok(blue.data[0] > 150 && blue.data[2] < 100);
});

test('view: zoom keeps the point under the cursor, the picture stays reachable, wheel intent', () => {
  const v = zoomAround({ k: 1, x: 0, y: 0 }, 2, 100, 50);
  near(v.k, 2); near((100 - v.x) / v.k, 100); near((50 - v.y) / v.k, 50);
  const c = clampView({ k: 1, x: -5000, y: 9000 }, 1000, 1000, 800, 600);
  assert.ok(c.x + 1000 >= 48 && c.y <= 600 - 48, 'part of the picture stays on screen');
  assert.deepEqual(clampView({ k: 1, x: 10, y: 20 }, 100, 100, 800, 600), { k: 1, x: 10, y: 20 });
  assert.ok(wheelIntent({ deltaY: 100 }).zoom < 1, 'mouse wheel zooms');
  assert.deepEqual(wheelIntent({ deltaX: 3, deltaY: 8 }).pan, [-3, -8], 'two fingers on a touchpad pan');
  assert.deepEqual(wheelIntent({ deltaY: 12 }).pan, [-0, -12]);
  assert.ok(wheelIntent({ deltaY: -4, ctrlKey: true }).zoom > 1, 'pinch zooms');
  assert.deepEqual(wheelIntent({ deltaY: 100, shiftKey: true }).pan, [-100, 0]);
  assert.ok(wheelIntent({ deltaY: 3, deltaMode: 1 }).zoom, 'line steps are a mouse');
});

test('saved document: cleaned up on the way in', () => {
  assert.equal(normState(null), null); assert.equal(normState({ layers: [] }), null);
  const png = 'data:image/png;base64,AAAA';
  const s = normState({
    W: 99999, H: '256', active: 9,
    layers: [
      { name: 'Paint', kind: 'pixel', opacity: 3, blend: 'weird', png, adj: { hue: 30, invert: 1, bogus: 5 }, mask: 'https://example.com/x.png' },
      { name: 'Leaves', kind: 'shape', shapes: [{ pts: [{ x: 1, y: 2, ix: 1, iy: 2, ox: 1, oy: 2 }], closed: 1, style: { fill: 'radial', a: 'red', sw: 500 }, leaf: { bx: 0, by: 0, tx: 1, ty: 1 } }, { pts: [{ x: 'a' }] }], png },
      null,
    ],
  });
  assert.equal(s.W, 4096); assert.equal(s.H, 256); assert.equal(s.active, 1); assert.equal(s.layers.length, 2);
  const [p, sh] = s.layers;
  assert.equal(p.opacity, 1); assert.equal(p.blend, 'normal'); assert.equal(p.png, png);
  assert.equal(p.mask, null, 'never loads a picture from elsewhere');
  assert.equal(p.adj.hue, 30); assert.equal(p.adj.invert, true); assert.equal(p.adj.gamma, ADJ.gamma); assert.ok(!('bogus' in p.adj));
  assert.equal(sh.png, null); assert.equal(sh.shapes.length, 1);
  const st = sh.shapes[0].style; assert.equal(st.fill, 'radial'); assert.equal(st.a, '#4a8a22'); assert.equal(st.sw, 100);
  assert.equal(sh.shapes[0].closed, true); assert.deepEqual(sh.shapes[0].leaf, { bx: 0, by: 0, tx: 1, ty: 1 });
  assert.deepEqual(JSON.parse(JSON.stringify(s)), s, 'plain JSON');
});
