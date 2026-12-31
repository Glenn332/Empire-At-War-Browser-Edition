// The computer pilots of a mode with <Computer_Pilots>: the levels a file gives, and what a pilot does about a pursuer, a
// missile, a wingman in trouble, a lost fight and a person others are already after.
import assert from 'node:assert/strict';
import { PILOT_VALUES, readPilotLevels } from '../public/js/game/pilotlevels.js';
import { CombatPilots } from '../public/js/game/combatpilots.js';
import { Crews } from '../public/js/game/crews.js';
import { ahead } from '../public/js/game/pilotsenses.js';
import { ControlRules } from '../public/js/game/controlrules.js';

// ---- the file ----
assert.equal(readPilotLevels('<Something />'), null);
assert.equal(readPilotLevels('<Computer_Pilots />'), null);
const levels = readPilotLevels(`<Computer_Pilots>
  <Level Name="Calm"><Reaction>3</Reaction><Jink_Time>0</Jink_Time><Turn>99</Turn><Missile_Dodge>0</Missile_Dodge></Level>
  <Level Name="Sharp"><Reaction>0.2</Reaction><Judgement>1</Judgement><Missile_Dodge>1</Missile_Dodge><Help_Reaction>0</Help_Reaction><Drag>0</Drag><Telegraph>0</Telegraph></Level>
  <Level Name="Winding" Like="Sharp"><Corkscrew>120</Corkscrew><Break_Curve>1</Break_Curve><Person_Hit_Speed>0.5</Person_Hit_Speed><Person_Craft_Speed>0.8</Person_Craft_Speed></Level>
  <Level Name="Sharing" Like="Sharp"><Most_On_Craft>2</Most_On_Craft></Level>
  <Level Name="Steady" Like="Sharp"><Finish_Target>4</Finish_Target></Level>
  <Level Name="Helpful" Like="Sharp"><Help_Any_Friend>1</Help_Any_Friend></Level>
  <Level Name="Sharper" Like="Sharp"><Reaction>0.1</Reaction></Level>
</Computer_Pilots>`);
assert.deepEqual([...levels.keys()], ['CALM', 'SHARP', 'WINDING', 'SHARING', 'STEADY', 'HELPFUL', 'SHARPER']);
assert.equal(levels.get('CALM').Turn, PILOT_VALUES.Turn[2], 'never past the most');
assert.equal(levels.get('CALM').Judgement, PILOT_VALUES.Judgement[0]);
assert.deepEqual([levels.get('SHARPER').Reaction, levels.get('SHARPER').Missile_Dodge], [0.1, 1]);

// a word, nothing, less than the least and more than the most, for every value
{
  const all = value =>
      Object.keys(PILOT_VALUES)
        .map(name => `<${name}>${value}</${name}>`)
        .join(''),
    wrong = readPilotLevels(`<Computer_Pilots>
      <Level><Turn>1</Turn></Level>
      <Level Name="Word" Like="Nobody">${all('much')}</Level>
      <Level Name="Empty">${all('')}</Level>
      <Level Name="Less">${all(-1e99)}</Level>
      <Level Name="More">${all(1e99)}</Level>
      <Level Name="Twice"><Turn>1</Turn></Level>
      <Level Name="twice"><Turn>0.5</Turn></Level>
    </Computer_Pilots>`);
  assert.deepEqual([...wrong.keys()], ['WORD', 'EMPTY', 'LESS', 'MORE', 'TWICE'], 'a level without a name is left out');
  for (const [name, [standard, least, most]] of Object.entries(PILOT_VALUES))
    assert.deepEqual(
      ['WORD', 'EMPTY', 'LESS', 'MORE'].map(level => wrong.get(level)[name]),
      [standard, standard, least, most],
      name
    );
  assert.equal(wrong.get('TWICE').Turn, 0.5, 'the last of two counts');
}

// ---- a small battle ----
const STEP = 1 / 30,
  SIDES = [{ id: 0, team: 'A' }, { id: 1, team: 'B' }];
