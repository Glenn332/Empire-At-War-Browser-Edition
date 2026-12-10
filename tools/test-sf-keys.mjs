// In a Starfighter battle none of the RTS's keys or mouse controls do anything, in flight or out of it, with or without
// Ctrl or Alt. The flight keys, Escape and pause still work, and an RTS battle keeps all of its own.
import assert from 'node:assert/strict';
const { UI } = await import('../public/js/game/ui.js');
const { ACTIONS, keysOf } = await import('../public/js/game/keybinds.js');
// (set up once the page's modules have loaded without one)
globalThis.document = { body: { classList: { toggle: () => did.push('hud'), remove() {}, add() {} } }, pointerLockElement: null, hasFocus: () => true, getElementById: () => null };

let did = [];
const log = what => () => did.push(what);
function page({ sf, flying = false, net = false }) {
  const squad = { id: 7, dead: false, isSquad: true, isMobile: true, fighters: [{ dead: false, abilities: [] }], type: {} };
  const ui = Object.create(UI.prototype);
  squad.player = ui;
  const rig = { home: { x: 0, y: 0 }, clamp() {}, wheel: log('zoom'), pan: log('pan'), yaw: 0, x: 0, y: 0 };
  const own = {
    keys: new Set(),
    selection: [squad],
    groups: new Map([[1, [squad]]]),
    mouse: {},
    r: { rig, dom: {}, width: 100, height: 100 },
    ctl: flying ? { battlefront: true } : null,
    direct: flying ? squad : null,
    player: ui,
    world: { starfighterMode: sf ? {} : null, selectables: () => [squad], winner: null },
    game: {
      setup: {},
      menus: { open: false },
      cine: { on: false, toggle: log('cinematic') },
      advisor: { openLog: log('advisor'), openHolocron: log('holocron') },
      audio: { unlock() {}, play() {} },
      sfNet: net ? {} : null,
      toggleMenu: log('menu'),
      togglePause: log('pause'),
      setSpeed: log('speed'),
      command: log('command'),
      message: log('message'),
      openChat: log('chat')
    },
    bar: Object.fromEntries(['bWeapon', 'bPing', 'bReinforce', 'bRetreat'].map(k => [k, { click: log(k) }]))
  };
  // (some of these are worked out from others on the page)
  for (const [k, value] of Object.entries(own)) Object.defineProperty(ui, k, { value, writable: true, configurable: true });
  // what the keys lead to
  for (const k of ['togglePossession', 'toggleDirect', 'toggleChase', 'releaseDirect', 'zoom', 'startTrack', 'endTrack', 'stop', 'useAbilityAt', 'select', 'arm', 'holdLiveScoreboard', 'cycleBattlefrontHardpoint', 'setWingmanDirective', 'cycleWingmanSpacing', 'cycleWingmanFormation', 'hopBattlefrontSquadron', 'findTargetInFront', 'findNearestEnemyFighter', 'pick', 'repairTarget'])
    Object.defineProperty(ui, k, { value: log(k), writable: true, configurable: true });
  ui.canSelect = () => true;
  ui.sfMenuUp = () => false;
  return ui;
}
const press = (ui, combo) => {
  const parts = combo.split('+');
  const code = parts.pop();
  did = [];
  let kept = false;
  ui.keyDown({ code, ctrlKey: parts.includes('Ctrl'), shiftKey: parts.includes('Shift'), altKey: parts.includes('Alt'), repeat: false, target: null, preventDefault: () => (kept = true) });
  return { did: did.join(), kept };
};

// every RTS key (its page of the key settings, less the shooter's, the galactic map's and the mouse's), and the control
// groups' Ctrl keys
const OWN = new Set(['PAUSE', 'INITIATE_CHAT']);
const rts = ACTIONS.filter(a => !/^(FLIGHT|SHOOTER)_/.test(a.id) && !/_PLANET$/.test(a.id) && !a.mouse && !OWN.has(a.id));
const combos = [...new Set([...rts.flatMap(a => keysOf(a.id)), 'Ctrl+Digit1', 'Ctrl+Digit5'])];
const flight = new Set(ACTIONS.filter(a => a.id.startsWith('FLIGHT_')).flatMap(a => keysOf(a.id)));
assert.ok(combos.length > 40, 'the RTS keys were found');

// out of flight (the Hangar is not up, nor a craft flown): nothing at all
{
  const ui = page({ sf: true });
  for (const c of combos) assert.equal(press(ui, c).did, '', `${c} out of flight`);
  for (const c of ['Tab', 'Ctrl+KeyA', 'Ctrl+Digit1', 'Home']) assert.equal(press(ui, c).kept, true, `${c} is kept from the browser`);
  assert.equal(press(ui, 'KeyP').did, 'pause', 'pause is ours');
  assert.equal(press(ui, 'Escape').did, 'menu', 'Escape opens the menu, whatever is selected');
  assert.equal(press(page({ sf: true, net: true }), 'KeyP').did, 'holdLiveScoreboard', 'in multiplayer, pause shows the scoreboard');
  assert.equal(press(page({ sf: true, net: true }), 'Enter').did, 'chat', 'in multiplayer, Enter opens the chat box');
  assert.equal(press(page({ sf: true, net: true, flying: true }), 'Enter').did, 'chat', 'in flight too');
  assert.equal(press(ui, 'Enter').did, '', 'and alone, nothing');
}
// in flight: what is not a flight key does nothing, and a flight key does its own job
{
  const ui = page({ sf: true, flying: true });
  for (const c of combos.filter(c => !flight.has(c) && c !== 'Space')) assert.equal(press(ui, c).did, '', `${c} in flight`);
  for (const [c, what] of [['KeyQ', 'cycleBattlefrontHardpoint'], ['Digit1', 'setWingmanDirective'], ['BracketLeft', 'hopBattlefrontSquadron'], ['Space', 'pause'], ['Escape', 'menu']])
    assert.equal(press(ui, c).did, what, `${c} in flight`);
}
// clicks, the wheel, a touch, and the RTS camera's held keys
{
  const ui = page({ sf: true });
  did = [];
  for (const button of [0, 1, 2]) ui.mouseDown({ button, buttons: 1 << button, clientX: 5, clientY: 5, preventDefault() {}, ctrlKey: button === 1 });
  ui.wheel({ deltaY: 100 });
  ui.touchView(5, 5, 1);
  ui.minimapClick({ button: 2 });
  assert.equal(did.join(), '', 'no clicks, zoom or minimap');
  assert.ok(!ui.drag && !ui.turnDrag && !ui.ctrlTurn && !ui.pendingCommand, 'and no drag starts');
}
// an RTS battle keeps its keys
{
  const ui = page({ sf: false });
  for (const [c, what] of [['Tab', 'holocron'], ['Equal', 'speed'], ['KeyX', 'stop'], ['KeyR', 'useAbilityAt'], ['KeyN', 'bReinforce'], ['KeyY', 'bRetreat'], ['KeyC', 'bPing'], ['KeyZ', 'bWeapon'], ['KeyV', 'toggleDirect'], ['KeyH', 'hud'], ['Alt+KeyC', 'startTrack'], ['Ctrl+KeyA', 'select'], ['KeyG', 'arm'], ['Escape', 'select']])
    assert.ok(press(ui, c).did.startsWith(what), `${c} in an RTS battle (got ${did})`);
  did = [];
  ui.wheel({ deltaY: 100 });
  ui.touchView(5, 5, 1);
  assert.deepEqual(did, ['zoom', 'pan'], 'and its camera');
}
console.log('sf keys ok:', combos.length, 'RTS keys');
process.exit(0);
