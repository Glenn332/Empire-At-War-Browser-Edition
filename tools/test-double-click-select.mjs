// A double click on one of the player's ships selects every ship of that type in view. With Shift held they join the
// ships already selected, as in the original game.
import assert from 'node:assert/strict';

const { UI } = await import('../public/js/game/ui.js');

const me = { id: 0 },
  foe = { id: 1 };
const typeA = { name: 'TYPE_A', str: () => '' },
  typeB = { name: 'TYPE_B', str: () => '' };
const ship = (id, type, x, player = me) => ({ id, type, player, isMobile: true, selected: false, x, y: 100 });
const shipsA = [1, 2, 3].map(id => ship(id, typeA, id * 50)),
  shipsB = [4, 5, 6, 7].map(id => ship(id, typeB, id * 50)),
  outOfView = ship(8, typeB, 5000),
  enemyB = ship(9, typeB, 600, foe);
const everyShip = [...shipsA, ...shipsB, outOfView, enemyB];

function battleUI() {
  const ui = Object.create(UI.prototype);
  for (const entity of everyShip) entity.selected = false;
  return Object.assign(ui, {
    game: {},
    player: me,
    selection: [],
    lastClick: { t: -Infinity, type: null },
    rightScroll: { stop() {} },
    r: { width: 1000, height: 800 },
    world: { selectables: () => everyShip },
    pick: x => everyShip.find(entity => entity.x === x) || null,
    canSelect: () => true,
    screenOf: entity => ({ x: entity.x, y: entity.y, behind: false }),
    voiceOf: () => null,
    speak() {}
  });
}

function click(ui, entity, shift = false) {
  ui.drag = { x0: entity.x, y0: entity.y, x1: entity.x, y1: entity.y, box: false, shift };
  ui.mouseUp({ button: 0, clientX: entity.x, clientY: entity.y, shiftKey: shift });
}
function doubleClick(ui, entity, shift = false) {
  click(ui, entity, shift);
  click(ui, entity, shift);
}
const selectedIds = ui => ui.selection.map(entity => entity.id).sort((a, b) => a - b);

const ui = battleUI();
doubleClick(ui, shipsA[0]);
assert.deepEqual(selectedIds(ui), [1, 2, 3], 'a double click selects every ship of the type');

doubleClick(ui, shipsB[0], true);
assert.deepEqual(selectedIds(ui), [1, 2, 3, 4, 5, 6, 7], 'with Shift the second type joins the first, in view and own ships only');
assert.ok([...shipsA, ...shipsB].every(entity => entity.selected), 'every ship in the selection is marked as selected');

doubleClick(ui, shipsB[0]);
assert.deepEqual(selectedIds(ui), [4, 5, 6, 7], 'without Shift the second type replaces the first');
assert.ok(shipsA.every(entity => !entity.selected), 'the replaced ships are no longer marked as selected');

console.log('double click select ok');
