// Double-click selects every unit of a type: on a portrait of the selection tray, whose single click narrows the
// selection and would otherwise move the portrait away, and on a unit in battle (space and land).
// Runs without game files.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const vendor = new URL('../public/vendor/three/', import.meta.url);
registerHooks({
  resolve(spec, context, next) {
    if (spec === 'three') return next(new URL('build/three.module.js', vendor).href, context);
    if (spec.startsWith('three/addons/')) return next(new URL('examples/jsm/' + spec.slice(13), vendor).href, context);
    return next(spec, context);
  }
});

const { layoutSelectionPanels, slotClickSelection, slotDoubleClickSelection } = await import('../public/js/game/commandbargroups.js');
const { isSecondClick, DOUBLE_CLICK_MS } = await import('../public/js/game/doubleclick.js');
const { CommandBar } = await import('../public/js/game/hud.js');
const { UI } = await import('../public/js/game/ui.js');

// a clock and timers the test moves by hand
let clock = 1000,
  timerId = 0;
const timers = new Map();
performance.now = () => clock;
globalThis.setTimeout = (fn, ms) => (timers.set(++timerId, { fn, at: clock + ms }), timerId);
globalThis.clearTimeout = id => timers.delete(id);
globalThis.removeEventListener ??= () => {};
globalThis.document ??= { getElementById: () => null };
const wait = ms => {
  clock += ms;
  for (const [id, t] of timers)
    if (t.at <= clock) {
      timers.delete(id);
      t.fn();
    }
};

const player = { id: 0, team: 0, factionName: 'Empire', reinforcements: [], pop: 0, popCap: 0 };
let unitId = 0;
const unitType = name => ({ name, bool: () => false, has: () => false, str: () => '', num: () => 0, list: () => [] });
const unit = (type, kinds = [], owner = player) => ({
  id: ++unitId,
  type,
  player: owner,
  isMobile: true,
  dead: false,
  healthFrac: 1,
  maxShield: 0,
  abilities: kinds.map(kind => ({ def: { kind }, active: false, cooldown: 0 }))
});
const many = (n, type, kinds, owner) => Array.from({ length: n }, () => unit(type, kinds, owner));
const ids = list => list.map(u => u.id).sort((a, b) => a - b);
const ofType = (units, u) => units.filter(x => !x.dead && x.type === u.type && x.player === u.player);

const style = () => ({ setProperty() {} });
const classList = () => {
  const set = new Set();
  return {
    add: c => set.add(c),
    remove: c => set.delete(c),
    contains: c => set.has(c),
    toggle: (c, on) => (on ? set.add(c) : set.delete(c))
  };
};
const fakeNode = () => {
  const parts = new Map();
  return {
    classList: classList(),
    style: style(),
    textContent: '',
    querySelector: sel => parts.get(sel) || (parts.set(sel, sel === '.tint' ? null : fakeNode()), parts.get(sel))
  };
};

// the real command bar (layout, refresh, clicks) over a fake page
function tray(units) {
  timers.clear();
  const ui = {
    selection: units.slice(),
    hudTimer: 1,
    select(list, add) {
      this.selection = add ? [...new Set([...this.selection, ...list])] : list.slice();
    },
    mine() {
      return this.selection;
    },
    builder: () => null
  };
  const bar = Object.assign(Object.create(CommandBar.prototype), {
    ui,
    player,
    world: { buildOptions: () => [] },
    game: { map: {}, setup: {}, audio: { play() {} }, command: () => ({}) },
    slots: Array.from({ length: 24 }, () => ({
      el: fakeNode(),
      hp: { style: style(), firstChild: { style: style() } },
      sh: { style: style(), firstChild: { style: style() } },
      item: null
    })),
    borders: Array.from({ length: 12 }, fakeNode),
    orderButtons: [],
    abilityLayer: { replaceChildren() {} },
    weaponClock: { style: style() }
  });
  for (const name of ['bPause', 'bFast', 'bReinforce', 'bWeapon', 'bPing']) bar[name] = fakeNode();
  for (const name of [
    'refreshCredits',
    'setReadout',
    'queuePictureSnap',
    'refreshQueue',
    'refreshSidebar',
    'refreshHeroes',
    'refreshReinforce',
    'hideInfo'
  ])
    bar[name] = () => {};
  bar.weaponOf = () => null;
  bar.techReadoutShown = () => false;
  bar.tex = () => '';
  bar.rect = () => null;
  bar.refresh();
  return bar;
}

