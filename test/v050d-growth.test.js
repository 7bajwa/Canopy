import test from 'node:test';
import assert from 'node:assert/strict';
import { simulateGrowth, GROWTH_PRESETS } from '../src/engine/growth.js';
import { makeShape } from '../src/engine/shapes.js';
import { migrateGraph } from '../src/graph/materials.js';
import { defaultParams } from '../src/graph/schema.js';

const grow = (P, seed = 1, obs = []) => simulateGrowth({ growYears: 14, ...P }, seed, [0, 0, 0], [0, 1, 0], obs);
const alive = (nodes) => nodes.filter((n) => n.alive);
const seeds = [1, 2, 3, 4];

test('energy: what the buds make goes to wood and shoots, and every bit of the shoot share is handed out or lost', () => {
  const n = grow({ growSpeed: 2, woodShare: 0.3 });
  assert.ok(n.energy.length > 10);
  for (const st of n.energy) {
    assert.ok(st.made > 0 && st.wood > 0 && st.shoots > 0);
    assert.ok(Math.abs(st.wood + st.shoots - (2 * st.made) / 0.7) < 1e-6 * st.made, `year ${st.year}: wood + shoots`);
    assert.ok(Math.abs(st.toBuds + st.lost - st.shoots) < 1e-6 * st.shoots, `year ${st.year}: ${st.toBuds} + ${st.lost} vs ${st.shoots}`);
  }
  // More to wood: a shorter tree.
  const h = (w) => Math.max(...alive(grow({ woodShare: w })).map((x) => x.p[1]));
  assert.ok(h(0.1) > h(0.6), `${h(0.1)} > ${h(0.6)}`);
});

test('energy: a low sun shades the far side, so the tree grows toward it', () => {
  const cx = (P) => seeds.reduce((s, k) => { const a = alive(grow(P, k)); return s + a.reduce((t, x) => t + x.p[0], 0) / a.length; }, 0) / seeds.length;
  assert.ok(cx({ sunHeight: 35, sunDir: 0 }) > 60, 'sun at +X');
  assert.ok(cx({ sunHeight: 35, sunDir: 180 }) < -60, 'sun at -X');
  assert.ok(Math.abs(cx({})) < 40, 'overhead sun: balanced');
});

test('energy: the side under a mesh grows less and sheds more', () => {
  const half = makeShape({ shape: 'box', size: [600, 20, 1200], pos: [340, 400, 0] });
  let right = 0; let left = 0; let shedR = 0; let shedL = 0;
  for (const k of seeds) {
    const n = grow({}, k, [half]);
    const side = (f) => n.filter((x) => f(x.p[0]));
    const R = side((x) => x > 50); const L = side((x) => x < -50);
    right += R.filter((x) => x.alive).length; left += L.filter((x) => x.alive).length;
    shedR += R.filter((x) => !x.alive).length / Math.max(1, R.length); shedL += L.filter((x) => !x.alive).length / Math.max(1, L.length);
  }
  assert.ok(right < left, `shaded side ${right} < open side ${left}`);
  assert.ok(shedR > shedL, `shaded side sheds more: ${shedR / 4} > ${shedL / 4}`);
});

test('energy: self-pruning, thickness from the foliage above, and sag', () => {
  const n = grow({});
  assert.ok(n.some((x) => !x.alive), 'some branches are shed');
  assert.ok(grow({ shedding: 0 }).every((x) => x.alive), 'none with Bare trunk 0');
  const a = alive(n);
  // Pipe model: no node is thinner than its children.
  for (const x of a) for (const c of [x.main, ...x.lats]) if (c >= 0 && n[c].alive) assert.ok(x.r >= n[c].r - 1e-9);
  assert.ok(a[0].r > a[a.length - 1].r * 3, 'thick base, thin tips');
  const limbY = (sag) => { const b = alive(grow({ sag })).filter((x) => x.order > 0); return b.reduce((s, x) => s + x.p[1], 0) / b.length; };
  assert.ok(limbY(3) < limbY(0) - 20, `limbs sag: ${limbY(3)} < ${limbY(0)}`);
  const top = (sag) => Math.max(...alive(grow({ sag })).filter((x) => x.order === 0).map((x) => x.p[1]));
  assert.equal(top(3), top(0), 'the trunk does not sag');
});

test('energy: deterministic per seed, different per seed, and fast', () => {
  const sig = (s) => JSON.stringify(grow(GROWTH_PRESETS.Oak, s).map((x) => [x.alive, x.p, x.r]));
  assert.equal(sig(5), sig(5));
  assert.notEqual(sig(5), sig(6));
  for (const k of ['Oak', 'Maple', 'Pine']) {
    const t = performance.now();
    simulateGrowth({ ...GROWTH_PRESETS[k], growModel: 'energy' }, 1, [0, 0, 0], [0, 1, 0]);
    const ms = performance.now() - t;
    assert.ok(ms < 1500, `${k}: ${ms.toFixed(0)} ms`);
  }
});

test('old Growth trees keep the simple model; new ones get energy', () => {
  assert.equal(defaultParams('Growth').growModel, 'energy');
  const old = migrateGraph({ nodes: [{ id: 't', type: 'Growth', params: { growYears: 8 } }], links: [] });
  assert.equal(old.nodes[0].params.growModel, 'simple');
  const spline = migrateGraph({ nodes: [{ id: 't', type: 'Spline', params: { growOn: true } }], links: [] });
  assert.equal(spline.nodes[0].params.growModel, 'simple');
  const saved = migrateGraph({ nodes: [{ id: 't', type: 'Growth', params: { growModel: 'energy' } }], links: [] });
  assert.equal(saved.nodes[0].params.growModel, 'energy');
  // The simple model has no energy bookkeeping and no sag.
  assert.equal(grow({ growModel: 'simple' }).energy, undefined);
  const a = JSON.stringify(grow({ growModel: 'simple', sag: 0 }).map((x) => x.p));
  assert.equal(JSON.stringify(grow({ growModel: 'simple', sag: 3, shadeTol: 0, woodShare: 0.8 }).map((x) => x.p)), a, 'energy settings do nothing there');
});
