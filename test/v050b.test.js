// v0.50, second round: map names, map settings, Clean up, Whole plant curves, placement curves first to last,
// Displacement from the material, and older files kept as they were.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Evaluator } from '../src/engine/evaluate.js';
import { defaultParams } from '../src/graph/schema.js';
import { migrateGraph } from '../src/graph/materials.js';
import { slotOfName, sortMaps } from '../src/app/mapnames.js';
import { adjustPixels, isPlain } from '../src/leaf/mapadjust.js';
import { applyMeshMods, displacementTextures, dispKey } from '../src/engine/meshmods.js';
import { maxRects } from '../src/app/maxrects.js';

const { findUnused } = await import('../src/app/cleanup.js').catch(() => ({}));

let ids = 0;
const node = (type, params = {}) => ({ id: `w${++ids}`, type, x: 0, y: 0, on: true, params: { ...defaultParams(type), ...params } });
const link = (a, b) => ({ id: `l${++ids}`, from: a.id, fromSock: 'children', to: b.id, toSock: 'parent' });

test('map names: the longest name ending the file picks the slot', () => {
  assert.equal(slotOfName('Oak_Leaf_BaseColor.png').slot, 'texture');
  assert.equal(slotOfName('oak_leaf_base_color.jpg').slot, 'texture');
  assert.equal(slotOfName('bark-nrm.png').slot, 'normalMap');
  assert.equal(slotOfName('bark_NormalDX.png').flipG, true);
  assert.equal(slotOfName('leaf_gloss.png').slot, 'gloss');
  assert.equal(slotOfName('leafnrm.png'), null, 'a name glued to the stem does not count');
  assert.equal(slotOfName('leaf_Albedo.png', { texture: 'kleur' }), null, 'names from Settings replace the defaults');
  const got = sortMaps(['a_Albedo.png', 'a_Normal.png', 'a_Rough.png', 'b_Albedo.png', 'notes.png'].map((name) => ({ name })));
  assert.deepEqual(got.map((x) => x.slot).sort(), ['normalMap', 'roughMap', 'texture']);
});

test('map settings change the pixels only when set, and normals take bump, edge and flip', () => {
  const img = { width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4).fill(128) };
  assert.equal(adjustPixels(img, 'gray', {}), img, 'no settings, no new picture');
  assert.ok(isPlain('normal', { strength: 1 }));
  const inv = adjustPixels(img, 'gray', { invert: true, black: 0, white: 1 });
  assert.ok(Math.abs(inv.data[0] - 127) <= 1 && img.data[0] === 128, 'inverted, the picture itself untouched');
  // A bump ramp becomes normals leaning one way.
  const ramp = { width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4) };
  for (let i = 0; i < 64; i++) ramp.data.set([(i % 8) * 32, (i % 8) * 32, (i % 8) * 32, 255], i * 4);
  const n = adjustPixels(ramp, 'normal', { bump: true, bumpStrength: 4 });
  assert.ok(n.data[(3 * 8 + 4) * 4] < 120, 'leans against the rise');
  const flip = adjustPixels({ width: 1, height: 1, data: new Uint8ClampedArray([128, 200, 220, 255]) }, 'normal', { invertG: true });
  assert.ok(flip.data[1] < 128);
  // Edges bevel from the color picture's alpha.
  const color = { width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4) };
  for (let i = 0; i < 64; i++) color.data[i * 4 + 3] = i % 8 >= 2 && i % 8 <= 5 ? 255 : 0;
  const flat = { width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4) };
  for (let i = 0; i < 64; i++) flat.data.set([128, 128, 255, 255], i * 4);
  const e = adjustPixels(flat, 'normal', { edge: 4, edgeWidth: 2 }, { color });
  assert.ok(Math.abs(e.data[(3 * 8 + 2) * 4] - 128) > 10, 'the edge leans');
});

test('displacement can come from the material, around its mid level', () => {
  const m = { position: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), normal: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), uv: new Float32Array([0, 0, 1, 0, 0, 1]), index: new Uint32Array([0, 1, 2]) };
  const look = { dispMap: 'img:h', dispCh: 'R', dispMid: 0.25, adjust: null };
  const img = { width: 1, height: 1, data: new Uint8ClampedArray([128, 0, 0, 255]) };
  applyMeshMods(m, [{ type: 'displace', on: true, params: { from: 'material', amount: 1, tile: 1 } }], { [dispKey(look)]: img }, [0, 0, 0], look);
  assert.ok(m.position[2] > 0.4, `raised: ${m.position[2]}`);
  const g = { nodes: [{ id: 'a', type: 'Spline', params: { material: 'm', meshMods: [{ type: 'displace', on: true, params: { from: 'material' } }] } }], materials: [{ id: 'm', dispMap: 'img:h' }] };
  assert.deepEqual(displacementTextures(g).map((x) => x.name), ['img:h']);
});