const shown = bar => bar.slots.map(s => (s.item ? s.item.unit.id : null));
const portraits = bar => bar.slots.map((s, i) => (s.item ? i : -1)).filter(i => i >= 0);
const click = (bar, i, ev = {}) => {
  bar.slotClick(i, { detail: 1, ...ev });
  bar.refresh(); // the next HUD tick
};

// every portrait of a fresh tray, double-clicked, selects the clicked type and owner
function doubleClickEvery(units, gap = 120) {
  const failed = [],
    count = portraits(tray(units)).length;
  for (let n = 0; n < count; n++) {
    const bar = tray(units),
      i = portraits(bar)[n],
      entry = bar.slots[i].item,
      before = shown(bar);
    click(bar, i);
    assert.deepEqual(ids(bar.ui.selection), ids(slotClickSelection(entry)), 'the first click narrows as before');
    assert.deepEqual(shown(bar), before, 'the tray keeps its layout for the second click');
    wait(gap);
    click(bar, i, { detail: 2 });
    if (String(ids(bar.ui.selection)) !== String(ids(ofType(units, entry.unit)))) failed.push(entry.unit.type.name);
    assert.equal(bar.slotClicked, null);
    assert.equal(timers.size, 0);
  }
  return { count, failed };
}

const types = Object.fromEntries(['Destroyer', 'Cruiser', 'Frigate', 'Corvette', 'Carrier'].map(n => [n, unitType(n)]));
// types sharing a panel (same first ability, or none) and types in panels of their own
const mixed = () => [
  ...many(2, types.Destroyer, []),
  ...many(3, types.Cruiser, []),
  ...many(2, types.Frigate, ['POWER_TO_WEAPONS']),
  ...many(3, types.Corvette, ['POWER_TO_WEAPONS', 'TURBO']),
  ...many(2, types.Carrier, ['TURBO'])
];
{
  const units = mixed();
  assert.deepEqual(doubleClickEvery(units), { count: 12, failed: [] });
  assert.deepEqual(doubleClickEvery(units, DOUBLE_CLICK_MS - 1).failed, []);
  // single clicks narrow step by step once the hold has run out: panel, type, unit
  const bar = tray(units),
    i = bar.slots.findIndex(s => s.item?.unit.type === types.Frigate);
  click(bar, i);
  assert.equal(bar.ui.selection.length, 5, 'the panel');
  wait(DOUBLE_CLICK_MS + 1);
  bar.refresh();
  const j = bar.slots.findIndex(s => s.item?.unit.type === types.Frigate);
  click(bar, j);
  assert.equal(bar.ui.selection.length, 2, 'the type');
  wait(DOUBLE_CLICK_MS + 1);
  bar.refresh();
  click(
    bar,
    bar.slots.findIndex(s => s.item)
  );
  assert.equal(bar.ui.selection.length, 1, 'the unit');
}

