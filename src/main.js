// Starts the editor: connects the graph, the 3D view, the panels and the files.
import '@fontsource/poppins/latin-400.css';
import '@fontsource/poppins/latin-500.css';
import '@fontsource/poppins/latin-600.css';
import './style.css';
import { doc, on, loadGraph, resetHistory, regenerate, commit, undo, redo, setAutosaver, groupSelected, changed, addNode, connect, select, selected, primary, mergeNodes, hasEdits, removeNodes, duplicate, emit, setHistoryLimit, nodeById, setImageReader } from './app/doc.js';
import { slotPixels } from './app/textures.js';
import { NODE_TYPES, socketsOf, kindFits, clone, defaultParams } from './graph/schema.js';
import { makeApi, startBridge, stopBridge } from './app/aibridge.js';
import { makeLibrary } from './app/library.js';
import { makeCards, bakedCards } from './app/cards.js';
import { checkForUpdate, VERSION } from './app/updater.js';
import { GraphView, setTextScale, NODE_W, setGraphPalette, sectionParams } from './app/graphview.js';
import { takeSection, putSection, resetSection } from './app/sectionclip.js';
import { Viewport } from './app/viewport.js';
import { attachInput } from './app/input.js';
import { AtlasEditor, ensureCutouts } from './app/atlas.js';
import { makeEditors } from './app/nodeedit.js';
import { MaterialEditor } from './app/matedit.js';
import { BakePanel } from './app/bakeui.js';
import { ViewGizmo } from './app/gizmo.js';
import { takeOverColorInputs } from './app/colorpop.js';
import { XfGizmo } from './app/xfgizmo.js';
import { TexturePacker } from './app/pack.js';
import { makeUvEditor } from './app/uveditor.js';
import { materialOf, newMaterial } from './graph/materials.js';
import { openSettings } from './app/settings.js';
import { openExport } from './app/exportdlg.js';
import { makeSeedPresets } from './app/seedpresets.js';
import { makeRender } from './app/renderui.js';
import { makeScanBake } from './app/scanbake.js';
import { makeLife } from './app/lifeui.js';
import { applyTheme, themeOf } from './app/themes.js';
import { WIND_PRESETS } from './graph/defs-unified.js';
import { GROWTH_PRESETS } from './engine/growth.js';
import { dockAt } from './app/dock.js';
import { readSample, readDocumentText, pathOf, saveDocument, readDocumentFile, saveNodes, parseDocument, pickFile, readDataUrl, importMesh, downloadImage, autosave, loadAutosave, documentText, downloadText, safeName, storeBackup, forgetFile, writeTablet, versionNote } from './app/io.js';
import { makeBackups, backupName } from './app/backup.js';
import { setUnits, lengthUnit } from './app/units.js';
import { initWindows, movable, resetWindows, popOut } from './app/winmove.js';
import { commandFor } from './app/shortcuts.js';
import { startStats, count } from './app/stats.js';
import { palmGuard } from './app/palm.js';
import { makeCleanup } from './app/cleanup.js';
import { cleanFolder } from './app/folders.js';

const $ = (s) => document.querySelector(s);
const stage = $('#stage');
const barEl = $('#bar');
const welcomeEl = $('#welcome');
const graph = new GraphView($('#graph'));
const view = new Viewport($('#view'));

const PREFS_KEY = 'canopy-prefs';
function storedPrefs() {
  try { return JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; } catch { return {}; }
}
const prefs = { shadows: view.renderer.shadowMap.enabled, snap: false, graphDim: 1, layout: 'overlay', ui: 1, text: 1, varShow: 'box', fadeOn: false, fadeStrength: 0.85, fadeSize: 1.25, exposure: 1, envLight: 0.55, navAt: 'middle', units: 'metric', windMin: 0, windMax: 10, gustFreq: 6, windSpeed: 1, windDir: 20, scaleShow: 'both', backupMin: 15, undoSteps: 80, shading: 'pbr', theme: 'forest', grid: true, gizmo: true,
  focus: 'auto', splitAt: 0.5, toolGroups: {}, wireColor: '#000000', wireOpacity: 0.35, dials: true, dialSize: 48, gizmoSize: 96, sunYaw: 38, navY2d: null, navY3d: null,
  texturesInFile: 'embed', renderSize: 2048, renderHeight: null, renderCamera: 'frame', renderGrid: false, renderPost: {}, glow: false, renderFigure: false, renderGround: true, renderBg: 'scene', renderBgColor: '#11160f', backupOn: true, aiBridge: false, devMode: false, updateCheck: true, updateAuto: false, stats: false, palmReject: true, sceneEnv: 'sky', sceneBg: false, envRot: 0, toneMap: 'neutral', sunPower: 3.2, sunColor: '#fff4e0', skyLight: 0.7, shadowRes: 2048,
  groundOn: true, groundColor: '#3a4a30', groundOpacity: 0.35, groundSize: 200, groundGrid: true, groundShadow: true, swapViews: true, barAt: 'top', navWall2d: null, navWall3d: null, customThemes: {}, xfBox: 'touch',
  unitLen: 'cm', statusOn: true, statusSize: 1, tipOn: true, tipDelay: 3, welcome: true, varyDefault: 0, hoverOpen: false, hoverDelay: 0.4, webBackup: 'ask', figures: {}, keys: {}, win: {}, barW: null, barRows: 1, barFold: false, projectDir: '', textureFolder: '', ...storedPrefs() };
const savePrefs = () => localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
// Pictures were square before height had its own setting.
prefs.renderHeight ??= prefs.renderSize;
// Once, for this version: the new starting look (no graph grid, snapping on, no glow, a folded toolbar, a smaller ground).
if (!prefs.seen39) Object.assign(prefs, { grid: false, snap: true, glow: false, toolGroups: {}, groundSize: 200, seen39: true });
// Once, for this version: backups every 15 minutes, variation in its own box, the 3D view on the left.
if (!prefs.seen49) Object.assign(prefs, { backupMin: 15, backupOn: true, varShow: 'box', swapViews: true, seen49: true });
initWindows(prefs, () => savePrefs());

// ---- Messages ----
let toastTimer = 0;
function toast(msg, ms = 3200) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

// ---- Popups ----
const popup = $('#popup');
function closePopups() { popup.hidden = true; popup.onkeydown = null; popup.replaceChildren(); popup.classList.remove('wide-pop'); }

// The popup lives inside the stage, whose handlers would otherwise swallow its presses and scrolling.
for (const ev of ['pointerdown', 'pointerup', 'pointermove', 'wheel', 'contextmenu']) {
  popup.addEventListener(ev, (e) => { e.stopPropagation(); if (ev === 'contextmenu') e.preventDefault(); });
}
document.addEventListener('pointerdown', (e) => {
  if (popup.hidden || popup.contains(e.target)) return;
  // Blur first so a number being typed is kept rather than lost.
  if (popup.contains(document.activeElement)) document.activeElement.blur();
  closePopups();
}, true);

function placePopup(p) {
  const r = stage.getBoundingClientRect();
  popup.hidden = false;
  const b = popup.getBoundingClientRect();
  // Offsets are in the popup's own scale, which follows the UI scale setting.
  const x = p.back ? p.x - b.width : p.x; const y = p.up ? p.y - b.height : p.y;
  popup.style.left = `${Math.max(6, Math.min(r.width - b.width - 6, x)) / prefs.ui}px`;
  popup.style.top = `${Math.max(6, Math.min(r.height - b.height - 6, y)) / prefs.ui}px`;
}

// A plain list: { label, fn }, { head } for a heading, { sep: true } for a dividing line; `keep` leaves it open.
// Opens a new GitHub issue from one of the forms in .github/ISSUE_TEMPLATE, with the version and platform filled in.
function issue(template) {
  const platform = window.Capacitor?.isNativePlatform?.() ? 'Android' : /Electron/.test(navigator.userAgent) ? 'Windows' : 'Web';
  const q = new URLSearchParams({ template, version: VERSION, platform });
  open(`https://github.com/7bajwa/Canopy/issues/new?${q}`, '_blank', 'noopener');
}

const palmOn = () => prefs.palmReject !== false;
const cleanup = makeCleanup({ toast: (t) => toast(t) });
palmGuard(document, palmOn);
// Displacement pictures for the build, at most 1024 pixels across so they travel to the worker quickly.
setImageReader(async ({ name, adjust }) => {
  const img = await slotPixels(name, adjust ? { kind: 'displace', a: adjust } : null, doc.assets);
  if (!img) return null;
  const k = Math.min(1, 1024 / Math.max(img.width, img.height));
  if (k === 1) return { width: img.width, height: img.height, data: img.data };
  const a = document.createElement('canvas'); a.width = img.width; a.height = img.height; a.getContext('2d').putImageData(img, 0, 0);
  const w = Math.max(1, Math.round(img.width * k)); const h = Math.max(1, Math.round(img.height * k));
  const b = document.createElement('canvas'); b.width = w; b.height = h;
  const g = b.getContext('2d', { willReadFrequently: true }); g.drawImage(a, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h);
  return { width: w, height: h, data: d.data };
});

function menu(p, items) {
  popup.replaceChildren();
  popup.classList.remove('add');
  for (const it of items) {
    if (it.sep) { popup.append(document.createElement('hr')); continue; }
    if (it.head) {
      const h = document.createElement('h4');
      h.textContent = it.head;
      popup.append(h);
      continue;
    }
    const b = document.createElement('button');
    b.className = it.on ? 'menu-item on' : 'menu-item';
    b.textContent = it.label;
    if (it.on) b.setAttribute('aria-pressed', 'true');
    if (it.title) b.title = it.title;
    b.disabled = !!it.disabled;
    b.addEventListener('click', () => { if (!it.keep) closePopups(); it.fn(); });
    popup.append(b);
  }
  placePopup(p);
}

// Under a toolbar button, at the top of the stage.
// Menus open just under their button, below the floating bar. A button folded into a compact group opens from that group's button.
let menuAnchor = null;
// A screen taller than wide (a tablet turned upright) stacks the tree above the graph, with the toolbar at the bottom.
const isPortrait = () => stage.clientHeight > stage.clientWidth * 1.05;
const barSide = () => (isPortrait() ? 'bottom' : prefs.barAt || 'top');
const under = (btn) => {
  const a = btn.offsetParent ? btn : menuAnchor || btn;
  const r = a.getBoundingClientRect(); const s = stage.getBoundingClientRect();
  const at = barSide();
  if (at === 'bottom') return { x: r.left - s.left, y: r.top - s.top - 6, up: true };
  if (at === 'left') return { x: r.right - s.left + 6, y: r.top - s.top };
  if (at === 'right') return { x: r.left - s.left - 6, y: r.top - s.top, back: true };
  return { x: r.left - s.left, y: r.bottom - s.top + 6 };
};

// ---- Tooltips and the status bar ----
// Anything with a title shows it in the status bar at once, and in a tip after the delay set in Settings. Titles move
// to data-tip on first hover so the browser's own slow tip doesn't show as well.
const tip = $('#tip');
document.body.append(tip);
const hint = $('#hint');
let tipKey = '';
let tipTimer = 0;
function setStatus(title, text) {
  if (!title) { hint.replaceChildren(); hint.hidden = true; return; }
  const b = document.createElement('b'); b.textContent = title;
  hint.replaceChildren(b, text ? ` ${text}` : '');
  hint.hidden = false;
}
// info: { title, text }; p: a point in the stage (graph), or { cx, cy } on the screen.
function hoverTip(info, p) {
  const key = info ? info.title + info.text : '';
  if (key === tipKey) return;
  tipKey = key;
  clearTimeout(tipTimer);
  tip.hidden = true;
  setStatus(info?.title, info?.text);
  if (!info || !prefs.tipOn) return;
  tipTimer = setTimeout(() => {
    tip.replaceChildren();
    const b = document.createElement('b');
    b.textContent = info.title;
    tip.append(b);
    if (info.text) tip.append(document.createElement('br'), info.text);
    tip.hidden = false;
    const s = stage.getBoundingClientRect(); const t = tip.getBoundingClientRect(); const ui = prefs.ui || 1;
    const x = p.cx ?? p.x + s.left; const y = p.cy ?? p.y + s.top;
    tip.style.left = `${Math.max(4, Math.min(innerWidth - t.width - 8, x + 14)) / ui}px`;
    tip.style.top = `${Math.max(4, Math.min(innerHeight - t.height - 8, y + 18)) / ui}px`;
  }, Math.max(0, +prefs.tipDelay || 0) * 1000);
}
stage.addEventListener('pointerleave', () => hoverTip(null));
const tipOf = (e) => e.title || e.dataset.tip || '';
document.addEventListener('pointerover', (e) => {
  if (e.pointerType === 'touch') return;
  const t = e.target.closest?.('[title], [data-tip]');
  if (!t || stage.contains(t) && !t.closest('.nav, #popup, #dials, #xfbar, #gizmo')) { if (!t) hoverTip(null); return; }
  if (t.title) { t.dataset.tip = t.title; t.removeAttribute('title'); }
  const text = tipOf(t); const name = t.getAttribute('aria-label') || '';
  // A title that starts with the button's name splits there: the name, then what it does.
  const cut = name && text.startsWith(name) ? text.slice(name.length).replace(/^[:.,]\s*/, '') : text;
  hoverTip({ title: name && cut !== text ? name : cut.split(/[:.]\s/)[0], text: name && cut !== text ? cut : cut.includes(': ') ? cut.slice(cut.indexOf(': ') + 2) : '' }, { cx: e.clientX, cy: e.clientY });
}, true);
document.addEventListener('pointerout', (e) => { if (e.target.closest?.('[data-tip]') && !e.relatedTarget?.closest?.('[data-tip]')) hoverTip(null); }, true);

