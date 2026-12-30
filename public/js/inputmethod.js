// What the player plays with now: 'mouse', 'keyboard', 'touch' or 'pad'. The multiplayer galaxy and its battles run in
// frames, so the state lives on the top page and every frame reads and writes the same one.
import { topFrame } from './platform.js';

// The page the state lives on. Everything stored in the state is made by that page: an object made by a frame would keep
// the whole battle in that frame in memory after it closed.
const statePage = (() => {
  if (typeof window === 'undefined') return globalThis;
  try {
    window.top.swrInput;
    return window.top;
  } catch {
    return window;
  }
})();
const madeByStatePage = values => Object.assign(new statePage.Object(), values);

export const inputState = (statePage.swrInput ||= madeByStatePage({ method: 'mouse', pointer: null, virtual: null, wanted: null }));

export function sharePointerPlace(x, y) {
  inputState.pointer = madeByStatePage({ x, y });
}

// what the page in front uses a controller for, and when it said so
export function shareWantedMode(mode, at) {
  inputState.wanted = madeByStatePage({ mode, at });
}

export function setInputMethod(method) {
  inputState.method = method;
}

const isTextField = element => !!element?.matches?.('input, textarea, select, [contenteditable=""], [contenteditable=true]');

let isWatching = false;
export function watchInputMethod() {
  if (isWatching || typeof window === 'undefined') return;
  isWatching = true;
  const options = { capture: true, passive: true };
  const pointed = event => {
    if (!event.isTrusted) return;
    if (event.pointerType === 'touch' || event.pointerType === 'pen') setInputMethod('touch');
    else if (event.type === 'pointerdown' || event.movementX || event.movementY) setInputMethod('mouse');
  };
  addEventListener('pointerdown', pointed, options);
  addEventListener('pointermove', pointed, options);
  // The keyboard a phone shows for a text field is no reason to take the controls off the screen.
  addEventListener('keydown', event => {
    if (event.isTrusted && !isTextField(event.target)) setInputMethod('keyboard');
  }, options);
  if (topFrame() && matchMedia('(pointer: coarse)').matches) setInputMethod('touch');
}