let number = 0;
function battle(level = 'Sharp') {
  const world = { time: 1, units: [], projectiles: [], controlRules: new ControlRules(), flight: () => ({ follow: 90 }) };
  world.controlRules.setPilots(0, level);
  world.controlRules.setPilots(1, level);
  const shooter = { world, me: null, lastBy: new WeakMap(), crews: new Crews(), flightLimits: { z: 3000 } };
  return { world, shooter, pilots: new CombatPilots(shooter, levels) };
}
function craft({ world }, side, x, y, heading, more = {}) {
  const unit = { id: ++number, isFighter: true, player: SIDES[side], x, y, z: 0, heading, pitch: 0, speed: 200, maxSpeed: 200, turnRate: 1.6, health: 100, maxHealth: 100, shield: 0, maxShield: 0, fstate: { mode: 'form', mind: null, fireDelay: 1 }, ...more };
  world.units.push(unit);
  return unit;
}
const squadron = (...fighters) => {
  const squad = { fighters, mode: 'idle', isBomber: false };
  for (const unit of fighters) unit.squad = squad;
  return squad;
};
const near = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
function run(scene, seconds, each) {
  for (let left = seconds; left > 0; left -= STEP) {
    scene.world.time += STEP;
    for (const unit of scene.world.units) {
      if (unit.dead || unit.still) continue;
      const order = unit.straight ? null : scene.pilots.steer(unit, unit.maxSpeed);
      const { x, y, z, v, k } = order || { x: unit.x + Math.cos(unit.heading) * 100, y: unit.y + Math.sin(unit.heading) * 100, z: unit.z, v: unit.speed, k: 1 };
      assert([x, y, z, v, k].every(Number.isFinite), 'every order is a place, a speed and a turn');
      const most = unit.turnRate * k * STEP;
      unit.heading += Math.max(-most, Math.min(most, near(Math.atan2(y - unit.y, x - unit.x) - unit.heading)));
      unit.speed += Math.max(-4, Math.min(4, v - unit.speed));
      unit.x += Math.cos(unit.heading) * unit.speed * STEP;
      unit.y += Math.sin(unit.heading) * unit.speed * STEP;
      unit.z += Math.max(-3, Math.min(3, z - unit.z));
    }
    if (each?.() === false) return;
  }
}

// many meet one enemy with others farther off: a level can limit how many go after it
{
  const most = {};
  for (const level of ['Sharp', 'Sharing']) {
    const scene = battle(level);
    for (let count = 0; count < 12; count++) craft(scene, 0, 0, count * 40, 0);
    const first = craft(scene, 1, 600, 200, 0, { straight: true });
    for (let count = 0; count < 8; count++) craft(scene, 1, 850, count * 60, 0, { straight: true });
    most[level] = 0;
    run(scene, 3, () => {
      most[level] = Math.max(most[level], ...scene.world.units.map(unit => scene.pilots.senses.huntersOf(unit)));
    });
    assert(!first.dead);
  }
  assert(most.Sharp > 3 && most.Sharing <= 2, `${most.Sharp} without a limit, ${most.Sharing} with one`);
}

// a friend in trouble makes it leave the enemy before its guns, at once or when it has had its time with that one
{
  const turnsAfter = level => {
    const scene = battle(level),
      helper = craft(scene, 0, 0, 0, 0),
      own = craft(scene, 1, 500, 0, 0, { straight: true }),
      other = craft(scene, 1, 0, 700, 0, { straight: true }),
      mind = scene.pilots.pilotOf(helper);
    run(scene, 0.5);
    assert.equal(mind.target, own, level);
    let after = null;
    Object.assign(mind, { call: other, callUntil: 99 });
    run(scene, 8, () => {
      if (after === null && mind.target === other) after = scene.world.time - 1;
    });
    return after;
  };
  const [soon, late] = [turnsAfter('Sharp'), turnsAfter('Steady')];
  assert(soon < 1 && late > 3.5 && late < 5.5, `${soon} and ${late}`);
}

// a pilot with nobody to fight goes to a friend that is hunted out of its own reach
{
  const goes = level => {
    const scene = battle(level),
      idle = craft(scene, 0, 0, 0, 0),
      friend = craft(scene, 0, 2100, 0, 0, { still: true }),
      hunter = craft(scene, 1, 1700, 0, 0, { still: true });
    squadron(idle);
    squadron(friend);
    scene.pilots.pilotOf(hunter).take(friend);
    run(scene, 1);
    return idle.fstate.mind.target === hunter;
  };
  assert.deepEqual([goes('Sharp'), goes('Helpful')], [false, true]);
}

