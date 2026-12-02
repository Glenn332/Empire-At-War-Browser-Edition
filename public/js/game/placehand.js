import { iconUrl } from '../icons.js';
import { iconNameFor } from './hud.js';

export { formation, slotAt, stretched, kindOrders, arranged, laidOut } from './placelayout.js';

let el = null,
  sig = '';

export function showHand(list, x, y) {
  if (!list || !list.length) {
    if (el) el.style.display = 'none';
    sig = '';
    return;
  }
  if (!el || !el.isConnected) {
    el = document.createElement('div');
    el.style.cssText =
      'position:fixed;z-index:60;pointer-events:none;display:flex;gap:3px;padding:3px;background:rgba(0,0,0,0.55);border:1px solid rgba(120,170,220,0.6)';
    document.body.appendChild(el);
  }
  const counts = new Map();
  for (const t of list) counts.set(t, (counts.get(t) || 0) + 1);
  const s = [...counts].map(([t, n]) => t.name + n).join();
  if (s !== sig) {
    sig = s;
    el.replaceChildren();
    for (const [t, n] of counts) {
      const d = document.createElement('div');
      d.style.cssText = `position:relative;width:32px;height:32px;background:center/cover no-repeat url("${iconUrl(iconNameFor(t))}")`;
      const c = document.createElement('span');
      c.style.cssText =
        'position:absolute;right:1px;bottom:0;font:bold 11px "Segoe UI",sans-serif;color:#fff;text-shadow:0 0 2px #000,0 0 2px #000';
      c.textContent = n;
      d.appendChild(c);
      el.appendChild(d);
    }
  }
  el.style.display = 'flex';
  el.style.left = x + 20 + 'px';
  el.style.top = y + 22 + 'px';
}

export const WHEEL_TURN = Math.PI / 12;
