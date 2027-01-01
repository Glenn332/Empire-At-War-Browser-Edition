// A building that can be sold and also builds something lists what it builds on the command bar, as in the original
// game; its Sell button floats beside it. One that builds nothing keeps its own panel with the Sell tab.
import assert from 'node:assert/strict';
import { CommandBar } from '../public/js/game/hud.js';

const player = { upgrades: new Set() },
  enemy = { upgrades: new Set() };
const buildType = name => ({ name, tag: 'GroundCompany', str: () => '', has: () => false, list: () => [], bool: () => false });
const infantry = buildType('Infantry'),
  lockedTank = buildType('Locked_Tank');
const structure = (offers, owner = player) => ({
  structure: true,
  isSquad: false,
  isMobile: false,
  isPad: false,
  sellable: true,
  dead: false,
  player: owner,
  offers,
  abilities: [{ def: { kind: 'SELL' } }],
  type: buildType('Structure')
});
const barFor = (...selection) =>
  Object.assign(Object.create(CommandBar.prototype), {
    unitScroll: 0,
    buildScroll: 0,
    game: { land: true },
    world: {
      buildOptions: building => building.offers,
      cantBuild: (building, type) => (type === lockedTank ? 'Requires Technology Level 2' : null)
    },
    ui: { selection, builder: () => selection.find(selected => selected.player === player) || null },
    human: player
  });
Object.defineProperty(CommandBar.prototype, 'player', { value: player, configurable: true });
const listed = bar =>
  bar
    .layout()
    .items.filter(Boolean)
    .map(item => item.build?.name || 'panel');

const barracks = structure([infantry, lockedTank]),
  turret = structure([]);
assert.deepEqual(listed(barFor(barracks)), ['Infantry'], 'a sellable barracks lists what it can build now');
assert.equal(barFor(barracks).sellableBuilder(), barracks, 'and keeps its Sell button');

assert.deepEqual(listed(barFor(turret)), ['panel'], 'a turret that builds nothing shows its own panel');
assert.equal(barFor(turret).sellableBuilder(), null, 'with the Sell tab on the bar');

const shield = structure([lockedTank]);
assert.deepEqual(listed(barFor(shield)), [], 'a list that is still locked leaves the bar empty');
assert.equal(barFor(shield).sellableBuilder(), shield, 'but the building can still be sold');

assert.equal(barFor(barracks, turret).sellableBuilder(), null, 'several selected buildings show their panels');
assert.equal(barFor(structure([infantry], enemy)).sellableBuilder(), null, 'the building of another player offers nothing');
console.log('ok');