// an escort goes after what comes near the craft it stays with, and comes back to that; one without a post goes anywhere
{
  const chases = (choice, away) => {
    const scene = battle(),
      bomber = { x: 0, y: 0, z: 0, dead: false },
      escort = craft(scene, 0, 0, 200, 0),
      enemy = craft(scene, 1, 950, 200, 0, { straight: true, speed: away });
    squadron(escort);
    if (choice)
      scene.world.controlRules.setPilot(escort.squad, {
        level: 'SHARP',
        passive: false,
        around: bomber,
        radius: 500,
        speed: 1,
        stay: 1200
      });
    let farthest = 0;
    run(scene, 25, () => {
      farthest = Math.max(farthest, escort.x);
    });
    return { farthest, ends: Math.hypot(escort.x, escort.y), took: escort.fstate.mind.targetAt > 0, enemy };
  };
  const free = chases(false, 190),
    tied = chases(true, 190);
  assert(tied.took, 'it does go after it');
  assert(free.farthest > 3000 && tied.farthest < 1900 && tied.ends < 1500, `${free.farthest}, ${tied.farthest}, ends ${tied.ends} off`);
}

// a bomber sent at a ship holds its course, faster while it is far, whoever follows it
{
  const scene = battle(),
    ship = { x: 4000, y: 0, z: 0, dead: false, player: SIDES[1] },
    bomber = craft(scene, 0, 0, 0, 0);
  Object.assign(squadron(bomber), { isBomber: true, mode: 'move', target: ship, order: { kind: 'attack', target: ship } });
  craft(scene, 1, -300, 0, 0, { straight: true });
  run(scene, 5);
  assert.equal(bomber.fstate.mind.evasion.flying, false);
  assert(bomber.x > 5 * 200, 'it is on its way');
  bomber.x = 3000;
  assert.equal(scene.pilots.steer(bomber, 200), null, 'and flies its attack as ever');
}

