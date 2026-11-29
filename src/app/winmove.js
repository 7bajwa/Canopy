// Every window can be moved by its title bar and resized from its corner. Places and sizes are kept in the
// preferences (prefs.win) until the layout is reset.
let store = { win: {} };
let save = () => {};
const all = new Map();

export function initWindows(prefs, persist) {
  store = prefs; save = persist;
  store.win ||= {};
  addEventListener('resize', () => { for (const w of all.values()) w.clamp(); });
}


// el: the box that moves; handle: what to drag it by; id: its name in the preferences (none: kept for the session).
export function movable(el, handle, id, { resize = true } = {}) {
  if (!el || !handle || el.dataset.movable) return null;
  el.dataset.movable = id || '1';
  handle.classList.add('win-handle');
  if (resize) el.classList.add('win-resize');
  // Focusable, so its keys reach it after a click inside; the window clicked last comes to the front.
  if (!el.hasAttribute('tabindex')) el.tabIndex = -1;
  el.addEventListener('pointerdown', (e) => {
    const sec = el.closest('section[role=dialog]');
    if (sec) { for (const w of all.values()) w.el.closest('section[role=dialog]')?.style.removeProperty('z-index'); sec.style.zIndex = 11; }
    if (!el.contains(document.activeElement)) el.focus({ preventScroll: true });
  }, true);
  // How much the page's UI scale enlarges this box: its drawn size over its own size.
  const zoomOf = () => (el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1) || 1;
  const kept = () => (id ? store.win[id] : null);
  const apply = () => {
    const k = kept();
    if (!k) return;
    if (k.x != null) Object.assign(el.style, { position: 'fixed', left: `${k.x}px`, top: `${k.y}px`, right: 'auto', bottom: 'auto', margin: '0', transform: 'none' });
    if (resize && k.w) Object.assign(el.style, { width: `${k.w}px`, height: k.h ? `${k.h}px` : '', maxWidth: 'none', maxHeight: 'none' });
  };
  // Never lost off screen: a corner of the title stays in reach.
  const clamp = () => {
    if (el.style.position !== 'fixed' || !el.offsetWidth) return;
    const z = zoomOf(); const W = innerWidth / z; const H = innerHeight / z;
    const x = parseFloat(el.style.left) || 0; const y = parseFloat(el.style.top) || 0;
    const w = el.offsetWidth || 200;
    el.style.left = `${Math.max(60 - w, Math.min(W - 60, x))}px`;
    el.style.top = `${Math.max(0, Math.min(H - 30, y))}px`;
  };
  apply();
  let grab = null;
  handle.addEventListener('pointerdown', (e) => {
    if (e.button || e.target.closest('button, input, select, textarea, a, [role=tab], .win-nodrag')) return;
    const r = el.getBoundingClientRect(); const z = zoomOf();
    grab = { dx: e.clientX / z - r.left / z, dy: e.clientY / z - r.top / z, z };
    handle.setPointerCapture(e.pointerId);
    e.stopPropagation();
  });
  handle.addEventListener('pointermove', (e) => {
    if (!grab) return;
    Object.assign(el.style, { position: 'fixed', left: `${e.clientX / grab.z - grab.dx}px`, top: `${e.clientY / grab.z - grab.dy}px`, right: 'auto', bottom: 'auto', margin: '0', transform: 'none' });
    clamp();
  });
  const drop = () => {
    if (!grab) return;
    grab = null;
    if (id) { store.win[id] = { ...store.win[id], x: parseFloat(el.style.left), y: parseFloat(el.style.top) }; save(); }
  };
  handle.addEventListener('pointerup', drop);
  handle.addEventListener('pointercancel', drop);
  handle.addEventListener('dblclick', (e) => { if (!e.target.closest('button, input')) { reset(); } });
  // The corner handle writes an inline size; that is what gets kept.
  if (resize && id) {
    let t = 0;
    new ResizeObserver(() => {
      if (!el.style.width || el.hidden) return;
      clearTimeout(t);
      t = setTimeout(() => { store.win[id] = { ...store.win[id], w: el.offsetWidth, h: el.offsetHeight }; save(); }, 300);
    }).observe(el);
  }
  const reset = () => {
    for (const k of ['position', 'left', 'top', 'right', 'bottom', 'margin', 'transform', 'width', 'height', 'maxWidth', 'maxHeight']) el.style[k] = '';
    if (id) { delete store.win[id]; save(); }
  };
  const w = { el, apply, clamp, reset };
  all.set(el, w);
  return w;
}

// Back to where every window starts.
export function resetWindows() {
  for (const w of all.values()) w.reset();
  store.win = {};
  save();
}

// A tool window can leave the app for a window of its own (another monitor, say): the section moves into a new
// browser window with the app's styles, and comes back when that window closes. Where windows can't be opened
// (tablets, blocked popups) it stays where it is. Returns true when it popped out.
export function popOut(sec, { title = document.title, onOpen } = {}) {
  // Pressed again in the popped-out window: back into the app, still open.
  if (sec.ownerDocument !== document) { sec.dataset.dockBack = '1'; sec.ownerDocument.defaultView?.close(); return false; }
  const card = sec.querySelector('[data-movable]') || sec;
  const r = card.getBoundingClientRect();
  const w = Math.round(r.width + 16); const h = Math.round(r.height + 40);
  const x = Math.round(screenX + r.left); const y = Math.round(screenY + r.top);
  const child = open('', `canopy-${sec.id}`, `popup=yes,width=${w},height=${h},left=${x},top=${y}`);
  if (!child) return false;
  const D = child.document;
  D.title = title;
  for (const a of document.documentElement.attributes) D.documentElement.setAttribute(a.name, a.value);
  for (const n of document.querySelectorAll('style, link[rel=stylesheet]')) D.head.append(D.importNode(n, true));
  D.body.className = `${document.body.className} popped-out`;
  for (const [k, v] of Object.entries(document.body.dataset)) D.body.dataset[k] = v;
  const keep = card.getAttribute('style');
  D.body.append(D.adoptNode(sec));
  sec.hidden = false;
  // The ✕ (or anything that hides the window) closes the popped-out window too.
  const watch = new MutationObserver(() => { if (sec.hidden) child.close(); });
  watch.observe(sec, { attributes: true, attributeFilter: ['hidden'] });
  const back = () => {
    watch.disconnect();
    if (sec.ownerDocument === document) return;
    document.body.append(document.adoptNode(sec));
    if (keep != null) card.setAttribute('style', keep);
    sec.hidden = sec.dataset.dockBack !== '1';
    delete sec.dataset.dockBack;
    sec.dispatchEvent(new Event('popin'));
  };
  child.addEventListener('pagehide', back);
  addEventListener('beforeunload', () => child.close());
  // Things inside that size themselves to the main window's resize hear the new window's too.
  child.addEventListener('resize', () => dispatchEvent(new Event('resize')));
  onOpen?.(child);
  return true;
}
