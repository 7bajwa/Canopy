// Palm rejection: while a pen is in use, a finger or palm touching a button, value or list does nothing. Hand gestures
// in the 3D view, the graph and other canvases keep working, and lists still scroll with a finger.
const CONTROL = 'button, input, select, textarea, label, a, summary, [role="button"], [data-act], .menu-item, .slider, .field, .swatch';
const PEN_WINDOW = 30000; // a pen used within this long counts as "in use"
// Lists and sliders open from a finger unless the pen is right there (down or hovering), so a resting palm is still caught.
const LIST = 'input[type="range"], select';
const LIST_WINDOW = 1000;

export function palmGuard(doc, enabled) {
  let penAt = -Infinity;
  const now = () => performance.now();
  const active = () => enabled() && now() - penAt < PEN_WINDOW;
  const isControl = (t) => t?.closest?.(CONTROL) && !t.closest('canvas');
  const guarded = (t) => isControl(t) && enabled() && now() - penAt < (t.closest(LIST) ? LIST_WINDOW : PEN_WINDOW);
  const blocked = new Set();
  let downType = '';
  const pen = (e) => { if (e.pointerType === 'pen') penAt = now(); };
  doc.addEventListener('pointermove', pen, true);
  doc.addEventListener('pointerdown', (e) => {
    pen(e); downType = e.pointerType;
    if (e.pointerType !== 'touch' || !guarded(e.target)) return;
    blocked.add(e.pointerId);
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  for (const type of ['pointerup', 'pointermove', 'pointercancel']) {
    doc.addEventListener(type, (e) => {
      if (!blocked.has(e.pointerId)) return;
      e.stopImmediatePropagation();
      if (type !== 'pointermove') setTimeout(() => blocked.delete(e.pointerId), 400); // the click comes after pointerup
    }, true);
  }
  doc.addEventListener('click', (e) => {
    if (e.pointerType === 'touch' ? guarded(e.target) : blocked.has(e.pointerId)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  // Native sliders and lists react to the touch itself, before any click. A pen also sends touch events (as a stylus),
  // and those must go through (its pointerdown comes first).
  doc.addEventListener('touchstart', (e) => {
    if (downType === 'pen' || e.changedTouches?.[0]?.touchType === 'stylus') return;
    if (e.target.closest?.(LIST) && guarded(e.target)) e.preventDefault();
  }, { capture: true, passive: false });
  return { penActive: active };
}