// it shakes off a pursuer soon after its reaction time, and holds its fire meanwhile
{
  const scene = battle(),
    chased = craft(scene, 0, 0, 0, 0);
  craft(scene, 1, -300, 0, 0, { straight: true });
  run(scene, 0.15);
  assert.equal(chased.fstate.mind.evasion.flying, false, 'not at once');
  run(scene, 0.8);
  assert(chased.fstate.mind.evasion.flying);
  assert.equal(chased.fstate.mode, 'break');
  const from = chased.heading;
  run(scene, 1.5);
  assert(Math.abs(near(chased.heading - from)) + Math.abs(chased.z) / 100 > 0.3, 'it leaves its course');
}
// a calm one takes longer
{
  const scene = battle('Calm'),
    chased = craft(scene, 0, 0, 0, 0);
  craft(scene, 1, -300, 0, 0, { straight: true });
  run(scene, 1.5);
  assert(!chased.fstate.mind.evasion.flying);
}
// it chases a target of its own, stays behind a slower one and fires once that is in its sights
{
  const scene = battle(),
    hunter = craft(scene, 0, 0, 0, 0),
    prey = craft(scene, 1, 700, 150, 0, { straight: true, speed: 140 });
  let fired = false;
  run(scene, 14, () => { fired ||= hunter.fstate.mode === 'attack'; });
  assert(fired && Math.hypot(prey.x - hunter.x, prey.y - hunter.y) < 700 && ahead(hunter, prey) > 0.5);
}
// after meeting one head on it flies on before it turns back
{
  const scene = battle(),
    hunter = craft(scene, 0, 0, 0, 0);
  craft(scene, 1, 900, 0, Math.PI, { straight: true });
  let passed = false;
  run(scene, 5, () => { passed ||= hunter.fstate.mind.away > 0; });
  assert(passed);
}
// a missile is dodged by those who see it, once
{
  for (const [level, dodges] of [['Sharp', true], ['Calm', false]]) {
    const scene = battle(level),
      target = craft(scene, 0, 0, 0, 0);
    scene.world.projectiles.push({ homing: true, target, x: 400, y: 0, z: 0 });
    run(scene, 0.1);
    assert.equal(target.fstate.mind.evasion.plan === 'missile', dodges, level);
  }
}
// some wind round their course meanwhile
{
  const aside = level => {
    const scene = battle(level),
      target = craft(scene, 0, 0, 0, 0);
    scene.world.projectiles.push({ homing: true, target, x: 400, y: 0, z: 0 });
    let least = 1e9,
      most = -1e9;
    run(scene, 1.5, () => {
      const { evasion } = target.fstate.mind;
      if (evasion.plan !== 'missile' || !evasion.flying) return;
      const off = scene.pilots.order.z - evasion.height;
      least = Math.min(least, off);
      most = Math.max(most, off);
    });
    return most - least;
  };
  assert(aside('Sharp') < 1);
  assert(aside('Winding') > 80);
}
// and go on turning after a pass
{
  const turned = level => {
    const scene = battle(level),
      hunter = craft(scene, 0, 0, 0, 0);
    craft(scene, 1, 900, 0, Math.PI, { straight: true });
    let first = null,
      last = null;
    run(scene, 5, () => {
      const { mind } = hunter.fstate;
      if (!(mind.away > 0)) return first === null;
      first ??= mind.awayHeading;
      last = mind.awayHeading;
    });
    return Math.abs(near(last - first));
  };
  assert.equal(turned('Sharp'), 0);
  assert(turned('Winding') > 0.2);
}
// against a person: slower just after a hit, and never much faster than that person's craft
{
  const scene = battle('Winding'),
    pilot = craft(scene, 0, 0, 0, 0, { maxSpeed: 300 }),
    person = craft(scene, 1, 5000, 0, 0, { straight: true, maxSpeed: 200 });
  scene.pilots.isPerson = unit => unit === person;
  const speed = hitAgo => {
    const mind = { craft: pilot, level: levels.get('WINDING'), top: 300, now: 10, hitAt: 10 - hitAgo, behind: null };
    Object.assign(scene.pilots.order, { x: 0, y: 0, z: 0, v: 300, k: 1 });
    return scene.pilots.bounded(mind, person).v;
  };
  assert.equal(speed(5), 160);
  assert.equal(speed(0.5), 150);
}
// it turns on whoever is behind its wingman
{
  const scene = battle(),
    lead = craft(scene, 0, 0, 0, 0),
    wingman = craft(scene, 0, 0, 1300, 0);
  squadron(lead, wingman);
  const attacker = craft(scene, 1, -300, 0, 0, { straight: true });
  run(scene, 0.8);
  assert.equal(wingman.fstate.mind.target, attacker);
}
// badly hurt and outnumbered it falls back to its ship
{
  const scene = battle(),
    hurt = craft(scene, 0, 0, 0, 0, { health: 30 }),
    ship = { id: ++number, isMobile: true, hitRadius: 200, player: SIDES[0], x: -4000, y: 0, z: 0, still: true };
  scene.world.units.push(ship);
  for (let i = 0; i < 6; i++) craft(scene, 1, 900, i * 60 - 150, 1.5, { straight: true });
  let back = false;
  run(scene, 3, () => { back ||= hurt.fstate.mind.retreat > 0; });
  assert(back && Math.cos(hurt.heading) < 0, 'towards the ship');
}
// no more go after a person than the level says, and wingmen of a person keep to their orders
{
  const scene = battle(),
    person = craft(scene, 1, 0, 0, 0, { straight: true, pilot: {} });
  scene.shooter.me = person;
  const others = Array.from({ length: 6 }, (_, i) => craft(scene, 0, 600, i * 100 - 250, Math.PI));
  let most = 0;
  run(scene, 4, () => { most = Math.max(most, others.filter(unit => unit.fstate.mind.target === person).length); });
  assert(most >= 1 && most <= levels.get('SHARP').Most_On_Person + 1, `${most} at once`);
  const wingman = craft(scene, 1, 100, 0, 0);
  squadron(wingman).wingLead = { pilot: {} };
  run(scene, 1);
  assert.equal(wingman.fstate.mind.target, null);
}
// how far ahead: from the nose
assert(ahead({ x: 0, y: 0, z: 0, heading: 0, pitch: 0 }, { x: 10, y: 0, z: 0 }) > 0.99);
// a side without a level is left to the usual flying
{
  const scene = battle();
  scene.world.controlRules.pilots.delete(0);
  assert(!scene.pilots.flies(craft(scene, 0, 0, 0, 0)));
}
// hundreds of craft cost little
{
  const scene = battle('Sharper');
  for (let i = 0; i < 600; i++) craft(scene, i % 2, (i % 30) * 260, Math.floor(i / 30) * 260, i);
  run(scene, 1);
  const from = performance.now();
  run(scene, 2);
  const each = (performance.now() - from) / 60;
  assert(each < 12, `${each.toFixed(1)} ms a step`);
  console.log(`combat pilots ok (${each.toFixed(2)} ms a step for 600 craft)`);
}
