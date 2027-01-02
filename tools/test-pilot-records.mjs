// What each person did with their own hands (pilotrecords.js): shots and hits, kills by kind, damage, assists, losses by
// cause, the time in each craft, only while they fly, and how a player who joined gets theirs.
import assert from 'node:assert/strict';
import { ControlRules } from '../public/js/game/controlrules.js';
import { PilotRecords, recordFrom, recordRow } from '../public/js/game/pilotrecords.js';
import { ShooterBattle } from '../public/js/game/shooterbattle.js';
import { World } from '../public/js/game/sim.js';
import { SpaceNet } from '../public/js/game/spacenet.js';

const GUEST = 3;
const [ours, theirs] = [0, 1].map(id => ({ id, team: { id } })),
  shot = category => ({ str: () => category, bool: () => false }),
  [bolt, missile] = [shot('LASER'), shot('MISSILE')],
  unit = (name, player, more) => ({
    type: { name, bool: tag => !!more?.hero && tag === 'Is_Named_Hero' },
    player,
    sizeClass: 'FIGHTER',
    isFighter: true,
    health: 100,
    shield: 50,
    ...more
  }),
  me = unit('X', ours),
  wingman = unit('X', ours),
  guest = unit('Y', ours),
  sent = [],
  rules = new ControlRules(),
  shooter = Object.assign(Object.create(ShooterBattle.prototype), {
    me,
    world: { time: 0, controlRules: rules },
    game: {},
    lastBy: new WeakMap(),
    net: {
      peers: new Set([GUEST]),
      remote: new Map([[GUEST, { me: guest }]]),
      session: { send: (...message) => sent.push(structuredClone(message)) }
    }
  }),
  records = (shooter.records = new PilotRecords(shooter));
guest.pilot = { isRemote: true, peer: GUEST };

function strike(target, from, amount, more = {}) {
  if (from) shooter.lastBy.set(target, from);
  records.watch(target, { from, damageType: 'Damage_Laser', ...more }, () => {
    const shield = Math.min(target.shield, amount);
    target.shield -= shield;
    target.health -= amount - shield;
    if (target.health > 0) return;
    target.dead = true;
    records.lost(target);
  });
}

// ---- off until a script asks ----
records.fired(me, bolt);
strike(unit('T', theirs), me, 500, { proj: bolt, person: 0 });
records.step(1);
assert.deepEqual([records.people.size, sent.length], [0, 0]);
rules.set('Pilot_Records', 1);

// ---- shots, hits and kills ----
const mine = () => records.of(0),
  foe = unit('T', theirs),
  bomber = unit('B', theirs, { sizeClass: 'BOMBER', hero: true }),
  cruiser = unit('C', theirs, { sizeClass: 'CAPITAL', isFighter: false, health: 5000 });
for (const proj of [bolt, bolt, bolt, missile]) records.fired(me, proj);
records.fired(me, bolt, { isSelfAimed: true });
records.fired(wingman, bolt);
strike(foe, me, 60, { proj: bolt, person: 0 });
strike(foe, guest, 20, { proj: bolt, person: GUEST });
strike(foe, me, 100, { proj: missile, person: 0 });
assert.deepEqual([mine().Shots, mine().Hits, mine().Missiles, mine().Missile_Hits, mine().Kills.Fighter], [3, 1, 1, 1, 1]);
assert.equal(mine().Damage_To_Craft, 130, 'no more than was left');
assert.deepEqual([records.of(GUEST).Assists, records.of(GUEST).Kills.Fighter, mine().Assists], [1, 0, 0]);
strike(bomber, me, 500, { proj: bolt, person: 0, isSelfAimed: true });
assert.deepEqual(
  [mine().Kills.Bomber, mine().Heroes, mine().Hits, mine().Best_Streak],
  [1, 1, 1, 2],
  'a gun that aims itself kills, but says nothing of the aim'
);
strike(cruiser, me, 40, { proj: missile, blast: true });
assert.deepEqual([mine().Damage_To_Ships, mine().Missile_Hits], [40, 1], 'a blast is no hit of its own');
records.hardpoint(cruiser);
assert.equal(mine().Hardpoints, 1);