function addMenu(p, wire = null) {
  const plugs = (s) => (wire.dir === 'out' ? kindFits(wire.kind, s) : kindFits(s.kind, wire.sock));
  const place = (type) => {
    const w = graph.toWorld(p.x, p.y);
    const n = newNode(type, w.x, w.y);
    if (type === 'Spline' && !wire) n.params.blendOffset = 0;
    if (wire) {
      const { inputs, outputs } = socketsOf(n);
      const s = (wire.dir === 'out' ? inputs : outputs).find(plugs);
      if (s) { if (wire.dir === 'out') connect(wire.node.id, wire.sock.k, n.id, s.k); else connect(n.id, s.k, wire.node.id, wire.sock.k); }
    }
    settleNew(n);
  };
  const item = (type) => ({ label: NODE_TYPES[type].title, title: NODE_TYPES[type].desc, fn: () => place(type) });
  // Value and Curve still open from older files; new ones come from a value's own variation and curve icons.
  menu(p, [item('Spline'), item('Mesh'), item('Growth'), { sep: true }, item('Mix')]);
}

const newNode = (type, x, y) => {
  const n = addNode(type, x, y);
  // Tabs start with the first one open, so the settings of a new node are one glance away.
  if (NODE_TYPES[type].tabs) n.tab = NODE_TYPES[type].tabs[0];
  // A new plant's canopy_mat is what new nodes wear until another material is picked.
  const plain = doc.graph.materials?.find((m) => m.name === 'canopy_mat');
  if (plain && 'material' in n.params && !n.params.material) n.params.material = plain.id;
  // Settings, System: every value that can vary starts with this much, for a more natural look from the start.
  if (+prefs.varyDefault > 0) {
    const vary = { ...n.params.vary };
    for (const p of NODE_TYPES[type].params) if (p.t === 'num' && p.to && !p.abs && !p.noVary && !p.int && !(p.k in vary)) vary[p.k] = +prefs.varyDefault;
    n.params.vary = vary;
  }
  return n;
};
const settleNew = (n) => {
  select([n.id]);
  ensureCutouts(doc.graph).finally(() => { changed({ layout: true }); commit(); });
};

// From the toolbar: onto the selected node when there is one, otherwise on its own.
function addFromBar(type) {
  const parent = primary();
  const r = stage.getBoundingClientRect();
  if (!parent) {
    const w = graph.toWorld(r.width * 0.25, r.height * 0.3);
    const n = newNode(type, w.x, w.y);
    // A Spline on its own is a trunk: its blend into the floor spreads evenly.
    if (type === 'Spline') n.params.blendOffset = 0;
    settleNew(n);
    return;
  }
  const siblings = doc.graph.links.filter((l) => l.from === parent.id).length;
  const n = newNode(type, parent.x + NODE_W + 110, parent.y + siblings * 70);
  connect(parent.id, 'children', n.id, 'parent');
  settleNew(n);
}

// A value's own menu: show its sockets, copy, paste and reset. On a value's variation or curve icon the same
// items work on that instead.
let clip = null;
function paramMenu(p, node, row, zone) {
  const { param, owner } = row;
  const k = param.k;
  const done = () => { changed({ layout: true }); commit(); };
  if (zone === 'var' || zone === 'curve') {
    const what = zone === 'var' ? 'variation' : 'curve';
    const key = zone === 'var' ? 'vary' : 'curves';
    // A curve is every level of it: this one and each parent's (k@id) and the whole plant's, copied and reset together.
    const mine = (x) => x === k || (zone === 'curve' && x.startsWith(`${k}@`));
    // A curve travels with its Length/Distribution choice (curveBy, same keys).
    const pick = (o) => Object.fromEntries(Object.entries(o || {}).filter(([x]) => mine(x)));
    const get = () => (zone === 'curve' ? { c: pick(owner.curves), b: pick(owner.curveBy) } : owner[key]?.[k]);
    const put = (v) => {
      if (zone === 'curve') {
        for (const [f, part] of [['curves', v?.c], ['curveBy', v?.b]]) {
          owner[f] = { ...owner[f] };
          for (const x of Object.keys(owner[f])) if (mine(x)) delete owner[f][x];
          Object.assign(owner[f], clone(part || {}));
        }
      } else {
        owner[key] = { ...owner[key] };
        if (v === undefined) delete owner[key][k]; else owner[key][k] = clone(v);
      }
      done();
    };
    // Pasted onto another value, each level keeps its scope under this value's name.
    const rename = (o) => Object.fromEntries(Object.entries(o || {}).map(([x, c]) => [k + x.slice(clip.k.length), c]));
    menu(p, [
      { label: `Copy ${what}`, fn: () => { clip = { what, k, v: clone(get()) }; } },
      { label: `Paste ${what}`, disabled: clip?.what !== what, fn: () => put(zone === 'curve' ? { c: rename(clip.v?.c), b: rename(clip.v?.b) } : clip.v) },
      { label: `Reset ${what}`, fn: () => put(undefined) },
    ]);
    return;
  }
  const exposed = node.exposed || [];
  const on = exposed.includes(k);
  const items = [];
  if (param.t === 'num' && owner === node.params) {
    items.push({
      label: on ? 'Hide its sockets' : 'Expose (show sockets)',
      title: 'An input on the left to drive this value from another node, and an output on the right to pass it on.',
      fn: () => {
        node.exposed = on ? exposed.filter((x) => x !== k) : [...exposed, k];
        // Wires to sockets that are gone go too; a value that always has its input keeps it.
        if (on) doc.graph.links = doc.graph.links.filter((l) => !((l.from === node.id && l.fromSock === `o:${k}`) || (!param.sock && l.to === node.id && l.toSock === `p:${k}`)));
        done();
      },
    }, { sep: true });
  }
  items.push(
    { label: 'Copy value', fn: () => { clip = { what: 'value', t: param.t, v: clone(owner[k]) }; } },
    { label: 'Paste value', disabled: !(clip?.what === 'value' && clip.t === param.t), fn: () => { owner[k] = clone(clip.v); done(); } },
    { label: 'Reset to default', fn: () => { owner[k] = clone(param.d); done(); } },
  );
  menu(p, items);
}

// A section heading's menu: copy, paste and reset every value under it at once, with their variation and curves.
// The copy is kept across reloads. Paste and reset reach every picked node that has the same section.
const SECTION_CLIP = 'canopy-section-clip';
let sectionClip = (() => { try { return JSON.parse(localStorage.getItem(SECTION_CLIP)); } catch { return null; } })();
function sectionMenu(p, node, key) {
  const keysOf = (n) => sectionParams(n.type, key).map((q) => q.k);
  const label = NODE_TYPES[node.type].params.find((q) => q.k === key)?.l || 'section';
  const targets = (doc.sel.has(node.id) ? selected() : [node]).filter((n) => keysOf(n).length);
  const fits = sectionClip?.key === key && targets.some((n) => keysOf(n).some((k) => k in sectionClip.v));
  const each = (fn, msg) => { for (const n of targets) fn(n); changed({ layout: true }); commit(); toast(msg); };
  const many = targets.length > 1 ? ` on ${targets.length} nodes` : '';
  menu(p, [
    {
      label: 'Copy section',
      title: 'Copy every value in this group, with their variation and curves.',
      fn: () => {
        sectionClip = { key, type: node.type, ...takeSection(node.params, keysOf(node)) };
        try { localStorage.setItem(SECTION_CLIP, JSON.stringify(sectionClip)); } catch { /* storage off: the copy still lasts this session */ }
        toast(`Copied ${label}.`);
      },
    },
    {
      label: 'Paste section',
      title: fits ? 'Put the copied values into this group.' : 'Copy this same group on a node first.',
      disabled: !fits,
      fn: () => each((n) => putSection(n.params, sectionClip, keysOf(n)), `Pasted ${label}${many}.`),
    },
    {
      label: 'Reset section',
      title: 'Put every value in this group back to its default.',
      fn: () => each((n) => resetSection(n.params, defaultParams(n.type), keysOf(n)), `Reset ${label}${many}.`),
    },
  ]);
}

function nodeMenu(p, node) {
  if (!doc.sel.has(node.id)) select([node.id]);
  menu(p, [
    { label: 'Rename', fn: () => ui.edit.rename(p, node) },
    { label: 'Frame in graph', fn: () => graph.frameNodes(selected(), graphRegion(), false, 1.25) },
    { label: 'Frame in 3D view', fn: () => { const b = view.boxOf([...doc.sel]); if (b) view.frameBox(b); else toast('This node has nothing in the 3D view yet.'); } },
    { label: node.on === false ? 'Turn on' : 'Turn off', fn: () => { for (const n of selected()) n.on = n.on === false; changed(); commit(); } },
    { label: 'Duplicate', fn: () => { select(duplicate([...doc.sel])); changed({ layout: true }); commit(); } },
    { label: 'Group', fn: groupSelected },
    { label: 'Save selected nodes…', fn: () => saveNodes(selected(), doc.graph.links) },
    { sep: true },
    { label: 'Delete', fn: () => { removeNodes([...doc.sel]); emit('selection'); changed({ layout: true }); commit(); } },
  ]);
}

// ---- Layout ----
const LAYOUTS = ['overlay', 'split', 'tree', 'graph'];
const READABLE_ZOOM = 0.45;
const NAV_W = 40;

let bake = null;
const gizmoEl = $('#gizmo');

function layout() {
  const r = stage.getBoundingClientRect();
  // Baking takes the whole stage for the 3D view, beside its panel.
  if (bake?.isOpen()) {
    // The panel starts under the top bar, so the bar's buttons stay in reach.
    const panel = $('#bake');
    panel.style.top = `${$('#bar').getBoundingClientRect().bottom / (+getComputedStyle(document.documentElement).getPropertyValue('--ui') || 1) + 6}px`;
    const pw = panel.getBoundingClientRect().width;
    stage.dataset.layout = 'tree';
    input?.setLayout('tree');
    graph.resize(0, 0, r.width, r.height);
    view.resize(0, 0, r.width - pw, r.height, 0);
    $('#nav3d').style.right = `${pw + 8}px`;
    placeGizmo();
    bake.placeFrame();
    return;
  }
  $('#nav3d').style.right = '';
  const free = r.width;
  const mode = prefs.layout;
  stage.dataset.layout = mode;
  input?.setLayout(mode);
  const portrait = isPortrait();
  // Turning the screen moves the graph's area, so the nodes are framed again in their new place.
  if (stage.hasAttribute('data-portrait') !== portrait && doc.graph.nodes.length) requestAnimationFrame(() => graph.frameNodes(doc.graph.nodes, graphRegion(), true, 0.9, READABLE_ZOOM));
  stage.toggleAttribute('data-portrait', portrait);
  if (document.body.dataset.bar !== barSide()) applyBar();
  const swap = !!prefs.swapViews && !portrait;
  const split = $('#splitter');
  if (portrait) {
    const top = mode === 'split' ? Math.round(r.height * prefs.splitAt) : r.height;
    if (mode === 'split') { view.resize(0, 0, free, top, 0); graph.resize(0, top, free, r.height - top); } else {
      graph.resize(0, 0, free, r.height);
      // Over the graph, the tree sits in the upper part, clear of the nodes below.
      view.resize(0, 0, free, r.height, 0, mode === 'overlay' ? -r.height * 0.22 : 0);
    }
    split.style.left = ''; split.style.top = `${top - 4}px`;
  } else if (mode === 'split') {
    const half = Math.round(free * prefs.splitAt);
    if (swap) { graph.resize(free - half, 0, half, r.height); view.resize(0, 0, free - half, r.height, 0); } else { graph.resize(0, 0, half, r.height); view.resize(half, 0, free - half, r.height, 0); }
  } else {
    graph.resize(0, 0, r.width, r.height);
    const bias = mode === 'overlay' && free > 700 ? (swap ? free * 0.32 : free * 0.68) - r.width / 2 : free / 2 - r.width / 2;
    view.resize(0, 0, r.width, r.height, bias);
  }
  for (const b of document.querySelectorAll('[data-layout-btn]')) b.setAttribute('aria-pressed', b.dataset.layoutBtn === mode);
  split.hidden = mode !== 'split';
  if (!portrait) { split.style.top = ''; split.style.left = `${Math.round(free * (swap ? 1 - prefs.splitAt : prefs.splitAt)) - 4}px`; }
  placeGizmo();
  placeNavs();
}

