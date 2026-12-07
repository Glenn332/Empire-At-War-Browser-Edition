// The heat of a craft's guns (public/js/game/sfheat.js). Needs no game files: holding the trigger overheats them in 4
// to 6 seconds (hero craft a little longer), short bursts do not, letting go in time is quicker than overheating, and
// torpedoes make no heat. A linked pair heats them no faster than one gun, and a rested AI pilot never overheats them.
import assert from 'node:assert/strict';
import { HEAT, gunHeat, gunsLocked, gunsRest, heatOf, heatShot, lockGuns } from '../public/js/game/sfheat.js';

const STEP = 1 / 30,
  LASER = { name: 'Proj_Ship_Small_Laser_Cannon_Red' },
  ION = { name: 'Proj_Ship_Ion_Cannon_Small' };
const craft = name => ({ type: { name }, isFighter: true, fstate: {} });
const battle = (sf = true) => ({ time: 50, starfighterMode: sf ? {} : null });

// Flies `secs` holding the trigger while `trigger(t)` says so. Returns when the guns first overheated (or null), how
// many shots were fired and how hot they got.
function shoot(w, u, secs, { proj = LASER, trigger = () => true, linked = false, care = null } = {}) {
  const every = gunHeat(u, proj).every;
  let cd = 0,
    over = null,
    shots = 0,
    most = 0;
  for (let t = 0; t < secs; t += STEP) {
    w.time += STEP;
    cd = Math.max(0, cd - STEP);
    if (cd <= 0 && trigger(t) && !gunsRest(u, w.time, care)) {
      const hot = heatShot(w, u, proj);
      if (linked) heatShot(w, u, proj);
      shots++;
      cd = every;
      if (hot) over ??= t;
    }
    if (!gunsLocked(u, w.time)) most = Math.max(most, heatOf(u, w.time));
  }
  return { over, shots, most };
}

const report = [];
for (const name of ['A_Wing', 'X-Wing', 'Y-Wing', 'B-Wing', 'TIE_Fighter', 'TIE_Interceptor', 'TIE_Bomber', 'Millennium_Falcon', 'Slave_I', 'Some_Mod_Fighter']) {
  const held = shoot(battle(), craft(name), 10).over;
  assert.ok(held >= 4 && held <= 6.8, `${name}: held down, they overheat in ${held?.toFixed(1)} s`);
  assert.ok(Math.abs(shoot(battle(), craft(name), 10, { linked: true }).over - held) < 0.05, `${name}: a linked pair heats them no faster`);

  // bursts of a second, half a second apart, for a minute; and tapping the trigger
  const bursts = shoot(battle(), craft(name), 60, { trigger: t => t % 2 < 1 });
  assert.equal(bursts.over, null, `${name}: one second bursts never overheat them`);
  assert.ok(bursts.most < HEAT.warn, `${name}: nor even warn the pilot (${bursts.most.toFixed(2)})`);

  // letting go just in time costs less than overheating, but guns that fire slowly do not cool between shots
  const w = battle(),
    u = craft(name),
    g = gunHeat(u, LASER);
  shoot(w, u, held - 0.5);
  const hot = heatOf(u, w.time);
  assert.ok(hot > 0.7 && hot < 1, `${name}: nearly overheated (${hot.toFixed(2)})`);
  shoot(w, u, g.rest + HEAT.cool, { trigger: () => false });
  assert.equal(heatOf(u, w.time), 0, `${name}: and cold again when let go`);
  assert.ok(g.rest > g.every * 1.3 && g.rest + HEAT.cool < HEAT.lock + 0.2, `${name}: cooling in time is no slower than overheating`);

  // overheated: no shots for the whole wait, then they fire again from cold
  const o = battle(),
    v = craft(name);
  lockGuns(v, o.time);
  assert.ok(Math.abs(heatOf(v, o.time) - 1) < 1e-9);
  assert.equal(shoot(o, v, HEAT.lock - 0.1).shots, 0, `${name}: overheated guns do not fire`);
  assert.ok(shoot(o, v, 0.5).shots > 0, `${name}: and fire again after the wait`);

  // AI pilots: one who rests its guns never overheats them, and one who does not has just the same limit as anyone
  for (const care of [0.9, 0.8]) {
    const ai = shoot(battle(), craft(name), 60, { care });
    assert.equal(ai.over, null, `${name}: an AI pilot who takes care (${care}) does not overheat them`);
  }
  const careless = shoot(battle(), craft(name), 10, { care: 1 }).over;
  assert.ok(Math.abs(careless - held) < 0.05, `${name}: a careless one overheats as soon as anyone`);
  report.push(`  ${name.padEnd(18)} held ${held.toFixed(1)} s, one second bursts reach ${(bursts.most * 100).toFixed(0)}%`);
}

// ion guns have a limit of their own
assert.ok(gunHeat(craft('X-Wing'), ION).hold < gunHeat(craft('X-Wing'), LASER).hold);
// torpedoes and missiles make none, and there is none outside the Starfighter modes or on a ship
{
  const w = battle(),
    u = craft('Y-Wing');
  for (const name of ['Proj_Ship_Proton_Torpedo', 'Proj_Ship_Concussion_Missile', 'Proj_Bomb']) assert.equal(heatShot(w, u, { name }), false);
  assert.equal(heatOf(u, w.time), 0);
  const rts = battle(false),
    r = craft('X-Wing');
  assert.equal(shoot(rts, r, 12).over, null);
  assert.equal(r.fstate.heat, undefined);
  const ship = { type: { name: 'X-Wing' }, isFighter: false, fstate: {} };
  assert.equal(heatShot(w, ship, LASER), false);
}
console.log(report.join('\n'));
console.log('sf heat: ok');