// one panel of two types, and one type only: the second click must not narrow to a single ship
assert.deepEqual(doubleClickEvery([...many(3, types.Destroyer, []), ...many(2, types.Cruiser, [])]).failed, []);
assert.deepEqual(doubleClickEvery(many(5, types.Destroyer, ['TURBO'])).failed, []);
// mixed owners of one type
assert.deepEqual(doubleClickEvery([...many(2, types.Cruiser, []), ...many(2, types.Cruiser, [], { id: 1, team: 0 })]).failed, []);
// a stacked portrait with a count
{
  const units = [...many(30, types.Corvette, []), ...many(3, types.Destroyer, ['TURBO'])];
  assert.ok(
    tray(units).slots.some(s => s.item?.group),
    'the big stack is collapsed'
  );
  assert.deepEqual(doubleClickEvery(units).failed, []);
}
// a dead unit stays out
{
  const units = mixed(),
    bar = tray(units),
    i = portraits(bar)[0],
    entry = bar.slots[i].item;
  click(bar, i);
  units[1].dead = true;
  click(bar, i, { detail: 2 });
  assert.deepEqual(ids(bar.ui.selection), ids(ofType(units, entry.unit)));
  assert.equal(slotDoubleClickSelection(entry).includes(units[1]), false);
}
// the clicked slot is empty by the second click
{
  const units = mixed(),
    bar = tray(units),
    i = portraits(bar).at(-1),
    entry = bar.slots[i].item;
  click(bar, i);
  bar.slots[i].item = null;
  click(bar, i);
  assert.deepEqual(ids(bar.ui.selection), ids(ofType(units, entry.unit)));
}
// another portrait during the hold is an ordinary click at once, and can be double-clicked
{
  const units = mixed(),
    bar = tray(units),
    a = bar.slots.findIndex(s => s.item?.unit.type === types.Destroyer),
    b = bar.slots.findIndex(s => s.item?.unit.type === types.Carrier),
    entry = bar.slots[b].item;
  click(bar, a);
  wait(100);
  click(bar, b);
  assert.deepEqual(ids(bar.ui.selection), ids(slotClickSelection(entry)));
  wait(100);
  click(bar, b);
  assert.deepEqual(ids(bar.ui.selection), ids(ofType(units, entry.unit)));
}
// without a second click the tray catches up when the hold runs out
{
  const bar = tray(mixed()),
    before = shown(bar);
  click(bar, portraits(bar)[0]);
  assert.deepEqual(shown(bar), before);
  bar.ui.hudTimer = 1;
  wait(DOUBLE_CLICK_MS);
  assert.equal(bar.ui.hudTimer, 0, 'asks for a redraw');
  bar.refresh();
  assert.equal(portraits(bar).length, ids(bar.ui.selection).length);
  assert.equal(bar.slotHold, null);
}
// once the hold has run out the tray has moved on: a click is on what it shows now, whatever its click count
{
  const bar = tray(mixed());
  click(bar, 0);
  wait(DOUBLE_CLICK_MS + 100);
  assert.equal(bar.slotClicked, null);
  bar.refresh();
  const entry = bar.slots[0].item;
  click(bar, 0, { detail: 2 });
  assert.deepEqual(ids(bar.ui.selection), ids(slotClickSelection(entry)));
}
// a triple-click keeps the type selected
{
  const units = mixed(),
    bar = tray(units),
    entry = bar.slots[0].item;
  for (const detail of [1, 2, 3, 4]) {
    click(bar, 0, { detail });
    wait(100);
  }
  assert.deepEqual(ids(bar.ui.selection), ids(ofType(units, entry.unit)));
}
// an ability hotkey during the hold uses the narrowed selection, not the buttons still on screen
{
  const units = [...many(2, types.Frigate, ['POWER_TO_WEAPONS']), ...many(3, types.Corvette, ['POWER_TO_WEAPONS'])],
    bar = tray(units);
  for (const u of units) u.abilityState = kind => u.abilities.find(a => a.def.kind === kind);
  const createElement = document.createElement;
  document.createElement = () => ({ ...fakeNode(), firstChild: fakeNode(), dataset: {}, setAttribute() {}, appendChild() {} });
  bar.abilityLayer = { replaceChildren() {}, appendChild() {} };
  bar.rect = () => ({ x: 0, y: 0, w: 1, h: 1 });
  bar.comp = () => null;
  bar.abilityTips = () => {};
  bar.sig = bar.abilityKey = null;
  bar.refresh();
  assert.equal(bar.abilityAt(1).units.length, 5);
  bar.slotClick(
    bar.slots.findIndex(s => s.item?.unit.type === types.Frigate),
    { detail: 1 }
  );
  assert.ok(bar.slotHold, 'mid-hold');
  assert.deepEqual(ids(bar.abilityAt(1).units), ids(units.slice(0, 2)));
  document.createElement = createElement;
}
// a selection changed elsewhere, or the pointer leaving a portrait, ends the pair
for (const end of ['select', 'leave']) {
  const units = mixed(),
    bar = tray(units);
  click(bar, 0);
  if (end === 'select') bar.ui.select(units.slice(5));
  else bar.forgetSlotClick(); // what the slot's mouseleave calls
  bar.refresh();
  assert.equal(bar.slotClicked, null);
  assert.equal(timers.size, 0);
  assert.equal(portraits(bar).length, bar.ui.selection.length);
}
// modified clicks neither hold the tray nor complete a double-click
for (const key of ['ctrlKey', 'shiftKey', 'metaKey', 'altKey']) {
  const bar = tray(mixed());
  click(bar, 0, { [key]: true });
  assert.equal(timers.size, 0, key);
  const plain = tray(mixed()),
    entry = plain.slots[0].item;
  click(plain, 0);
  click(plain, 0, { [key]: true, detail: 2 });
  assert.equal(timers.size, 0, key);
  if (key === 'ctrlKey' || key === 'shiftKey') assert.ok(!plain.ui.selection.includes(entry.unit), key + ' removes');
  else assert.deepEqual(ids(plain.ui.selection), ids(slotClickSelection(entry)), key + ' is a single click');
}
// dispose clears the timer
{
  const bar = tray(mixed());
  click(bar, 0);
  assert.equal(timers.size, 1);
  bar.destroy();
  assert.equal(timers.size, 0);
}

