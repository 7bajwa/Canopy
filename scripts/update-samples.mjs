// Brings every library plant (public/samples/**/*.canopy) up to this version's format, as opening and saving it in
// Canopy would: old settings are moved to their new places and every new setting gets its default. The plants
// themselves, their names, pictures and textures stay as they are. Run: node scripts/update-samples.mjs
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NODE_TYPES, defaultParams } from '../src/graph/schema.js';
import { migrateGraph } from '../src/graph/materials.js';

const dir = fileURLToPath(new URL('../public/samples/', import.meta.url));
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : f.endsWith('.canopy') ? [join(d, f)] : []));
let done = 0;
for (const file of walk(dir)) {
  const before = readFileSync(file, 'utf8');
  const d = JSON.parse(before);
  // The same steps as loading a file in the app (doc.js loadGraph).
  const g = migrateGraph({ groups: [], settings: {}, materials: [], ...d.graph });
  g.nodes = g.nodes.filter((n) => NODE_TYPES[n.type]);
  for (const n of g.nodes) n.params = { ...defaultParams(n.type), ...n.params };
  const after = JSON.stringify({ ...d, canopy: version, graph: g });
  if (after !== before) { writeFileSync(file, after); done++; }
}
console.log(`updated ${done} library plants`);
