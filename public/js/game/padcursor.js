// The mouse pointer while a controller is in use: hidden from the first press or push of a stick until the mouse is
// used again. Only where the controller does something (see `reaches`, menupad.js).

const PAUSE = 800; // ms after the mouse is used in which a stick still held over does not hide the pointer again
const STICK = 0.35; // a push this far counts (a stick at rest can sit well off its centre)

// Whether a mouse event is the mouse really moving: browsers also send one when the page changes under a still mouse.
export const mouseMoved = e => e.type !== 'mousemove' || !!(e.movementX || e.movementY);

export const padUsed = pad => !!pad && ((pad.buttons || []).some(b => b && (b.pressed || b.value > 0.45)) || (pad.axes || []).slice(0, 4).some(a => Math.abs(a) > STICK));

// The controller being played with: the one last pressed (a button going down) or pushed (an axis moving by more than
// STICK), else the first with the standard layout, else the first connected. So a flight stick, pedals or a virtual
// joystick ahead of a game pad in the browser's list do not take its place.
let current = -1;
const lastSeen = new Map();
export function activePad(pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : null) {
  if (!pads) return null;
  let first = null,
    standard = null,
    picked = null;
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i];
    if (!p || !p.connected) continue;
    first ||= p;
    if (!standard && p.mapping === 'standard') standard = p;
    const key = p.index ?? i,
      axes = p.axes || [],
      down = (p.buttons || []).map(b => !!b && (b.pressed || b.value > 0.45)),
      was = lastSeen.get(key);
    const moved = !!was && axes.some((a, k) => Math.abs(a - (was.axes[k] ?? a)) > STICK),
      pressed = !!was && down.some((d, k) => d && !was.down[k]);
    lastSeen.set(key, { axes: !was || moved ? axes.slice() : was.axes, down });
    if (pressed || moved) current = key;
    if (key === current) picked = p;
  }
  return picked || standard || first;
}

let installed = false;

// `reaches()`: whether the controller does anything on this screen.
export function watchPadCursor(reaches) {
  if (installed || typeof window === 'undefined' || !window.addEventListener || typeof document === 'undefined' || !document.head) return;
  installed = true;
  const style = document.createElement('style');
  style.textContent = 'html.pad-in-use, html.pad-in-use * { cursor: none !important; --cursor-hidden: 1; }';
  document.head.appendChild(style);
  const root = document.documentElement;
  let raf = 0,
    mouseAt = -PAUSE;
  const connected = () => (navigator.getGamepads ? [...navigator.getGamepads()].filter(p => p && p.connected) : []);
  const poll = () => {
    raf = 0;
    const pads = connected();
    if (!pads.length) return root.classList.remove('pad-in-use');
    raf = requestAnimationFrame(poll);
    if (!root.classList.contains('pad-in-use') && performance.now() - mouseAt > PAUSE && pads.some(padUsed) && reaches()) root.classList.add('pad-in-use');
  };
  const start = () => (raf ||= requestAnimationFrame(poll));
  const mouse = e => {
    if (!mouseMoved(e)) return;
    mouseAt = performance.now();
    root.classList.remove('pad-in-use');
  };
  // (captured, so a screen that keeps its mouse events to itself still brings the pointer back)
  for (const type of ['mousemove', 'mousedown', 'wheel']) window.addEventListener(type, mouse, { passive: true, capture: true });
  window.addEventListener('gamepadconnected', start);
  if (connected().length) start();
}