// the pair test shared by space and land
{
  const ship = {},
    other = {},
    at = (time, o = {}) => ({ type: types.Destroyer, unit: ship, x: 100, y: 100, time, ...o }),
    prev = at(1000);
  assert.ok(isSecondClick(prev, at(1340)));
  assert.ok(isSecondClick(prev, at(1500)));
  assert.ok(!isSecondClick(prev, at(1600)));
  assert.ok(isSecondClick(prev, at(1600), 2));
  assert.ok(isSecondClick(prev, at(1100, { x: 300 })), 'the same unit, moved');
  assert.ok(isSecondClick(prev, at(1100, { unit: other, x: 105 })), 'another unit on the same spot');
  assert.ok(!isSecondClick(prev, at(1100, { unit: other, x: 300 }), 2), 'another unit elsewhere');
  assert.ok(!isSecondClick(prev, at(1100, { type: types.Cruiser }), 2));
  assert.ok(!isSecondClick(null, at(1100), 2));
}

// space battlefield: two clicks through UI.mouseUp
function space() {
  const ship = (type, x, owner = player) => ({ ...unit(type, [], owner), x });
  const ships = [
    ship(types.Destroyer, 10),
    ship(types.Destroyer, 20),
    ship(types.Destroyer, 5000), // off screen
    ship(types.Cruiser, 30),
    ship(types.Destroyer, 40, { id: 1, team: 1 })
  ];
  const ui = Object.assign(Object.create(UI.prototype), {
    game: {},
    player,
    world: { selectables: () => ships },
    r: { width: 800, height: 600 },
    selection: [],
    lastClick: null,
    pick: x => ships.find(s => s.x === x) || null,
    screenOf: s => ({ x: s.x, y: 100 }),
    voiceOf: () => null,
    speak() {}
  });
  const at = (x, ev = {}) => {
    ui.drag = { x0: x, y0: 100, x1: x, y1: 100, box: false, shift: !!ev.shift };
    ui.mouseUp({ button: 0, detail: 1, ...ev });
  };
  return { ui, ships, at };
}
// Shift-clicking two ships of one type far apart adds those two only
{
  const { ui, ships, at } = space(),
    third = { ...ships[0], id: 999, x: 600 };
  ships.push(third);
  at(10);
  wait(400);
  at(20, { shift: true });
  assert.deepEqual(ids(ui.selection), ids(ships.slice(0, 2)), 'not the third ship');
}
// a double-click on a moving ship: it is no longer under the same spot, but it is the same ship
{
  const { ui, ships, at } = space();
  at(10);
  wait(300);
  ships[0].x = 200;
  at(200);
  assert.deepEqual(ids(ui.selection), ids(ships.slice(0, 2)));
}
for (const [gap, detail, twice] of [
  [340, 1, true],
  [450, 1, true],
  [600, 1, false],
  [600, 2, true]
]) {
  const { ui, ships, at } = space();
  at(10);
  wait(gap);
  at(10, { detail });
  assert.deepEqual(ids(ui.selection), ids(twice ? ships.slice(0, 2) : ships.slice(0, 1)), `${gap} ms, detail ${detail}`);
}
{
  const { ui, ships, at } = space();
  at(30);
  wait(1000);
  at(10, { shift: true });
  wait(100);
  at(10, { shift: true, detail: 2 });
  assert.deepEqual(ids(ui.selection), ids([ships[0], ships[1], ships[3]]), 'Shift adds to the selection');
  assert.equal(ui.lastClick, null, 'the pair is used up');
  wait(100);
  at(10, { detail: 3 });
  assert.deepEqual(ids(ui.selection), ids([ships[0]]), 'a third click starts again');
  wait(100);
  at(30);
  assert.deepEqual(ids(ui.selection), ids([ships[3]]), 'another type is not a pair');
}

console.log('selection double-click ok');
