// The starfighters' dogfighting, as the rest of the game sees it: how AI craft decide (the pilot AI itself is in pilotai/,
// and sfpilotadapter.js connects it to this engine), and where a person has to aim.
import { db } from '../gamedata.js';
import { courseOf, gunSpeed } from './sfordnance.js';
import { Z_LEASH_MAX, Z_LEASH_MIN } from './sfpilotadapter.js';
import { SHIP_ROLE, STATE as FOTG_STATE, fingerFourOffset, formationOffset, leadPoint } from './pilotai/index.js';

export { FOTG_STATE, SHIP_ROLE, fingerFourOffset, formationOffset };
export {
  Z_LEASH_DEFAULT,
  Z_LEASH_MAX,
  Z_LEASH_MIN,
  beginDecisions,
  craftFlown,
  endDecisions,
  evaluateFotGFlightAI,
  findLocalDogfightTarget,
  findThreatFor,
  localOdds,
  pairBusy,
  runsFrom,
  setZLeash,
  shipRoleProfile
} from './sfpilotadapter.js';

// Computes a 3D velocity-lead point for projectile speed `projSpeed`, looking at most `most` seconds ahead.
export function computeLeadPoint(shooter, target, projSpeed, out, most = 1.8) {
  return leadPoint(shooter, target, courseOf(target), projSpeed, out, most, Z_LEASH_MIN, Z_LEASH_MAX);
}

// Where a pilot in `shooter` aims so the shots meet `target` (or its hardpoint `hp`): the HUD's lead ring and the
// cockpits' targeting computers both show this point. A pilot's bolts fly at 1.55 times their usual speed (sim.js).
const _aimHp = { x: 0, y: 0, z: 0 };
export function playerLeadPoint(shooter, target, hp, out) {
  const proj = shooter.weapon?.proj || shooter.hardpoints?.find(h => h.isWeapon && h.alive && h.proj)?.proj;
  const speed = (proj ? gunSpeed(shooter, proj) * 30 : 900) * 1.55;
  let at = target;
  if (hp?.alive && typeof hp.worldPos === 'function') {
    hp.worldPos(_aimHp);
    at = { x: _aimHp.x, y: _aimHp.y, z: _aimHp.z, speed: target.speed || 0, heading: target.heading || 0, pitch: target.pitch || 0 };
  }
  return computeLeadPoint(shooter, at, speed, out);
}

// Where a pilot in `shooter` aims a concussion missile so it meets `target` (or its hardpoint `hp`): the HUD's missile
// lead marker and the cockpits' targeting computers show this point. The missile is the one sim.js fires for a missile
// craft; a pilot's flies at 1.55 times its usual speed, and at least MISSILE_LEAST, straight, as far as its range.
const MISSILE_LEAST = 540,
  MISSILE_FLIGHT = 2400;
export function playerMissileLeadPoint(shooter, target, hp, out) {
  const own = shooter.hardpoints?.find(h => h.isWeapon && h.alive && h.proj && /TORPEDO|MISSILE/i.test(h.proj.name));
  const proj =
    (own && /MISSILE/i.test(own.proj.name) ? own.proj : null) ||
    db.type('Proj_Ship_Concussion_Missile') ||
    db.type('Proj_Ship_Concussion_Missile_Bossk') ||
    db.type('Proj_Ship_Proton_Torpedo_Light') ||
    own?.proj;
  const speed = Math.max(MISSILE_LEAST, (proj ? gunSpeed(shooter, proj) * 30 : 0) * 1.55);
  let at = target;
  if (hp?.alive && typeof hp.worldPos === 'function') {
    hp.worldPos(_aimHp);
    at = { x: _aimHp.x, y: _aimHp.y, z: _aimHp.z, speed: target.speed || 0, heading: target.heading || 0, pitch: target.pitch || 0 };
  }
  return computeLeadPoint(shooter, at, speed, out, MISSILE_FLIGHT / speed);
}

// Whether the HUD shows a lead marker yet: once the target is within LEAD_SHOWN times what the shots reach (a pilot's
// gun shots fly at least GUN_REACH, as sim.js fires them; a missile MISSILE_FLIGHT). Further off, nothing reaches it
// and the straight-line guess is no help.
const LEAD_SHOWN = 1.5,
  GUN_REACH = 2100;
export function leadShown(shooter, target, missile = false) {
  const gun = shooter.hardpoints?.find(h => h.isWeapon && h.alive && h.proj && !/TORPEDO|MISSILE/i.test(h.proj.name));
  const reach = missile ? MISSILE_FLIGHT : Math.max(gun?.range || 0, GUN_REACH);
  const d = Math.hypot(target.x - shooter.x, target.y - shooter.y, (target.z || 0) - (shooter.z || 0)) - (target.hitRadius || 0);
  return d <= reach * LEAD_SHOWN;
}

// Whether a pilot's HUD `state` shows the missile lead marker: a craft that fires missiles and has one left.
export const showsMissileLead = state => state?.ordnanceKind === 'missile' && !!state.canTorp && (state.torpAmmo ?? 0) > 0;