function placeGizmo() {
  const v = view.rect;
  gizmoEl.hidden = !prefs.gizmo || stage.dataset.layout === 'graph' || v.w < 260;
  // Clear of the 3D view's navigation icons on the right edge, and below the floating toolbar.
  const bar = $('#bar').getBoundingClientRect(); const s = stage.getBoundingClientRect();
  const below = barSide() === 'top' ? Math.max(0, bar.bottom - s.top) : 0;
  const onLeft = !!prefs.swapViews && !isPortrait();
  // In the 3D view's top corner, clear of a toolbar docked on that side.
  const x = onLeft ? v.x + 10 + (barSide() === 'left' ? bar.width + 6 : 0) : v.x + v.w - prefs.gizmoSize - 10 - (barSide() === 'right' ? bar.width + 6 : 0);
  Object.assign(gizmoEl.style, { left: `${x}px`, top: `${v.y + below + 10}px` });
  placeDials();
  placeNavs(); // the 3D icons line up under the gizmo and keep clear of it
}

// Fits the graph into the part of the stage the tree isn't using.
function graphRegion() {
  const r = stage.getBoundingClientRect();
  const free = r.width;
  // The left edge stays clear of the graph's navigation icons.
  const swap = !!prefs.swapViews;
  if (isPortrait()) {
    // In the graph's own coordinates: in Split its canvas already starts below the tree.
    const top = prefs.layout === 'overlay' ? r.height * 0.5 : 0;
    const h = (prefs.layout === 'split' ? r.height * (1 - prefs.splitAt) : r.height) - top - 56;
    return { x: NAV_W, y: top, w: free - NAV_W, h };
  }
  // A top bar floating over the stage covers its first rows, so the graph starts below it.
  const bar = $('#bar').getBoundingClientRect();
  const top = prefs.barAt === 'top' || !prefs.barAt ? Math.max(0, bar.bottom - r.top) : 0;
  const h = r.height - top;
  if (prefs.layout === 'overlay' && free > 700) return swap ? { x: free * 0.5, y: top, w: free * 0.5 - NAV_W, h } : { x: NAV_W, y: top, w: free * 0.5 - NAV_W, h };
  if (prefs.layout === 'split') return swap ? { x: free * (1 - prefs.splitAt), y: top, w: free * prefs.splitAt - NAV_W, h } : { x: NAV_W, y: top, w: free * prefs.splitAt - NAV_W, h };
  return { x: NAV_W, y: top, w: free - NAV_W, h };
}

// Full view (Shift+Tab): the plant alone, without bars and panels; again brings everything back as it was.
let zenFrom = null;
function toggleZen() {
  const on = !document.body.classList.contains('zen');
  document.body.classList.toggle('zen', on);
  if (on) { zenFrom = prefs.layout; if (prefs.layout !== 'tree') setLayout('tree'); toast('Full view. Shift+Tab brings the bars back.', 2000); } else if (zenFrom && zenFrom !== prefs.layout) setLayout(zenFrom);
  requestAnimationFrame(() => dispatchEvent(new Event('resize')));
}
function setLayout(mode) {
  prefs.layout = mode;
  savePrefs();
  layout();
  graph.frameNodes(doc.graph.nodes, graphRegion(), true, 0.9, READABLE_ZOOM);
}

// ---- Parts ----
const xfGizmo = new XfGizmo(view);
const life = makeLife();
const scanBake = makeScanBake({ view, toast: (m, ms) => toast(m, ms) });
const cards = makeCards({ view, toast: (m, ms) => toast(m, ms) });
const renderer = makeRender({ view, prefs, setPref: (k, v) => setPref(k, v), toast: (m) => toast(m), download: (u) => downloadImage(u), hide: () => [xfGizmo.helper] });
const ui = {
  gizmo: xfGizmo,
  xfMode: (m) => setXfMode(m),
  // The Draw tool's first stroke: a new Spline under the node it was drawn on (or on its own), drawn as a thin tube.
  // A drawn spline. With a picked node as the style, it is a sibling of that node: same mesh, materials, modifiers
  // and look, growing from the same parent, and every child of the picked node grows on it too (children take
  // several parents). Without one it is a plain spline under parentId.
  drawnSpline(parentId, stroke, styleId = null) {
    const parent = parentId && doc.graph.nodes.find((x) => x.id === parentId);
    const style = styleId && doc.graph.nodes.find((x) => x.id === styleId && x.type === 'Spline');
    const n = newNode('Spline', (style?.x ?? parent?.x ?? 0) + (style ? 30 : NODE_W + 110), (style?.y ?? parent?.y ?? 0) + 70);
    if (style) {
      const { strokes, inst, ...look } = structuredClone(style.params);
      Object.assign(n.params, look, { strokes: [stroke] });
      n.name = `${style.name} (drawn)`;
    } else {
      Object.assign(n.params, { strokes: [stroke], radius: parent ? Math.max(0.5, (+parent.params.radius || 4) * 0.4) : 4, blendOffset: parent ? 0.5 : 0 });
      // The bark of what it grows on (a tube's own material when that has leaves too).
      if (parent?.type === 'Spline') n.params.material = parent.params.tubeMaterial || parent.params.material;
      n.name = 'Drawn';
    }
    if (parent) connect(parent.id, 'children', n.id, 'parent');
    if (style) for (const l of doc.graph.links.filter((x) => x.from === style.id && x.fromSock === 'children')) connect(n.id, 'children', l.to, l.toSock);
    settleNew(n);
    return n;
  },
  onDrawStop() { press('pen', false); },
  status(zone) { $('#zone').textContent = zone === 'tree' ? 'Over the tree: scroll zooms the tree, right-drag pans it, middle-drag orbits' : 'Over the graph: scroll zooms the graph, right-drag pans it, middle-drag orbits the tree'; },
  addMenu, nodeMenu, paramMenu, sectionMenu, menu, toast, graphRegion, hoverTip,
  commandFor: (e) => commandFor(e, prefs),
  run: (id) => runCommand(id),
  hoverOpen: () => (prefs.hoverOpen ? prefs.hoverDelay : null),
  edit: makeEditors({ popup, placePopup, closePopups, menu, toast }),
  action: (act, node, p) => {
    if (act === 'mateditor') matEditor.open(node.params.material);
    if (act === 'uveditor') { uvEditor.open(node); return; }
    if (act === 'windpreset') {
      menu(p || { x: 200, y: 200 }, Object.entries(WIND_PRESETS).map(([name, v]) => ({ label: name, fn: () => { Object.assign(node.params, structuredClone(v)); changed({ layout: true }); commit(); toast(`Wind set for ${name}.`); } })));
      return;
    }
    if (act === 'growpreset') {
      menu(p || { x: 200, y: 200 }, Object.entries(GROWTH_PRESETS).map(([name, v]) => ({ label: name, fn: () => { Object.assign(node.params, v); changed({ layout: true }); commit(); toast(`Growth set for ${name}. Tune it from here.`); } })));
      return;
    }
    if (act !== 'atlas') return;
    const m = materialOf(doc.graph, node);
    if (!m) { toast('Pick a material first, on the Material tab.'); return; }
    editCutouts(m);
  },
  openMaterials: (id) => matEditor.open(id),
  navMap: () => prefs.navMap || 'canopy',
  // Tool windows stay open beside the work: they hold the keys only while they have the focus.
  modalOpen: () => packer.isOpen() || !welcomeEl.hidden || !!document.activeElement?.closest?.('#atlas, #materials, #settings'),
  save: () => saveFile(false),
  cycleLayout: () => setLayout(LAYOUTS[(LAYOUTS.indexOf(prefs.layout) + 1) % LAYOUTS.length]),
  setMode,
};

const input = attachInput(stage, graph, view, ui);
// The bar sits on the stage, which takes the pointer for the views; its buttons keep their own presses.
for (const ev of ['pointerdown', 'pointerup', 'pointermove', 'wheel', 'contextmenu']) $('#xfbar').addEventListener(ev, (e) => e.stopPropagation());
for (const b of document.querySelectorAll('[data-xf-scope]')) b.addEventListener('click', () => { xfGizmo.setScope(b.dataset.xfScope); for (const o of document.querySelectorAll('[data-xf-scope]')) o.setAttribute('aria-pressed', o === b); });
document.querySelector('[data-xf-reset]')?.addEventListener('click', () => { if (!xfGizmo.reset()) toast('Nothing to reset: the picked entities have no edit for this tool.'); });
const setXfMode = (m) => { xfGizmo.setMode(m); for (const o of document.querySelectorAll('[data-xf]')) o.setAttribute('aria-pressed', o.dataset.xf === m); };
for (const b of document.querySelectorAll('[data-xf]')) b.addEventListener('click', () => setXfMode(b.dataset.xf));
// For touch screens, where there is no Delete key.
$('[data-xf-remove]').addEventListener('click', () => { if (!xfGizmo.removePicked()) toast('Click an entity in the 3D view first (shift-click or drag a box for more).'); });
const seedPresets = makeSeedPresets({ view, toast, thumb: () => renderer.image({ thumb: true }), exportBatch: (items, each) => openExport(view, toast, { items, each }) });
// Color boxes everywhere open the app's own color popup beside them.
takeOverColorInputs();
const canopy = { doc, graph, view, xf: xfGizmo, rebuild: () => changed({ layout: true }) }; // lets automated checks and the console read and rebuild the editor's state
window.canopy = canopy;

async function addImage(file) {
  const id = `img:${Date.now().toString(36)}`;
  doc.assets[id] = { name: file.name, url: await readDataUrl(file), path: pathOf(file) };
  return id;
}

const atlas = new AtlasEditor($('#atlas'), {
  toast,
  onClose: () => matEditor.dock(false),
  onMaterial: (m) => { if (matEditor.isOpen()) matEditor.open(m.id); },
});
// The cutout editor opens beside the material editor, both on the same material.
const editCutouts = (m) => { matEditor.open(m.id); matEditor.dock(true); atlas.open(m); };
const matEditor = new MaterialEditor($('#materials'), {
  toast,
  mapNames: () => prefs.mapNames || {},
  editCutouts: (m) => editCutouts(m),
});
canopy.atlas = atlas;
const gizmo = new ViewGizmo(gizmoEl, view);
// The color popup's eyedropper reads the 3D view right after drawing it, as WebGL clears its pixels once shown.
view.canvas.renderNow = () => view.renderer.render(view.scene, view.ortho ? view.oCam : view.camera);
bake = new BakePanel($('#bake'), $('#bake-frame'), {
  view, toast,
  enter: (on) => { view.setOrtho(on); stage.toggleAttribute('data-bake', on); layout(); },
});
view.onCamera = () => { gizmo.draw(); bake.viewMoved(); };
const packer = new TexturePacker($('#packer'), {
  toast, view,
  // tool: 'edit' opens the cutout's points in 2D, 'shape3d' (the default) in 3D.
  editShape: (matId, cutId, tool) => { const m = doc.graph.materials?.find((x) => x.id === matId); if (!m) return; matEditor.open(m.id); matEditor.dock(true); atlas.openOn(m, cutId, tool); },
});
Object.assign(canopy, { bake, packer });
const uvEditor = makeUvEditor({ editCutouts: (m) => editCutouts(m) });

