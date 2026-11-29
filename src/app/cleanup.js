// Clean up: a window that lists what the plant carries but does not use, and removes the ticked kinds in one step.
import { doc, changed, commit, removeNodes, usedAssets } from './doc.js';
import { el } from './fields.js';
import { floatPanel } from './floatpanel.js';

// What can go, each with how to find it and how to remove it. Pure, so it can be tested.
export function findUnused(graph, assets) {
  const nodeText = JSON.stringify(graph.nodes);
  const mats = (graph.materials || []).filter((m) => !nodeText.includes(JSON.stringify(m.id)));
  const off = graph.nodes.filter((n) => n.on === false);
  const parked = graph.pack?.parked?.length || 0;
  // Pictures read by nothing once the unused materials and turned-off nodes are gone too.
  const left = { ...graph, materials: (graph.materials || []).filter((m) => !mats.includes(m)), nodes: graph.nodes.filter((n) => n.on !== false), pack: graph.pack && { ...graph.pack, parked: [] } };
  const pics = Object.keys(assets || {}).filter((id) => !(id in usedAssets(assets, left)));
  return { mats, off, parked, pics };
}

export function makeCleanup({ toast }) {
  let panel;
  function fill() {
    const u = findUnused(doc.graph, doc.assets);
    const rows = [
      ['mats', `Unused materials (${u.mats.length})`, `${u.mats.map((m) => m.name).join(', ')}${u.mats.some((m) => (doc.graph.materials || []).some((x) => x.pack?.mats?.includes(m.id))) ? '. Some were packed: their packed material can then no longer be packed again' : ''}`, u.mats.length],
      ['off', `Turned-off nodes (${u.off.length})`, u.off.map((n) => n.name || n.type).join(', '), u.off.length],
      ['parked', `Unticked Texture Pack pieces (${u.parked})`, 'Their kept places on the sheet', u.parked],
      ['pics', `Unused pictures (${u.pics.length})`, u.pics.map((id) => doc.assets[id]?.name || id).join(', '), u.pics.length],
    ];
    const boxes = {};
    panel.body.replaceChildren(el('p', 'hint', 'Removes what the plant does not use. Saved files already leave unused pictures out.'));
    for (const [k, label, list, n] of rows) {
      const row = el('label', 'field check'); row.title = list || 'Nothing';
      const box = el('input'); box.type = 'checkbox'; box.checked = n > 0 && k !== 'off'; box.disabled = !n;
      row.append(box, el('span', '', label));
      boxes[k] = box;
      panel.body.append(row);
    }
    const go = el('button', 'primary wide', 'Clean up');
    go.disabled = rows.every((r) => !r[3]);
    go.addEventListener('click', () => {
      const done = [];
      if (boxes.off.checked) { removeNodes(u.off.map((n) => n.id)); done.push(`${u.off.length} nodes`); }
      if (boxes.mats.checked) {
        doc.graph.materials = doc.graph.materials.filter((m) => !u.mats.includes(m));
        // A packed material's kept layout can't be packed again without what it came from.
        const gone = new Set(u.mats.map((m) => m.id));
        for (const m of doc.graph.materials) if (m.pack?.mats?.some((id) => gone.has(id))) delete m.pack;
        done.push(`${u.mats.length} materials`);
      }
      if (boxes.parked.checked && doc.graph.pack) { doc.graph.pack.parked = []; done.push(`${u.parked} pack pieces`); }
      if (boxes.pics.checked) {
        // Counted again, so pictures of what was just removed go too.
        const keep = usedAssets();
        const gone = Object.keys(doc.assets).filter((id) => !(id in keep));
        for (const id of gone) delete doc.assets[id];
        done.push(`${gone.length} pictures`);
      }
      changed({ layout: true }); commit();
      toast(done.length ? `Removed ${done.join(', ')}. Undo brings back all but the pictures.` : 'Nothing removed.');
      fill();
    });
    panel.body.append(go);
  }
  return {
    open() { panel ||= floatPanel('cleanup', 'Clean up', { width: 340 }); fill(); panel.show(); },
  };
}
