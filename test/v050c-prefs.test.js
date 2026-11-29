// v0.50, third round: new starting preferences, the project and texture folders, and three LODs for new plants
// while older files keep their four.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanFolder, projectFolder, textureFolder, platformOf } from '../src/app/folders.js';
import { migrateGraph } from '../src/graph/materials.js';
import { PRESETS } from '../src/graph/presets.js';
import { doc } from '../src/app/doc.js';

test('folders: only full paths count, without trailing slashes', () => {
  assert.equal(cleanFolder('D:\\Plants\\'), 'D:\\Plants');
  assert.equal(cleanFolder('  /home/me/plants/ '), '/home/me/plants');
  assert.equal(cleanFolder('\\\\server\\share'), '\\\\server\\share');
  assert.equal(cleanFolder('C:\\'), 'C:\\');
  assert.equal(cleanFolder('/'), '/');
  for (const bad of ['', null, undefined, 'plants', '.\\x', 'C:plants']) assert.equal(cleanFolder(bad), '');
});

test('folders: defaults per platform, custom paths on PC only', () => {
  assert.equal(projectFolder({}, 'pc', 'C:\\Users\\a\\Documents\\Canopy'), 'C:\\Users\\a\\Documents\\Canopy');
  assert.equal(projectFolder({}, 'pc'), 'Documents › Canopy');
  assert.equal(projectFolder({}, 'web'), 'Downloads');
  assert.match(projectFolder({}, 'tablet'), /tablet/);
  assert.equal(projectFolder({ projectDir: 'E:\\Work' }, 'pc'), 'E:\\Work');
  assert.equal(projectFolder({ projectDir: 'E:\\Work' }, 'web'), 'Downloads');
  // Textures: the same as the project unless set.
  assert.equal(textureFolder({ projectDir: 'E:\\Work' }, 'pc'), 'E:\\Work');
  assert.equal(textureFolder({ projectDir: 'E:\\Work', textureFolder: 'F:\\Tex\\' }, 'pc'), 'F:\\Tex');
  assert.equal(textureFolder({ textureFolder: 'F:\\Tex' }, 'web'), 'Downloads');
  assert.equal(platformOf({}), 'web');
  assert.equal(platformOf({ canopyApp: {} }), 'pc');
  assert.equal(platformOf({ Capacitor: { isNativePlatform: () => true } }), 'tablet');
});

test('LODs: new plants have three, older files keep four', () => {
  const node = { id: 'a', type: 'Trunk', params: {} };
  assert.equal(migrateGraph({ nodes: [node], links: [], settings: {} }).settings.lods, 4);
  assert.equal(migrateGraph({ nodes: [node], links: [], settings: { lods: 6 } }).settings.lods, 6);
  // Saved by 0.50 (it has chainCurves): no LOD count means the new default.
  assert.equal(migrateGraph({ nodes: [node], links: [], settings: { chainCurves: 'v2' } }).settings.lods, undefined);
  assert.equal(migrateGraph({ nodes: [], links: [], settings: {} }).settings.lods, undefined);
  for (const [name, make] of Object.entries(PRESETS)) assert.equal(make().settings.lods, 3, name);
  const keep = doc.graph;
  doc.graph = { nodes: [], links: [], settings: {} };
  assert.equal(doc.lods, 3);
  doc.graph = keep;
});

test('starting preferences: shadow behind the plant off, Sunny scene not shown behind, Scene render background, usage counts off', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const start = main.slice(main.indexOf('const prefs = {'), main.indexOf('...storedPrefs()'));
  for (const want of ["fadeOn: false", "sceneEnv: 'sky'", "sceneBg: false", "renderBg: 'scene'", 'stats: false']) assert.ok(start.includes(want), want);
});