// ---- Settings ----
const SCENE_KEYS = ['sceneEnv', 'sceneBg', 'envRot', 'toneMap', 'sunPower', 'sunColor', 'skyLight', 'shadowRes'];
function applyPref(k) {
  const v = prefs[k];
  const root = document.documentElement.style;
  if (k === 'shadows') view.setShadows(v);
  if (k === 'snap') graph.snap = v;
  if (k === 'graphDim') stage.style.setProperty('--graph-dim', v);
  if (k === 'ui') root.setProperty('--ui', v);
  if (k === 'text') { root.setProperty('--text', v); setTextScale(v); graph.invalidate(); }
  if (k === 'navAt') stage.dataset.nav = v;
  if (k === 'theme' || k === 'customThemes') { setGraphPalette(applyTheme(themeOf(prefs))); doc.layoutVersion++; graph.invalidate(); placeDials(); }
  if (k === 'grid') { graph.showGrid = v; graph.invalidate(); }
  if (k === 'glow') stage.dataset.glow = v ? 'on' : 'off';
  if (k === 'gizmo') placeGizmo();
  if (k === 'units' || k === 'unitLen') { setUnits(prefs.units, prefs.unitLen); prefs.unitLen = lengthUnit(); savePrefs(); doc.layoutVersion++; graph.invalidate(); showScale(); }
  if (k === 'figures') showScale();
  if (k === 'statusOn' || k === 'statusSize') { document.body.toggleAttribute('data-nostatus', !prefs.statusOn); root.setProperty('--foot-k', prefs.statusOn ? prefs.statusSize : 0); layout(); }
  if (k === 'barW' || k === 'barRows' || k === 'barFold') applyBarSize();
  if (k === 'scaleShow') showScale();
  if (k === 'windMin' || k === 'windMax' || k === 'gustFreq' || k === 'windSpeed' || k === 'windDir') applyGust();
  if (k === 'backupMin') backups.setInterval(v);
  if (k === 'undoSteps') setHistoryLimit(v);
  if (k === 'varShow') { graph.varBox = v === 'box'; doc.layoutVersion++; graph.invalidate(); }
  if (k === 'fadeStrength') stage.style.setProperty('--fade', v);
  if (k === 'exposure' || k === 'envLight') view.setLook(prefs.exposure, prefs.envLight);
  if (SCENE_KEYS.includes(k) || (k === 'sunYaw' && prefs.sceneEnv === 'sky')) view.setScene(prefs);
  if (k === 'fadeOn' || k === 'fadeSize') placeFade();
  if (k === 'ui' || k === 'layout' || k === 'splitAt') layout();
  if (k === 'focus') applyFocus();
  if (k === 'toolGroups' || k === 'toolHidden' || k === 'groupLast') applyToolbar();
  if (k === 'wireColor' || k === 'wireOpacity') view.setWireLook(prefs.wireColor, prefs.wireOpacity);
  if (k === 'gizmoSize') { gizmo.resize(v); placeGizmo(); }
  if (k === 'dials' || k === 'dialSize' || k === 'windDir') placeDials();
  if (k === 'sunYaw') { view.setSunYaw(v); placeDials(); }
  if (k === 'navY2d' || k === 'navY3d' || k === 'navWall2d' || k === 'navWall3d') placeNavs();
  if (k === 'barAt') applyBar();
  if (k === 'xfBox') xfGizmo.boxMode = v;
  if (k === 'swapViews') { layout(); graph.frameNodes(doc.graph.nodes, graphRegion(), true, 0.9, READABLE_ZOOM); }
  if (k.startsWith('ground')) view.setGround({ on: prefs.groundOn, color: prefs.groundColor, opacity: prefs.groundOpacity, size: prefs.groundSize, shadow: prefs.groundShadow, grid: prefs.groundGrid });
  if (k === 'aiBridge') { if (v) startBridge(aiApi()); else stopBridge(); }
  if (k === 'backupOn') { if (v) startBackups(); else { backups.stop(); press('backup', false); } }
  if (k === 'projectDir') window.canopyApp?.setProjectDir?.(cleanFolder(v));
}
function setPref(k, v) { prefs[k] = v; savePrefs(); applyPref(k); }
const applyGust = () => view.setGust({ min: prefs.windMin, max: prefs.windMax, freq: prefs.gustFreq, speed: prefs.windSpeed, dir: prefs.windDir });
let scaleOn = false;
const showScale = () => view.setScale(scaleOn ? prefs.scaleShow : 'off', `${prefs.units}:${prefs.unitLen}`, prefs.figures);

// The graph fades out around the plant so branches stay readable over it.
const fade = $('#fade');
function placeFade() {
  const b = prefs.fadeOn && prefs.layout === 'overlay' ? view.plantScreen() : null;
  fade.hidden = !b;
  if (!b) return;
  const rx = Math.max(60, ((b.x1 - b.x0) / 2) * prefs.fadeSize * 1.3);
  const ry = Math.max(60, ((b.y1 - b.y0) / 2) * prefs.fadeSize * 1.2);
  const cx = (b.x0 + b.x1) / 2; const cy = (b.y0 + b.y1) / 2;
  Object.assign(fade.style, { left: `${cx - rx}px`, top: `${cy - ry}px`, width: `${rx * 2}px`, height: `${ry * 2}px` });
}
view.onRender = placeFade;

// ---- Icons that move the views, for touch and pen ----
const NAV = {
  'g-pan': (dx, dy) => graph.panBy(dx, dy),
  'g-zoom': (dx, dy) => { const r = stage.getBoundingClientRect(); graph.zoomAt(r.width * 0.3, r.height / 2, Math.exp(-dy * 0.006)); },
  'v-pan': (dx, dy) => view.panBy(dx, dy),
  'v-orbit': (dx, dy) => view.orbitBy(dx, dy),
  'v-zoom': (dx, dy) => { const { x, y, w, h } = view.rect; view.zoomAt(x + w / 2, y + h / 2, Math.exp(dy * 0.006)); },
};
const NAV_TAP = {
  'g-focus': () => setPref('focus', prefs.focus === 'graph' ? 'auto' : 'graph'),
  'v-focus': () => setPref('focus', prefs.focus === 'tree' ? 'auto' : 'tree'),
  'g-zoom': () => NAV['g-zoom'](0, -40),
  'v-zoom': () => NAV['v-zoom'](0, -40),
  'g-frame': () => graph.frameNodes(doc.graph.nodes, graphRegion(), false, 0.9, READABLE_ZOOM),
  'v-frame': () => view.frameAll(),
};
for (const b of document.querySelectorAll('[data-nav]')) {
  const kind = b.dataset.nav;
  let last = null; let moved = 0;
  b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); last = e; moved = 0; });
  b.addEventListener('pointermove', (e) => {
    if (!last) return;
    moved += Math.abs(e.clientX - last.clientX) + Math.abs(e.clientY - last.clientY);
    NAV[kind]?.(e.clientX - last.clientX, e.clientY - last.clientY);
    last = e;
  });
  const end = () => { if (last && moved < 6) NAV_TAP[kind]?.(); last = null; };
  b.addEventListener('pointerup', end);
  b.addEventListener('pointercancel', () => { last = null; });
}
for (const nav of document.querySelectorAll('.nav')) {
  for (const ev of ['pointerdown', 'pointerup', 'pointermove', 'wheel', 'contextmenu']) nav.addEventListener(ev, (e) => e.stopPropagation());
}

// One layer in front: the other then moves only by its icons.
function applyFocus() {
  stage.dataset.focus = prefs.focus;
  input.setFocus(prefs.focus);
  $('[data-nav=g-focus]').setAttribute('aria-pressed', prefs.focus === 'graph');
  $('[data-nav=v-focus]').setAttribute('aria-pressed', prefs.focus === 'tree');
}

// The navigation boxes dock to a wall by the grip on top: their own view's side wall, or the top or bottom wall
// within their own view's half (lying flat there). They never cross to the other view's side.
const homeSide = (which) => ((which === '2d') !== !!prefs.swapViews ? 'left' : 'right');
function navDivide() { return prefs.layout === 'split' ? (prefs.swapViews ? 1 - prefs.splitAt : prefs.splitAt) : 0.5; }
function navSpot(which) {
  // Upright: the tree's icons on the right of the upper part, the graph's on the left of the lower part.
  // Each set stays in its own half and can sit on either side wall.
  if (isPortrait()) {
    const d = prefs.layout === 'split' ? prefs.splitAt : 0.5;
    const [lo, hi] = which === '3d' ? [0, d] : [d, 1];
    const at = prefs[`navPY${which}`];
    return { wall: prefs[`navPW${which}`] || (which === '3d' ? 'right' : 'left'), at: lo + (hi - lo) * (at ?? 0.5), side: 'any' };
  }
  const side = homeSide(which);
  let wall = prefs[`navWall${which}`] || side;
  if ((wall === 'left' || wall === 'right') && wall !== side) wall = side;
  return { wall, at: prefs[`navY${which}`], side };
}
function placeNavs() {
  const s = stage.getBoundingClientRect(); const bar = $('#bar').getBoundingClientRect(); const ui = prefs.ui || 1;
  for (const which of ['2d', '3d']) {
    const n = $(`#nav${which}`);
    if (which === '3d' && bake?.isOpen()) continue;
    const { wall, at, side } = navSpot(which);
    n.dataset.wall = wall;
    // Clear of the toolbar when it's docked on the same wall.
    const gap = (barSide() === wall ? ((wall === 'left' || wall === 'right') ? bar.width : (wall === 'top' ? bar.bottom - s.top : s.bottom - bar.top)) / ui : 0) + 8;
    const st = { left: 'auto', right: 'auto', top: 'auto', bottom: 'auto', transform: '' };
    if (wall === 'left' || wall === 'right') {
      st[wall] = `${gap}px`;
      if (at == null) Object.assign(st, { top: '', bottom: '', transform: '' }); else Object.assign(st, { top: `${at * 100}%`, transform: 'translateY(-50%)' });
      if (which === '3d' && !gizmoEl.hidden) {
        // On the gizmo's wall, centred under the gizmo and dials, so the three read as one column.
        const g = gizmoEl.getBoundingClientRect(); const cx = g.left + g.width / 2; const nw = n.getBoundingClientRect().width;
        if ((wall === 'left') === (cx < s.left + s.width / 2)) st[wall] = `${Math.max(gap * ui, (wall === 'left' ? cx - s.left : s.right - cx) - nw / 2) / ui}px`;
      }
    } else {
      st[wall] = `${gap}px`;
      const d = navDivide(); const lo = side === 'left' ? 0 : d; const hi = side === 'left' ? d : 1;
      Object.assign(st, { left: `${(lo + (hi - lo) * (at ?? 0.5)) * 100}%`, transform: 'translateX(-50%)' });
    }
    Object.assign(n.style, st);
    keepNavClear(n, wall);
  }
}
// Near a corner the box would hang off the stage or sit under the toolbar, gizmo or dials, where its grips can't
// be caught: pushed clear (upright boxes up or down, flat ones sideways) and kept a margin inside the stage.
function keepNavClear(n, wall) {
  const s = stage.getBoundingClientRect(); const ui = prefs.ui || 1; const m = 8;
  const r = n.getBoundingClientRect(); if (!r.width) return;
  const { width: w, height: h } = r; let x = r.left; let y = r.top;
  const flat = wall === 'top' || wall === 'bottom';
  const blocks = [$('#bar'), gizmoEl, dialsEl].filter((e) => e.offsetWidth).map((e) => e.getBoundingClientRect());
  const inStage = () => { x = Math.max(s.left + m, Math.min(s.right - m - w, x)); y = Math.max(s.top + m, Math.min(s.bottom - m - h, y)); };
  inStage();
  for (let pass = 0; pass < 3; pass++) {
    for (const b of blocks) {
      if (!(x < b.right && x + w > b.left && y < b.bottom && y + h > b.top)) continue;
      if (flat) x = (b.left + b.right) / 2 < s.left + s.width / 2 ? b.right + m : b.left - m - w;
      else y = (b.top + b.bottom) / 2 < s.top + s.height / 2 ? b.bottom + m : b.top - m - h;
    }
    inStage();
  }
  if (Math.abs(x - r.left) > 0.5 || Math.abs(y - r.top) > 0.5) Object.assign(n.style, { left: `${(x - s.left) / ui}px`, top: `${(y - s.top) / ui}px`, right: 'auto', bottom: 'auto', transform: 'none' });
}
for (const which of ['2d', '3d']) {
  const n = $(`#nav${which}`);
  // A grip at both ends, so one can always be caught whichever corner the box sits in.
  n.append(n.querySelector('.nav-grip').cloneNode());
  for (const grip of n.querySelectorAll('.nav-grip')) {
    grip.title = 'Drag to dock these icons on another wall';
    let drag = null;
    grip.addEventListener('pointerdown', (e) => { e.stopPropagation(); grip.setPointerCapture(e.pointerId); const b = n.getBoundingClientRect(); drag = { dx: e.clientX - b.left, dy: e.clientY - b.top }; n.classList.add('dragging'); });
    grip.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const s = stage.getBoundingClientRect(); const ui = prefs.ui || 1;
      // Kept a margin inside the stage, so a grip can always be caught again.
      const b = n.getBoundingClientRect(); const m = 8;
      const x = Math.max(m, Math.min(s.width - b.width - m, e.clientX - s.left - drag.dx)); const y = Math.max(m, Math.min(s.height - b.height - m, e.clientY - s.top - drag.dy));
      Object.assign(n.style, { left: `${x / ui}px`, top: `${y / ui}px`, right: 'auto', bottom: 'auto', transform: '' });
    });
    grip.addEventListener('pointerup', (e) => {
      if (!drag) return;
      drag = null; n.classList.remove('dragging');
      const s = stage.getBoundingClientRect();
      const x = Math.max(0, Math.min(s.width, e.clientX - s.left)); const y = Math.max(0, Math.min(s.height, e.clientY - s.top));
      if (isPortrait()) {
        const dv = prefs.layout === 'split' ? prefs.splitAt : 0.5;
        const [lo, hi] = which === '3d' ? [0, dv] : [dv, 1];
        prefs[`navPW${which}`] = x < s.width / 2 ? 'left' : 'right';
        prefs[`navPY${which}`] = Math.max(0.1, Math.min(0.9, (y / s.height - lo) / (hi - lo)));
      } else {
        const d = dockAt(x, y, s.width, s.height, homeSide(which), navDivide());
        prefs[`navWall${which}`] = d.wall; prefs[`navY${which}`] = d.at;
      }
      savePrefs(); placeNavs();
    });
  }
}

