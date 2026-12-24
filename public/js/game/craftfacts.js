// What a deploy screen can say about a type of craft before anyone flies it: its speed, hull and shields, its missiles
// or charged shot, how many fly together and their abilities. The same rules as when a pilot takes it over.
import { db } from '../gamedata.js';
import { abilitiesOfSquadron } from './abilities.js';
import { pilotName } from './abilitytext.js';
import { isIonGun } from './alternatefire.js';
import { unitTypeOf } from './hangar.js';
import { spaceHullHealth } from './sim.js';
import { FIGHTER } from './spaceshooter.js';

const { isMissile, isHoming, isBomb, missilesOf } = FIGHTER;

function projectilesOf(type) {
  const parts = type.list('HardPoints').map(name => db.hardpoint(name)?.str('Fire_Projectile_Type'));
  return [...type.list('Projectile_Types'), ...parts].map(name => name && db.type(name)).filter(Boolean);
}

function weaponOf(shots) {
  if (!shots.length) return undefined;
  const bombs = shots.some(isBomb);
  return { Kind: bombs ? 'Bomb' : shots.some(isHoming) ? 'Missile' : 'Rocket', Most: missilesOf(bombs) };
}

function factsOf(type) {
  const craft = unitTypeOf(type) || type,
    shots = projectilesOf(craft),
    guns = shots.filter(shot => !isMissile(shot));
  return {
    speed: craft.num('Max_Speed', 0),
    hull: spaceHullHealth(craft, 0),
    shield: craft.num('Shield_Points', 0),
    weapon: weaponOf(shots.filter(isMissile)),
    guns: guns.length > 0,
    ion: guns.some(isIonGun),
    size: Math.max(1, type.list('Squadron_Units').length),
    abilities: abilitiesOfSquadron(type, craft).map(abilityRow)
  };
}

const abilityRow = ability => ({ Kind: ability.kind, Name: pilotName(ability) });

// What it carries by the numbers of the mode: none, another number, or missiles its game does not give it.
function weaponWith(own, { Missiles, Missile_Shot }) {
  if (Missiles === undefined) return own;
  if (!Missiles) return undefined;
  const shot = !own && db.type(Missile_Shot || 'Proj_Ship_Concussion_Missile');
  return { ...(own || weaponOf(shot ? [shot] : [])), Most: Missiles };
}

const known = new WeakMap();
// numbers: those the mode has for the type (craftnumbers.js), or nothing. heroes: the abilities it
// gives them (pilotabilities.js), or nothing
export function craftFacts(type, numbers, heroes = null) {
  let facts = known.get(type);
  if (!facts) known.set(type, (facts = factsOf(type)));
  if (heroes) facts = { ...facts, abilities: abilitiesOfSquadron(type, unitTypeOf(type) || type, heroes).map(abilityRow) };
  if (!numbers) return facts;
  return { ...facts, speed: numbers.Speed ?? facts.speed, hull: numbers.Hull ?? facts.hull, shield: numbers.Shield ?? facts.shield, weapon: weaponWith(facts.weapon, numbers) };
}