// ---- only the own hands ----
const before = JSON.stringify([...records.people]);
strike(unit('T', theirs), wingman, 500, { proj: bolt, person: null });
strike(unit('T', theirs), me, 500, { proj: bolt, person: null });
strike(unit('X', ours), me, 500, { proj: bolt, person: 0 });
assert.equal(
  JSON.stringify([...records.people]),
  before,
  'neither a wingman, nor a shot of the computer from the same craft, nor one of the own side'
);
shooter.me = null;
strike(unit('T', theirs), me, 500, { proj: bolt, person: 0 });
assert.equal(mine().Kills.Fighter, 2, 'a shot that lands after the pilot has left counts');
shooter.me = me;

// ---- losses ----
records.step(0.5);
strike(guest, foe, 500, { proj: bolt, person: null });
strike(me, null, 500, { damageType: 'Damage_Default' });
assert.deepEqual([records.of(GUEST).Losses.Craft, mine().Losses.Crash], [1, 1]);
assert.deepEqual(recordRow(mine()).Craft, [{ Type: 'X', Time: 0.5, Kills: 3, Losses: 1, Shots: 3, Hits: 2 }]);
const next = (shooter.me = unit('Z', ours));
strike(unit('T', theirs), next, 500, { proj: bolt, person: 0 });
assert.equal(mine().Best_Streak, 3, 'a streak ends with the craft');
records.lost(next);
assert.equal(mine().Losses.Other, 1);

// ---- the page of a player who joined ----
sent.length = 0;
shooter.world.time = 5;
records.step(0.1);
assert.deepEqual([sent.length, sent[0][0], sent[0][1].k], [1, GUEST, 'ss-record'], "theirs and nobody else's");
const page = { game: { spaceShooter: {} } };
SpaceNet.prototype.clientMessage.call(page, sent[0][1]);
assert.equal(page.game.spaceShooter.sentRecord.Losses.Craft, 1);
assert.equal(recordFrom(null), undefined);
const odd = recordFrom({ Kills: { Fighter: -4, Nonsense: 5 }, Shots: 'x', Craft: { X: null } });
assert.deepEqual([odd.Kills.Fighter, odd.Kills.Nonsense, odd.Shots, odd.Craft.X.Time], [0, undefined, 0, 0]);
// ---- a shot in flight still knows who fired it, until it lands ----
{
  shooter.me = me;
  const world = Object.assign(Object.create(World.prototype), {
      projectiles: [],
      _hitters: [cruiser],
      strikeAlong: 1,
      strikePart: null,
      damage: (target, amount, options) => strike(target, options.from, amount, options),
      projectileImpact() {}
    }),
    def = Object.assign(shot('LASER'), { num: () => 0 }),
    land = more => world.shotStruck(world.addShot({ def, damage: 10, from: me, x: 0, y: 0, z: 0, ...more }), 0, 0, 0, 0),
    counted = () => [mine().Hits, mine().Damage_To_Ships],
    [hits, damage] = counted();
  land({ person: null, isSelfAimed: false });
  assert.deepEqual(counted(), [hits, damage], 'one the computer fired from the craft a person flies now is not theirs');
  land({ person: 0, isSelfAimed: true });
  assert.deepEqual(counted(), [hits, damage + 10], 'one of a gun that aims itself says nothing of the aim');
  shooter.me = null;
  land({ person: 0, isSelfAimed: false });
  assert.deepEqual(counted(), [hits + 1, damage + 20], 'and one that lands after the pilot has left is');
  shooter.me = next;
}

// ---- after the battle ----
shooter.game.over = true;
records.fired(next, bolt);
assert.equal(mine().Shots, 3, 'nothing counts after the battle');
console.log('pilot records ok');
