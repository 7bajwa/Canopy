// Scene materials: shared by every node that picks one, and the home of a leaf texture's cutouts.
export const MATERIAL_FIELDS = {
  color: '#ffffff', texture: null,
  // A gradient in the Color box instead of one color (stops [[0..1, '#hex']]), along each line or up the plant.
  colorGrad: null, colorGradBy: 'length',
  normalColor: '#8080ff', normalMap: null, normalScale: 1,
  roughColor: '#808080', roughMap: null, roughCh: 'G',
  aoColor: '#ffffff', aoMap: null, aoCh: 'R', aoAmount: 1,
  sssColor: '#000000', sssMap: null, sssCh: 'R',
  opacityColor: '#ffffff', opacityMap: null, opacityCh: 'A',
  // Displacement: read by a mesh's Displacement modifier set to From material; Mid level is the height that stays put.
  dispColor: '#808080', dispMap: null, dispCh: 'R', dispMid: 0.5,
  // Map settings per slot ({ normalMap: { strength, ... } }), worked in when shown and exported (leaf/mapadjust.js).
  adjust: null,
  cutouts: [],
};

// What a node shows with no material picked.
export const NO_MATERIAL = { ...MATERIAL_FIELDS, color: '#9a9a9a', roughColor: '#b3b3b3' };

let serial = 0;
export const materialId = () => `mat${Date.now().toString(36)}${(serial++).toString(36)}`;

export const newMaterial = (name, fields = {}) => ({ id: materialId(), name, ...MATERIAL_FIELDS, ...fields });

export const materialOf = (graph, node) => (graph.materials || []).find((m) => m.id === node.params.material) || null;

