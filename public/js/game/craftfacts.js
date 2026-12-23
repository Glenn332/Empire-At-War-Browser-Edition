// What a deploy screen can say about a type of craft before anyone flies it: its speed, hull and shields, its missiles
// or charged shot, how many fly together and their abilities. The same rules as when a pilot takes it over.
import { db } from '../gamedata.js';
import { parseAbilities } from './abilities.js';
import { isIonGun } from './alternatefire.js';
import { unitTypeOf } from './hangar.js';
import { spaceHullHealth } from './sim.js';
import { FIGHTER } from './spaceshooter.js';

const { isMissile, isHoming, isBomb, missilesOf } = FIGHTER;
const pretty = name => String(name || '').replace(/_/g, ' ').toLowerCase().replace(/^\w/, letter => letter.toUpperCase());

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
    guns = shots.filter(shot => !isMissile(shot)),
    kinds = [...new Set([type, craft].flatMap(each => parseAbilities(each)).map(ability => ability.kind))];
  return {
    speed: craft.num('Max_Speed', 0),
    hull: spaceHullHealth(craft, 0),
    shield: craft.num('Shield_Points', 0),
    weapon: weaponOf(shots.filter(isMissile)),
    guns: guns.length > 0,
    ion: guns.some(isIonGun),
    size: Math.max(1, type.list('Squadron_Units').length),
    abilities: kinds.map(kind => ({ Kind: kind, Name: pretty(kind) }))
  };
}

const known = new WeakMap();
export function craftFacts(type) {
  let facts = known.get(type);
  if (!facts) known.set(type, (facts = factsOf(type)));
  return facts;
}
