// Runs the engine off the main thread so the editor never stutters while a tree regenerates.
import { evaluate, transferables } from './evaluate.js';

// Displacement pictures arrive once and are kept here for the builds after.
const images = {};

self.onmessage = (e) => {
  const { id, graph, opts, images: add } = e.data;
  if (add) Object.assign(images, add);
  try {
    const res = evaluate(graph, { ...opts, images });
    res.id = id;
    self.postMessage(res, transferables(res));
  } catch (err) {
    self.postMessage({ id, error: String(err?.stack || err) });
  }
};
