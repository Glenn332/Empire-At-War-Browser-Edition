// A Blast ability uses Damage_To_Craft and Edge_Damage_To_Craft for craft, and falls back to Damage and Edge_Damage when left out.
import assert from 'node:assert/strict';
import { readPilotAbilities } from '../public/js/game/abilityfile.js';
import { ACT } from '../public/js/game/abilityacts.js';

const teamA = { id: 0 };
const teamB = { id: 1 };
const playerA = { id: 0, team: teamA };
const playerB = { id: 1, team: teamB };

function runBlast(skill, targets) {
  const hits = new Map();
  const user = { x: 0, y: 0, z: 0, player: playerA, isFighter: true, dead: false, hyper: false, targetableUnit: true };
  const world = {
    time: 0,
    units: [user, ...targets],
    damage(target, amount) {
      hits.set(target, (hits.get(target) || 0) + amount);
    }
  };
  let active = null;
  const rules = {
    world,
    skillOf: () => skill,
    sound() {},
    mark(owner, _state, phase, seconds) {
      active = {
        user: owner,
        phase,
        since: world.time,
        until: world.time + seconds,
        places: [],
        put(at, time) {
          this.places.push(at.x, at.y, at.z || 0, time);
        },
        turn(next, since, until) {
          this.phase = next;
          this.since = since;
          this.until = until;
        }
      };
      return active;
    }
  };
  ACT.Blast.start(rules, user, { def: { skill } });
  world.time = skill.values.Fuse;
  ACT.Blast.step(rules, active);
  world.time = skill.values.Fuse + skill.values.Radius / skill.values.Wave_Speed;
  ACT.Blast.step(rules, active);
  return hits;
}

const unit = (x, isFighter) => ({
  x,
  y: 0,
  z: 0,
  player: playerB,
  isFighter,
  dead: false,
  hyper: false,
  targetableUnit: true,
  hitRadius: 0
});

// ---- own damage for craft vs ships ----
{
  const parsed = readPilotAbilities(`
    <Pilot_Abilities>
      <Ability Name="Charge" Act="Blast" Fuse="1" Radius="400" Wave_Speed="400"
        Damage="150" Edge_Damage="60" Damage_To_Craft="60" Edge_Damage_To_Craft="30" />
    </Pilot_Abilities>
  `);
  const skill = parsed.abilities.get('CHARGE');
  assert.equal(skill.values.Damage_To_Craft, 60, 'reader keeps Damage_To_Craft');
  assert.equal(skill.values.Edge_Damage_To_Craft, 30, 'reader keeps Edge_Damage_To_Craft');

  const craftCenter = unit(0, true),
    craftMid = unit(200, true),
    craftEdge = unit(400, true),
    shipCenter = unit(0, false),
    shipMid = unit(200, false),
    shipEdge = unit(400, false);
  const hits = runBlast(skill, [craftCenter, craftMid, craftEdge, shipCenter, shipMid, shipEdge]);

  assert.equal(hits.get(craftCenter), 60, 'craft at center takes Damage_To_Craft');
  assert.equal(hits.get(craftMid), 45, 'craft halfway takes interpolated craft damage');
  assert.equal(hits.get(craftEdge), 30, 'craft at edge takes Edge_Damage_To_Craft');
  assert.equal(hits.get(shipCenter), 150, 'ship at center takes Damage');
  assert.equal(hits.get(shipMid), 105, 'ship halfway takes interpolated ship damage');
  assert.equal(hits.get(shipEdge), 60, 'ship at edge takes Edge_Damage');
}

// ---- defaults when craft damage attributes are left out ----
{
  const parsed = readPilotAbilities(`
    <Pilot_Abilities>
      <Ability Name="Plain" Act="Blast" Fuse="1" Radius="400" Wave_Speed="400" Damage="100" Edge_Damage="20" />
    </Pilot_Abilities>
  `);
  const skill = parsed.abilities.get('PLAIN');
  const craftCenter = unit(0, true),
    craftEdge = unit(400, true),
    shipCenter = unit(0, false);
  const hits = runBlast(skill, [craftCenter, craftEdge, shipCenter]);
  assert.equal(hits.get(craftCenter), 100, 'craft at center falls back to Damage');
  assert.equal(hits.get(craftEdge), 20, 'craft at edge falls back to Edge_Damage');
  assert.equal(hits.get(shipCenter), 100, 'ship at center still takes Damage');
}

// ---- explicit zero and Like inheritance and bad values ----
{
  const parsed = readPilotAbilities(`
    <Pilot_Abilities>
      <Ability Name="Base" Act="Blast" Fuse="1" Radius="400" Wave_Speed="400"
        Damage="120" Edge_Damage="40" Damage_To_Craft="0" Edge_Damage_To_Craft="0" />
      <Ability Name="Child" Like="Base" />
      <Ability Name="Bad" Act="Blast" Fuse="1" Radius="400" Wave_Speed="400"
        Damage="80" Edge_Damage="20" Damage_To_Craft="oops" Edge_Damage_To_Craft="nope" />
    </Pilot_Abilities>
  `);
  const c0 = unit(0, true),
    c1 = unit(400, true),
    s0 = unit(0, false);
  const childHits = runBlast(parsed.abilities.get('CHILD'), [c0, c1, s0]);
  assert.equal(childHits.get(c0), 0, 'explicit zero craft damage is respected and inherited');
  assert.equal(childHits.get(c1), 0, 'explicit zero craft edge damage is respected and inherited');
  assert.equal(childHits.get(s0), 120, 'ship damage is unaffected by zero craft damage');

  const badCraftCenter = unit(0, true),
    badCraftEdge = unit(400, true);
  const badHits = runBlast(parsed.abilities.get('BAD'), [badCraftCenter, badCraftEdge]);
  assert.equal(badHits.get(badCraftCenter), 80, 'bad Damage_To_Craft falls back to Damage');
  assert.equal(badHits.get(badCraftEdge), 20, 'bad Edge_Damage_To_Craft falls back to Edge_Damage');
}

console.log('blast-craft-damage ok');
