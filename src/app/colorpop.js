// The color popup: opens right beside the color box that was clicked, styled like the nodes. A saturation and
// brightness square, a hue strip, an eyedropper, the values in RGB, HSV or Hex (one at a time) and a shelf of leaf and
// bark swatches with the recent colors; every number drags sideways to change (Shift is finer) and takes typing on a
// click. It stands in for the browser's own picker on every color box.
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
import { lockDrag, unlockDrag, dragStart, dragStep } from './fields.js';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export const hexToRgb = (h) => { const n = parseInt(String(h || '#ffffff').slice(1, 7), 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
export const rgbToHex = (r, g, b) => `#${[r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('')}`;
export function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b); const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [((h * 60) + 360) % 360, max ? d / max : 0, max];
}
export function hsvToRgb(h, s, v) {
  const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5) * 255, f(3) * 255, f(1) * 255];
}

// Ready-made colors for trees, a row each: greens, leaves through the seasons, bark.
export const SWATCHES = [
  [['Young yellow-green', '#b5d334'], ['Fresh green', '#7cb82f'], ['Grass green', '#4f9a2a'], ['Leaf green', '#3a7d24'], ['Olive', '#6b7a2c'], ['Sage', '#8a9a6b'], ['Blue-green', '#2f7d5c'], ['Pine', '#24563a'], ['Deep dark green', '#163a20']],
  [['Spring light green', '#a8d86a'], ['Summer green', '#3f8a2e'], ['Late summer olive', '#7d8c2a'], ['Autumn yellow', '#e3b72c'], ['Autumn orange', '#e07a1f'], ['Autumn red', '#c4321e'], ['Crimson', '#8e1a2a'], ['Purple', '#5e2a4e'], ['Dead leaf brown', '#8a5a2e']],
  [['Birch grey-brown', '#b8ada0'], ['Beige', '#c9b28c'], ['Pale bark', '#a39276'], ['Mid brown', '#7a5a3c'], ['Reddish brown', '#7e4430'], ['Dark brown', '#4a3322'], ['Near-black bark', '#2a221c'], ['Grey bark', '#6f6a62'], ['Mossy bark', '#5a5a3a']],
];
// The newest color first, each color in it once (any case), at most cap of them; anything not a #rrggbb is ignored.
export const addRecent = (list, c, cap = 9) => {
  const k = String(c).toLowerCase();
  return /^#[0-9a-f]{6}$/.test(k) ? [k, ...list.filter((x) => x !== k)].slice(0, cap) : list;
};
// Which values show, whether the swatches are open and the recent colors, kept between popups and visits.
const PREF_KEY = 'canopy-colorpop';
const loadPrefs = () => {
  const def = { mode: 'rgb', shelf: false, recent: [] };
  try { const p = { ...def, ...JSON.parse(localStorage.getItem(PREF_KEY)) }; return Array.isArray(p.recent) ? p : def; } catch { return def; }
};
const savePrefs = (p) => { try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch { /* private mode */ } };

let current = null;
export const closeColor = () => { current?.close(); };