const TABBED = new Set(['Spline', 'Mesh']);
const keys = Object.keys(MATERIAL_FIELDS);
const gray = (v) => { const h = Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0'); return `#${h}${h}${h}`; };

// Brings a graph from before materials and per-axis transforms up to date. Nodes that looked the same share one material.
export function migrateGraph(graph) {
  graph.materials ||= [];
  // Before 0.50 Whole plant curves ran from the root to each tip, and placement curves from Start to End rather than
  // first point to last; files with curves keep that.
  graph.settings ||= {};
  // Before 0.50 (no chainCurves yet) a plant had four LODs unless set; new plants start with three.
  if (!graph.settings.chainCurves && graph.settings.lods === undefined && graph.nodes?.length) graph.settings.lods = 4;
  graph.settings.chainCurves ||= graph.nodes.some((n) => n.type === 'Curve' || Object.keys(n.params?.curves || {}).length) ? 'v1' : 'v2';
  // Cutouts once fit the outline's full length to their line; now the base (pivot) sits on its start and the tip on
  // its end. Files that already have cutouts keep the old fit.
  graph.settings.cutoutFit ||= graph.nodes.some((n) => n.type === 'LeafCutout' || String(n.params?.meshType || '').includes('cutout')) ? 'span' : 'tip';
  const byLook = new Map(graph.materials.map((m) => [JSON.stringify(keys.map((k) => m[k])), m]));
  for (const n of graph.nodes) {
    // Zigzag once took a side offset (Radius); now each step turns by an angle, set here to give the same shape.
    for (const m of n.type === 'Dir_Zigzag' ? [n] : n.params?.mods || []) if (m.type === 'Dir_Zigzag' && m.params && m.params.angle === undefined) m.params.angle = Math.atan2(2 * +(m.params.radius ?? 6), Math.max(0.5, +(m.params.steps ?? 25))) * 180 / Math.PI;
    // Radial (now Bend) once always bent over a set Bend length.
    for (const m of n.type === 'Dir_Radial' ? [n] : n.params?.mods || []) if (m.type === 'Dir_Radial' && m.params && m.params.lengthBy === undefined) m.params.lengthBy = 'length';
    if (!TABBED.has(n.type)) continue;
    const P = n.params;
    // A Mesh's UVs once ignored its size; files from before 0.50 keep that mapping.
    if (n.type === 'Mesh' && P && P.uvMap === undefined) P.uvMap = 'old';
    // What grew on a Mesh once sat on its first copy's shape moved to each copy, sized as placed, and one Count was
    // shared over all copies; files from before keep that.
    if (n.type === 'Mesh' && P && P.childFit === undefined) P.childFit = false;
    // Cutouts were once spread Random or By curve (with a Variation); now the curve alone says, flat for random.
    // Those files also drew every cutout at the leaf's full length.
    if (P.cutDist !== undefined) {
      if (P.cutDist !== 'by curve') P.cutCurve = { pts: [[0, 0.5, 's'], [1, 0.5, 's']] };
      if (P.actualScale === undefined) P.actualScale = false;
      delete P.cutDist; delete P.cutVary;
    }
    // Noise was once pinned to the top of the mesh modifiers; it is an ordinary modifier now.
    for (const m of P.meshMods || []) {
      delete m.fixed;
      // Crumples from before corner folds and small folds had neither.
      if (m.type === 'crumple' && m.params && m.params.cornerFold === undefined) Object.assign(m.params, { cornerFold: 0, foldSize: 0 });
      if (m.type === 'displace' && m.params && m.params.from === undefined) m.params.from = 'texture';
    }
    // Transforms, once three-number boxes, are one value per axis now.
    if (P.origin) { [P.posX, P.posY, P.posZ] = P.origin.map(Number); delete P.origin; }
    if (n.type === 'Mesh') {
      if (P.pos) { [P.posX, P.posY, P.posZ] = P.pos.map(Number); delete P.pos; }
      if (P.rot) { [P.rotX, P.rotY, P.rotZ] = P.rot.map(Number); delete P.rot; }
      if (P.scl) { [P.sclX, P.sclY, P.sclZ] = P.scl.map(Number); delete P.scl; }
    }
    for (const [from, to] of [['origin', 'pos'], ['pos', 'pos'], ['rot', 'rot']]) {
      if (P.vary?.[from] === undefined) continue;
      for (const a of 'XYZ') P.vary[`${to}${a}`] = P.vary[from];
      delete P.vary[from];
    }
    if (P.vary?.scl !== undefined) { P.vary.sclU = P.vary.scl; delete P.vary.scl; }
    // Trunk flare became part of Blend (the floor is a trunk's parent). Older blends spread evenly, and a line with
    // no parent didn't blend at all, so those keep their look.
    // Older lines started at their parent's center line; Per layer once came from Count shared over the layers.
    if (n.type === 'Spline' && P.onSurface === undefined) P.onSurface = false;
    if (P.layerPer === undefined && P.meshOn === 'layers') P.layerPer = Math.max(1, Math.round((+P.count || 1) / (+P.layers || 8)));
    if (n.type === 'Spline' && P.blendOffset === undefined) {
      P.blendOffset = 0;
      if (P.flareOn) Object.assign(P, { blend: true, blendLength: P.flareHeight ?? 3, blendFlare: P.flareSpread ?? 1, blendRoots: P.flareRoots ?? 5, blendRootDepth: P.flareRootDepth ?? 0.45, blendRootTurn: P.flareTwist ?? 0 });
      else if (graph.links && !graph.links.some((l) => l.to === n.id && l.toSock === 'parent')) P.blend = false;
      for (const k of ['flareOn', 'flareHeight', 'flareSpread', 'flareShape', 'flareRoots', 'flareRootDepth', 'flareTwist', 'flareSink', 'flareRings']) delete P[k];
    }
    // Caps were a choice of none, flat or round; now each end is on or off, shaped by its profile and height.
    if (n.type === 'Spline' && P.capTop === undefined && (P.capEnd !== undefined || P.capStart !== undefined)) {
      P.capTop = (P.capEnd ?? 'spherical') !== 'none';
      if (P.capEnd === 'planar') P.capEndHeight = 0;
      P.capBottom = !!P.capStart && P.capStart !== 'none';
      if (P.capStart === 'planar') P.capStartHeight = 0;
    }
    // The ball of lines was once called Sprout, which clashed with a leaf's sprout points.
    if (P.place === 'sprout') P.place = 'urchin';
    // Urchins once started with Height 100 and Start 0; settings saved without them keep those.
    if (P.place !== undefined) { P.sproutHeight ??= 100; P.sproutStart ??= 0; }
    // Tube UVs once wrapped twice around and repeated by Repeat every; older files keep that.
    if (P.tileU !== undefined && P.uvMatch === undefined && n.type !== 'Mesh') P.uvMatch = false;
    // Transforms were once in world axes with Y up; now they use the gizmo's axes (Z up), and new ones the entity's own.
    if (P.xfSpace === undefined) {
      P.xfSpace = 'world';
      const swap = (o, k, neg) => { if (!o) return; const y = o[`${k}Y`]; const z = o[`${k}Z`]; if (y === undefined && z === undefined) return; o[`${k}Y`] = neg && typeof z === 'number' ? -z : z; o[`${k}Z`] = y; if (o[`${k}Y`] === undefined) delete o[`${k}Y`]; if (o[`${k}Z`] === undefined) delete o[`${k}Z`]; };
      for (const k of ['pos', 'rot', 'scl']) { swap(P, k, k !== 'scl'); swap(P.vary, k, false); swap(P.curves, k, false); }
    }
    if (P.vary?.tintColor !== undefined) { P.tintAmount = P.vary.tintColor; delete P.vary.tintColor; }
    if (P.material) continue;
    // A node from before materials carries its look in its own settings.
    const legacy = keys.some((k) => P[k] !== undefined && k !== 'cutouts') || P.atlas || P.roughness !== undefined || P.sss !== undefined;
    if (!legacy) { P.material = null; continue; }
    const look = { ...MATERIAL_FIELDS };
    for (const k of keys) if (P[k] !== undefined) look[k] = P[k];
    if (P.roughness !== undefined && P.roughColor === undefined) look.roughColor = gray(+P.roughness);
    if (P.sss !== undefined && P.sssColor === undefined) look.sssColor = gray(+P.sss);
    // A cutout leaf's atlas is its texture.
    if (P.meshType === 'cutout') look.texture = P.atlas || look.texture || 'atlas:broadleaf';
    else if (P.meshType && P.meshType !== 'tube' && String(look.texture).startsWith('bark:')) look.texture = null;
    const sig = JSON.stringify(keys.map((k) => look[k]));
    let m = byLook.get(sig);
    if (!m) {
      m = { id: materialId(), name: n.name || n.type, ...look };
      graph.materials.push(m);
      byLook.set(sig, m);
    }
    P.material = m.id;
    for (const k of [...keys, 'atlas', 'roughness', 'sss', 'metalness']) delete P[k];
  }
  // Growth was once a tab on the Spline; such a Spline is a Growth node now, with the same settings and links.
  for (const n of graph.nodes) {
    if (n.type !== 'Spline' || !n.params?.growOn || n.params.strokes?.length) continue;
    n.type = 'Growth';
    if (n.tab && !['growth', 'place', 'mesh', 'material', 'wind'].includes(n.tab)) n.tab = 'growth';
  }
  // Growth trees from before the energy model keep the simple one, so they grow the same tree.
  for (const n of graph.nodes) if (n.type === 'Growth' && n.params && n.params.growModel === undefined) n.params.growModel = 'simple';
  // The Normal slot once had its own Strength beside it; it is the normal map's Strength in Map settings now.
  for (const m of graph.materials) {
    const k = +(m.normalScale ?? 1);
    if (!m.normalMap || k === 1 || !Number.isFinite(k)) continue;
    const a = m.adjust?.normalMap || {};
    m.adjust = { ...m.adjust, normalMap: { ...a, strength: (a.strength ?? 1) * k } };
    m.normalScale = 1;
  }
  return graph;
}