// The toolbar docks on any edge of the window by its grip: along the top or bottom, or standing on the left or right.
{
  const barEl = $('#bar');
  const grip = document.createElement('div'); grip.className = 'bar-grip'; grip.title = 'Drag to dock the toolbar on another edge'; grip.setAttribute('aria-hidden', 'true');
  barEl.prepend(grip);
  let drag = false;
  grip.addEventListener('pointerdown', (e) => { grip.setPointerCapture(e.pointerId); drag = true; barEl.classList.add('dragging'); });
  grip.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const ui = prefs.ui || 1;
    Object.assign(barEl.style, { left: `${e.clientX / ui}px`, top: `${e.clientY / ui}px`, right: 'auto', bottom: 'auto', transform: 'translate(-12px, -50%)' });
  });
  grip.addEventListener('pointerup', (e) => {
    if (!drag) return;
    drag = false; barEl.classList.remove('dragging');
    barEl.style.cssText = '';
    const w = innerWidth; const h = innerHeight;
    const walls = { top: e.clientY, bottom: h - e.clientY, left: e.clientX, right: w - e.clientX };
    setPref('barAt', Object.entries(walls).sort((a, b) => a[1] - b[1])[0][0]);
  });
}
const applyBar = () => { document.body.dataset.bar = barSide(); requestAnimationFrame(() => { placeGizmo(); placeNavs(); }); };
// In Split, the bar between the halves resizes them.
{
  const split = $('#splitter');
  let drag = false;
  split.addEventListener('pointerdown', (e) => { split.setPointerCapture(e.pointerId); drag = true; e.stopPropagation(); });
  split.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const r = stage.getBoundingClientRect();
    const f = isPortrait() ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
    prefs.splitAt = Math.max(0.15, Math.min(0.85, prefs.swapViews && !isPortrait() ? 1 - f : f));
    layout();
  });
  split.addEventListener('pointerup', () => { if (drag) savePrefs(); drag = false; });
}

// Toolbar groups can be full, folded into one button with a list, or hidden. They start folded, with adding nodes
// left open and the update and wind buttons out of the way (updates are automatic).
const GROUP_START = { make: 'full', vary: 'full', tools: 'full', update: 'hidden', wind: 'hidden' };
const groupMode = (k) => prefs.toolGroups?.[k] || GROUP_START[k] || 'compact';
// Each button can also be left out on its own (Settings, Toolbar). A folded group's button does the last thing
// picked from it shows on it; clicking it opens the list.
const toolKey = (b) => b.dataset.act || b.dataset.layoutBtn || b.dataset.shade || b.dataset.mode || b.getAttribute('aria-label');
const toolsOf = (g) => [...g.querySelectorAll(':scope > button:not(.group-more), :scope > a')];
const hoverMenu = {
  t: 0, from: null,
  leave() { setTimeout(() => { if (this.from && !popup.matches(':hover') && !this.from.matches(':hover')) { this.from = null; closePopups(); } }, 350); },
};
popup.addEventListener('pointerleave', () => hoverMenu.leave());
function applyToolbar() {
  for (const g of document.querySelectorAll('#bar .group[data-group]')) {
    const mode = groupMode(g.dataset.group);
    for (const b of toolsOf(g)) b.hidden = !!prefs.toolHidden?.[toolKey(b)];
    const shown = toolsOf(g).filter((b) => !b.hidden);
    g.hidden = mode === 'hidden' || !shown.length;
    g.classList.toggle('compact', mode === 'compact');
    let more = g.querySelector(':scope > .group-more');
    if (mode !== 'compact' || !shown.length) continue;
    if (!more) {
      more = document.createElement('button');
      more.className = 'group-more';
      more.setAttribute('aria-haspopup', 'menu');
      const list = () => {
        menuAnchor = more;
        menu(under(more), toolsOf(g).filter((b) => !b.hidden).map((b) => ({
          label: b.getAttribute('aria-label') || b.title, on: b.getAttribute('aria-pressed') === 'true',
          fn: () => { setPref('groupLast', { ...prefs.groupLast, [g.dataset.group]: toolKey(b) }); b.click(); },
        })));
      };
      more.addEventListener('click', (e) => { e.stopPropagation(); list(); });
      // Hover to open (Settings, Navigation): resting on a folded group opens its list; leaving both closes it.
      more.addEventListener('pointerenter', (e) => {
        if (!prefs.hoverOpen || e.pointerType === 'touch') return;
        clearTimeout(hoverMenu.t);
        hoverMenu.t = setTimeout(() => { list(); hoverMenu.from = more; }, prefs.hoverDelay * 1000);
      });
      more.addEventListener('pointerleave', () => { clearTimeout(hoverMenu.t); hoverMenu.leave(); });
      g.prepend(more);
    }
    const last = shown.find((b) => toolKey(b) === prefs.groupLast?.[g.dataset.group]) || shown[0];
    more.title = g.dataset.label;
    more.setAttribute('aria-label', more.title);
    more.innerHTML = `${last.querySelector('svg').outerHTML}<span class="caret">▾</span>`;
  }
}

// The light and wind dials: click the middle to switch one on or off, drag the dot around the ring to turn it.
const dialsEl = $('#dials');
let sunOn = true;
const dialOn = (kind) => (kind === 'sun' ? sunOn : $('[data-act=wind]').getAttribute('aria-pressed') === 'true');
function drawDial(c, kind, deg) {
  const S = prefs.dialSize; const r = Math.min(devicePixelRatio || 1, 2);
  c.width = c.height = S * r; c.style.width = c.style.height = `${S}px`;
  const g = c.getContext('2d'); g.scale(r, r);
  const R = S / 2 - 6; const a = ((deg - 90) * Math.PI) / 180;
  const css = getComputedStyle(document.documentElement);
  g.fillStyle = css.getPropertyValue('--bar-bg') || 'rgba(20, 27, 18, .78)'; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 1, 0, 7); g.fill();
  g.strokeStyle = css.getPropertyValue('--line') || 'rgba(255, 255, 255, .35)'; g.lineWidth = 1.5; g.beginPath(); g.arc(S / 2, S / 2, R, 0, 7); g.stroke();
  const on = dialOn(kind);
  g.strokeStyle = kind === 'sun' ? '#ffd04d' : '#8fd3ff'; g.fillStyle = g.strokeStyle; g.lineWidth = 1.6; g.lineCap = 'round';
  g.globalAlpha = on ? 1 : 0.35;
  const k = S / 48; const cx = S / 2; const cy = S / 2;
  g.beginPath();
  if (kind === 'sun') {
    g.arc(cx, cy, 5 * k, 0, 7); g.stroke();
    g.beginPath();
    for (let i = 0; i < 8; i++) { const b = (i / 8) * Math.PI * 2; g.moveTo(cx + Math.cos(b) * 8 * k, cy + Math.sin(b) * 8 * k); g.lineTo(cx + Math.cos(b) * 11 * k, cy + Math.sin(b) * 11 * k); }
  } else {
    // Three wavy lines.
    for (const [y, w] of [[-5, 16], [0, 18], [5, 12]]) {
      for (let i = 0; i <= 12; i++) { const x = cx - 9 * k + (w * k * i) / 12; const yy = cy + y * k + Math.sin((i / 12) * Math.PI * 2) * 1.6 * k; if (i) g.lineTo(x, yy); else g.moveTo(x, yy); }
    }
  }
  g.stroke();
  g.globalAlpha = 1;
  g.beginPath(); g.arc(cx + Math.cos(a) * R, cy + Math.sin(a) * R, 4.5, 0, 7); g.fill();
}
function placeDials() {
  dialsEl.hidden = !prefs.dials || gizmoEl.hidden;
  if (dialsEl.hidden) return;
  drawDial($('[data-dial=sun]'), 'sun', prefs.sunYaw);
  drawDial($('[data-dial=wind]'), 'wind', prefs.windDir);
  // A column centered under the gizmo.
  dialsEl.style.width = `${prefs.gizmoSize}px`;
  Object.assign(dialsEl.style, { left: gizmoEl.style.left, top: `${parseFloat(gizmoEl.style.top) + prefs.gizmoSize + 8}px` });
}
for (const c of dialsEl.querySelectorAll('canvas')) {
  let drag = false;
  const turn = (e) => {
    const b = c.getBoundingClientRect();
    const deg = ((Math.atan2(e.clientY - b.top - b.height / 2, e.clientX - b.left - b.width / 2) * 180) / Math.PI + 90 + 360) % 360;
    prefs[c.dataset.dial === 'sun' ? 'sunYaw' : 'windDir'] = Math.round(deg);
    if (c.dataset.dial === 'sun') view.setSunYaw(prefs.sunYaw); else applyGust();
    placeDials();
  };
  c.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    const b = c.getBoundingClientRect();
    // The middle switches it; anywhere on the ring turns it.
    if (Math.hypot(e.clientX - b.left - b.width / 2, e.clientY - b.top - b.height / 2) < b.width * 0.28) {
      if (c.dataset.dial === 'sun') { sunOn = !sunOn; view.setSunOn(sunOn); } else actions.wind($('[data-act=wind]'));
      placeDials();
      return;
    }
    c.setPointerCapture(e.pointerId); drag = true; turn(e);
  });
  c.addEventListener('pointermove', (e) => { if (drag) turn(e); });
  c.addEventListener('pointerup', () => { if (drag) savePrefs(); drag = false; });
  c.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
}

// The ruler button under the dials stays out of the 3D view's own dragging.
for (const b of document.querySelectorAll('#dials .dial-btn')) b.addEventListener('pointerdown', (e) => e.stopPropagation());

const settingsEl = $('#settings');
const closeSettings = () => { settingsEl.hidden = true; };
settingsEl.querySelector('[data-close]').addEventListener('click', closeSettings);
settingsEl.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSettings(); e.stopPropagation(); });

// 'lines' shows only the splines, like one more shading; picking a shading goes back to 'mesh'.
function setMode(mode) {
  view.setMode(mode);
  prefs.splines = mode === 'lines';
  savePrefs();
  for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', b.dataset.mode === mode);
  for (const b of document.querySelectorAll('[data-shade]')) b.setAttribute('aria-pressed', mode !== 'lines' && b.dataset.shade === prefs.shading);
}