test('Whole plant curves run over the first node spawn points, first to last', () => {
  const up = { pts: [[0, 0, 'l'], [1, 1, 'l']] };
  const run = (settings) => {
    const trunk = node('Spline', { length: 300, meshType: 'none' });
    const br = node('Spline', { length: 100, meshType: 'none', place: 'spline', amountBy: 'count', splineCount: 5, curves: { 'length@global': up } });
    const ev = new Evaluator({ nodes: [trunk, br], links: [link(trunk, br)], groups: [], settings: { seed: 1, ...settings } });
    ev.run();
    return ev.lines.filter((l) => l.node.id === `${br.id}#path`).map((l) => l.length).sort((a, b) => a - b);
  };
  const L = run({});
  assert.ok(L[0] < 1, `the first branch reads 0: ${L[0]}`);
  assert.ok(Math.abs(L.at(-1) - 100) < 1, `the last reads 1: ${L.at(-1)}`);
  // Older files read it from Start to End, so the first branch never reached 0.
  assert.ok(run({ chainCurves: 'v1' })[0] > 5);
});

test('older files keep their curve reading; new ones read first to last', () => {
  const old = migrateGraph({ nodes: [{ id: 'a', type: 'Spline', params: { curves: { tilt: {} } } }], links: [] });
  assert.equal(old.settings.chainCurves, 'v1');
  assert.equal(migrateGraph({ nodes: [], links: [] }).settings.chainCurves, 'v2');
  const d = migrateGraph({ nodes: [{ id: 'b', type: 'Spline', params: { meshMods: [{ type: 'displace', params: {} }] } }], links: [] });
  assert.equal(d.nodes[0].params.meshMods[0].params.from, 'texture');
});

test('MaxRects keeps taken areas free', () => {
  const at = maxRects([{ turns: [{ w: 1, h: 1 }] }], { pad: 0, aspect: 1, taken: [{ x: 0, y: 0, w: 0.5, h: 1 }] });
  assert.ok(at[0].x >= 0.5 - 1e-9 && at[0].k > 0.49 && at[0].k < 0.51);
});

test('Clean up finds unused materials, turned-off nodes and their pictures', { skip: !findUnused && 'needs the page' }, () => {
  const g = { nodes: [{ id: 'a', on: true, params: { material: 'm1' } }, { id: 'b', on: false, params: { material: 'm3' } }], materials: [{ id: 'm1', texture: 'img:1' }, { id: 'm2', texture: 'img:2' }, { id: 'm3', texture: 'img:3' }], pack: { parked: [{}] } };
  const u = findUnused(g, { 'img:1': {}, 'img:2': {}, 'img:3': {}, 'img:4': {} });
  assert.deepEqual(u.mats.map((m) => m.id), ['m2']);
  assert.deepEqual(u.off.map((n) => n.id), ['b']);
  assert.equal(u.parked, 1);
  assert.deepEqual(u.pics.sort(), ['img:2', 'img:4']);
});

test('a tube maps into its material trim: around fits the band, along repeats', () => {
  const trim = { id: 't1', trim: true, enabled: true, mesh: { pts: [{ u: 0, v: 0.5 }, { u: 1, v: 0.5 }, { u: 1, v: 0.75 }, { u: 0, v: 0.75 }] } };
  const mat = { id: 'm1', name: 'bark', color: '#ffffff', cutouts: [trim] };
  const s = node('Spline', { length: 200, material: 'm1', uvTrim: 'auto', uvTrimTile: 'U' });
  const r = new Evaluator({ nodes: [s], links: [], groups: [], settings: { seed: 1 }, materials: [mat] }).run();
  const m = r.meshes.find((x) => x.kind === 'bark');
  let lo = 1; let hi = 0; let far = 0;
  for (let i = 0; i < m.uv.length; i += 2) { lo = Math.min(lo, m.uv[i + 1]); hi = Math.max(hi, m.uv[i + 1]); far = Math.max(far, m.uv[i]); }
  assert.ok(lo >= 0.5 - 1e-6 && hi <= 0.75 + 1e-6, `V stays in the band: ${lo}..${hi}`);
  assert.ok(far > 1, 'U repeats along the tube');
});

test('a tall trim repeats along V on Auto; a picked direction still wins', () => {
  const trim = { id: 't2', trim: true, enabled: true, outlinePx: [[40, 100], [60, 100], [60, 0], [40, 0]], mesh: { pts: [{ u: 0.4, v: 0 }, { u: 0.6, v: 0 }, { u: 0.6, v: 1 }, { u: 0.4, v: 1 }] } };
  const mat = { id: 'm2', name: 'bark', color: '#ffffff', cutouts: [trim] };
  const run = (tile) => {
    const s = node('Spline', { length: 200, material: 'm2', uvTrim: 'auto', ...(tile ? { uvTrimTile: tile } : {}) });
    const m = new Evaluator({ nodes: [s], links: [], groups: [], settings: { seed: 1 }, materials: [mat] }).run().meshes.find((x) => x.kind === 'bark');
    let lo = 1; let hi = 0; let far = 0;
    for (let i = 0; i < m.uv.length; i += 2) { lo = Math.min(lo, m.uv[i]); hi = Math.max(hi, m.uv[i]); far = Math.max(far, m.uv[i + 1]); }
    return { lo, hi, far };
  };
  const a = run();
  assert.ok(a.lo >= 0.4 - 1e-6 && a.hi <= 0.6 + 1e-6, `U stays in the trim: ${a.lo}..${a.hi}`);
  assert.ok(a.far > 1, 'V repeats along the tube');
  assert.ok(run('U').hi > 0.6 + 1e-3, 'U picked: the trim runs sideways');
});
