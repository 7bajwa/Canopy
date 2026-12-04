// The material editor: the scene's materials, their maps and colors, which nodes use them, and their cutouts.
import { doc, changed, commit, nodeById } from './doc.js';
import { NODE_TYPES } from '../graph/schema.js';
import { newMaterial, MATERIAL_FIELDS } from '../graph/materials.js';
import { el, numberField, selectField, checkField, gradientEditor } from './fields.js';
import { textureChoices, atlasChoices, hasAlpha, textureSource, atlasPixels, slotPixels } from './textures.js';
import { openImage } from './imageview.js';
import { makeMap, shrink } from '../leaf/imgops.js';
import { detectCutouts } from './detect.js';
import { materialPixels, detectOpts } from './atlas.js';
import { pickFiles, readDataUrl, pathOf } from './io.js';
import { sortMaps, MAP_LABELS } from './mapnames.js';
import { ADJUST, kindOfSlot, adjustPixels, isPlain, EDGE_ROUND } from '../leaf/mapadjust.js';
import { floatPanel } from './floatpanel.js';
import { curveEditor } from './curveedit.js';

// Every map but the diffuse and normal can read one channel of its image. The color box is what the slot is
// when no texture is in it, at the value that means "no effect".
const SLOTS = [
  { k: 'color', map: 'texture', l: 'Color', hint: 'The base color. With a texture in the slot the box is ignored; a leaf texture with opacity also gives the cutouts.' },
  { k: 'normalColor', map: 'normalMap', l: 'Normal' },
  { k: 'roughColor', map: 'roughMap', l: 'Roughness', ch: 'roughCh' },
  { k: 'aoColor', map: 'aoMap', l: 'AO', ch: 'aoCh', extra: ['aoAmount', 'Strength', { min: 0, max: 2 }] },
  { k: 'sssColor', map: 'sssMap', l: 'Subsurface', ch: 'sssCh' },
  { k: 'opacityColor', map: 'opacityMap', l: 'Opacity', ch: 'opacityCh' },
  { k: 'dispColor', map: 'dispMap', l: 'Displacement', ch: 'dispCh', hint: 'Height for a mesh Displacement modifier set to From material', extra: ['dispMid', 'Mid level', { min: 0, max: 1 }] },
];

// The Map settings each kind of map shows: [key, label, field options] or [key, label, 'check'].
const ADJUST_FIELDS = {
  color: [['hue', 'Hue', { min: -180, max: 180, unit: '°' }], ['saturation', 'Saturation', { min: -1, max: 1 }], ['brightness', 'Brightness', { min: -1, max: 1 }], ['contrast', 'Contrast', { min: -1, max: 1 }], ['gamma', 'Gamma', { min: 0.1, max: 4 }], ['black', 'Levels black', { min: 0, max: 1 }], ['white', 'Levels white', { min: 0, max: 1 }], ['invert', 'Invert', 'check']],
  gray: [['brightness', 'Brightness', { min: -1, max: 1 }], ['contrast', 'Contrast', { min: -1, max: 1 }], ['gamma', 'Gamma', { min: 0.1, max: 4 }], ['black', 'Levels black', { min: 0, max: 1 }], ['white', 'Levels white', { min: 0, max: 1 }], ['invert', 'Invert', 'check']],
  normal: [['strength', 'Strength', { min: 0, max: 4 }], ['invertG', 'Flip green (DirectX map)', 'check'], ['bump', 'The picture is a bump map', 'check'], ['bumpStrength', 'Bump strength', { min: 0, max: 20 }, 'bump'], ['fromColor', 'Detail from color (old)', { min: 0, max: 10 }, 'fromColor'], ['large', 'Large detail', { min: 0, max: 10 }], ['medium', 'Medium detail', { min: 0, max: 10 }], ['small', 'Small detail', { min: 0, max: 10 }], ['edge', 'Edge', { min: 0, max: 10 }], ['edgeWidth', 'Edge width', { min: 1, max: 64, unit: 'px' }], ['round', 'Puffiness', { min: 0, max: 10 }]],
  displace: [['black', 'Levels black', { min: 0, max: 1 }], ['white', 'Levels white', { min: 0, max: 1 }], ['gamma', 'Gamma', { min: 0.1, max: 4 }], ['clampLo', 'Clamp low', { min: 0, max: 1 }], ['clampHi', 'Clamp high', { min: 0, max: 1 }], ['invert', 'Invert', 'check'], ['blur', 'Blur', { min: 0, max: 16, int: true, unit: 'px' }]],
};
const TIPS = {
  large: "Broad bumps from the Color picture's light and dark areas",
  medium: 'Mid-size bumps from the Color picture, like veins',
  small: 'Fine grain from the Color picture',
  edge: "A rounded rim along the edges of the shape. The shape comes from the Opacity map, or the Color picture's alpha.",
  edgeWidth: 'How far in from the edge the rim reaches. The curve below sets its shape across that width.',
  round: 'A smooth dome over each shape, from the Opacity map (or the Color alpha). Flip green to turn it the other way.',
};
const CH_OF = { roughMap: 'roughCh', aoMap: 'aoCh', sssMap: 'sssCh', opacityMap: 'opacityCh', dispMap: 'dispCh' };

