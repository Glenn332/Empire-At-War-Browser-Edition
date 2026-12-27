// What the player plays with now: 'mouse', 'keyboard', 'touch' or 'pad'. The multiplayer galaxy and its battles run in
// frames, so the state lives on the top page and every frame reads and writes the same one.
import { topFrame } from './platform.js';

const createState = () => ({ method: 'mouse', pointer: null, virtual: null, wanted: null });

function sharedState() {
  if (typeof window === 'undefined') return createState();
  try {
    return (window.top.swrInput ||= createState());
  } catch {
    return (window.swrInput ||= createState());
  }
}

export const inputState = sharedState();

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
