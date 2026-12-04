// Copy, paste and reset a whole section of a node's settings at once. Pure: works on plain param objects.
import { clone } from '../graph/schema.js';

// The settings under one section heading in a node type's list, up to the next heading or tab.
export function sectionOf(list, key) {
  const at = list.findIndex((p) => p.k === key);
  if (at < 0) return [];
  const out = [];
  for (const p of list.slice(at + 1)) {
    if (p.t === 'section' || p.t === 'mods' || p.tab !== list[at].tab) break;
    if (p.t !== 'data' && p.t !== 'action') out.push(p);
  }
  return out;
}

// A value's extras: its variation and mode by its own name, its curves at every level (k, k@parent, k@global...).
const EXTRAS = ['vary', 'varyMode', 'curves', 'curveBy'];
const owns = (x, keys) => keys.some((k) => x === k || x.startsWith(`${k}@`));

// Everything one section holds on a node, deep-copied: the values plus each one's variation and curves.
export function takeSection(params, keys) {
  const out = { v: Object.fromEntries(keys.map((k) => [k, clone(params[k])])) };
  for (const m of EXTRAS) out[m] = Object.fromEntries(Object.entries(params[m] || {}).filter(([x]) => owns(x, keys)).map(([x, v]) => [x, clone(v)]));
  return out;
}

// Writes a copied section onto params, only for the keys given that the copy has. Each value's variation and
// curves are swapped whole, so a curve the copy didn't have goes too. Returns how many values changed.
export function putSection(params, data, keys) {
  const ks = keys.filter((k) => k in data.v);
  for (const k of ks) params[k] = clone(data.v[k]);
  for (const m of EXTRAS) {
    if (!params[m] && !Object.keys(data[m] || {}).some((x) => owns(x, ks))) continue;
    const next = { ...params[m] };
    for (const x of Object.keys(next)) if (owns(x, ks)) delete next[x];
    for (const [x, v] of Object.entries(data[m] || {})) if (owns(x, ks)) next[x] = clone(v);
    params[m] = next;
  }
  return ks.length;
}

// Back to the node type's defaults, extras included.
export const resetSection = (params, defaults, keys) => putSection(params, takeSection(defaults, keys), keys);
