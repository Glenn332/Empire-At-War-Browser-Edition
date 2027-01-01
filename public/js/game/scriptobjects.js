import { db } from '../gamedata.js';
import { animName, getALA } from '../ala.js';
import { LOGIC_FPS } from './fighterflight.js';
import { TacticalMarker } from './tacticalobjects.js';

// What a space battle holds for its scripts only: the wreck a destroyed ship leaves (Death_Clone), whose Lua_Script runs
// as that of any object, and the effects scripts make or hang on a unit. As in the original game each is an object with a
// type, an owner and a position, which ends by itself or when a script takes it away. The page draws them on its own.

function add(world, type, player, at, id, seconds) {
  const object = new TacticalMarker({ type, id, pos: [at.x, at.y, at.z || 0] }, () => player);
  object.scriptOnly = true;
  object.until = world.time + seconds;
  (world.scriptObjects ||= []).push(object);
  return object;
}

// How long a wreck stays: its death animation and the time it lies there after it, or its tumble.
function wreckSeconds(type, tumbles) {
  const tumble = tumbles ? type.num('Spin_Away_On_Death_Time', 0) : 0;
  if (tumble > 0) return tumble;
  const lies = type.num('Death_Persistence_Duration', 0),
    file = type.str('Space_Model_Name'),
    dying = file && getALA(animName(file, 'DIE'));
  return lies < 0 ? Infinity : (dying ? dying.duration : 0) + lies + type.num('Death_Fade_Time', 0);
}

export function addScriptedWreck(world, unit, clone, id, tumbles) {
  if (clone === unit.type || !clone.str('Lua_Script').trim()) return null;
  return add(world, clone, unit.player, unit, id, wreckSeconds(clone, tumbles));
}

// The scripts of the wrecks a type can leave.
export const wreckScripts = type =>
  type
    .tuples('Death_Clone')
    .map(([, name]) => db.type(name)?.str('Lua_Script').trim())
    .filter(Boolean);

// Of the types a wreck's script names, the pieces it can leave behind: what has no price. The ships it names are only
// compared with the one that was lost, and their art would make every battle slower to load.
export const wreckPieces = types =>
  [...types].filter(type => !type.num('Build_Cost_Credits', 0) && !type.num('Tactical_Build_Cost_Multiplayer', 0));

export const isEffectType = type => type.tag.toLowerCase() === 'particle';

// An effect without Particle_Lifetime_Frames stays until a script takes it away or the unit it hangs on is gone.
export function addEffect(world, type, player, at, id, host = null, bone = '') {
  const frames = type.num('Particle_Lifetime_Frames', 0),
    effect = add(world, type, player, at, id, frames > 0 ? frames / LOGIC_FPS : Infinity),
    file = type.str('Space_Model_Name') || type.str('Land_Model_Name');
  effect.host = host;
  effect.isEffect = true;
  if (file && (host ? world.viewerSees(host) : !world.viewFogged(effect.x, effect.y)))
    world.fx.scriptEffect?.(id, file, { x: effect.x, y: effect.y, z: effect.z }, type.num('Scale_Factor', 1), host, bone);
  return effect;
}

export function stepScriptObjects(world) {
  world.scriptObjects = world.scriptObjects.filter(object => {
    if (!object.dead && world.time < object.until && !object.host?.dead) return true;
    object.dead = true;
    if (object.isEffect) world.fx.endScriptEffect?.(object.id);
    return false;
  });
}
