// Which material slot a picture belongs to, from a word in its file name (leaf_Albedo.png, bark-nrm.jpg,
// rocks_nor_gl_4k.jpg). The names for each slot can be changed in Settings › System › Texture names; these are where they start.
export const MAP_NAMES = {
  texture: 'basecolor, base_color, albedo, diffuse, diff, dif, color, colour, col, alb, al, bc, d',
  normalMap: 'normal, normalgl, normal_gl, normaldx, normal_dx, nor_gl, nor_dx, nrm, nor, norm, nml, n',
  bump: 'bump, bmp',
  roughMap: 'roughness, rough, rgh, r',
  gloss: 'glossiness, gloss, gls, smoothness, specular, spec',
  aoMap: 'ambientocclusion, ambient_occlusion, occlusion, occ, ao',
  sssMap: 'subsurface, sss, translucency, translucent, trans, transmission, thickness',
  opacityMap: 'opacity, alpha, mask, transparency, cutout, op',
  dispMap: 'displacement, displace, disp, dis, height, hgt, h',
};

export const MAP_LABELS = { texture: 'Color', normalMap: 'Normal', bump: 'Bump (into Normal)', roughMap: 'Roughness', gloss: 'Gloss (into Roughness, inverted)', aoMap: 'AO', sssMap: 'Subsurface', opacityMap: 'Opacity', dispMap: 'Displacement' };

const words = (list) => String(list || '').toLowerCase().split(/[\s,;]+/).filter(Boolean);
const parts = (s) => s.split(/[_\-. ]+/).filter(Boolean);
// Sizes like 4k or 2048x2048 say nothing about the slot or which set a picture belongs to.
const isSize = (t) => /^\d+k$|^\d+x\d+$/.test(t);

// { slot, base, flipG } for a file name, or null. A name must be whole words of the file name (between _ - . or
// spaces), so "nrm" never matches inside "leafnrm". The match nearest the end wins, then the longest, so
// "base_color" beats "color" and "nor_gl" beats "nor". `names` overrides MAP_NAMES per slot.
export function slotOfName(file, names = {}) {
  const tokens = parts(String(file).replace(/\.[a-z0-9]+$/i, '').toLowerCase());
  let best = null;
  for (const slot of Object.keys(MAP_NAMES)) {
    for (const w of words(names[slot] ?? MAP_NAMES[slot])) {
      const wt = parts(w);
      if (!wt.length) continue;
      for (let i = tokens.length - wt.length; i >= 0; i--) {
        if (!wt.every((t, k) => tokens[i + k] === t)) continue;
        const end = i + wt.length;
        if (!best || end > best.end || (end === best.end && w.length > best.w.length)) best = { slot, w, i, end };
        break;
      }
    }
  }
  if (!best) return null;
  const base = tokens.filter((t, k) => (k < best.i || k >= best.end) && !isSize(t)).join('_');
  // A DirectX normal map (normaldx, nor_dx) needs its green flipped.
  return { slot: best.slot, base, flipG: /dx$/.test(best.w) };
}

// Files grouped by slot for one material: [{ file, slot, flipG }]. With several bases, the one with the most maps
// wins, or the one matching `prefer` (a file already picked).
export function sortMaps(files, names = {}, prefer = null) {
  const hits = files.map((f) => ({ f, m: slotOfName(f.name ?? f, names) })).filter((x) => x.m);
  const bases = new Map();
  for (const h of hits) bases.set(h.m.base, [...(bases.get(h.m.base) || []), h]);
  let pick = prefer != null ? slotOfName(prefer, names)?.base : null;
  if (pick == null || !bases.has(pick)) pick = [...bases.entries()].sort((a, b) => b[1].length - a[1].length)[0]?.[0];
  const out = new Map();
  for (const h of bases.get(pick) || []) if (!out.has(h.m.slot)) out.set(h.m.slot, { file: h.f, slot: h.m.slot, flipG: h.m.flipG });
  return [...out.values()];
}
