// Files: documents, node sets, exports, and the automatic save in the browser.
import { Vector3 } from 'three';
import { doc, usedAssets } from './doc.js';
import { parseObj } from '../engine/shapes.js';
import { zipStore, unzip } from './zip.js';
import { VERSION } from './updater.js';

// Which Canopy saved a file (its `canopy` field). Canopy is still growing: a newer version can change how an older
// file looks or opens, so opening a file from another version says so once.
export function versionNote(d) {
  const minor = (v) => String(v || '').split('.').slice(0, 2).join('.');
  if (minor(d?.canopy) === minor(VERSION)) return null;
  return d?.canopy ? `Made with Canopy ${d.canopy}; this is ${VERSION}. Newer versions can change how older plants look, so check it before you save over it.` : `Made with an older Canopy (before 0.50); this is ${VERSION}. It may look different, so check it before you save over it.`;
}

export function download(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

export const downloadText = (name, text) => download(name, new Blob([text], { type: 'application/json' }));

export const safeName = (s) => (s || 'plant').replace(/[^\w\- ]+/g, '').trim() || 'plant';

export const documentText = () => JSON.stringify({ app: 'canopy', version: 1, canopy: VERSION, name: doc.name, graph: doc.graph, assets: usedAssets() });

// Saving, with the pictures in one of three places (Settings → System → Saving):
//   embed: packed inside the .canopy file (the default).
//   folder: beside it, in a textures folder; the PC app writes the folder itself, a browser saves a .zip of both.
//   linked: left where they are on this computer, the file keeps their paths (PC app only; a browser packs them).
// thumb: a small picture of the plant, kept in the file.
// as: Save As (always ask where). Save writes over the open file where the platform can: the PC app, a browser
// that lets a page keep a file it saved, or the tablet's Documents/Canopy folder.
let handle = null;
export const forgetFile = () => { handle = null; window.canopyApp?.setCurrent?.(null); };
export const fileIsOpen = () => !!handle;
const fsPlugin = () => window.Capacitor?.isNativePlatform?.() && window.Capacitor.Plugins?.Filesystem;
// The folder Save As picked on the tablet (Android keeps the permission), or none: then Documents/Canopy.
let folderPlugin = null;
const folderOf = () => (window.Capacitor?.isNativePlatform?.() ? (folderPlugin ||= window.Capacitor.registerPlugin?.('CanopyFolder') || window.Capacitor.Plugins?.CanopyFolder || null) : null);
const FOLDER_KEY = 'canopy-tablet-folder';
export const tabletFolder = () => { try { return JSON.parse(localStorage.getItem(FOLDER_KEY)); } catch { return null; } };
// A file on the tablet: in the picked folder, else under Documents/Canopy. pick: ask for the folder first (Save As).
// Returns true when written, false when it could not be, 'cancel' when the picker was closed.
export async function writeTablet(path, text, pick = false) {
  const P = folderOf();
  if (P) {
    try {
      let f = tabletFolder();
      if (pick) { f = await P.pick({ start: f?.tree }); localStorage.setItem(FOLDER_KEY, JSON.stringify(f)); }
      if (f?.tree) { await P.write({ tree: f.tree, path, data: text }); return true; }
    } catch (e) {
      if (e?.code === 'CANCELLED') return 'cancel';
      console.warn('The picked folder is not writable', e);
    }
  }
  const F = fsPlugin();
  if (!F) return false;
  // A tablet that refuses (no permission) falls back to the browser's way of saving.
  try { await F.writeFile({ path: `Canopy/${path}`, data: text, directory: 'DOCUMENTS', encoding: 'utf8', recursive: true }); return true; } catch (e) { console.warn('Documents/Canopy not writable', e); return false; }
}
async function writeText(name, text, as) {
  const app = window.canopyApp;
  if (app?.save) return app.save(name, text, as);
  if (app?.saveAs) return app.saveAs(name, text);
  if (fsPlugin() || folderOf()) { const r = await writeTablet(name, text, as); if (r === 'cancel') return false; if (r) return name; }
  if (window.showSaveFilePicker) {
    try {
      if (as || !handle) handle = await window.showSaveFilePicker({ suggestedName: name, startIn: 'documents', types: [{ description: 'Canopy plant', accept: { 'application/json': ['.canopy'] } }] });
      const w = await handle.createWritable(); await w.write(text); await w.close();
      return handle.name;
    } catch (e) { if (e?.name === 'AbortError') return false; handle = null; }
  }
  download(name, new Blob([text], { type: 'application/json' }));
  return true;
}

export async function saveDocument(textures = 'embed', thumb = null, as = false) {
  const name = safeName(doc.name);
  const app = window.canopyApp;
  const head = { app: 'canopy', version: 1, canopy: VERSION, name: doc.name, ...(thumb ? { thumb } : {}) };
  if (textures === 'folder') {
    const { assets, files } = documentPackage();
    const text = JSON.stringify({ ...head, graph: doc.graph, assets });
    if (app?.savePackage) return app.savePackage(`${name}.canopy`, text, files, as);
    download(`${name}.zip`, new Blob([zipStore([{ name: `${name}.canopy`, data: text }, ...files])], { type: 'application/zip' }));
    return true;
  }
  const linked = textures === 'linked' && app;
  const assets = linked ? Object.fromEntries(Object.entries(usedAssets()).map(([id, a]) => [id, a.path ? { name: a.name, path: a.path } : a])) : usedAssets();
  const text = JSON.stringify({ ...head, graph: doc.graph, assets });
  return writeText(`${name}.canopy`, text, as);
}

// Where a picked picture lives on this computer (PC app only), so a file can point at it instead of packing it.
export const pathOf = (file) => { try { return window.canopyApp?.pathOf?.(file) || undefined; } catch { return undefined; } };

// The document with its pictures moved out into files: assets keep their name and point at textures/<file>.
export function documentPackage() {
  const files = []; const assets = {};
  const used = new Set();
  for (const [id, a] of Object.entries(usedAssets())) {
    const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(a?.url || '');
    if (!m) { assets[id] = a; continue; }
    const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[m[1]] || 'bin';
    let file = `textures/${safeName((a.name || id).replace(/\.\w+$/, ''))}.${ext}`;
    for (let k = 2; used.has(file); k++) file = file.replace(/(-\d+)?\.(\w+)$/, `-${k}.$2`);
    used.add(file);
    files.push({ name: file, data: m[2] ? Uint8Array.from(atob(m[3]), (c) => c.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(m[3])) });
    // paint: the painter's layers, so Paint opens them again.
    assets[id] = { name: a.name, file, type: m[1], ...(a.paint ? { paint: a.paint } : {}) };
  }
  return { text: JSON.stringify({ app: 'canopy', version: 1, canopy: VERSION, name: doc.name, graph: doc.graph, assets }), assets, files };
}

// A picked file as a document: a .canopy, or a .zip made by Save with textures beside it (pictures packed back in).
export async function readDocumentFile(f) {
  if (!/\.zip$/i.test(f.name)) return linkPictures({ ...parseDocument(await f.text()), __dir: (pathOf(f) || '').replace(/[\\/][^\\/]*$/, '') });
  const entries = await unzip(await f.arrayBuffer());
  const main = entries.find((e) => /\.canopy$/i.test(e.name));
  if (!main) throw new Error('That zip has no .canopy file in it.');
  const d = parseDocument(new TextDecoder().decode(main.data));
  for (const a of Object.values(d.assets || {})) {
    if (!a?.file) continue;
    const e = entries.find((x) => x.name === a.file);
    if (!e) continue;
    let bin = ''; for (let i = 0; i < e.data.length; i += 0x8000) bin += String.fromCharCode(...e.data.subarray(i, i + 0x8000));
    a.url = `data:${a.type || 'image/png'};base64,${btoa(bin)}`;
    delete a.file; delete a.type;
  }
  return d;
}

// A file the PC app was asked to open (double-clicked in Explorer): its text and folder.
export const readDocumentText = (text, dir) => linkPictures({ ...parseDocument(text), __dir: dir });

// Pictures a file points at (saved "where they are") are read from there; the PC app can, a browser can't.
// A textures folder beside a file opened in the PC app is read the same way.
async function linkPictures(d) {
  const app = window.canopyApp;
  let missing = 0;
  for (const a of Object.values(d.assets || {})) {
    if (a?.url || !(a?.path || a?.file)) continue;
    const url = app?.readImage ? await app.readImage(a.path || a.file, d.__dir).catch(() => null) : null;
    if (url) a.url = url; else missing++;
  }
  delete d.__dir;
  if (missing) d.missingPictures = missing;
  return d;
}

export function saveNodes(nodes, links) {
  const ids = new Set(nodes.map((n) => n.id));
  const data = { app: 'canopy', version: 1, canopy: VERSION, name: doc.name, nodes, links: links.filter((l) => ids.has(l.from) && ids.has(l.to)), assets: usedAssets(doc.assets, { nodes, materials: doc.graph.materials }) };
  download(`${safeName(doc.name)}-nodes.canopy`, new Blob([JSON.stringify(data)], { type: 'application/json' }));
}

// Files come from outside, so check the shape before anything reaches the editor.
export function parseDocument(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('That file is not a Canopy document.'); }
  const nodes = data?.graph?.nodes || data?.nodes;
  const links = data?.graph?.links || data?.links;
  if (!Array.isArray(nodes) || !Array.isArray(links)) throw new Error('That file is not a Canopy document.');
  for (const n of nodes) {
    if (typeof n?.id !== 'string' || typeof n?.type !== 'string' || typeof n?.params !== 'object') throw new Error('That file has a damaged node.');
  }
  return data;
}

