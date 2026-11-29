// Where plants, backups and texture files go (Settings › System › Folders). A folder can only be picked on PC;
// the web saves to Downloads and the tablet to its own Documents › Canopy.

// 'pc' (the Electron app), 'tablet' (Capacitor) or 'web'.
export const platformOf = (w = globalThis) => (w.canopyApp ? 'pc' : w.Capacitor?.isNativePlatform?.() ? 'tablet' : 'web');

// A full folder path (C:\…, \\server\…, or /…) without trailing slashes, or '' for anything else.
export function cleanFolder(p) {
  const s = String(p ?? '').trim();
  if (!/^([a-zA-Z]:[\\/]|\\\\[^\\]|\/)/.test(s)) return '';
  const t = s.replace(/[\\/]+$/, '');
  // A drive or the root keeps its slash.
  return /^[a-zA-Z]:$/.test(t) ? `${t}\\` : t || '/';
}

// What the project folder reads as: prefs.projectDir on PC when set, else the platform's own place.
// docs: the PC app's Documents › Canopy path, once known.
export function projectFolder(prefs, platform, docs = '') {
  if (platform === 'pc') return cleanFolder(prefs?.projectDir) || docs || 'Documents › Canopy';
  return platform === 'tablet' ? 'Documents › Canopy on this tablet' : 'Downloads';
}

// Where exported texture files go: prefs.textureFolder on PC when set ('' means the same as the project folder).
export function textureFolder(prefs, platform, docs = '') {
  return (platform === 'pc' && cleanFolder(prefs?.textureFolder)) || projectFolder(prefs, platform, docs);
}