// Starting recipes for making a map from the Color picture (each can be changed and is kept on the material).
const GEN = {
  normalColor: { source: 'luminance', output: 'normal', strength: 2, blur: 1 },
  roughColor: { source: 'luminance', invert: true },
  aoColor: { source: 'luminance', output: 'ao', radius: 8, strength: 1 },
  sssColor: { source: 'luminance' },
  opacityColor: { source: 'colorkey', key: '#ffffff', tolerance: 0.15, softness: 0.08 },
};

const show = (canvas, img) => { canvas.width = img.width; canvas.height = img.height; canvas.getContext('2d').putImageData(new ImageData(img.data, img.width, img.height), 0, 0); };

export class MaterialEditor {
  constructor(root, deps) {
    this.root = root;
    this.deps = deps;
    this.body = root.querySelector('.settings-body');
    root.querySelector('[data-close]').addEventListener('click', () => this.close());
    root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && e.target.tagName !== 'INPUT') this.close(); e.stopPropagation(); });
  }

  isOpen() { return !this.root.hidden; }
  close() { this.root.hidden = true; this.dock(false); commit(); }

  get list() { return (doc.graph.materials ||= []); }

  open(id) {
    this.id = id && this.list.some((m) => m.id === id) ? id : this.list[0]?.id || null;
    this.root.hidden = false;
    this.render();
  }

  // A change to a material reaches every node that uses it, since they all point at the same one.
  put(m, k, v, draft = false) {
    m[k] = v;
    changed({ draft, layout: true });
    if (!draft) commit();
  }

  render() {
    const b = this.body;
    b.replaceChildren();
    const mats = this.list;
    const m = mats.find((x) => x.id === this.id);
    // Which material, plus making, copying and removing them.
    const head = el('div', 'mat-head');
    const pick = el('select');
    pick.setAttribute('aria-label', 'Material');
    if (!mats.length) { const o = el('option', '', 'No materials yet'); o.value = ''; pick.append(o); }
    for (const x of mats) { const o = el('option', '', x.name); o.value = x.id; pick.append(o); }
    pick.value = this.id || '';
    pick.addEventListener('change', () => { this.id = pick.value; this.render(); });
    const button = (text, label, fn) => { const e = el('button', 'mini', text); e.title = label; e.setAttribute('aria-label', label); e.addEventListener('click', fn); return e; };
    head.append(pick,
      button('New', 'New material', () => { const x = newMaterial(`Material ${mats.length + 1}`); mats.push(x); this.id = x.id; changed({ layout: true }); commit(); this.render(); }),
      button('Maps…', 'Load several pictures at once; each goes to its slot by the end of its name (_Albedo, _Normal, _Rough…)', () => m && this.loadMaps(m)),
      button('Copy', 'Duplicate this material', () => { if (!m) return; const x = { ...structuredClone(m), id: newMaterial('').id, name: `${m.name} copy` }; mats.push(x); this.id = x.id; changed({ layout: true }); commit(); this.render(); }),
      button('Delete', 'Delete this material', () => {
        if (!m) return;
        // Nodes that used it go back to plain gray rather than pointing at nothing.
        for (const n of doc.graph.nodes) { if (n.params?.material === m.id) n.params.material = null; if (n.params?.moreMaterials) n.params.moreMaterials = n.params.moreMaterials.map((x) => (x === m.id ? null : x)); }
        doc.graph.materials = mats.filter((x) => x !== m);
        this.id = doc.graph.materials[0]?.id || null;
        changed({ layout: true }); commit(); this.render();
      }));
    // Shaded sections: which material, its maps, its cutouts.
    const sec = (cls) => { const d = el('div', `mat-sec ${cls}`); b.append(d); return d; };
    const top = sec('mat-sec-top');
    top.append(head);
    if (!m) { b.append(el('p', 'empty', 'Make a material with New, then pick it on a node\'s Material tab.')); return; }

    const name = el('input', 'mat-name');
    name.value = m.name;
    name.setAttribute('aria-label', 'Material name');
    name.addEventListener('change', () => { this.put(m, 'name', name.value.trim() || 'Material'); this.render(); });
    top.append(name);

    const users = doc.graph.nodes.filter((n) => n.params?.material === m.id || n.params?.moreMaterials?.includes(m.id));
    top.append(el('p', 'mat-users', users.length ? `Used by ${users.map((n) => n.name || NODE_TYPES[n.type].title).join(', ')}` : 'Not used by any node yet.'));

    const maps = sec('mat-sec-maps');
    maps.append(el('h4', 'section', 'Maps'));
    for (const s of SLOTS) maps.append(this.slot(m, s));

    // The cutouts belong to the material's picture. They're made when asked, and new ones join the old.
    const cutSec = sec('mat-sec-cuts');
    cutSec.append(el('h4', 'section', 'Cutouts'));
    const cuts = m.cutouts || [];
    const list = el('div', 'mat-cuts');
    for (const c of cuts) list.append(el('span', 'mat-cut', `${c.name || c.id} · ${c.stats?.quads ? `${c.stats.quads} quads` : `${c.stats?.triangles ?? 0} tris`}`));
    if (!cuts.length) list.append(el('p', 'empty', 'No cutouts yet.'));
    cutSec.append(list);
    const row = el('div', 'row-buttons');
    const make = el('button', 'wide', 'Make cutouts');
    make.title = 'Find the leaves in the picture and add a cutout for each. Cutouts already here stay.';
    make.disabled = !m.texture;
    if (!m.texture) make.title = 'Needs a leaf picture in the Color slot. You can still draw cutouts by hand in Edit cutouts.';
    make.addEventListener('click', async () => {
      const img = await materialPixels(m);
      make.disabled = true; make.textContent = 'Finding…';
      const found = img ? await detectCutouts(img, detectOpts(m)).catch(() => []) : [];
      make.disabled = false; make.textContent = 'Make cutouts';
      if (!found.length) { this.deps.toast('No leaves found. Check the Opacity slot, or draw meshes in the cutout editor.'); return; }
      m.cutouts = [...cuts, ...found.map((c, i) => ({ ...c, name: `Leaf ${cuts.length + i + 1}` }))];
      changed({ layout: true }); commit();
      this.deps.toast(`Added ${found.length} cutout${found.length > 1 ? 's' : ''}.`);
      this.render();
    });
    const editBtn = el('button', 'wide primary', 'Edit cutouts');
    editBtn.addEventListener('click', () => this.deps.editCutouts(m));
    row.append(make, editBtn);
    cutSec.append(row);
  }

  // Beside the cutout editor the material editor moves to the left and stays usable.
  dock(on) { document.body.classList.toggle('mat-docked', on); }

  slot(m, s) {
    const row = el('div', 'mat-slot');
    const label = el('label', '', s.l);
    if (s.hint) label.title = s.hint;
    const color = el('input');
    color.type = 'color';
    color.value = m[s.k] ?? MATERIAL_FIELDS[s.k];
    color.setAttribute('aria-label', `${s.l} color`);
    color.disabled = !!m[s.map];
    color.title = m[s.map] ? 'A texture is in this slot, so the color isn\'t used.' : `${s.l} color`;
    color.addEventListener('input', () => this.put(m, s.k, color.value, true));
    color.addEventListener('change', () => this.put(m, s.k, color.value));
    const thumb = el('canvas', 'mat-thumb');
    thumb.width = thumb.height = 52;
    this.paintThumb(thumb, m[s.map], m.adjust?.[s.map]?.gen && this.adjOf(m, s));
    const tex = el('select', 'mat-tex');
    tex.setAttribute('aria-label', `${s.l} texture`);
    const add = (id, text) => { const o = el('option', '', text); o.value = id; tex.append(o); };
    add('', 'No texture');
    for (const [id, a] of Object.entries(doc.assets)) add(id, a.name);
    for (const [id, text] of [...(s.k === 'color' ? atlasChoices(m[s.map]) : []), ...textureChoices(m[s.map])]) add(id, text);
    add('__load', 'Load image…');
    tex.value = m[s.map] || '';
    const load = async () => {
      const files = await pickFiles('image/*');
      if (!files.length) return null;
      // Several pictures: each goes to the slot its name says, and one that says none goes here.
      if (files.length > 1) { await this.loadMaps(m, files, s.map); return m[s.map] || null; }
      const f = files[0];
      const id = `img:${Date.now().toString(36)}`;
      doc.assets[id] = { name: f.name, url: await readDataUrl(f), path: pathOf(f) };
      // On the PC the pictures beside it fill the empty slots, by their names.
      const path = doc.assets[id].path;
      if (path && window.canopyApp?.listPictures) setTimeout(() => this.findSiblings(m, path, s.map), 0);
      return id;
    };
    // Clicking the picture opens it large, with the same list to pick another.
    thumb.title = `${s.l} map: click to see it large and pick another`;
    thumb.style.cursor = 'zoom-in';
    thumb.addEventListener('click', () => openImage({
      title: `${s.l} map`, value: m[s.map], assets: doc.assets, load,
      choices: [...Object.entries(doc.assets).map(([id, a]) => [id, a.name]), ...(s.k === 'color' ? atlasChoices(m[s.map]) : []), ...textureChoices(m[s.map])],
      onPick: (id) => {
        if (id && ![...tex.options].some((o) => o.value === id)) { const o = el('option', '', doc.assets[id]?.name || id); o.value = id; tex.insertBefore(o, tex.lastChild); }
        tex.value = id || ''; tex.dispatchEvent(new Event('change'));
      },
    }));
    tex.addEventListener('change', async () => {
      let id = tex.value || null;
      if (id === '__load') {
        tex.value = m[s.map] || '';
        id = await load();
        if (!id) return;
      }
      // A separate opacity picture reads its alpha only when it has one; otherwise its red (any of R, G, B is the same gray).
      if (s.map === 'opacityMap' && id) m.opacityCh = id === m.texture || await hasAlpha(id, doc.assets) ? 'A' : 'R';
      // Another picture in a slot made from the Color picture ends the making.
      if (m.adjust?.[s.map]?.gen) m.adjust = { ...m.adjust, [s.map]: undefined };
      if (s.k === 'color') this.followColor(m, m.texture, id);
      this.put(m, s.map, id);
      if (s.k === 'color') {
        // A color texture with its own alpha is its opacity too, and a new texture means new cutouts.
        // The cutouts stay as they are; Make cutouts finds new ones when asked.
        if (id && !m.opacityMap && await hasAlpha(id, doc.assets)) { m.opacityMap = id; m.opacityCh = 'A'; this.deps.toast('This image has an alpha channel, so it is the Opacity map too.'); }
      }
      this.render();
    });
    row.append(label, color, thumb, tex);
    // The Color box can hold a gradient instead: along each line, or up the whole plant. With a picture in the
    // slot there is no gradient; it is turned on in the Color slot's ⚙ settings.
    const grad = s.k === 'color' && m.colorGrad?.length && !m.texture;
    if (grad) { color.disabled = true; color.title = 'The gradient below sets the color.'; }
    const live = !!m.adjust?.[s.map]?.gen;
    const p = el('button', 'mini gen-btn', '✎');
    p.title = m[s.map] ? `Paint on the ${s.l} picture` : `Paint a new ${s.l} picture`;
    p.setAttribute('aria-label', p.title);
    p.addEventListener('click', () => this.paint(m, s));
    row.append(p);
    if (s.k !== 'color') {
      const gen = el('button', 'mini gen-btn', '✦');
      gen.title = live ? `The ${s.l} map is made from the Color picture as it changes. Click for its settings.`
        : m.texture ? `Make the ${s.l} map from the Color picture` : 'Put a picture in the Color slot first, to make this map from it.';
      gen.setAttribute('aria-label', gen.title);
      gen.setAttribute('aria-pressed', live);
      gen.disabled = !m.texture && !live;
      gen.addEventListener('click', () => (live ? this.openAdjust(m, s) : this.openGen(m, s)));
      row.append(gen);
    }
    if (m[s.map] || s.k === 'color') {
      const set = el('button', 'mini map-set', '⚙');
      const on = !isPlain(kindOfSlot(s.map), m.adjust?.[s.map]) || !!grad;
      set.title = `${s.l} map settings${on ? ' (some are set)' : ''}: worked in when shown and exported, the picture stays as it is`;
      set.setAttribute('aria-label', `${s.l} map settings`); set.setAttribute('aria-pressed', on);
      set.addEventListener('click', () => this.openAdjust(m, s));
      row.append(set);
    }
    const wrap = el('div');
    wrap.append(row);
    if (grad) {
      const box = el('div', 'mat-grad');
      const ramp = el('div', 'grad-ramp');
      const paint = (stops) => { ramp.style.background = `linear-gradient(90deg, ${[...stops].sort((a, b) => a[0] - b[0]).map(([x, c]) => `${c} ${x * 100}%`).join(', ')})`; };
      paint(m.colorGrad);
      box.append(ramp, selectField('Along', m.colorGradBy || 'length', [['length', 'Each line, base to tip'], ['height', 'The plant, bottom to top']], (v) => this.put(m, 'colorGradBy', v)),
        gradientEditor(m.colorGrad, (st, d) => { paint(st); this.put(m, 'colorGrad', st, !!d); }, () => commit(), () => this.render()));
      wrap.append(box);
    }
    if (!s.extra || !m[s.map]) return wrap;
    wrap.append(numberField(s.extra[1], m[s.extra[0]] ?? MATERIAL_FIELDS[s.extra[0]], s.extra[2], (v, d) => this.put(m, s.extra[0], v, !!d)));
    return wrap;
  }

  // The fields of a recipe for making a map from the Color picture: a source (brightness, saturation, alpha or a
  // picked color), levels and filters, then what it becomes (as is, curvature, occlusion, or normals).
  // change(again): r changed, again = the list needs building anew; done: a change is finished.
  genList(r, s, change, done = () => {}) {
    const set = (k, again = false) => (v) => { r[k] = v; change(again); if (again) done(); };
    const num = (k, l, d, o) => numberField(l, r[k] ?? d, o, set(k), done);
    const list = [selectField('Source', r.source, [['luminance', 'Brightness'], ['saturation', 'Saturation'], ['alpha', 'Alpha'], ['colorkey', 'Color key']], set('source', true))];
    list[0].title = 'What of the Color picture the map is made from';
    if (r.source === 'colorkey') {
      const row = el('div', 'field');
      const key = el('input');
      key.type = 'color'; key.value = r.key || '#ffffff';
      key.setAttribute('aria-label', 'Color to cut away');
      key.addEventListener('input', () => { r.key = key.value; change(false); });
      key.addEventListener('change', () => done());
      row.append(el('label', '', 'Cut color'), key);
      list.push(row, num('tolerance', 'Tolerance', 0.15, { min: 0, max: 1 }), num('softness', 'Softness', 0.08, { min: 0, max: 1 }));
    }
    list.push(
      num('brightness', 'Brightness', 0, { min: -1, max: 1 }), num('contrast', 'Contrast', 0, { min: -1, max: 0.95 }),
      num('black', 'Levels black', 0, { min: 0, max: 1 }), num('white', 'Levels white', 1, { min: 0, max: 1 }), num('gamma', 'Gamma', 1, { min: 0.1, max: 4 }),
      checkField('Invert', !!r.invert, set('invert', true)),
      num('blur', 'Blur', 0, { min: 0, max: 16, int: true, unit: 'px' }), num('sharpen', 'Sharpen', 0, { min: 0, max: 4 }),
    );
    if (s.k !== 'normalColor') list.push(selectField('Make', r.output || 'plain', [['plain', 'As is'], ['curvature', 'Curvature'], ['ao', 'Occlusion']], set('output', true)));
    if (r.output === 'normal' || r.output === 'ao' || r.output === 'curvature') list.push(num('strength', 'Strength', r.output === 'curvature' ? 4 : r.output === 'ao' ? 1 : 2, { min: 0, max: 10 }));
    if (r.output === 'ao') list.push(num('radius', 'Radius', 8, { min: 1, max: 64, int: true, unit: 'px' }));
    return list;
  }

  // ✦: a window to make a map from the Color picture, with a preview. Use keeps it made from the Color picture as
  // that changes (its settings then sit in the map's ⚙ settings); Bake draws it into a picture of its own.
  openGen(m, s) {
    this.adjPanel ||= floatPanel('map-settings', 'Map settings', { width: 320 });
    const P = this.adjPanel;
    const r = { ...GEN[s.k], ...(m.gen?.[s.k] || {}) };
    const preview = el('canvas', 'gen-preview');
    preview.title = 'Preview. With Color key, click it to pick the color to cut away.';
    const fields = el('div', 'gen-fields');
    let small = null; let full = null; let queued = false;
    const draw = () => { if (small) show(preview, makeMap(small, r)); };
    const redraw = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; draw(); }); };
    const build = () => fields.replaceChildren(...this.genList(r, s, (again) => { if (again) build(); redraw(); }));
    preview.addEventListener('click', (e) => {
      if (r.source !== 'colorkey' || !small) return;
      const b = preview.getBoundingClientRect();
      const x = Math.floor(((e.clientX - b.left) / b.width) * small.width); const y = Math.floor(((e.clientY - b.top) / b.height) * small.height);
      const p = (y * small.width + x) * 4;
      r.key = `#${[0, 1, 2].map((i) => small.data[p + i].toString(16).padStart(2, '0')).join('')}`;
      build(); redraw();
    });
    const use = el('button', 'wide primary', 'Use');
    use.title = `The ${s.l} map is made from the Color picture whenever it is shown or exported, so it follows changes to the Color picture. Its settings move to the map's ⚙ settings.`;
    use.addEventListener('click', () => {
      (m.gen ||= {})[s.k] = { ...r };
      m[s.map] = m.texture;
      if (s.ch) m[s.ch] = 'R';
      // Settings of a picture that was in the slot don't carry over.
      m.adjust = { ...m.adjust, [s.map]: { gen: { ...r } } };
      changed({ layout: true }); commit();
      this.render(); this.openAdjust(m, s);
    });
    const bake = el('button', 'wide', 'Bake');
    bake.title = `Draws the ${s.l} map into a picture of its own; it then stays as it is when the Color picture changes`;
    bake.addEventListener('click', () => {
      if (!full) return;
      const c = document.createElement('canvas');
      show(c, makeMap(full, r));
      const id = `img:gen${Date.now().toString(36)}`;
      doc.assets[id] = { name: `${m.name} ${s.l}`, url: c.toDataURL('image/png') };
      (m.gen ||= {})[s.k] = { ...r };
      m[s.map] = id;
      if (s.ch) m[s.ch] = 'R';
      changed({ layout: true }); commit();
      this.deps.toast(`The ${s.l} map is made and in its slot.`);
      P.hide(); this.render();
    });
    const row = el('div', 'row-buttons'); row.append(bake, use);
    P.body.replaceChildren(el('p', 'hint', `${m.name} · ${s.l} from Color`), preview, fields, row);
    build();
    P.show();
    (async () => {
      full = await atlasPixels(m.texture, doc.assets);
      if (!full) return;
      const big = Math.max(full.width, full.height);
      if (big > 2048) full = shrink(full, 2048 / big);
      small = shrink(full, Math.min(1, 256 / Math.max(full.width, full.height)));
      // An image with its own alpha already says what is opaque; otherwise the corner color is the background to cut.
      if (s.k === 'opacityColor' && !m.gen?.opacityColor) {
        if (full.data.some((v, i) => i % 4 === 3 && v < 250)) r.source = 'alpha';
        else r.key = `#${[0, 1, 2].map((i) => full.data[i].toString(16).padStart(2, '0')).join('')}`;
        build();
      }
      draw();
    })();
  }

  // A slot's settings as the picture readers take them (textures.js slotPixels); a: the settings, else the saved ones.
  adjOf(m, s, a = m.adjust?.[s.map]) {
    const normal = s.map === 'normalMap';
    return { kind: kindOfSlot(s.map), a, color: normal ? m.texture : null, ...(normal && m.opacityMap ? { mask: m.opacityMap, maskCh: m.opacityCh || 'A' } : {}) };
  }

  // Slots made from the Color picture follow it to a new picture (id); with none they are emptied.
  followColor(m, old, id) {
    if (old === id) return;
    for (const x of SLOTS) {
      if (x.k === 'color' || !m.adjust?.[x.map]?.gen || m[x.map] !== old) continue;
      m[x.map] = id || null;
      if (!id) m.adjust = { ...m.adjust, [x.map]: undefined };
    }
  }

  // Pictures into their slots, by the slot each name says. Bump fills Normal (read as a bump map) and Gloss fills
  // Roughness (inverted). keep: slots that have a picture keep it.
  async fillMaps(m, found, keep = false) {
    const done = [];
    let n = 0;
    for (const f of found) {
      const slot = f.slot === 'bump' ? 'normalMap' : f.slot === 'gloss' ? 'roughMap' : f.slot;
      if (keep && m[slot]) continue;
      const id = `img:${Date.now().toString(36)}${(n++).toString(36)}`;
      doc.assets[id] = { name: f.name, url: f.url, path: f.path };
      if (slot === 'texture') this.followColor(m, m.texture, id);
      else if (m.adjust?.[slot]?.gen) m.adjust = { ...m.adjust, [slot]: undefined };
      m[slot] = id;
      if (CH_OF[slot] && slot !== 'opacityMap') m[CH_OF[slot]] = 'R';
      if (slot === 'opacityMap') m.opacityCh = await hasAlpha(id, doc.assets) ? 'A' : 'R';
      const extra = f.slot === 'bump' ? { bump: true } : f.slot === 'gloss' ? { invert: true } : f.flipG ? { invertG: true } : null;
      if (extra) m.adjust = { ...m.adjust, [slot]: { ...m.adjust?.[slot], ...extra } };
      done.push(MAP_LABELS[f.slot] || slot);
    }
    if (m.texture && !m.opacityMap && await hasAlpha(m.texture, doc.assets)) { m.opacityMap = m.texture; m.opacityCh = 'A'; }
    if (done.length) { changed({ layout: true }); commit(); this.render(); }
    return done;
  }

  // files: already picked (several from one slot's picker); slot: that slot, which takes a picture whose name says none.
  async loadMaps(m, files = null, slot = null) {
    files ||= await pickFiles('image/*');
    if (!files.length) return;
    const sorted = sortMaps(files, this.deps.mapNames?.() || {});
    const into = (x) => (x === 'bump' ? 'normalMap' : x === 'gloss' ? 'roughMap' : x);
    if (slot && !sorted.some((x) => into(x.slot) === slot)) { const f = files.find((x) => !sorted.some((y) => y.file === x)); if (f) sorted.push({ file: f, slot }); }
    if (!sorted.length) { this.deps.toast('None of the names say which map it is (for example leaf_Albedo, leaf_Normal). The names are in Settings › System › Texture names.', 6000); return; }
    const found = [];
    for (const x of sorted) found.push({ slot: x.slot, flipG: x.flipG, name: x.file.name, url: await readDataUrl(x.file), path: pathOf(x.file) });
    const done = await this.fillMaps(m, found);
    const left = files.length - sorted.length;
    this.deps.toast(`Filled ${done.join(', ')}.${left ? ` ${left} picture${left > 1 ? 's' : ''} did not match a slot.` : ''}`, 5000);
  }

  // The PC app: the other maps of a picked picture, from its folder.
  async findSiblings(m, path, slot) {
    const dir = path.replace(/[\\/][^\\/]*$/, ''); const file = path.slice(dir.length + 1);
    const names = await window.canopyApp.listPictures(dir).catch(() => []);
    const sorted = sortMaps(names, this.deps.mapNames?.() || {}, file).filter((x) => x.file !== file && x.slot !== slot);
    if (!sorted.length) return;
    const found = [];
    for (const x of sorted) { const url = await window.canopyApp.readImage(x.file, dir).catch(() => null); if (url) found.push({ slot: x.slot, flipG: x.flipG, name: x.file, url, path: `${dir}/${x.file}` }); }
    const done = await this.fillMaps(m, found, true);
    if (done.length) this.deps.toast(`Also found beside it: ${done.join(', ')}.`, 5000);
  }

  // Map settings: a small window with the settings of one map and a preview. Nothing is drawn into the picture
  // until Apply; until then the settings are kept on the material and worked in when shown and exported.
  openAdjust(m, s) {
    const kind = kindOfSlot(s.map);
    this.adjPanel ||= floatPanel('map-settings', 'Map settings', { width: 320 });
    const P = this.adjPanel; const body = P.body;
    // The Color slot without a picture: one color, or a gradient (edited in the material panel).
    if (!m[s.map]) {
      const grad = !!m.colorGrad?.length;
      const g = checkField('Gradient', grad, (v) => { this.put(m, 'colorGrad', v ? [[0, m.color || '#5f9a35'], [1, '#ffffff']] : null); this.render(); });
      g.title = 'A color ramp in place of one color, along each line or up the whole plant. Its colors are set below the Color slot.';
      body.replaceChildren(el('p', 'hint', `${m.name} · ${s.l}`), g);
      P.show();
      return;
    }
    const a = { ...ADJUST[kind], ...m.adjust?.[s.map] };
    if (a.gen) a.gen = { ...a.gen };
    const preview = el('canvas', 'gen-preview');
    let small = null; let color = null; let mask = null; let k = 1; let queued = false;
    const draw = () => {
      if (!small) return;
      // Pixel sizes follow the preview's smaller size.
      const scaled = { ...a, edgeWidth: (a.edgeWidth ?? 6) * k, blur: Math.round((a.blur || 0) * k) };
      if (a.gen) scaled.gen = { ...a.gen, blur: Math.round((a.gen.blur || 0) * k), radius: Math.max(1, Math.round((a.gen.radius ?? 8) * k)) };
      show(preview, adjustPixels(small, kind, scaled, { color, mask, maskCh: m.opacityCh || 'A' }));
    };
    const redraw = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; draw(); }); };
    const save = () => { this.put(m, 'adjust', { ...m.adjust, [s.map]: isPlain(kind, a) ? undefined : { ...a } }); };
    const fields = el('div', 'gen-fields');
    const build = () => {
      const list = [];
      // A map made from the Color picture: its recipe first, then the settings worked in after.
      if (a.gen) list.push(el('p', 'hint', 'Made from the Color picture'), ...this.genList(a.gen, s, (again) => { if (again) build(); redraw(); }, save), el('p', 'hint', 'Then'));
      // Which channel of the picture the slot reads (the slots with one); a picture without alpha reads R, G or B.
      if (s.ch) {
        const ch = selectField('Channel', m[s.ch] || MATERIAL_FIELDS[s.ch], [['R', 'Red'], ['G', 'Green'], ['B', 'Blue'], ['A', 'Alpha']], (v) => this.put(m, s.ch, v));
        ch.title = 'Which channel of the picture this map reads. A gray picture reads the same in Red, Green and Blue.';
        list.push(ch);
      }
      for (const [key, label, o, need] of ADJUST_FIELDS[kind]) {
        if (need && !a[need]) continue;
        const f = o === 'check'
          ? checkField(label, !!a[key], (v) => { a[key] = v; redraw(); save(); build(); })
          : numberField(label, a[key], o, (v) => { a[key] = v; redraw(); }, save);
        if (TIPS[key]) f.title = TIPS[key];
        list.push(f);
        // The edge's shape across its width, from the flat middle (right) out to the rim (left).
        if (key === 'edgeWidth') {
          const c = curveEditor(a.edgeCurve || { pts: EDGE_ROUND }, {
            onChange: (cv, draft) => { a.edgeCurve = cv; redraw(); if (!draft) save(); },
            onDone: save,
            onReset: () => { a.edgeCurve = null; redraw(); return { pts: EDGE_ROUND }; },
          });
          c.title = 'Edge shape: left is the rim, right is where it meets the flat middle';
          list.push(c);
        }
      }
      fields.replaceChildren(...list);
    };
    const reset = el('button', 'wide', 'Reset');
    reset.title = 'Every setting of this map back to no change';
    reset.addEventListener('click', () => { Object.assign(a, ADJUST[kind]); save(); build(); draw(); this.render(); });
    const apply = el('button', 'wide primary', a.gen ? 'Bake' : 'Apply');
    apply.title = a.gen ? 'Draws the map into a picture of its own for this slot; it then stays as it is when the Color picture changes'
      : 'Draws the settings into a new picture for this slot, then clears them';
    apply.addEventListener('click', async () => {
      const img = await slotPixels(m[s.map], this.adjOf(m, s, { ...a }), doc.assets);
      if (!img) return;
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').putImageData(img, 0, 0);
      const id = `img:adj${Date.now().toString(36)}`;
      doc.assets[id] = { name: `${(a.gen ? m.name : doc.assets[m[s.map]]?.name?.replace(/\.\w+$/, '')) || m.name}_${s.l}.png`, url: c.toDataURL('image/png') };
      m[s.map] = id;
      if (m.adjust) delete m.adjust[s.map];
      changed({ layout: true }); commit();
      this.deps.toast(`The ${s.l} settings are drawn into a new picture.`);
      P.hide(); this.render();
    });
    const paint = el('button', 'wide', 'Paint');
    paint.title = `Paint on the ${s.l} picture`;
    paint.addEventListener('click', () => { P.hide(); this.paint(m, s); });
    const row = el('div', 'row-buttons'); row.append(reset, paint, apply);
    body.replaceChildren(el('p', 'hint', `${m.name} · ${s.l}`), preview, fields, row);
    build();
    P.show();
    (async () => {
      const full = await atlasPixels(m[s.map], doc.assets);
      if (!full) return;
      k = Math.min(1, 256 / Math.max(full.width, full.height));
      small = shrink(full, k);
      // The color and opacity pictures at the preview's size (dropped when their shape differs from the map's).
      const fitTo = async (name) => { const c = name && await atlasPixels(name, doc.assets); const x = c && shrink(c, small.width / c.width); return x && x.width === small.width && x.height === small.height ? x : null; };
      if (kind === 'normal') { color = await fitTo(m.texture); mask = await fitTo(m.opacityMap); }
      draw();
    })();
  }

  // Paint on a slot's picture, or a new one for an empty slot. Each save is a new picture in the slot (so undo
  // brings back the one before) that keeps the painter's layers (asset.paint), which Paint opens again.
  async paint(m, s) {
    const cur = m[s.map]; const live = !!m.adjust?.[s.map]?.gen;
    const state = (!live && doc.assets[cur]?.paint) || null;
    let image = null; let width = 1024; let height = 1024;
    if (cur) {
      // A map made from the Color picture is painted as it shows; the painting then replaces the making.
      const img = await (live ? slotPixels(cur, this.adjOf(m, s), doc.assets) : atlasPixels(cur, doc.assets)).catch(() => null);
      if (img) { const c = document.createElement('canvas'); show(c, img); image = c.toDataURL('image/png'); width = img.width; height = img.height; }
    }
    const name = (doc.assets[cur]?.paint && doc.assets[cur].name) || `${(live ? m.name : doc.assets[cur]?.name?.replace(/\.\w+$/, '')) || m.name}_${s.l}.png`;
    let mod;
    try { mod = await import('./painter.js'); } catch (e) { console.warn(e); this.deps.toast('Painting is not available in this version.'); return; }
    let n = 0;
    const store = async (url, st) => {
      const id = `img:paint${Date.now().toString(36)}${(n++).toString(36)}`;
      doc.assets[id] = { name, url, ...(st ? { paint: st } : {}) };
      const old = m[s.map];
      if (m.adjust?.[s.map]?.gen) m.adjust = { ...m.adjust, [s.map]: undefined };
      if (s.k === 'color') {
        this.followColor(m, old, id);
        if (m.opacityMap === old && old) m.opacityMap = id;
        else if (!m.opacityMap && await hasAlpha(id, doc.assets)) { m.opacityMap = id; m.opacityCh = 'A'; }
      }
      m[s.map] = id;
      changed({ layout: true }); commit();
      this.render();
    };
    mod.openPainter({ title: `${m.name} · ${s.l}`, width, height, image, state, onApply: store, onSave: store });
  }

  // A small picture of what's in the slot; a checker when it's empty.
  // adj: the slot's settings, for a map made from the Color picture.
  async paintThumb(c, name, adj = null) {
    const x = c.getContext('2d');
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { x.fillStyle = (i + j) % 2 ? '#8a9186' : '#4c524a'; x.fillRect(i * 13, j * 13, 13, 13); }
    if (!name) return;
    try {
      let src = await textureSource(name, doc.assets);
      if (adj) { const img = await slotPixels(name, adj, doc.assets); src = document.createElement('canvas'); show(src, img); }
      x.drawImage(src, 0, 0, 52, 52);
    } catch { /* keep the checker */ }
  }
}

export const usersOf = (id) => doc.graph.nodes.filter((n) => n.params?.material === id || n.params?.moreMaterials?.includes(id)).map((n) => nodeById(n.id));