// A file from the app's samples folder. The PC app opens its pages from disk, where fetch can't reach, so it reads
// them through its own host.
export async function readSample(name) {
  if (window.canopyApp?.readSample) return window.canopyApp.readSample(name);
  const r = await fetch(`./samples/${name.split('/').map(encodeURIComponent).join('/')}`);
  if (!r.ok) throw new Error(`${name} is missing`);
  return r.text();
}

export const pickFile = (accept) => new Promise((resolve) => {
  const i = document.createElement('input');
  i.type = 'file';
  i.accept = accept;
  i.addEventListener('change', () => resolve(i.files[0] || null));
  i.click();
});

// Several files at once (empty when the picker was closed).
export const pickFiles = (accept) => new Promise((resolve) => {
  const i = document.createElement('input');
  i.type = 'file'; i.accept = accept; i.multiple = true;
  i.addEventListener('change', () => resolve([...i.files]));
  i.click();
});

export const readDataUrl = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(new Error('That file could not be read.'));
  r.readAsDataURL(file);
});

export const downloadImage = async (dataUrl) => download(`${safeName(doc.name)}.png`, await (await fetch(dataUrl)).blob());

// A mesh file as flat vertex and triangle lists, the form scene objects keep. Files are untrusted, so failures say what happened.
export async function importMesh(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  if (!['obj', 'glb', 'gltf', 'fbx'].includes(ext)) throw new Error('Choose an OBJ, FBX, GLB or glTF file.');
  let mesh;
  try {
    if (ext === 'obj') mesh = parseObj(await file.text());
    else if (ext === 'glb' || ext === 'gltf') {
      const [{ GLTFLoader }, { DRACOLoader }, { MeshoptDecoder }] = await Promise.all([
        import('three/examples/jsm/loaders/GLTFLoader.js'), import('three/examples/jsm/loaders/DRACOLoader.js'), import('three/examples/jsm/libs/meshopt_decoder.module.js'),
      ]);
      // Many downloaded models are compressed (Draco or Meshopt); the decoders ship with the app.
      const draco = new DRACOLoader().setDecoderPath('./draco/');
      const loader = new GLTFLoader().setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder);
      // glTF measures in meters and the editor in centimeters; its pictures aren't flipped, so V turns over.
      try { mesh = flatten((await loader.parseAsync(ext === 'glb' ? await file.arrayBuffer() : await file.text(), '')).scene, 100, true); } finally { draco.dispose(); }
    } else {
      const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
      const root = new FBXLoader().parse(await file.arrayBuffer(), '');
      // FBX files say their own unit (UnitScaleFactor is centimeters per unit); the editor works in centimeters.
      mesh = flatten(root, fbxUnit(root));
    }
  } catch (e) {
    console.warn(e);
    throw new Error(`${file.name} could not be read as a ${ext.toUpperCase()} mesh${e?.message ? `: ${e.message}` : '.'}`);
  }
  if (!mesh.v.length || !mesh.idx.length) throw new Error('That file has no mesh in it.');
  if (mesh.v.some((x) => !Number.isFinite(x))) throw new Error('That mesh has damaged points.');
  return mesh;
}

