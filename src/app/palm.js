// Palm rejection: while a pen is in use, a finger or palm touching a button, value or list does nothing. Hand gestures
// in the 3D view, the graph and other canvases keep working, and lists still scroll with a finger.
const CONTROL = 'button, input, select, textarea, label, a, summary, [role="button"], [data-act], .menu-item, .slider, .field, .swatch';
const PEN_WINDOW = 30000; // a pen used within this long counts as "in use"

export function palmGuard(doc, enabled) {
  let penAt = -Infinity;
  const now = () => performance.now();
  const active = () => enabled() && now() - penAt < PEN_WINDOW;
  const isControl = (t) => t?.closest?.(CONTROL) && !t.closest('canvas');
  const blocked = new Set();
  const pen = (e) => { if (e.pointerType === 'pen') penAt = now(); };
  doc.addEventListener('pointermove', pen, true);
  doc.addEventListener('pointerdown', (e) => {
    pen(e);
    if (e.pointerType !== 'touch' || !active() || !isControl(e.target)) return;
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
    if (e.pointerType === 'touch' ? (active() && isControl(e.target)) : blocked.has(e.pointerId)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  // Native sliders and lists react to the touch itself, before any click.
  doc.addEventListener('touchstart', (e) => {
    if (active() && e.target.closest?.('input[type="range"], select')) e.preventDefault();
  }, { capture: true, passive: false });
  return { penActive: active };
}
