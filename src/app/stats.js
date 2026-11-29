// Anonymous usage counts, through GoatCounter (no cookies, no IDs, nothing personal: GoatCounter itself never
// keeps IP addresses). Only counts are sent: that Canopy started (on which platform, which version), how long a
// session ran (rounded into a few buckets), and which tools were used. Never plant names, files, values or paths.
// Off in Settings → System, and nothing is sent until SITE is filled in.
import { VERSION } from './updater.js';

// The GoatCounter site code: https://<SITE>.goatcounter.com. Empty: stats are off.
export const SITE = 'canopy';

let on = () => false;
const platform = () => (window.canopyApp ? 'windows' : window.Capacitor?.isNativePlatform?.() ? 'android' : 'web');
const seen = new Set();

// One hit: path names the thing counted. Events are counted once per session each, so counts read "sessions that used X".
function hit(path, title = path, event = true) {
  // Not from the dev server (Run-Canopy.bat), so working on Canopy doesn't count as use.
  if (!SITE || !on() || navigator.webdriver || import.meta.env?.DEV) return;
  const q = new URLSearchParams({ p: path, t: title, e: String(event), r: '', s: `${screen.width},${screen.height},${devicePixelRatio || 1}`, rnd: Math.random().toString(36).slice(2) });
  const url = `https://${SITE}.goatcounter.com/count?${q}`;
  try { if (!navigator.sendBeacon?.(url)) new Image().src = url; } catch { /* offline: nothing to count */ }
}

export function count(what) {
  if (!what || seen.has(what)) return;
  seen.add(what);
  hit(`use/${what}`);
}

export function startStats(isOn) {
  on = isOn;
  // A page view per start, so GoatCounter's visitor and platform numbers work as usual.
  hit(`/${platform()}/${VERSION}`, `Canopy ${VERSION} (${platform()})`, false);
  const t0 = Date.now();
  let sent = false;
  addEventListener('pagehide', () => {
    if (sent) return; sent = true;
    const min = (Date.now() - t0) / 60000;
    const b = min < 2 ? 'under 2 min' : min < 10 ? '2-10 min' : min < 30 ? '10-30 min' : min < 120 ? '30 min-2 h' : 'over 2 h';
    hit(`session/${b}`);
  });
}