const fbxUnit = (root) => { const u = +root.userData?.unitScaleFactor; return Number.isFinite(u) && u > 0 ? u : 1; };

// Every mesh in a loaded scene as one: points, triangles, UVs, and the first color picture found (as an image URL).
function flatten(root, scale, flipV = false) {
  const v = []; const idx = []; const uv = [];
  let anyUv = false; let texture = null;
  const p = new Vector3();
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isMesh) return;
    const pos = o.geometry.getAttribute('position');
    if (!pos) return;
    const base = v.length / 3;
    const tex = o.geometry.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      v.push(p.x * scale, p.y * scale, p.z * scale);
      uv.push(tex ? tex.getX(i) : 0, tex ? (flipV ? 1 - tex.getY(i) : tex.getY(i)) : 0);
    }
    if (tex) anyUv = true;
    const list = o.geometry.getIndex();
    const count = list ? list.count : pos.count;
    for (let i = 0; i < count; i++) idx.push(base + (list ? list.getX(i) : i));
    const image = [o.material].flat()[0]?.map?.image;
    if (!texture && image?.width) {
      const c = document.createElement('canvas');
      c.width = image.width; c.height = image.height;
      c.getContext('2d').drawImage(image, 0, 0);
      texture = c.toDataURL('image/png');
    }
  });
  return anyUv ? { v, idx, uv, texture } : { v, idx, texture };
}

// ---- Automatic save ----
function openDb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('canopy', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('docs');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export async function autosave() {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const t = db.transaction('docs', 'readwrite');
    t.objectStore('docs').put({ name: doc.name, graph: JSON.parse(JSON.stringify(doc.graph)), assets: doc.assets }, 'current');
    t.oncomplete = resolve;
    t.onerror = () => reject(t.error);
  });
  db.close();
}

// The browser keeps the last dozen backups next to the automatic save.
export async function storeBackup(name, when, text) {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const t = db.transaction('docs', 'readwrite');
    const store = t.objectStore('docs');
    store.put({ name, when, text }, `backup:${when}`);
    const keys = store.getAllKeys();
    keys.onsuccess = () => { const old = keys.result.filter((k) => String(k).startsWith('backup:')).sort(); for (const k of old.slice(0, Math.max(0, old.length - 12))) store.delete(k); };
    t.oncomplete = resolve;
    t.onerror = () => reject(t.error);
  });
  db.close();
}

export async function loadAutosave() {
  const db = await openDb();
  const value = await new Promise((resolve, reject) => {
    const r = db.transaction('docs').objectStore('docs').get('current');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  db.close();
  return value;
}