// anchor: the element (or a point {x, y}) it opens beside. onInput runs while dragging; onChange once a change is done.
export function openColor(anchor, value, { onInput, onChange } = {}) {
  closeColor();
  let [h, s, v] = rgbToHsv(...hexToRgb(value));
  const prefs = loadPrefs();
  const pop = el('div', 'colorpop');
  pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Color');
  const sv = el('canvas', 'cp-sv'); const hue = el('canvas', 'cp-hue');
  const W = 196; const H = 132; const r = Math.min(devicePixelRatio || 1, 2);
  sv.width = W * r; sv.height = H * r; hue.width = W * r; hue.height = 12 * r;
  const head = el('div', 'cp-head'); const swatch = el('span', 'cp-swatch');
  const fields = el('div', 'cp-fields');
  const iconBtn = (title, svg, fn) => {
    const b = el('button', 'mini cp-icon'); b.type = 'button'; b.title = title; b.setAttribute('aria-label', title);
    b.innerHTML = `<svg viewBox="0 0 24 24">${svg}</svg>`; b.addEventListener('click', fn);
    return b;
  };
  const press = (b, on) => { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); };
  const dice = iconBtn('Random color', '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9" r="1.2"/><circle cx="15" cy="15" r="1.2"/><circle cx="15" cy="9" r="1.2"/><circle cx="9" cy="15" r="1.2"/>', () => {
    h = Math.random() * 360; s = 0.45 + Math.random() * 0.3; v = 0.75 + Math.random() * 0.2; changedNow(false);
  });
  // Pick a color from anywhere: the browser's eyedropper where there is one (desktop Chrome, Electron), otherwise
  // a tap on any canvas or picture in the app (Android has no eyedropper).
  let picking = null;
  const took = (c) => { if (c) { [h, s, v] = rgbToHsv(...hexToRgb(c)); changedNow(false); remember(); } };
  const pickByTap = () => {
    const shield = el('div', 'cp-shield');
    const hint = el('div', 'cp-shield-hint', 'Tap a color anywhere to pick it ');
    const cancel = el('button', 'mini cp-cancel', 'Cancel'); cancel.type = 'button';
    hint.append(cancel); shield.append(hint);
    const esc = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(); } };
    function end() { shield.remove(); pop.style.visibility = ''; D.removeEventListener('keydown', esc, true); picking = null; }
    shield.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (!e.target.closest('.cp-cancel')) took(colorAt(D, e.clientX, e.clientY, pop));
      end();
    });
    D.addEventListener('keydown', esc, true);
    // Out of the way, so a color under it can be picked too.
    pop.style.visibility = 'hidden';
    D.body.append(shield);
    picking = end;
  };
  const dropper = iconBtn('Pick a color from the screen', '<path d="m2 22 1-1h3l9-9"/><path d="M3 21v-3l9-9"/><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z"/>', async () => {
    if (!Wn.EyeDropper) { pickByTap(); return; }
    picking = () => {};
    try { took((await new Wn.EyeDropper().open()).sRGBHex); } catch { /* cancelled */ }
    picking = null;
  });
  const MODES = [['rgb', 'RGB'], ['hsv', 'HSV'], ['hex', 'Hex']];
  const modes = MODES.map(([m, t]) => {
    const b = el('button', 'mini cp-mode', t); b.type = 'button'; b.title = `Show the ${t} values`;
    b.addEventListener('click', () => { prefs.mode = m; savePrefs(prefs); showFields(); });
    return b;
  });
  const shelfBtn = iconBtn('Swatches', '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>', () => {
    prefs.shelf = !prefs.shelf; savePrefs(prefs); showShelf(); place();
  });
  // The leaf and bark rows, then after a gap the recent colors.
  const shelf = el('div', 'cp-shelf'); const recentRow = el('div', 'cp-row cp-recent');
  const chip = (name, c) => {
    const b = el('button', 'cp-chip'); b.type = 'button'; b.style.background = c; b.title = `${name} ${c}`;
    b.setAttribute('aria-label', b.title);
    b.addEventListener('click', () => took(c));
    return b;
  };
  for (const row of SWATCHES) { const rw = el('div', 'cp-row'); rw.append(...row.map(([n, c]) => chip(n, c))); shelf.append(rw); }
  shelf.append(recentRow);
  const showShelf = () => {
    shelf.hidden = !prefs.shelf; press(shelfBtn, prefs.shelf);
    recentRow.replaceChildren(...prefs.recent.map((c) => chip('Recent', c)));
  };
  // A picked color goes to the front of the recent row at once; drags and typing only count once the popup closes.
  let dirty = false;
  const remember = () => { dirty = false; prefs.recent = addRecent(prefs.recent, hex()); savePrefs(prefs); showShelf(); };
  head.append(swatch, dropper, ...modes, dice, shelfBtn);
  pop.append(sv, hue, head, fields, shelf);
  // Typing here never reaches the editor's shortcuts.
  pop.addEventListener('keydown', (e) => e.stopPropagation());
  // In the window the anchor is in (a tool window can be popped out on its own).
  const D = anchor?.ownerDocument || document; const Wn = D.defaultView || window;
  D.body.append(pop);

  const hex = () => rgbToHex(...hsvToRgb(h, s, v));
  const paint = () => {
    const g = sv.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0);
    g.fillStyle = rgbToHex(...hsvToRgb(h, 1, 1)); g.fillRect(0, 0, W, H);
    const wx = g.createLinearGradient(0, 0, W, 0); wx.addColorStop(0, '#fff'); wx.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = wx; g.fillRect(0, 0, W, H);
    const bk = g.createLinearGradient(0, 0, 0, H); bk.addColorStop(0, 'rgba(0,0,0,0)'); bk.addColorStop(1, '#000'); g.fillStyle = bk; g.fillRect(0, 0, W, H);
    g.strokeStyle = v > 0.55 ? '#000' : '#fff'; g.lineWidth = 1.5; g.beginPath(); g.arc(s * W, (1 - v) * H, 5, 0, 7); g.stroke();
    const k = hue.getContext('2d'); k.setTransform(r, 0, 0, r, 0, 0);
    const hg = k.createLinearGradient(0, 0, W, 0);
    for (let i = 0; i <= 6; i++) hg.addColorStop(i / 6, rgbToHex(...hsvToRgb(i * 60, 1, 1)));
    k.fillStyle = hg; k.fillRect(0, 0, W, 12);
    k.strokeStyle = '#fff'; k.lineWidth = 2; k.strokeRect((h / 360) * W - 2, 1, 4, 10);
    swatch.style.background = hex();
    for (const f of fields.querySelectorAll('input')) if (D.activeElement !== f) f.value = f.read();
  };
  const changedNow = (draft) => { dirty = true; paint(); (draft ? onInput : onChange)?.(hex()); };

  const drag = (canvas, at) => {
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      const go = (ev) => { const b = canvas.getBoundingClientRect(); at(clamp((ev.clientX - b.left) / b.width, 0, 1), clamp((ev.clientY - b.top) / b.height, 0, 1)); changedNow(true); };
      go(e);
      const move = (ev) => go(ev);
      const up = () => { canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerup', up); changedNow(false); };
      canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerup', up);
    });
  };
  drag(sv, (x, y) => { s = x; v = 1 - y; });
  drag(hue, (x) => { h = x * 359.9; });

  // A value that drags sideways to change and takes typing on a click.
  const scrub = (label, read, write, step, lo, hi) => {
    const wrap = el('label', 'cp-field'); wrap.title = label;
    const i = el('input'); i.read = read; i.value = read(); i.setAttribute('aria-label', label);
    let d = null;
    i.addEventListener('pointerdown', (e) => {
      if (D.activeElement === i) return;
      e.preventDefault(); i.setPointerCapture(e.pointerId);
      d = { x: e.clientX, v: parseFloat(read()) || 0, moved: false, drag: dragStart(e) };
    });
    i.addEventListener('pointermove', (e) => {
      if (!d) return;
      if (!d.moved && Math.abs(e.clientX - d.x) < 3) return;
      if (!d.moved) { d.moved = true; lockDrag(i, e); }
      // Summed per event so Shift fine steps start from the current value instead of jumping.
      d.v = clamp(d.v + dragStep(d.drag, e)[0] * step * (e.shiftKey ? 0.1 : 1), lo, hi);
      write(d.v); changedNow(true);
    });
    i.addEventListener('pointerup', () => { if (!d) return; unlockDrag(); const was = d; d = null; if (was.moved) changedNow(false); else { i.focus(); i.select(); } });
    const typed = () => { const n = parseFloat(i.value); if (Number.isFinite(n)) { write(clamp(n, lo, hi)); changedNow(false); } };
    i.addEventListener('change', typed);
    i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { typed(); i.blur(); } if (e.key === 'Escape') close(); });
    wrap.append(i);
    return wrap;
  };
  const setRgb = (k) => (n) => { const c = hsvToRgb(h, s, v); c[k] = n; [h, s, v] = rgbToHsv(...c); };
  // The one hex box, or the same width split in three for RGB or HSV.
  const hexField = () => {
    const wrap = el('label', 'cp-field cp-hex'); wrap.title = 'Hex';
    const i = el('input'); i.read = () => hex().slice(1); i.value = i.read(); i.spellcheck = false; i.setAttribute('aria-label', 'Hex');
    const typed = () => { const t = i.value.replace(/[^0-9a-f]/gi, ''); const full = t.length === 3 ? t.split('').map((x) => x + x).join('') : t; if (full.length === 6) { [h, s, v] = rgbToHsv(...hexToRgb(`#${full}`)); changedNow(false); } };
    i.addEventListener('change', typed);
    i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { typed(); i.blur(); } if (e.key === 'Escape') close(); });
    wrap.append(i);
    return wrap;
  };
  const showFields = () => {
    MODES.forEach(([m], k) => press(modes[k], m === prefs.mode));
    fields.replaceChildren(...(prefs.mode === 'hex' ? [hexField()] : prefs.mode === 'hsv' ? [
      scrub('Hue', () => String(Math.round(h)), (n) => { h = n; }, 1, 0, 359.9),
      scrub('Saturation', () => String(Math.round(s * 100)), (n) => { s = n / 100; }, 0.5, 0, 100),
      scrub('Value (brightness)', () => String(Math.round(v * 100)), (n) => { v = n / 100; }, 0.5, 0, 100),
    ] : ['Red', 'Green', 'Blue'].map((n, k) => scrub(n, () => String(Math.round(hsvToRgb(h, s, v)[k])), setRgb(k), 1, 0, 255))));
  };
  showFields(); showShelf();
  paint();

  // Beside the box: to its right, or to its left where the right edge is too close; kept inside the window. Placed
  // again when the swatches open or close, so the taller popup still fits.
  function place() {
    const b = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y };
    const pw = pop.offsetWidth; const ph = pop.offsetHeight;
    const x = b.right + 8 + pw < Wn.innerWidth ? b.right + 8 : Math.max(4, b.left - 8 - pw);
    pop.style.left = `${x}px`; pop.style.top = `${clamp(b.top - 8, 4, Wn.innerHeight - ph - 4)}px`;
  }
  place();

  const away = (e) => { if (!picking && !pop.contains(e.target)) close(); };
  const key = (e) => { if (e.key === 'Escape' && !picking) close(); };
  setTimeout(() => { D.addEventListener('pointerdown', away, true); D.addEventListener('keydown', key); }, 0);
  function close() {
    D.removeEventListener('pointerdown', away, true); D.removeEventListener('keydown', key);
    picking?.(); if (dirty) remember(); pop.remove(); if (current === handle) current = null;
  }
  const handle = { close };
  current = handle;
  return handle;
}

