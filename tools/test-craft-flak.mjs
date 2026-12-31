// Fire of the big guns of ships at craft (craftflak.js, <Flak At_Craft="...">): only guns that may not aim at craft fire, at
// craft of the other side in reach, their shots go off beside them, and nothing of the battle changes.
import assert from 'node:assert/strict';
import { readBattleEffects } from '../public/js/game/battleeffects.js';
import { BattleFlak } from '../public/js/game/battleflak.js';
import { parseXML } from '../public/js/xml.js';

const flakOf = row => readBattleEffects(parseXML(`<Battle_Effects>${row}</Battle_Effects>`).child('Battle_Effects')).Flak;
assert.equal(flakOf('<Flak />').atCraft, null, 'off without the attribute');
for (const slip of ['', 'word', '9', '5 2', '-1 4', '100 Infinity', '1 1e309'])
  assert.equal(flakOf(`<Flak At_Craft="${slip}" />`).atCraft, null, slip);
assert.deepEqual(flakOf('<Flak Beside="9 Infinity" />').beside, [110, 300], 'one without an end is none');
assert.ok(flakOf('<Flak Beside="9 1e308" />').beside[1] < 1e6, 'and one past all sense is held');
const options = flakOf('<Flak File="P_F" At_Craft="500 5200" Beside="110 300" Size="50 60" />');
assert.deepEqual(
  [options.atCraft, options.beside, options.craftSize],
  [
    [500, 5200],
    [110, 300],
    [50, 60]
  ]
);

const proj = {
    name: 'BIG',
    num: (name, usual) => ({ Max_Speed: 40 })[name] ?? usual,
    str: () => '',
    bool: (name, usual) => usual,
    list: () => []
  },
  gun = kinds => ({
    isWeapon: true,
    alive: true,
    proj,
    restrict: new Set(kinds),
    pulses: 3,
    pulseDelay: 0.3,
    worldPos: out => Object.assign(out, { x: 0, y: 0, z: 0 })
  }),
  ships = { id: 1, team: { id: 1 } },
  raiders = { id: 2, team: { id: 2 } },
  both = ['FIGHTER', 'BOMBER'],
  ship = { id: 1, isMobile: true, player: ships, x: 0, y: 0, z: 0, heading: 0, hardpoints: [gun(both), gun([]), gun(['FIGHTER'])] },
  craft = { id: 2, isFighter: true, player: raiders, x: 2000, y: 0, z: 0, heading: Math.PI, speed: 0 };
function play(units, seconds = 20) {
  const bursts = [],
    heard = [],
    drawn = [],
    flight = {
      world: { units, arcOf: () => null, inArc: () => true, hearHardpoint: (unit, hardpoint) => heard.push(hardpoint) },
      play: (name, x, y, z, scale) => bursts.push({ x, y, z, scale }),
      styled: () => false,
      shot: () => false,
      tintOf: () => [1, 1, 1]
    },
    flak = new BattleFlak(flight, options);
  for (let i = 0; i < seconds * 30; i++) {
    flak.step(1 / 30);
    flak.atCraft.draw(null, { add: (...line) => drawn.push(line) });
  }
  return { bursts, heard, drawn };
}
const { bursts, heard, drawn } = play([ship, craft]);
assert(bursts.length > 5 && heard.length >= bursts.length, 'it fires: ' + bursts.length);
assert(
  heard.every(hardpoint => hardpoint === ship.hardpoints[0]),
  'only the gun that may not aim at craft'
);
// (a shot goes off in the frame in which it reaches its mark, so up to a step behind it)
for (const { x, y, z, scale } of bursts) {
  const beside = Math.hypot(y, z);
  assert(beside > 40 && beside < 380 && x > 1200 && x < 2200 && scale >= 0.5 && scale <= 0.6, `at ${x}, ${y}, ${z}`);
}
assert(drawn.length > bursts.length && drawn.flat().every(Number.isFinite), 'its shots are seen on their way');
assert.deepEqual([craft.x, craft.y, ship.x], [2000, 0, 0]);
for (const [what, units] of [
  ['no craft', [ship]],
  ['nobody', []],
  ['a craft too near', [ship, { ...craft, x: 100 }]],
  ['a craft too far', [ship, { ...craft, x: 9000 }]],
  ['its own craft', [ship, { ...craft, player: ships }]],
  ['a dead ship', [{ ...ship, dead: true }, craft]],
  ['a ship in its jump', [{ ...ship, hyper: {} }, craft]],
  ['a gun that is gone', [{ ...ship, hardpoints: [{ ...gun(both), alive: false }] }, craft]],
  ['a gun with a ship to fire at', [{ ...ship, hardpoints: [{ ...gun(both), target: ship }] }, craft]],
  ['a ship without guns', [{ ...ship, hardpoints: undefined }, craft]]
])
  assert.equal(play(units, 10).heard.length, 0, what);
const many = play(
  [
    ship,
    ...Array.from({ length: 30 }, (_, i) => ({ ...ship, id: 10 + i, hardpoints: Array.from({ length: 40 }, () => gun(both)) })),
    craft
  ],
  8
);
assert(many.heard.length > 500 && many.drawn.length / (8 * 30) <= 120, 'no more shots than can be drawn');
console.log('craft flak ok');
