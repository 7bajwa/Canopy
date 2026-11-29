// Finds the leaves in a picture away from the page, so a large picture never freezes Canopy.
import { contourCutouts } from './contour.js';

self.onmessage = ({ data: { id, img, o } }) => {
  try { self.postMessage({ id, found: contourCutouts(img, o) }); } catch (err) { self.postMessage({ id, error: String(err?.message || err) }); }
};
