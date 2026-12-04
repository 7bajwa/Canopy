// v0.50, eighth round: Disc cap UVs get their own seam ring, leaf blend sink goes deeper (relative or absolute), and a
// cutout under another one is picked by clicking one of its outline points.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Evaluator } from '../src/engine/evaluate.js';
import { defaultParams } from '../src/graph/schema.js';
import { AtlasEditor } from '../src/app/atlas.js';

let ids = 0;
const node = (type, params = {}) => ({ id: `t${++ids}`, type, x: 0, y: 0, on: true, params: { ...defaultParams(type), ...params } });
const link = (a, b) => ({ id: `l${a.id}${b.id}`, from: a.id, fromSock: 'children', to: b.id, toSock: 'parent' });
const run = (nodes, links = []) => new Evaluator({ nodes, links, groups: [], settings: { seed: 1 } }).run();

test('Disc cap UVs: the cap has its own vertices, no face joins the disc to the bark', () => {
  const sides = 6;
  const tube = (capUv, border) => run([node('Spline', { meshType: 'tube', length: 100, sides, capTop: true, capBottom: true, capEndBorder: border, capStartBorder: border, capUv, capUvU: 50, capUvV: 50, blend: false, mods: [] })]).meshes[0];
  for (const border of [0, 0.3]) {
    const cont = tube('continue', border); const disc = tube('disc', border);
    assert.equal(disc.position.length / 3, cont.position.length / 3 + 2 * (sides + 1), 'one seam ring per cap');
    assert.equal(disc.index.length, cont.index.length, 'same faces');
    const isDisc = (i) => Math.abs(disc.uv[i * 2] - 50) < 2;
    let discVerts = 0;
    for (let i = 0; i < disc.position.length / 3; i++) if (isDisc(i)) discVerts++;
    assert.ok(discVerts > 0);
    for (let t = 0; t < disc.index.length; t += 3) {
      const k = [0, 1, 2].filter((n) => isDisc(disc.index[t + n])).length;
      assert.ok(k === 0 || k === 3, `border ${border}: triangle ${t / 3} mixes disc and bark UVs`);
    }
  }
});

test('Leaf blend sink: old values look the same; Relative goes past the middle; Absolute sinks by cm', () => {
  const twig = node('Spline', { length: 200, radius: 10, mods: [], blend: false, curves: { radius: { pts: [[0, 1, 's'], [1, 1, 's']] } } });
  const minR = (p) => {
    const kid = node('Spline', { place: 'spline', density: 8, start: 40, end: 60, tipOn: false, tilt: 90, length: 40, mods: [], meshType: 'leaf', width: 8, leafBlend: true, leafBlendHeight: 2, onSurface: false, ...p });
    const m = run([twig, kid], [link(twig, kid)]).meshes.find((x) => x.nodeId === kid.id);
    let lo = Infinity; for (let i = 0; i < m.position.length; i += 3) lo = Math.min(lo, Math.hypot(m.position[i], m.position[i + 2]));
    return lo;
  };
  assert.equal(defaultParams('Spline').leafBlendSinkMode, 'relative');
  const old = minR({ leafBlendSink: 5 });
  assert.ok(Math.abs(minR({ leafBlendSink: 5, leafBlendSinkMode: undefined }) - old) < 1e-5, 'no mode is Relative');
  assert.ok(minR({ leafBlendSink: 90 }) < old - 3, 'deeper with more %');
  assert.ok(minR({ leafBlendSink: 100 }) < 1, '100% reaches the middle');
  const abs = (cm) => minR({ leafBlendSinkMode: 'absolute', leafBlendSinkCm: cm });
  assert.ok(Math.abs(abs(0.5) - old) < 0.05, 'Absolute 0.5 cm on a 10 cm branch matches 5%');
  assert.ok(abs(6) < abs(2) - 3, 'deeper with more cm');
});

test('Cutout editor: a point of a lower cutout picks it, and clicking again steps through stacked ones', () => {
  globalThis.matchMedia ??= () => ({ matches: false });
  const sq = (x, y, s) => ({ outlinePx: [[x, y], [x + s, y], [x + s, y + s], [x, y + s]] });
  // The big one comes first, so an inside click picks it; the small one sits inside it.
  const ed = { cuts: [sq(0, 0, 100), sq(20, 20, 30), sq(20, 20, 40)], view: { k: 1 }, active: -1 };
  for (const k of ['vertexHits', 'pickAt']) ed[k] = AtlasEditor.prototype[k];
  assert.equal(ed.pickAt(35, 35), 0, 'inside picks as before');
  assert.equal(ed.pickAt(51, 49), 1, 'near a point of the lower one picks it');
  ed.active = ed.pickAt(21, 21); assert.equal(ed.active, 1, 'two share that corner: the nearer list order first');
  ed.active = ed.pickAt(21, 21); assert.equal(ed.active, 2, 'again steps to the next');
  ed.active = ed.pickAt(21, 21); assert.equal(ed.active, 1, 'and round');
});