function setShading(mode) {
  prefs.shading = mode;
  savePrefs();
  view.setShading(mode);
  if (view.mode === 'lines') setMode('mesh');
  for (const b of document.querySelectorAll('[data-shade]')) b.setAttribute('aria-pressed', b.dataset.shade === mode);
}

// The LOD button reads LOD1, LOD2... and lights up while the view is not at LOD0. Cards baked for this plant come
// after the last LOD (at doc.lods), shown in the plant's place.
function showLod() {
  const cards = bakedCards();
  doc.viewLod = Math.min(doc.viewLod, doc.lods - (cards ? 0 : 1));
  const b = $('[data-act=lod]'); const n = doc.viewLod;
  b.textContent = n ? `LOD${n}` : 'LOD';
  b.setAttribute('aria-pressed', n > 0);
  view.showCards(cards && n === doc.lods ? cards : null);
}
document.addEventListener('canopy:cards-baked', showLod);

const press = (act, on) => $(`[data-act=${act}]`).setAttribute('aria-pressed', on);

// ---- Backups ----
// Every few minutes while the plant changes: the PC app writes to Documents/Canopy/Backups, the tablet to its
// Documents/Canopy/Backups, and a browser downloads them (after asking once) or keeps them in the browser.
let savedOnce = false;
async function writeBackup(when, body) {
  const file = backupName(savedOnce, safeName(doc.name), when);
  if (window.canopyApp) return window.canopyApp.backup(when, body, safeName(doc.name));
  if (await writeTablet(`Backups/${file}`, body)) return true;
  if (prefs.webBackup === 'ask') {
    const pick = await ask('Backups', `Every ${prefs.backupMin} minutes, Canopy can download a backup of your plant to your Downloads folder, or keep them in this browser.`, [['keep', 'Keep in browser'], ['download', 'Download']]);
    if (!pick) return false;
    setPref('webBackup', pick);
  }
  if (prefs.webBackup === 'download') downloadText(file, body); else await storeBackup(safeName(doc.name), when, body);
  return true;
}
const backups = makeBackups({ text: documentText, write: writeBackup, toast });
function startBackups() { backups.start(prefs.backupMin); press('backup', true); }

// A small question with buttons: resolves to the picked key, or null when closed.
function ask(title, text, buttons) {
  const box = $('#ask');
  box.querySelector('h2').textContent = title;
  box.querySelector('p').textContent = text;
  const row = box.querySelector('.row-buttons');
  row.replaceChildren();
  box.hidden = false;
  return new Promise((done) => {
    const finish = (v) => { box.hidden = true; done(v); };
    const close = document.createElement('button'); close.className = 'wide'; close.textContent = 'Not now';
    close.addEventListener('click', () => finish(null));
    row.append(close);
    buttons.forEach(([k, l], i) => { const b = document.createElement('button'); b.className = `wide${i === buttons.length - 1 ? ' primary' : ''}`; b.textContent = l; b.addEventListener('click', () => finish(k)); row.append(b); });
  });
}

// The commands AI control offers, on the live document.
let ai = null;
function aiApi() {
  ai ||= makeApi({
    doc, NODE_TYPES, defaultParams, addNode, connect, removeNodes, changed, commit, newMaterial,
    loadGraph: (g, name) => { openGraph(g, name); },
    renderImage: (size) => view.renderImage(size),
  });
  return ai;
}
// ---- Events ----
on('graph', () => graph.invalidate());
// The touch Delete button shows while a node or a wire is picked, since fingers have no Delete key.
on('selection', () => { graph.invalidate(); view.highlight(); });
on('result', (res) => {
  renderer.refresh();
  view.apply(res);
  scanBake.refresh();
  const s = res.stats;
  $('#stats').textContent = `${s.lines.toLocaleString('en')} lines · ${s.tris.toLocaleString('en')} triangles · ${s.ms} ms${s.draft ? ' · draft' : ''}${doc.viewLod ? ` · showing LOD${doc.viewLod}` : ''}`;
  const warn = $('#warn');
  warn.hidden = !res.warnings.length;
  warn.textContent = res.warnings[0] || '';
  warn.title = res.warnings.join('\n');
  $('#building').hidden = true;
  $('[data-act=manual]').classList.remove('stale');
});
on('result', showLod);
on('build-start', () => { $('#building').hidden = false; });
on('build-error', (msg) => { $('#building').hidden = true; toast(`The tree could not be built: ${String(msg).split('\n')[0]}`, 6000); });
on('stale', () => $('[data-act=manual]').classList.add('stale'));
// Switching a Spline to Cutout needs its atlas read before there is anything to build.
on('params', ({ node, key }) => {
  if (key !== 'meshType') return;
  // A cutout leaf needs a material with a leaf texture: an existing one if there is one, otherwise a new one.
  const kinds = String(node.params.meshType).split('+');
  if (kinds.includes('cutout') && !materialOf(doc.graph, node)?.texture?.startsWith?.('atlas:') && !materialOf(doc.graph, node)?.cutouts?.length) {
    const leafy = (doc.graph.materials || []).find((m) => m.cutouts?.length || String(m.texture).startsWith('atlas:'));
    const m = leafy || newMaterial('Leaves');
    if (!leafy) (doc.graph.materials ||= []).push(m);
    // A tube kept beside the cutouts keeps the bark it had.
    if (kinds.includes('tube') && !node.params.tubeMaterial) node.params.tubeMaterial = node.params.material;
    node.params.material = m.id;
    node.params.cutoutPick = null;
    // Nothing from the samples comes along: the new material waits for the person's own leaf image.
    if (!leafy) { setTimeout(() => matEditor.open(m.id), 0); toast('Load a leaf image into the Color slot, then make its cutouts.', 5000); }
  }
  changed({ layout: true }); commit();
});

// Exactly one of the two update buttons is lit, so it's clear which mode is on.
function showUpdateMode() {
  const manual = !!doc.graph.settings?.manual;
  $('[data-act=auto]').setAttribute('aria-pressed', !manual);
  $('[data-act=manual]').setAttribute('aria-pressed', manual);
}
on('document', () => {
  $('#doc-name').value = doc.name;
  showUpdateMode();
});

const saveNow = () => autosave().catch((e) => { console.error(e); toast('Automatic saving failed. Save the file by hand to keep your work.'); });
setAutosaver(saveNow);
// A tablet can close a backgrounded app at any moment, so don't wait for the delay.
document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });

async function openGraph(g, name, assets) {
  if (assets) doc.assets = assets;
  await ensureCutouts(g);
  // Every plant opens at the startup angle and graph placement, then is framed.
  view.resetView(); graph.resetView();
  view.fitNext = true;
  loadGraph(g, name);
  // Cards baked for the plant before are not this one's.
  showLod();
  // Connectors moved to the node headers, so plants without a saved left-to-right layout get one.
  if (!doc.graph.settings.layoutV) {
    graph.tidy();
    doc.graph.settings.layoutV = 2;
    resetHistory();
  }
  // Layouts read the graph, so frame only after it is in place.
  graph.frameNodes(doc.graph.nodes, graphRegion(), true, 0.9, READABLE_ZOOM);
}

const okToReplace = () => !hasEdits() || confirm('Replace the current plant? Your unsaved changes will be lost.');
// The plant is kept through an update (it is saved automatically); only the Undo history goes.
const okToLeave = () => !hasEdits() || confirm('Canopy restarts to update. Your plant is kept, but Undo can’t go back past this. Go ahead?');
const library = makeLibrary({ openSample: (s) => openSample(s), toast: (m, ms) => toast(m, ms) });
const held = new Set();
window.addEventListener('keyup', (e) => held.delete(e.key.toLowerCase()), true);
window.addEventListener('blur', () => held.clear());
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  const all = e.ctrlKey && e.shiftKey && e.altKey;
  if (k !== 'enter') { held.add(k); if (all && k === 'd') { e.preventDefault(); e.stopPropagation(); } return; }
  if (!all || !held.has('d')) return;
  e.preventDefault(); e.stopPropagation();
  setPref('devMode', !prefs.devMode);
  if (!prefs.devMode && prefs.aiBridge) setPref('aiBridge', false);
  toast(prefs.devMode ? 'Developer settings on.' : 'Developer settings off.');
}, true);
document.addEventListener('canopy:check-update', () => checkForUpdate({ manual: true, toast, okToLeave }));

// Samples are .canopy files in the samples folder, each with its own textures and a thumbnail, listed in its
// index.json and shown in the Library, so they can be replaced without a new build. A new file starts empty.
async function openSample(s) {
  if (!okToReplace()) return;
  try {
    const d = parseDocument(await readSample(s.file));
    // The name is edited in the toolbar, so a new plant opens at once.
    const title = s.name;
    const g = d.graph || { nodes: d.nodes, links: d.links, groups: [], settings: {} };
    await ensureCutouts(g, { fill: true });
    forgetFile(); savedOnce = false;
    openGraph(g, title, d.assets || {});
  } catch (e) { toast(`That sample could not be opened: ${e.message}`, 5000); }
}

async function startFresh() {
  if (!okToReplace()) return;
  // The name is edited in the toolbar, so a new plant opens at once.
  const title = 'Untitled';
  forgetFile(); savedOnce = false;
  openGraph({ nodes: [], links: [], groups: [], materials: [newMaterial('canopy_mat', { color: '#5f9a35' })], settings: { seed: 1 } }, title, {});
  toast('Empty. Use the Spline and Mesh icons on top, or press Space, to add your first node.');
}

async function openFile() {
  const f = await pickFile('.canopy,.zip,application/json,application/zip');
  if (!f || !okToReplace()) return;
  try {
    const d = await readDocumentFile(f);
    forgetFile(); window.canopyApp?.setCurrent?.(pathOf(f)); savedOnce = true;
    await openGraph(d.graph || { nodes: d.nodes, links: d.links, groups: [], settings: {} }, f.name.replace(/\.\w+$/, '') || d.name, { ...doc.assets, ...d.assets });
    missingPictures(d); noteVersion(d);
  } catch (e) { toast(e.message, 5000); }
}
// After a file opens: pictures that weren't found, and a note when another Canopy version made it.
const noteVersion = (d) => { const t = versionNote(d); if (t) setTimeout(() => toast(t, 7000), 1500); };
const missingPictures = (d) => { if (d.missingPictures) toast(`${d.missingPictures} texture${d.missingPictures > 1 ? 's were' : ' was'} not found where the file says. Load them again in the Material editor.`, 7000); };
// Saving keeps a small picture of the plant in the file.
// The PC app says what the file was called; the plant takes that name, so the two stay alike.
// Save writes over the open file; Save As (as = true) asks where.
const saveFile = (as = false) => saveDocument(prefs.texturesInFile, view.meshes.length ? renderer.image({ thumb: true }) : null, as).then((r) => {
  if (r) savedOnce = true;
  if (typeof r === 'string' && r.replace(/\.canopy$/i, '')) { doc.name = r.replace(/\.canopy$/i, ''); $('#doc-name').value = doc.name; }
  if (r) toast(typeof r === 'string' ? `Saved ${r}.` : 'Saved.', 1800);
  return r;
}).catch((e) => { console.error(e); toast(`The file could not be saved: ${e.message}`, 6000); });
// The PC app hands over a .canopy double-clicked in Explorer.
window.canopyApp?.onOpenFile?.(async ({ name, text, dir }) => {
  if (!okToReplace()) return;
  try {
    const d = await readDocumentText(text, dir);
    savedOnce = true;
    await openGraph(d.graph || { nodes: d.nodes, links: d.links, groups: [], settings: {} }, d.name || name.replace(/\.\w+$/, ''), d.assets || {});
    missingPictures(d); noteVersion(d);
  } catch (e) { toast(e.message, 5000); }
});

async function importNodes() {
  const f = await pickFile('.canopy,application/json');
  if (!f) return;
  try { mergeDocument(parseDocument(await f.text()), f.name); } catch (e) { toast(e.message, 5000); }
}
// Nodes of another file join this plant, with the materials and pictures they use.
function mergeDocument(d, fileName) {
  const nodes = d.graph?.nodes || d.nodes; const links = d.graph?.links || d.links;
  Object.assign(doc.assets, d.assets);
  const have = new Set((doc.graph.materials ||= []).map((m) => m.id));
  for (const m of d.graph?.materials || d.materials || []) if (!have.has(m.id)) doc.graph.materials.push(m);
  const w = graph.toWorld(stage.clientWidth * 0.3, stage.clientHeight * 0.3);
  const x0 = Math.min(...nodes.map((n) => n.x || 0)); const y0 = Math.min(...nodes.map((n) => n.y || 0));
  select(mergeNodes(nodes, links, w.x - x0, w.y - y0));
  changed({ layout: true });
  commit();
  toast(`Imported ${nodes.length} node${nodes.length === 1 ? '' : 's'} from ${fileName}.`, 2500);
}

