// Snap toggles for the 2D editors (cutouts, UVs, packer): move to a grid, turn by 15°, scale by tenths.
// Holding Ctrl while dragging flips them. Each editor keeps its own toggles and step sizes.
import { el } from './fields.js';

const KEY = 'canopy.snap';
let state = {};
try { state = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { state = {}; }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private window: toggles last this session */ } };

export const TURN_STEP = Math.PI / 12;
export const SCALE_STEP = 0.1;
export const snapTo = (v, step) => (step > 0 ? Math.round(v / step) * step : v);
export const snapOn = (where, kind, e) => !!state[`${where}.${kind}`] !== !!(e?.ctrlKey || e?.metaKey);

// Move steps are in each editor's own unit (see MOVE_UNIT); the defaults match how each editor snapped before.
const DEFAULTS = { move: { cut: 0.25, pack: 0.25, uv: 1 / 16 }, turn: 15, scale: SCALE_STEP };
export const MOVE_UNIT = { cut: 'one 16th of the picture’s longer side', pack: 'one grid cell, an 8th of the sheet’s height', uv: 'one texture tile' };
const PRESETS = { move: [0.1, 0.25, 0.5], turn: [5, 10, 15], scale: [0.1, 0.125, 0.25] };

// The step as typed: move in the editor's unit, turn in degrees, scale as a factor.
export const snapValue = (where, kind) => {
  const v = +state[`${where}.step.${kind}`];
  return v > 0 && Number.isFinite(v) ? v : kind === 'move' ? DEFAULTS.move[where] ?? 0.25 : DEFAULTS[kind];
};
// The step to snap with: turn comes back in radians.
export const snapStep = (where, kind) => (kind === 'turn' ? (snapValue(where, kind) * Math.PI) / 180 : snapValue(where, kind));
export function setSnapStep(where, kind, v) {
  v = +v;
  if (!(v > 0) || !Number.isFinite(v)) return false;
  state[`${where}.step.${kind}`] = v; save();
  return true;
}

const ICONS = {
  move: ['Snap moves to the grid', '<path d="M4 4h16v16H4zM4 12h16M12 4v16"/><circle cx="12" cy="12" r="2.2"/>'],
  turn: ['Snap turns to steps', '<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v4h-4"/><path d="M12 12l4-4"/>'],
  scale: ['Snap scale to steps', '<path d="M4 20h7v-7H4zM11 13l9-9M14 4h6v6"/>'],
};

let pop = null;
const closePop = () => { pop?.close(); pop = null; };

// The step sizes for one editor, opened by right-click or a long press on any snap button.
function openPop(where, box, onChange) {
  if (pop?.where === where) return;
  closePop();
  const m = el('div', 'snap-pop');
  m.setAttribute('role', 'dialog'); m.setAttribute('aria-label', 'Snap steps');
  const rows = [
    ['move', 'Move', '', `Move step, in ${MOVE_UNIT[where]}`],
    ['turn', 'Angle', '°', 'Angle step in degrees'],
    ['scale', 'Scale', '', 'Scale step as a factor (0.1 = 10%)'],
  ];
  for (const [kind, label, unit, tip] of rows) {
    const row = el('div', 'snap-pop-row');
    const f = el('input', '');
    f.type = 'number'; f.min = '0'; f.step = 'any'; f.title = tip; f.setAttribute('aria-label', tip);
    f.value = +snapValue(where, kind).toFixed(4);
    const put = (v) => { if (setSnapStep(where, kind, v)) onChange?.(); };
    f.addEventListener('change', () => { if (setSnapStep(where, kind, f.value)) onChange?.(); else f.value = +snapValue(where, kind).toFixed(4); });
    row.append(el('span', 'snap-pop-label', label));
    for (const p of PRESETS[kind]) {
      const b = el('button', 'mini', `${p}${unit}`);
      b.title = tip;
      b.addEventListener('click', () => { f.value = p; put(p); });
      row.append(b);
    }
    row.append(f);
    m.append(row);
  }
  const r = box.getBoundingClientRect();
  m.style.left = `${Math.max(4, Math.min(r.left, innerWidth - 300))}px`; m.style.top = `${r.bottom + 6}px`;
  box.ownerDocument.body.append(m);
  const doc = box.ownerDocument;
  const away = (e) => { if (!m.contains(e.target)) closePop(); };
  const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closePop(); } };
  // Added after this event so the press that opened it doesn't close it.
  setTimeout(() => { doc.addEventListener('pointerdown', away, true); doc.addEventListener('keydown', esc, true); });
  pop = { where, close: () => { m.remove(); doc.removeEventListener('pointerdown', away, true); doc.removeEventListener('keydown', esc, true); } };
  m.querySelector('input').focus();
}

// A group of toggle buttons for one editor; `onChange` lets it redraw (to show or hide its grid, or a new step).
export function snapBar(where, kinds = ['move', 'turn', 'scale'], onChange) {
  const box = el('div', 'atlas-tools');
  box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Snapping');
  for (const k of kinds) {
    const [title, svg] = ICONS[k];
    const b = el('button', '');
    b.title = `${title} (hold Ctrl to flip it while dragging; right-click or long-press for step sizes)`; b.setAttribute('aria-label', title);
    b.innerHTML = `<svg viewBox="0 0 24 24">${svg}</svg>`;
    const id = `${where}.${k}`;
    b.setAttribute('aria-pressed', !!state[id]);
    let held = null; let swallow = false;
    b.addEventListener('click', () => {
      if (swallow) { swallow = false; return; } // the long press opened the steps; it isn't a toggle
      state[id] = !state[id]; b.setAttribute('aria-pressed', state[id]); save(); onChange?.();
    });
    b.addEventListener('contextmenu', (e) => { e.preventDefault(); openPop(where, box, onChange); });
    const stop = () => { clearTimeout(held?.t); held = null; };
    b.addEventListener('pointerdown', (e) => {
      swallow = false;
      if (e.pointerType === 'mouse') return;
      held = { x: e.clientX, y: e.clientY, t: setTimeout(() => { held = null; swallow = true; openPop(where, box, onChange); }, 500) };
    });
    b.addEventListener('pointermove', (e) => { if (held && Math.hypot(e.clientX - held.x, e.clientY - held.y) > 8) stop(); });
    b.addEventListener('pointerup', stop); b.addEventListener('pointercancel', stop);
    box.append(b);
  }
  return box;
}
