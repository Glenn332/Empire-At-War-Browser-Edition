// How a battle fought as one of the units plays for the people in it: Battlefront's own numbers, what any mode with
// Direct_Control can set, and how the host's page passes it on.
import assert from 'node:assert/strict';
import { battlefrontModes } from './battlefront-lua.mjs';
import { ControlRules, NO_CONTROL, controlObject, controlRulesOf } from '../public/js/game/controlrules.js';
import { ControlScreens, ScreenSender, takeScreens } from '../public/js/game/controlscreens.js';

// the shipped rules on land
{
  const world = { time: 1, team: [0, 1], beaten: new Set(), points: [], transports: [], units: [], controlRules: new ControlRules() };
  const shooter = { world, tickets: [9, 9], ticketStart: 9, game: {}, standing: () => 5, arriving: () => false, grantTickets() {}, spend() {}, announceTo() {} };
  const { modes, clean } = await battlefrontModes({ shooter });
  modes.tell('On_Battle_Start');
  clean();
  const { values, points } = world.controlRules;
  assert.deepEqual(
    [values.Respawn_Delay, values.Player_Damage, values.Headshot_Damage, values.Soldier_Hits, values.Melee_Hits, values.Vehicle_Hits],
    [5, 1.15, 1.5, 10, 3, 4]
  );
  assert.deepEqual([values.Heal_Delay, values.Heal_Rate, values.Post_Heal_Rate, values.Fire_Time, values.Cooling], [5, 0.05, 0.12, 3.5, 0.55]);
  assert.deepEqual([values.Rockets, values.Rocket_Reload, values.Rocket_Refill, values.Grenades, values.Grenade_Refill], [6, 3, 2.5, 2, 6]);
  assert.deepEqual([values.Sprint_Speed, values.Aim_Speed, values.Hip_Speed, values.Dodge_Delay], [1.7, 0.55, 0.9, 1.4]);
  assert.deepEqual([values.Self_Aimed_Guns, values.Ion_Fire_Rate, values.Weapon_Choice], [1, 1, 1], 'a fighter over land has them too');
  assert.deepEqual([points.Soldier, points.Vehicle, points.Capture], [100, 250, 200]);
  assert.equal(world.controlRules.closed.size, 0);
}

// the shipped rules in space
{
  const players = [0, 1].map(id => ({ id, team: { id, players: [] }, factionName: 'SIDE' + id, faction: { name: 'SIDE' + id }, upgrades: new Set() }));
  const w = { time: 0, players, units: [], controlRules: new ControlRules() };
  const director = { w, game: {}, started: new Map(), reserve: () => 9, grant() {}, flying: () => 1, fleetValue: () => 0 };
  const { modes, clean, host } = await battlefrontModes({ director });
  modes.tell('On_Battle_Start');
  clean();
  const { values, points } = host.world.controlRules;
  assert.deepEqual([values.Respawn_Delay, values.Fighter_Damage_Taken, values.Ship_Damage_Taken, values.Dogfight_Damage_Taken], [3.8, 0.45, 0.7, 2]);
  assert.deepEqual([values.Boost_Speed, values.Boost_Drain, values.Boost_Refill], [1.75, 0.34, 0.13]);
  assert.deepEqual([values.Self_Aimed_Guns, values.Ion_Fire_Rate, values.Weapon_Choice], [1, 1, 1]);
  assert.deepEqual([values.Countermeasure_Delay, values.Volley_Delay, values.Leave_Area_Time], [16, 22, 10]);
  assert.deepEqual(['FIGHTER', 'BOMBER', 'CAPITAL', 'SUPER', 'STRUCTURE', undefined].map(size => host.world.controlRules.pointsOfClass(size)), [100, 120, 1200, 3000, 800, 100]);
  assert.equal(points.Corvette, 300);
}

