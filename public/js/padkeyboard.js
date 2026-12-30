// A keyboard on the screen for typing with a controller: names of saves, chat lines, join codes.
import { ownText } from './ownlabels.js';
const ROWS = ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm-_.'];

const CSS = `
.pad-keys { position: fixed; left: 50%; bottom: 3vh; translate: -50% 0; z-index: 2147482500; padding: 12px; display: grid; gap: 6px; background: rgba(4, 8, 14, .95); border: 1px solid #5f7d99; font: 600 16px system-ui, sans-serif; }
.pad-keys output { padding: 6px 10px; min-height: 1.4em; color: #ffe9a8; background: #0b1420; white-space: pre; overflow: hidden; }
.pad-keys-row { display: flex; gap: 6px; justify-content: center; }
.pad-keys button { min-width: 42px; height: 40px; padding: 0 10px; color: #dcebfa; background: #16273a; border: 1px solid #3a5470; font: inherit; }
.pad-keys button.ptrap-hover, .pad-keys button:hover { background: #3b6a96; }
`;

let panel = null;
let field = null;
let isUpperCase = false;

export const padKeyboardOpen = () => !!panel;

function setValue(value) {
  if (field.maxLength > 0) value = value.slice(0, field.maxLength);
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  panel.querySelector('output').textContent = field.type === 'password' ? '•'.repeat(value.length) : value;
}

function makeKey(label, press) {
  const key = document.createElement('button');
  key.type = 'button';
  key.textContent = ownText(label);
  key.addEventListener('click', event => {
    event.stopPropagation();
    press(key);
  });
  return key;
}

function makeRow(keys) {
  const row = document.createElement('div');
  row.className = 'pad-keys-row';
  row.append(...keys);
  return row;
}

function switchCase() {
  isUpperCase = !isUpperCase;
  for (const key of panel.querySelectorAll('[data-letter]')) key.textContent = isUpperCase ? key.dataset.letter.toUpperCase() : key.dataset.letter;
}

function finish() {
  const typed = field;
  closePadKeyboard();
  typed.dispatchEvent(new Event('change', { bubbles: true }));
  for (const type of ['keydown', 'keyup']) typed.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
}

export function openPadKeyboard(input) {
  closePadKeyboard();
  field = input;
  isUpperCase = false;
  panel = document.createElement('div');
  panel.className = 'pad-keys';
  const style = document.createElement('style');
  style.textContent = CSS;
  panel.append(style, document.createElement('output'));
  for (const row of ROWS)
    panel.append(
      makeRow(
        [...row].map(letter => {
          const key = makeKey(letter, pressed => setValue(field.value + pressed.textContent));
          key.dataset.letter = letter;
          return key;
        })
      )
    );
  panel.append(
    makeRow([
      makeKey('Shift', switchCase),
      makeKey('Space', () => setValue(field.value + ' ')),
      makeKey('Delete', () => setValue(field.value.slice(0, -1))),
      makeKey('Enter', finish),
      makeKey('Close', closePadKeyboard)
    ])
  );
  document.body.append(panel);
  setValue(field.value);
}

export function closePadKeyboard() {
  panel?.remove();
  panel = field = null;
}
