// The help with the aim of people (the rules Aim_Help, Aim_Help_Reach and Aim_Help_Unmarked): which bolts go to the enemy
// and which straight ahead, and that a player who joined shoots by the same rules on the host.
import assert from 'node:assert/strict';
import { ControlRules } from '../public/js/game/controlrules.js';
import { PilotHost } from '../public/js/game/remotepilot.js';
import { SpaceNet } from '../public/js/game/spacenet.js';
import { FIGHTER } from '../public/js/game/spaceshooter.js';
import { flownCraft } from './flown-craft.mjs';

const DEG = Math.PI / 180,
  { CFG } = FIGHTER,
  PROJ = { name: 'Bolt', num: (name, standard) => standard, vec: () => [1, 2, 3, 4], bool: () => false, str: () => '' },
  GUN = { proj: PROJ, range: 1000, speed: 1e6, mi: 0, damageType: 'Any', damage: 5 };
let number = 10;

// A craft that looks along x, with enemies so many degrees off its nose.
function scene(rules = {}) {
  const one = flownCraft(rules, {
      hitRadius: 8,
      hardpoints: [],
      weapons: [{ proj: PROJ, damage: 5, range: 1000, damageType: 'Any', recharge: 0.1, pulses: 1 }]
    }),
    { pilot, world, unit } = one,
    shots = [];
  world.launch = (proj, by, target) => void shots.push(target);
  Object.assign(pilot, {
    target: null,
    tTrack: { u: null },
    pad: { active: false },
    cockpit: { isInside: true },
    muzzleOf: (u, gun, out) => out.set(u.x, u.y, u.z),
    hearGun() {}
  });
  return Object.assign(one, {
    enemy(angle, far = 800, more = {}) {
      const other = {
        id: ++number,
        x: unit.x + Math.cos(angle * DEG) * far,
        y: unit.y + Math.sin(angle * DEG) * far,
        z: unit.z,
        speed: 0,
        heading: 0,
        isFighter: true,
        targetableUnit: true,
        hasWeapons: true,
        player: { id: 1, team: 2 },
        type: { name: 'Target' },
        ...more
      };
      world.units.push(other);
      return other;
    },
    // how many degrees off the nose the next bolt goes
    shoot() {
      pilot.fireGun(GUN, GUN, {});
      const { x, y } = shots.at(-1);
      return Math.round((Math.atan2(y - unit.y, x - unit.x) / DEG) * 100) / 100;
    }
  });
}
const marked = (angle, rules, far, more) => {
  const one = scene(rules);
  one.pilot.target = one.enemy(angle, far, more);
  return one;
};

// ---- as ever without the rules ----
assert.deepEqual(
  [2.5, 2.7, -2.5].map(angle => marked(angle).shoot()),
  [2.5, 0, -2.5]
);
assert.deepEqual(
  [1090, 1110].map(far => marked(2, {}, far).shoot()),
  [2, 0],
  'as far as a tenth past the reach of the gun'
);
{
  const one = scene();
  one.enemy(1);
  assert.equal(one.shoot(), 0, 'nobody marked it');
  assert.equal(marked(2, {}, 800, { cloaked: true }).shoot(), 2, 'a marked target keeps it when it cloaks');
  const pad = marked(4.4);
  assert.equal(pad.shoot(), 0);
  pad.pilot.pad.active = true;
  assert.equal(pad.shoot(), 4.4, 'a controller gets more of it');
}