// Import: one picker for everything Canopy reads, and what arrives decides what happens. A mesh becomes a Mesh
// node; cutouts a new material with them; a plant or node file joins this plant (or opens, into an empty scene).
const MESH_EXT = ['obj', 'fbx', 'glb', 'gltf'];
async function importAny() {
  const f = await pickFile('.canopy,.zip,.json,.obj,.fbx,.glb,.gltf,application/json,application/zip');
  if (!f) return;
  const ext = f.name.split('.').pop().toLowerCase();
  if (MESH_EXT.includes(ext)) { importMeshFile(f); return; }
  try {
    if (ext !== 'zip') {
      let raw = null;
      try { raw = JSON.parse(await f.text()); } catch { throw new Error('Canopy can import .canopy plants and nodes, cutouts (.json) and OBJ, FBX, GLB or glTF meshes.'); }
      if (raw?.kind === 'cutouts') { await importCutouts(raw, f.name); return; }
    }
    const d = await readDocumentFile(f);
    if (!doc.graph.nodes.length && d.graph) {
      forgetFile(); savedOnce = false;
      await openGraph(d.graph, f.name.replace(/\.\w+$/, '') || d.name, { ...doc.assets, ...d.assets });
      missingPictures(d); noteVersion(d);
    } else mergeDocument(d, f.name);
  } catch (e) { toast(e.message, 6000); }
}
// Cutouts from a file arrive as a new material holding them, open in the cutout editor.
async function importCutouts(data, fileName) {
  const m = newMaterial(fileName.replace(/\.\w+$/, '').replace(/[-_ ]?cutouts$/i, '') || 'Cutouts');
  (doc.graph.materials ||= []).push(m);
  const n = primary();
  if (n && 'material' in n.params && !n.params.material) n.params.material = m.id;
  changed({ layout: true }); commit();
  matEditor.open(m.id); matEditor.dock(true);
  await atlas.open(m);
  if (await atlas.importData(data)) toast(`Made the material ${m.name} with the cutouts. Pick it on a node's Material tab.`, 4000);
}

// A mesh arrives as a Scene object node, which can then be grown on, avoided, sliced with or filled.
async function importMeshFile(file) {
  const f = file || await pickFile('.obj,.fbx,.glb,.gltf');
  if (!f) return;
  try {
    const { texture, ...obj } = await importMesh(f);
    const r = stage.getBoundingClientRect();
    const w = graph.toWorld(r.width * 0.3, r.height * 0.3);
    const n = newNode('Mesh', w.x, w.y);
    n.params.shape = 'imported';
    n.params.obj = obj;
    n.name = f.name;
    // A picture that came with the mesh becomes its material.
    if (texture) {
      const id = `img:${Date.now().toString(36)}`;
      doc.assets[id] = { name: f.name, url: texture };
      const m = newMaterial(f.name.replace(/\.\w+$/, ''), { texture: id });
      (doc.graph.materials ||= []).push(m);
      n.params.material = m.id;
    }
    settleNew(n);
    toast(`Imported ${obj.v.length / 3} points as a Mesh node. Connect a Spline to grow things on it.`, 5000);
  } catch (e) { console.error(e); toast(e.message || 'That mesh could not be read.', 6000); }
}

const actions = {
  new: () => startFresh(),
  open: async (btn) => menu(under(btn), [
    { label: 'Canopy File…', fn: openFile },
    { label: 'Node File…', fn: importNodes },
    { label: 'View Library', fn: () => library.show() },
  ]),
  save: () => saveFile(false),
  saveAs: () => saveFile(true),
  import: importAny,
  cleanup: () => cleanup.open(),
  backup() {
    setPref('backupOn', !backups.running());
    toast(prefs.backupOn ? `Backups on: every ${prefs.backupMin} minutes while the plant changes.` : 'Backups are off.');
  },
  addSpline: () => addFromBar('Spline'),
  // A Growth tree: a Growth node that grows the trunk and branches (engine/growth.js), with a leaf Spline on them.
  addGrowth: () => {
    const w = graph.toWorld(stage.getBoundingClientRect().width * 0.25, stage.getBoundingClientRect().height * 0.3);
    const t = newNode('Growth', w.x, w.y);
    Object.assign(t.params, GROWTH_PRESETS.Birch, { blendOffset: 0 });
    t.name = 'Growth tree';
    const l = newNode('Spline', w.x + NODE_W + 110, w.y);
    Object.assign(l.params, { place: 'spline', start: 20, end: 100, density: 18, length: 7, meshType: 'leaf', width: 2.2, segMode: 'absolute', segCount: 6, tilt: 50 });
    l.name = 'Leaves';
    const bark = newMaterial('Growth bark', { color: '#8a7a68' }); const leaf = newMaterial('Growth leaves', { color: '#4f8a35' });
    (doc.graph.materials ||= []).push(bark, leaf);
    t.params.material = bark.id; l.params.material = leaf.id;
    connect(t.id, 'children', l.id, 'parent');
    settleNew(t);
    toast('A Growth tree: pick a species on its Growth tab, then steer it with the first few settings.', 5000);
  },
  materials: () => matEditor.open(primary()?.params?.material),
  cutouts: () => {
    const mats = (doc.graph.materials || []).filter((m) => m.texture);
    // A picked node's material opens even without a picture: its meshes are then drawn by hand.
    const m = (doc.graph.materials || []).find((x) => x.id === primary()?.params?.material) || mats.find((x) => x.cutouts?.length || !String(x.texture).startsWith('bark:')) || mats[0];
    if (m) editCutouts(m); else toast('No material has a picture yet. Make one in the material editor and load a leaf picture into its Color slot.', 5000);
  },
  bake: () => bake.open(),
  pack: () => packer.open(),
  uv: () => uvEditor.open(),
  addMesh: () => addFromBar('Mesh'),
  addMix: () => { const r = stage.getBoundingClientRect(); const w = graph.toWorld(r.width * 0.3, r.height * 0.4); settleNew(newNode('Mix', w.x, w.y)); },
  wind(btn) { const on = btn.getAttribute('aria-pressed') !== 'true'; press('wind', on); view.setWind(on); placeDials(); },
  scale(btn) { scaleOn = btn.getAttribute('aria-pressed') !== 'true'; press('scale', scaleOn); showScale(); },
  // Which LOD the 3D view shows, and how many the plant has (saved with it).
  lod(btn) {
    const r = btn.getBoundingClientRect(); const s = stage.getBoundingClientRect();
    const back = r.left - s.left > s.width / 2;
    // Stays open, so LODs can be stepped through and added in a row.
    const again = () => actions.lod(btn);
    const show = (n) => { doc.viewLod = n; showLod(); regenerate({ force: true }); again(); };
    const count = (n) => { doc.lods = n; showLod(); changed(); commit(); again(); };
    menu({ x: back ? r.left - s.left - 6 : r.right - s.left + 6, y: r.top - s.top, back }, [
      { head: 'Show in the 3D view' },
      ...Array.from({ length: doc.lods }, (_, i) => ({ label: `LOD${i}`, on: i === doc.viewLod, keep: true, fn: () => show(i) })),
      ...(bakedCards() ? [{ label: `LOD${doc.lods}: cards`, title: `${bakedCards().label}, from Cards bake. Bake again after changing the plant`, on: doc.viewLod === doc.lods, keep: true, fn: () => show(doc.lods) }] : []),
      { sep: true },
      { label: 'Add a LOD', disabled: doc.lods >= 8, keep: true, fn: () => count(doc.lods + 1) },
      { label: `Remove LOD${doc.lods - 1}`, disabled: doc.lods <= 1, keep: true, fn: () => count(doc.lods - 1) },
    ]);
  },
  export: () => openExport(view, toast),
  savePreset: () => seedPresets.save(),
  xform() {
    const on = !xfGizmo.on;
    xfGizmo.setOn(on); press('xform', on);
    $('#xfbar').hidden = !on;
    if (on && !xfGizmo.target) toast('Click a branch, leaf or mesh in the 3D view, or drag a box around several. Q transforms, W moves, E turns, R scales, Delete removes.', 6000);
  },
  pen() {
    if (input.state.draw?.pen) { input.stopDraw(); return; }
    // A picked Spline is the style: the drawing grows from its parent, looking like it. A picked Mesh is a surface
    // to draw on.
    const n = primary();
    if (n?.type === 'Spline') {
      const up = doc.graph.links.find((l) => l.to === n.id && l.toSock === 'parent');
      input.startPen(up?.from || null, n.id);
      toast(up ? `Draw from ${nodeById(up.from)?.name || 'the parent'}: the new lines look like ${n.name} and carry its children.` : `Draw anywhere: the new lines look like ${n.name} and carry its children.`, 4000);
    } else input.startPen(n?.type === 'Mesh' ? n.id : null);
    press('pen', true);
  },
  presets: () => seedPresets.open(),
  auto() {
    doc.graph.settings.manual = false;
    showUpdateMode();
    regenerate({ force: true });
    commit();
  },
  // In manual mode this button is also what rebuilds, so a second press updates the plant.
  manual() {
    if (doc.graph.settings.manual) { regenerate({ force: true }); return; }
    doc.graph.settings.manual = true;
    showUpdateMode();
    commit();
  },
  render: () => renderer.quick(),
  renderSettings: () => renderer.open(),
  scanBake: () => scanBake.open(),
  cards: () => cards.open(),
  life: () => life.open(),
  undo, redo,
  help: (b) => menu(under(b), [
    { label: 'Help', title: 'The node reference and guide', fn: () => open('./docs/index.html', '_blank', 'noopener') },
    { label: 'Welcome page', fn: () => showWelcome() },
    { label: 'GitHub Page', title: 'Canopy on GitHub', fn: () => open('https://github.com/7bajwa/Canopy', '_blank', 'noopener') },
    { sep: true },
    { label: 'Report a bug', title: 'Tell us what went wrong (on GitHub)', fn: () => issue('bug.yml') },
    { label: 'Feature request', title: 'Ask for something new (on GitHub)', fn: () => issue('feature.yml') },
    { label: 'Request a plant', title: 'Ask for a plant for the library (on GitHub)', fn: () => issue('plant.yml') },
  ]),
  prefs: () => openSettings(settingsEl, prefs, setPref, { resetLayout, status: setStatus }),
  seed() {
    doc.graph.settings.seed = Math.floor(Math.random() * 99999);
    regenerate();
    commit();
  },
};

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b) { closePopups(); count(b.dataset.act); actions[b.dataset.act](b); return; }
  const m = e.target.closest('[data-mode]');
  if (m) { setMode('lines'); return; }
  const s = e.target.closest('[data-shade]');
  if (s) { setShading(s.dataset.shade); return; }
  const l = e.target.closest('[data-layout-btn]');
  if (l) setLayout(l.dataset.layoutBtn);
});

$('#doc-name').addEventListener('change', (e) => { doc.name = e.target.value || 'Untitled'; changed({ rebuild: false }); });
// The name's width: drag its grip; dragged right down it hides, and a double-click shows or hides it. Kept in prefs.
{
  const box = $('#doc-name'); const grip = $('#doc-grip');
  const show = (w) => { box.classList.toggle('gone', !w); box.style.flexBasis = w ? `${w}px` : ''; box.style.minWidth = w ? '0' : ''; };
  show(prefs.nameW ?? 150);
  let from = null;
  grip.addEventListener('pointerdown', (e) => { from = [e.clientX, prefs.nameW ?? 150]; grip.setPointerCapture(e.pointerId); });
  grip.addEventListener('pointermove', (e) => {
    if (!from) return;
    const w = Math.round(Math.min(600, from[1] + (e.clientX - from[0]) / (prefs.ui || 1)));
    prefs.nameW = w < 30 ? 0 : Math.max(40, w); show(prefs.nameW);
  });
  grip.addEventListener('pointerup', () => { if (from) savePrefs(); from = null; });
  grip.addEventListener('dblclick', () => { prefs.nameW = prefs.nameW === 0 ? 150 : 0; show(prefs.nameW); savePrefs(); });
}

