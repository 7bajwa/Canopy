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
        for (const n of doc.graph.nodes) if (n.params?.material === m.id) n.params.material = null;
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

    const users = doc.graph.nodes.filter((n) => n.params?.material === m.id);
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
    this.paintThumb(thumb, m[s.map]);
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
    // slot there is no gradient, so its button only shows without one.
    const grad = s.k === 'color' && m.colorGrad?.length && !m.texture;
    if (s.k === 'color') {
      const p = el('button', 'mini gen-btn', '✎');
      p.title = m.texture ? 'Paint on the Color picture' : 'Paint a new Color picture';
      p.setAttribute('aria-label', p.title);
      p.addEventListener('click', () => this.paint(m, s));
      row.append(p);
      if (!m.texture) {
        const g = el('button', 'mini grad-btn', '');
        g.title = 'Gradient: a color ramp in place of one color';
        g.setAttribute('aria-label', 'Color gradient'); g.setAttribute('aria-pressed', !!grad);
        g.addEventListener('click', () => { this.put(m, 'colorGrad', grad ? null : [[0, m.color || '#5f9a35'], [1, '#ffffff']]); this.render(); });
        row.append(g);
      }
      if (grad) { color.disabled = true; color.title = 'The gradient below sets the color.'; }
    }
    if (s.k !== 'color') {
      const gen = el('button', 'mini gen-btn', '✦');
      gen.title = m.texture ? `Make the ${s.l} map from the Color picture` : 'Put a picture in the Color slot first, to make this map from it.';
      gen.setAttribute('aria-label', gen.title);
      gen.setAttribute('aria-pressed', this.gen === s.k);
      gen.disabled = !m.texture;
      gen.addEventListener('click', () => { this.gen = this.gen === s.k ? null : s.k; this.render(); });
      row.append(gen);
    }
    if (m[s.map]) {
      const set = el('button', 'mini map-set', '⚙');
      const on = !isPlain(kindOfSlot(s.map), m.adjust?.[s.map]);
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
    if (this.gen === s.k && m.texture) wrap.append(this.genPanel(m, s));
    if (!s.extra || !m[s.map]) return wrap;
    wrap.append(numberField(s.extra[1], m[s.extra[0]] ?? MATERIAL_FIELDS[s.extra[0]], s.extra[2], (v, d) => this.put(m, s.extra[0], v, !!d)));
    return wrap;
  }

  // Makes a map from the Color picture: a source (brightness, saturation, alpha or a picked color), levels and filters,
  // then what it becomes (as is, curvature, occlusion, or normals). The preview updates as values change.
  genPanel(m, s) {
    const box = el('div', 'gen');
    const r = { ...GEN[s.k], ...(m.gen?.[s.k] || {}) };
    const preview = el('canvas', 'gen-preview');
    preview.title = 'Preview. With Color key, click it to pick the color to cut away.';
    const fields = el('div', 'gen-fields');
    let small = null; let full = null; let queued = false;
    const draw = () => { if (small) show(preview, makeMap(small, r)); };
    const redraw = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; draw(); }); };
    const set = (k) => (v) => { r[k] = v; redraw(); };
    const num = (k, l, d, o) => numberField(l, r[k] ?? d, o, set(k));
    const build = () => {
      const list = [selectField('Source', r.source, [['luminance', 'Brightness'], ['saturation', 'Saturation'], ['alpha', 'Alpha'], ['colorkey', 'Color key']], (v) => { r.source = v; build(); redraw(); })];
      if (r.source === 'colorkey') {
        const row = el('div', 'field');
        const key = el('input');
        key.type = 'color'; key.value = r.key || '#ffffff';
        key.setAttribute('aria-label', 'Color to cut away');
        key.addEventListener('input', () => { r.key = key.value; redraw(); });
        row.append(el('label', '', 'Cut color'), key);
        list.push(row, num('tolerance', 'Tolerance', 0.15, { min: 0, max: 1 }), num('softness', 'Softness', 0.08, { min: 0, max: 1 }));
      }
      list.push(
        num('brightness', 'Brightness', 0, { min: -1, max: 1 }), num('contrast', 'Contrast', 0, { min: -1, max: 0.95 }),
        num('black', 'Levels black', 0, { min: 0, max: 1 }), num('white', 'Levels white', 1, { min: 0, max: 1 }), num('gamma', 'Gamma', 1, { min: 0.1, max: 4 }),
        checkField('Invert', !!r.invert, set('invert')),
        num('blur', 'Blur', 0, { min: 0, max: 16, int: true, unit: 'px' }), num('sharpen', 'Sharpen', 0, { min: 0, max: 4 }),
      );
      if (s.k !== 'normalColor') list.push(selectField('Make', r.output || 'plain', [['plain', 'As is'], ['curvature', 'Curvature'], ['ao', 'Occlusion']], (v) => { r.output = v; build(); redraw(); }));
      if (r.output === 'normal' || r.output === 'ao' || r.output === 'curvature') list.push(num('strength', 'Strength', r.output === 'curvature' ? 4 : r.output === 'ao' ? 1 : 2, { min: 0, max: 10 }));
      if (r.output === 'ao') list.push(num('radius', 'Radius', 8, { min: 1, max: 64, int: true, unit: 'px' }));
      fields.replaceChildren(...list);
    };
    preview.addEventListener('click', (e) => {
      if (r.source !== 'colorkey' || !small) return;
      const b = preview.getBoundingClientRect();
      const x = Math.floor(((e.clientX - b.left) / b.width) * small.width); const y = Math.floor(((e.clientY - b.top) / b.height) * small.height);
      const p = (y * small.width + x) * 4;
      r.key = `#${[0, 1, 2].map((i) => small.data[p + i].toString(16).padStart(2, '0')).join('')}`;
      build(); redraw();
    });
    const apply = el('button', 'wide primary', `Make ${s.l} map`);
    apply.addEventListener('click', () => {
      if (!full) return;
      const c = document.createElement('canvas');
      show(c, makeMap(full, r));
      const id = `img:gen${Date.now().toString(36)}`;
      doc.assets[id] = { name: `${m.name} ${s.l}`, url: c.toDataURL('image/png') };
      (m.gen ||= {})[s.k] = { ...r };
      m[s.map] = id;
      if (s.ch) m[s.ch] = 'R';
      this.gen = null;
      changed({ layout: true }); commit();
      this.deps.toast(`The ${s.l} map is made and in its slot.`);
      this.render();
    });
    box.append(preview, fields, apply);
    build();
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
    return box;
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
    const a = { ...ADJUST[kind], ...m.adjust?.[s.map] };
    const preview = el('canvas', 'gen-preview');
    let small = null; let color = null; let mask = null; let k = 1; let queued = false;
    const draw = () => {
      if (!small) return;
      // Pixel sizes follow the preview's smaller size.
      const scaled = { ...a, edgeWidth: (a.edgeWidth ?? 6) * k, blur: Math.round((a.blur || 0) * k) };
      show(preview, adjustPixels(small, kind, scaled, { color, mask, maskCh: m.opacityCh || 'A' }));
    };
    const redraw = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; draw(); }); };
    const save = () => { this.put(m, 'adjust', { ...m.adjust, [s.map]: isPlain(kind, a) ? undefined : { ...a } }); };
    const fields = el('div', 'gen-fields');
    const build = () => {
      const list = [];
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
    const apply = el('button', 'wide primary', 'Apply');
    apply.title = 'Draws the settings into a new picture for this slot, then clears them';
    apply.addEventListener('click', async () => {
      const normal = s.map === 'normalMap';
      const img = await slotPixels(m[s.map], { kind, a: { ...a }, color: normal ? m.texture : null, ...(normal && m.opacityMap ? { mask: m.opacityMap, maskCh: m.opacityCh || 'A' } : {}) }, doc.assets);
      if (!img) return;
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').putImageData(img, 0, 0);
      const id = `img:adj${Date.now().toString(36)}`;
      doc.assets[id] = { name: `${doc.assets[m[s.map]]?.name?.replace(/\.\w+$/, '') || m.name}_${s.l}.png`, url: c.toDataURL('image/png') };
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

  // Paint on a slot's picture, or a new one for an empty slot; the result is a new picture in the slot.
  async paint(m, s) {
    let image = null; let width = 1024; let height = 1024;
    if (m[s.map]) {
      const img = await atlasPixels(m[s.map], doc.assets).catch(() => null);
      if (img) { const c = document.createElement('canvas'); show(c, img); image = c.toDataURL('image/png'); width = img.width; height = img.height; }
    }
    let mod;
    try { mod = await import('./painter.js'); } catch (e) { console.warn(e); this.deps.toast('Painting is not available in this version.'); return; }
    mod.openPainter({
      title: `${m.name} · ${s.l}`, width, height, image,
      onApply: async (url) => {
        const id = `img:paint${Date.now().toString(36)}`;
        doc.assets[id] = { name: `${doc.assets[m[s.map]]?.name?.replace(/\.\w+$/, '') || m.name}_${s.l}.png`, url };
        m[s.map] = id;
        if (s.k === 'color' && !m.opacityMap && await hasAlpha(id, doc.assets)) { m.opacityMap = id; m.opacityCh = 'A'; }
        changed({ layout: true }); commit();
        this.render();
      },
    });
  }

  // A small picture of what's in the slot; a checker when it's empty.
  async paintThumb(c, name) {
    const x = c.getContext('2d');
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { x.fillStyle = (i + j) % 2 ? '#8a9186' : '#4c524a'; x.fillRect(i * 13, j * 13, 13, 13); }
    if (!name) return;
    try { x.drawImage(await textureSource(name, doc.assets), 0, 0, 52, 52); } catch { /* keep the checker */ }
  }
}

export const usersOf = (id) => doc.graph.nodes.filter((n) => n.params?.material === id).map((n) => nodeById(n.id));