// ---- the marked target ----
assert.deepEqual(
  [4.2, 4.4].map(angle => marked(angle, { Aim_Help: 4.3 }).shoot()),
  [4.2, 0]
);
assert.equal(marked(0.5, { Aim_Help: 0 }).shoot(), 0, 'no help at all');
assert.deepEqual(
  [390, 410, 2100].map(far => marked(2, { Aim_Help_Reach: 400 }, far).shoot()),
  [2, 0, 0]
);
assert.equal(marked(2, { Aim_Help_Reach: 2200 }, 2100).shoot(), 2);
for (const rules of [{ Aim_Help: 4.3 }, { Aim_Help_Reach: 2200 }, { Aim_Help_Unmarked: 5 }]) {
  assert.equal(marked(2, rules, 800, { cloaked: true }).shoot(), 0, 'not one that hides');
  assert.equal(marked(2, rules, 800, { cloaked: true, revealed: true }).shoot(), 2);
}
assert.equal(marked(2, {}, 800, { player: { id: 0, team: 1 } }).shoot(), 0, 'nor a friend');

// ---- an enemy nobody marked ----
{
  const rules = { Aim_Help: 4.3, Aim_Help_Unmarked: 3 },
    one = scene(rules);
  one.enemy(-2.5, 300);
  one.enemy(1.5, 900);
  one.enemy(2.8, 400);
  one.enemy(0.2, 500, { cloaked: true });
  one.enemy(0.3, 500, { player: { id: 0, team: 1 } });
  one.enemy(0.4, 500, { isFighter: false });
  one.enemy(0.5, 1300);
  assert.equal(one.shoot(), 1.5, 'the craft nearest the middle that it can see and reach');
  one.pilot.target = one.enemy(3.8);
  assert.equal(one.shoot(), 3.8, 'the marked one goes first');
  one.pilot.target = one.enemy(30);
  assert.equal(one.shoot(), 1.5, 'unless it is somewhere else');
  const fog = scene(rules);
  fog.unit.world = { ground: { weather: { sight: 600 } } };
  fog.enemy(1, 700);
  assert.equal(fog.shoot(), 0, 'not one that the weather hides');
  fog.enemy(2, 500);
  assert.equal(fog.shoot(), 2);
  const far = scene(rules);
  far.enemy(3.2);
  assert.equal(far.shoot(), 0, 'as far off as the rule says');
  const fast = scene(rules);
  fast.enemy(2, 800, { speed: 1e5, heading: Math.PI / 2 });
  assert.equal(fast.shoot(), 0, 'and only if the place to aim at is near the nose too');
  CFG.assist = !CFG.assist;
  assert.equal(one.shoot(), 0, 'the switch of the player counts for both');
  CFG.assist = !CFG.assist;
}

// ---- a player who joined: their page says where a bolt goes, by the rules the host sent it, and the host fires it there ----
for (const [rules, wanted] of [
  [{}, 0],
  [{ Aim_Help: 4.3, Aim_Help_Unmarked: 5 }, 3.5]
]) {
  const host = scene(rules),
    page = scene(),
    sent = [],
    fired = [];
  page.control.takeNet(JSON.parse(JSON.stringify(host.control.netRows())));
  page.enemy(3.5);
  page.world.launch = (...shot) =>
    SpaceNet.prototype.launch.call(
      {
        game: { spaceShooter: page.pilot },
        own: 1,
        bolt() {},
        hostId: unit => unit.id,
        session: { send: (to, message) => sent.push(JSON.parse(JSON.stringify(message))) }
      },
      ...shot
    );
  page.pilot.fireGun(GUN, GUN, {});
  assert.equal(sent.length, 1);
  host.world.launch = (proj, craft, target) => void fired.push(target);
  const remote = Object.assign(Object.create(PilotHost.prototype), { world: host.world, remote: new Map([[3, { me: host.unit }]]) });
  remote.remoteLaunch(3, sent[0]);
  assert.equal(fired.length, 1);
  assert.equal(Math.round((Math.atan2(fired[0].y, fired[0].x) / DEG) * 100) / 100, wanted);
  // what the page asks for goes on to be checked as before: no other weapon, and no faster than its own
  remote.remoteLaunch(3, { ...sent[0], p: 'Other' });
  assert.equal(fired.length, 1);
}
{
  const control = new ControlRules();
  control.set('Aim_Help', 90);
  assert.equal(control.values.Aim_Help, 15, 'no mode lets bolts turn round');
}
console.log('aim help: OK');
