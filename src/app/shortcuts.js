// Every keyboard shortcut, in one list the Shortcuts tab can show and change. Commands without a key are there
// so one can be given to them. Keys read like ctrl+shift+z; changes are kept in prefs.keys as { id: [keys] }.
export const COMMANDS = [
  // File
  ['new', 'New plant', 'File', ['ctrl+n']],
  ['open', 'Open a file', 'File', ['ctrl+o']],
  ['save', 'Save', 'File', ['ctrl+s']],
  ['saveAs', 'Save As', 'File', ['ctrl+shift+s']],
  ['import', 'Import', 'File', ['ctrl+i']],
  ['export', 'Export', 'File', ['ctrl+e']],
  ['cleanup', 'Clean up the file', 'File', []],
  // Edit
  ['undo', 'Undo', 'Edit', ['ctrl+z']],
  ['redo', 'Redo', 'Edit', ['ctrl+y', 'ctrl+shift+z']],
  ['copy', 'Copy nodes', 'Edit', ['ctrl+c']],
  ['paste', 'Paste nodes', 'Edit', ['ctrl+v']],
  ['duplicate', 'Duplicate nodes', 'Edit', ['ctrl+d', 'shift+d']],
  ['group', 'Group nodes', 'Edit', ['ctrl+g']],
  ['ungroup', 'Ungroup nodes', 'Edit', ['alt+g']],
  ['selectAll', 'Select all nodes', 'Edit', ['ctrl+a', 'a']],
  ['remove', 'Delete', 'Edit', ['delete', 'backspace', 'x']],
  ['toggleNode', 'Mute nodes (on or off)', 'Edit', ['m']],
  ['addNode', 'Add a node', 'Edit', ['space', 'shift+a']],
  ['escape', 'Cancel or pick nothing', 'Edit', ['escape']],
  // View
  ['frame', 'Frame under the pointer', 'View', ['f']],
  ['layoutOverlay', 'One view', 'View', ['ctrl+1']],
  ['layoutSplit', 'Split view', 'View', ['ctrl+2']],
  ['layoutTree', 'Plant only', 'View', ['ctrl+3']],
  ['layoutGraph', 'Graph only', 'View', ['ctrl+4']],
  ['cycleLayout', 'Next layout', 'View', []],
  ['zen', 'Full view: hide the bars and panels', 'View', ['shift+tab']],
  ['lines', 'Show splines only', 'View', ['l']],
  ['wind', 'Wind on or off', 'View', ['shift+w']],
  ['scale', 'Scale figure on or off', 'View', ['shift+s']],
  ['toolbar', 'Fold the toolbar', 'View', ['alt+t']],
  // Tools
  ['xform', 'Transform tool', 'Tools', ['tab']],
  ['xfAll', 'Transform: all in one', 'Tools', ['q']],
  ['xfMove', 'Transform: move', 'Tools', ['w']],
  ['xfRotate', 'Transform: rotate', 'Tools', ['e']],
  ['xfScale', 'Transform: scale', 'Tools', ['r']],
  ['pen', 'Draw tool', 'Tools', ['`']],
  ['library', 'Library', 'Tools', ['shift+l']],
  ['render', 'Quick render', 'Tools', ['ctrl+r']],
  ['seed', 'Random seed', 'Tools', ['alt+s']],
  ['nextTab', 'Next tab on the node', 'Tools', [']']],
  ['prevTab', 'Previous tab on the node', 'Tools', ['[']],
  // Windows
  ['prefs', 'Settings', 'Windows', ['ctrl+,', 'shift+p']],
  ['materials', 'Materials', 'Windows', ['shift+m']],
  ['cutouts', 'Cutout editor', 'Windows', ['shift+c']],
  ['uv', 'UV editor', 'Windows', ['shift+u']],
  ['life', 'Age and season', 'Windows', ['shift+y']],
  ['presets', 'Variations', 'Windows', ['shift+v']],
  ['savePreset', 'Save variation', 'Windows', ['alt+v']],
  ['renderSettings', 'Render settings', 'Windows', ['shift+r']],
  ['bake', 'Atlas Bake', 'Windows', ['shift+b']],
  ['cards', 'Cards bake', 'Windows', ['shift+k']],
  ['scanBake', 'Scan Bake', 'Windows', ['alt+b']],
  ['pack', 'Texture Pack', 'Windows', ['shift+t']],
  ['welcome', 'Welcome', 'Windows', ['shift+h']],
  ['docs', 'Help: the node reference', 'Windows', ['f1']],
].map(([id, label, group, keys]) => ({ id, label, group, keys }));

const NAMES = { ' ': 'space', esc: 'escape', del: 'delete' };
// The key a press makes, as text: modifiers first, in a fixed order.
export function keyOf(e) {
  let k = (e.key || '').toLowerCase();
  k = NAMES[k] || k;
  if (['control', 'shift', 'alt', 'meta'].includes(k)) return '';
  return [(e.ctrlKey || e.metaKey) && 'ctrl', e.altKey && 'alt', e.shiftKey && 'shift', k].filter(Boolean).join('+');
}

export const keysFor = (id, prefs) => prefs?.keys?.[id] ?? COMMANDS.find((c) => c.id === id)?.keys ?? [];

// The command a press runs. Shift on its own is let through for keys that have no shifted binding (shift+x deletes).
export function commandFor(e, prefs) {
  const k = keyOf(e);
  if (!k) return null;
  const find = (key) => COMMANDS.find((c) => keysFor(c.id, prefs).includes(key))?.id || null;
  return find(k) || (e.shiftKey && !e.ctrlKey && !e.metaKey ? find(k.replace('shift+', '')) : null);
}

// How a key shows: Ctrl+Shift+Z.
export const showKey = (k) => k.split('+').map((p) => (p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1))).join('+');