// The color at a point of the window as the scene shows it: every canvas and picture there drawn in page order over
// the background behind them, so see-through parts and shadows come out as seen. Panels on top are not read. A canvas
// with renderNow draws first, as WebGL clears its pixels once shown.
export function colorAt(D, x, y, skip) {
  const c = D.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d', { willReadFrequently: true });
  const inside = (t) => { const b = t.getBoundingClientRect(); return x >= b.left && x < b.right && y >= b.top && y < b.bottom; };
  const media = [...D.querySelectorAll('canvas, img')].filter((t) => !skip?.contains(t) && inside(t));
  if (!media.length) return null;
  const opaque = (e) => { const m = getComputedStyle(e).backgroundColor.match(/[\d.]+/g); return m && (m[3] === undefined || +m[3] > 0); };
  const back = D.elementsFromPoint(x, y).find((e) => media.some((t) => e !== t && e.contains(t)) && opaque(e)) || D.body;
  g.fillStyle = getComputedStyle(back).backgroundColor; g.fillRect(0, 0, 1, 1);
  for (const t of media) {
    const b = t.getBoundingClientRect();
    const [w, h] = t.tagName === 'IMG' ? [t.naturalWidth, t.naturalHeight] : [t.width, t.height];
    if (!w || !h) continue;
    try {
      t.renderNow?.();
      g.drawImage(t, Math.min(w - 1, Math.floor(((x - b.left) / b.width) * w)), Math.min(h - 1, Math.floor(((y - b.top) / b.height) * h)), 1, 1, 0, 0, 1, 1);
    } catch { /* a picture from another site can't be read */ }
  }
  try { const p = g.getImageData(0, 0, 1, 1).data; return rgbToHex(p[0], p[1], p[2]); } catch { return null; }
}

// Every <input type="color"> in the app opens this popup instead of the browser's picker, and still fires its
// own input and change events, so the code behind each box stays as it was.
export function takeOverColorInputs(D = document) {
  D.addEventListener('click', (e) => {
    const i = e.target.closest?.('input[type=color]');
    if (!i || i.disabled) return;
    e.preventDefault();
    openColor(i, i.value, {
      onInput: (c) => { i.value = c; i.dispatchEvent(new Event('input', { bubbles: true })); },
      onChange: (c) => { i.value = c; i.dispatchEvent(new Event('change', { bubbles: true })); },
    });
  }, true);
}