// ---- Commands by name: shortcuts and the Shortcuts tab run these ----
function stepTab(d) {
  const n = primary(); const tabs = n && NODE_TYPES[n.type].tabs;
  if (!tabs?.length) return;
  n.tab = tabs[(tabs.indexOf(n.tab) + d + tabs.length) % tabs.length];
  changed({ layout: true, rebuild: false });
}
function runCommand(id) {
  count(id);
  const lay = { layoutOverlay: 'overlay', layoutSplit: 'split', layoutTree: 'tree', layoutGraph: 'graph' }[id];
  if (lay) { setLayout(lay); return; }
  const extra = {
    library: () => library.show(), toolbar: () => setPref('barFold', !prefs.barFold), welcome: () => showWelcome(),
    nextTab: () => stepTab(1), prevTab: () => stepTab(-1), open: openFile, zen: toggleZen,
    docs: () => open('./docs/index.html', '_blank', 'noopener'),
  }[id];
  if (extra) { extra(); return; }
  closePopups();
  actions[id]?.(document.querySelector(`[data-act="${id}"]`));
}

// ---- Welcome ----
function showWelcome() {
  welcomeEl.querySelector('[data-w-start]').checked = prefs.welcome !== false;
  // The first time only: usage counts stay off unless ticked here (or later in Settings, System, Privacy).
  welcomeEl.querySelector('[data-w-privacy]').hidden = !!prefs.privacyAsked;
  // Saved before the question existed (the old default was on): off until ticked.
  if (!prefs.privacyAsked && prefs.stats) setPref('stats', false);
  welcomeEl.querySelector('[data-w-stats]').checked = !!prefs.stats;
  welcomeEl.hidden = false;
}
const closeWelcome = () => { welcomeEl.hidden = true; if (!prefs.privacyAsked) setPref('privacyAsked', true); };
welcomeEl.querySelector('[data-w-stats]').addEventListener('change', (e) => setPref('stats', e.target.checked));
welcomeEl.querySelector('[data-close]').addEventListener('click', closeWelcome);
welcomeEl.addEventListener('pointerdown', (e) => { if (e.target === welcomeEl) closeWelcome(); });
welcomeEl.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeWelcome(); e.stopPropagation(); });
welcomeEl.querySelector('[data-w-start]').addEventListener('change', (e) => setPref('welcome', e.target.checked));
for (const b of welcomeEl.querySelectorAll('[data-w]')) b.addEventListener('click', () => { closeWelcome(); ({ new: startFresh, library: () => library.show(), open: openFile })[b.dataset.w](); });
for (const a of welcomeEl.querySelectorAll('a')) a.addEventListener('click', closeWelcome);

// ---- Toolbar: fold into the leaf, scroll when it doesn't fit, resize for length and rows ----
const toolsEl = barEl.querySelector('.tools');
function applyBarSize() {
  barEl.classList.toggle('folded', !!prefs.barFold);
  barEl.querySelector('[data-fold]').setAttribute('aria-expanded', !prefs.barFold);
  const side = barSide() === 'left' || barSide() === 'right';
  barEl.style.setProperty('--bar-len', prefs.barW ? `${prefs.barW}px` : '');
  barEl.dataset.rows = Math.max(1, prefs.barRows || 1);
  barEl.classList.toggle('sized', !!prefs.barW || prefs.barRows > 1);
  barEl.classList.toggle('side', side);
  requestAnimationFrame(() => { placeGizmo(); placeNavs(); });
}
barEl.querySelector('[data-fold]').addEventListener('click', () => setPref('barFold', !prefs.barFold));
// The wheel scrolls the icons along the bar; a drag on them scrolls too, and doesn't press the button it started on.
toolsEl.addEventListener('wheel', (e) => {
  const side = barEl.classList.contains('side');
  const room = side ? toolsEl.scrollHeight > toolsEl.clientHeight : toolsEl.scrollWidth > toolsEl.clientWidth;
  if (!room) return;
  e.preventDefault();
  if (side) toolsEl.scrollTop += e.deltaY + e.deltaX; else toolsEl.scrollLeft += e.deltaY + e.deltaX;
}, { passive: false });
{
  let from = null; let moved = false;
  toolsEl.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' && e.button) return; from = { x: e.clientX, y: e.clientY, l: toolsEl.scrollLeft, t: toolsEl.scrollTop, id: e.pointerId }; moved = false; });
  toolsEl.addEventListener('pointermove', (e) => {
    if (!from || from.id !== e.pointerId) return;
    const dx = e.clientX - from.x; const dy = e.clientY - from.y;
    if (!moved && Math.hypot(dx, dy) < 8) return;
    if (!moved) { moved = true; toolsEl.setPointerCapture(e.pointerId); }
    toolsEl.scrollLeft = from.l - dx; toolsEl.scrollTop = from.t - dy;
  });
  const end = () => { from = null; };
  toolsEl.addEventListener('pointerup', end); toolsEl.addEventListener('pointercancel', end);
  toolsEl.addEventListener('click', (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
}
{
  const size = barEl.querySelector('.bar-size');
  let from = null;
  size.addEventListener('pointerdown', (e) => { e.stopPropagation(); size.setPointerCapture(e.pointerId); from = { x: e.clientX, y: e.clientY, w: (barEl.classList.contains('side') ? barEl.getBoundingClientRect().height : barEl.getBoundingClientRect().width) / (prefs.ui || 1), rows: prefs.barRows || 1 }; });
  size.addEventListener('pointermove', (e) => {
    if (!from) return;
    const ui = prefs.ui || 1; const side = barEl.classList.contains('side');
    const along = (side ? e.clientY - from.y : e.clientX - from.x) / ui;
    const across = ((side ? e.clientX - from.x : e.clientY - from.y) / ui) * (barSide() === 'bottom' || barSide() === 'right' ? -1 : 1);
    // A centered bar grows both ways, so its end moves half as far as its length.
    prefs.barW = Math.round(Math.max(120, from.w + (side ? along * 2 : along * 2)));
    prefs.barRows = Math.max(1, Math.min(4, from.rows + Math.round(across / 38)));
    applyBarSize();
  });
  size.addEventListener('pointerup', () => { if (from) savePrefs(); from = null; });
  size.addEventListener('dblclick', () => { setPref('barW', null); setPref('barRows', 1); });
}

// ---- Windows that move and resize ----
movable(settingsEl.querySelector('.settings-card'), settingsEl.querySelector('h2'), 'settings');
movable($('#materials .settings-card'), $('#materials h2'), 'materials');
movable($('#atlas .atlas-card'), $('#atlas .atlas-top'), 'cutouts');
movable(welcomeEl.querySelector('.settings-card'), welcomeEl.querySelector('.welcome-head'), 'welcome');
movable($('#bake'), $('#bake h2'), 'bake');
// Tool windows can go out into windows of their own (another monitor) on a desktop; tablets keep them inside.
if (!window.Capacitor?.isNativePlatform?.() && !matchMedia('(pointer: coarse)').matches) {
  for (const [sec, close, title] of [[$('#materials'), () => matEditor.close(), 'Canopy: Materials'], [$('#atlas'), () => atlas.close(), 'Canopy: Cutout editor'], [settingsEl, closeSettings, 'Canopy: Settings']]) {
    const b = document.createElement('button'); b.className = 'win-pop'; b.textContent = '⧉';
    b.title = 'Open in a window of its own (for another monitor); again puts it back'; b.setAttribute('aria-label', 'Pop out');
    b.addEventListener('click', () => { if (!popOut(sec, { title, onOpen: (w) => { takeOverColorInputs(w.document); palmGuard(w.document, palmOn); } }) && sec.ownerDocument === document && !sec.dataset.dockBack) toast('The window could not open; allow popups for Canopy.'); });
    sec.querySelector('.win-x').before(b);
    // Closed from its own window's title bar: tidy up as its ✕ would.
    sec.addEventListener('popin', () => { if (sec.hidden) close(); });
  }
}
// A popup with a title (the curve editor and other value editors) moves by it, and the wide ones resize.
{
  let grab = null;
  popup.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('#popup > h4:first-child');
    // Not from its ✕: capturing the press on the title took the click away from the button.
    if (!h || e.target.closest('button')) return;
    const r = popup.getBoundingClientRect(); grab = { dx: e.clientX - r.left, dy: e.clientY - r.top }; h.setPointerCapture(e.pointerId);
  });
  popup.addEventListener('pointermove', (e) => {
    if (!grab) return;
    const s = stage.getBoundingClientRect(); const ui = prefs.ui || 1;
    popup.style.left = `${Math.max(0, Math.min(s.width - 60, e.clientX - s.left - grab.dx)) / ui}px`;
    popup.style.top = `${Math.max(0, Math.min(s.height - 30, e.clientY - s.top - grab.dy)) / ui}px`;
  });
  popup.addEventListener('pointerup', () => { grab = null; });
  // Titled popups get a ✕ too.
  new MutationObserver(() => {
    const h = popup.querySelector(':scope > h4:first-child');
    if (!h || h.querySelector('.win-x')) return;
    const x = document.createElement('button'); x.className = 'win-x'; x.textContent = '✕'; x.title = 'Close'; x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', () => closePopups());
    h.append(x);
  }).observe(popup, { childList: true });
  let t = 0;
  new ResizeObserver(() => {
    if (!popup.classList.contains('wide-pop') || !popup.style.width) return;
    clearTimeout(t); t = setTimeout(() => { prefs.win = { ...prefs.win, curve: { w: popup.offsetWidth } }; savePrefs(); }, 300);
  }).observe(popup);
  new MutationObserver(() => {
    if (popup.classList.contains('wide-pop') && prefs.win?.curve?.w) popup.style.width = `${prefs.win.curve.w}px`;
    else if (!popup.classList.contains('wide-pop')) popup.style.width = '';
  }).observe(popup, { attributes: true, attributeFilter: ['class'] });
}
// Everything back where it starts: windows, bars, the split and the scales.
function resetLayout() {
  resetWindows();
  for (const k of ['navY2d', 'navY3d', 'navWall2d', 'navWall3d', 'navPW2d', 'navPW3d', 'navPY2d', 'navPY3d']) prefs[k] = null;
  Object.assign(prefs, { barAt: 'top', barW: null, barRows: 1, barFold: false, splitAt: 0.5, nameW: 150 });
  savePrefs();
  setPref('ui', 1); setPref('text', 1);
  for (const k of ['barAt', 'barW', 'layout']) applyPref(k);
  for (const id of ['#bake', '#popup']) $(id).style.width = '';
  $('#doc-name').style.flexBasis = '150px';
  toast('The layout and scales are back to how they start.');
}

new ResizeObserver(layout).observe(stage);

// ---- Start ----
for (const k of ['snap', 'ui', 'text', 'varShow', 'graphDim', 'fadeStrength', 'exposure', 'sceneEnv', 'shadows', 'navAt', 'units', 'windDir', 'theme', 'grid', 'gizmo', 'focus', 'toolGroups', 'wireColor', 'gizmoSize', 'sunYaw', 'navY2d', 'groundOn', 'barAt', 'glow', 'undoSteps', 'xfBox', 'statusOn', 'barW', 'projectDir']) applyPref(k);
if (prefs.backupOn) startBackups();
startStats(() => prefs.stats !== false);
if (prefs.aiBridge) startBridge(aiApi());
// Wireframe was a look of its own before; Wiremesh shows the same edges.
setShading(prefs.shading === 'wireframe' ? 'wiremesh' : prefs.shading);
if (prefs.splines) setMode('lines');
ui.status('graph');
layout();

(async () => {
  let saved = null;
  try { saved = await loadAutosave(); } catch (e) { console.warn('No automatic save available', e); }
  if (saved?.graph?.nodes?.length) await openGraph(saved.graph, saved.name || 'Untitled', saved.assets || {});
  else { await openGraph({ nodes: [], links: [], groups: [], materials: [], settings: { seed: 1 } }, 'Untitled', {}); if (prefs.welcome === false) library.show(); }
  if (prefs.welcome !== false) showWelcome();
  resetHistory();
  $('#boot').remove();
  if (prefs.updateCheck) setTimeout(() => checkForUpdate({ auto: prefs.updateAuto, toast, okToLeave }), 4000);
  if (document.fonts?.ready) document.fonts.ready.then(() => graph.invalidate());
})();

// Installs for offline use on real sites; skipped on this computer so a stale cache can't hide changes.
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