// what a mod can set, and what it is told when it asks for something that is not there
{
  const rules = new ControlRules(),
    wrapped = new Map(),
    wrap = entity => wrapped.get(entity) || wrapped.set(entity, { entity }).get(entity);
  const tank = { squad: true },
    driver = { side: 0, squad: {} },
    scout = { side: 1, squad: {}, remote: {} },
    fallen = { side: 1, dead: true, squad: {}, remote: {} };
  const scripts = {
    land: true, world: { w: { controlRules: rules } }, wrap, absent: () => undefined,
    game: { shooter: { body: driver, rideQ: tank, remotes: new Map([[2, scout], [3, fallen]]) } }
  };
  const Control = controlObject(scripts);
  Control.Set_Rule('respawn_delay', 12);
  Control.Set_Rule('Sprint_Speed', 50);
  assert.equal(Control.Get_Rule('Respawn_Delay'), 12);
  assert.equal(rules.values.Sprint_Speed, 3);
  assert.equal(NO_CONTROL.values.Respawn_Delay, 5);
  assert.throws(() => Control.Set_Rule('Moon', 1), /Moon is no rule/);
  assert.throws(() => Control.Set_Rule('Cooling', 'fast'), /Cooling needs a number/);
  assert.throws(() => Control.Allow('Moon', false), /Moon is no thing to take over/);
  assert.throws(() => Control.Set_Points('Moon', 1), /Moon is no kind that gives points/);
  Control.Set_Points('Capture', 500);
  assert.equal(Control.Get_Points('Capture'), 500);

  // the vehicle counts for its driver, and the dead for nobody
  assert.deepEqual(Control.Get_Units().map(found => found.entity), [tank, scout.squad]);
  assert.deepEqual(Control.Get_Units({ __player: { id: 1 } }).map(found => found.entity), [scout.squad]);

  const soldier = { squad: {} },
    crew = { squad: { crew: {} } };
  assert.ok(rules.allowsUnit(soldier) && rules.allowsUnit(crew));
  Control.Allow('Vehicle', false);
  assert.ok(rules.allowsUnit(soldier) && !rules.allowsUnit(crew));
  Control.Allow('Take_Over', false);
  assert.ok(!rules.allowsUnit(soldier));
  Control.Allow('Fighter', false);
  assert.deepEqual([{ isHangar: true }, { isSquad: true }, { isSeat: true }, {}].map(craft => rules.allowsCraft(craft)), [false, false, true, true]);
  Control.Allow('Fighter', true);
  assert.ok(rules.allowsCraft({ isSquad: true }));

  // the other players get all of it when they join, then only what changes
  const sent = [],
    sender = new ScreenSender(new ControlScreens(), (peer, message) => sent.push(JSON.parse(JSON.stringify(message))), rules);
  sender.join(4);
  sender.step([4]);
  assert.equal(sent.length, 1);
  Control.Set_Rule('Grenades', 5);
  Control.Set_Rule('Grenades', 5);
  sender.step([4]);
  sender.step([4]);
  assert.equal(sent.length, 2);
  const game = { world: { controlScreens: new ControlScreens(), controlRules: new ControlRules() }, modeHud() {} };
  assert.ok(takeScreens(game, null, sent[1]));
  assert.deepEqual(game.world.controlRules.values, rules.values);
  assert.deepEqual(game.world.controlRules.points, rules.points);
  assert.deepEqual([...game.world.controlRules.closed], [...rules.closed]);

  // a broken message leaves the usual rules and never goes past the limits
  game.world.controlRules.takeNet({ V: { Respawn_Delay: 'soon', Sprint_Speed: 90, Moon: 4 }, P: null, X: ['Moon', 'Gunner'] });
  assert.equal(game.world.controlRules.values.Respawn_Delay, 5);
  assert.equal(game.world.controlRules.values.Sprint_Speed, 3);
  assert.equal(game.world.controlRules.values.Moon, undefined);
  assert.deepEqual([...game.world.controlRules.closed], ['Gunner']);
  assert.equal(controlRulesOf(undefined), NO_CONTROL);
}

console.log('battlefront control: ok');
