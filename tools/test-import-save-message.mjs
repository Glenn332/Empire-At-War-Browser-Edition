// Importing a file that is not a save of this edition says why in a dialog: the load dialog is open over the place
// where game messages go, so a message sent there is never seen.
import assert from 'node:assert/strict';

const { importSaveFile } = await import('../public/js/game/savegame.js');
const { Menus } = await import('../public/js/game/menus.js');

const original = new File([new Uint8Array([0x52, 0x47, 0, 1, 2, 3])], 'Kuat.PetroglyphFoC64Save');
const ORIGINAL = 'Saves from the original game cannot be imported, only saves made in this edition.';
await assert.rejects(importSaveFile(original), { message: ORIGINAL });
await assert.rejects(
  importSaveFile({ name: 'BIG.PETROGLYPHFOC64SAVE', size: 60 * 1024 * 1024 }),
  { message: ORIGINAL },
  'whatever its size'
);

let input = null;
globalThis.document = { createElement: () => (input = { click() {} }) };
const dialog = {
  kx: 1,
  def: { controls: [{ id: 'IDC_SAVE_GAME_LIST', x: 0, w: 500 }] },
  el: { appendChild() {} },
  show() {},
  on() {},
  enable() {},
  list: () => ({ selected: () => null, select() {} })
};
const shown = [],
  behind = [];
const menus = Object.assign(Object.create(Menus.prototype), {
  game: { message: text => behind.push(text) },
  push: async () => dialog,
  extra: () => ({ classList: { toggle() {} } }),
  saveRows: async () => [],
  notify: async text => shown.push(text)
});
await menus.load();
for (const [file, message] of [
  [original, ORIGINAL],
  [new File(['not a save'], 'notes.txt'), 'That file could not be read as a save.'],
  [new File(['{}'], 'other.json'), 'This is not a save file of this game.'],
  [new File(['null'], 'null.json'), 'This is not a save file of this game.'],
  [new File(['broken'], 'battle.swrreplay'), null]
]) {
  shown.length = 0;
  input.files = [file];
  await input.onchange();
  assert.equal(shown.length, 1, `${file.name} is answered in a dialog`);
  if (message) assert.equal(shown[0], message);
}
assert.deepEqual(behind, [], 'nothing is said only behind the dialog');
console.log('import save message ok');
