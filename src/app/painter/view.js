// Moving around the painter's picture, free of the browser. A view is { k (scale), x, y (screen offset) }.

export const zoomAround = (v, f, sx, sy) => {
  const k = Math.min(64, Math.max(0.02, v.k * f)); const t = k / v.k;
  return { k, x: sx - (sx - v.x) * t, y: sy - (sy - v.y) * t };
};

// Keeps at least `keep` screen pixels of the W×H picture inside the Wv×Hv view, so it can't be lost off screen.
export function clampView(v, W, H, Wv, Hv, keep = 48) {
  const w = W * v.k; const h = H * v.k; const kx = Math.min(keep, w); const ky = Math.min(keep, h);
  return { k: v.k, x: Math.min(Wv - kx, Math.max(kx - w, v.x)), y: Math.min(Hv - ky, Math.max(ky - h, v.y)) };
}

// What a wheel event does: Ctrl/⌘ + wheel and a touchpad pinch (which comes as Ctrl + wheel) zoom, a mouse wheel
// zooms, and two fingers on a touchpad pan. Returns { zoom: factor } or { pan: [dx, dy] } in screen pixels.
// shortcut: a mouse is told from a touchpad by its big, purely vertical steps; a very fast touchpad flick can zoom.
export function wheelIntent({ deltaX = 0, deltaY = 0, deltaMode = 0, ctrlKey = false, metaKey = false, shiftKey = false }) {
  const u = deltaMode === 1 ? 16 : deltaMode === 2 ? 400 : 1; const dx = deltaX * u; const dy = deltaY * u;
  if (ctrlKey || metaKey) return { zoom: Math.exp(-dy * (Math.abs(dy) >= 40 ? 0.0015 : 0.01)) };
  if (shiftKey) return { pan: [-(dx || dy), 0] };
  if (dx === 0 && (deltaMode !== 0 || Math.abs(dy) >= 40)) return { zoom: Math.exp(-dy * 0.0015) };
  return { pan: [-dx, -dy] };
}
