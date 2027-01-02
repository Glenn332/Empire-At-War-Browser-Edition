// What the instruments of a cockpit and a mod's flight HUD know (the Lua object Flight, see cockpitscreens.js): the
// pilot's own craft, its target and what is around it, never more than the HUD shows. Directions are in the craft's own
// frame, from the pilot's eye.
import * as THREE from 'three';
import { cockpitFor } from './cockpitfiles.js';
import { FIGHTER } from './spaceshooter.js';
import { isTorpedo } from './repairships.js';
import { isDecor } from './spacefleet.js';
import { isInWeather, weatherState } from './battleweather.js';

const { LOCK, intercept } = FIGHTER;
const _inverse = new THREE.Quaternion(),
  _axes = new THREE.Quaternion(),
  _point = new THREE.Vector3(),
  _aim = new THREE.Vector3(),
  _muzzle = new THREE.Vector3(),
  _gaze = new THREE.Vector3();
const share = (value, most) => (most > 0 ? Math.min(1, Math.max(0, value / most)) : 0);

const inCraft = vector => {
  const { x, y, z } = vector.applyQuaternion(_inverse);
  return { Right: -y, Up: z, Ahead: x };
};
const fromEye = (eye, x, y, z) => inCraft(_point.set(x - eye.x, y - eye.y, z - eye.z));
const axis = (x, y, z) => inCraft(_point.set(x, y, z).applyQuaternion(_axes));

// Where a shot of this gun meets the target, from the eye.
function meeting(shooter, eye, gun, target) {
  const from = shooter.muzzleOf(shooter.me, gun, _muzzle, false),
    velocity = target === shooter.tTrack.u ? shooter.tVel : null,
    spot = intercept(from.x, from.y, from.z, target, gun.speed, _aim, velocity);
  return fromEye(eye, spot.x, spot.y, spot.z);
}

// The view from behind has no eye of its own, so there the craft is where it looks from.
const eyeOf = ({ cockpit, me }) => (cockpit?.isInside ? cockpit.eye : { x: me.x, y: me.y, z: me.z || 0 });

function targetState(shooter, book) {
  const { me, target, armedGuns: guns, armedLaunchers: gun2 } = shooter,
    eye = eyeOf(shooter),
    seen = target.view || target;
  shooter.fromEuler(seen.heading || 0, seen.pitch || 0, seen.roll || 0, _axes);
  return {
    Name: shooter.net?.pilotName(target) || target.name,
    Type: target.type.name,
    Cockpit: book ? cockpitFor(book, target.type)?.name : undefined,
    Is_Craft: !!target.isFighter,
    Is_Enemy: target.player.team !== me.player.team,
    Is_Behind_Cover: !!shooter.isTargetCovered,
    Distance: Math.hypot(target.x - me.x, target.y - me.y, (target.z || 0) - me.z),
    Radius: target.hitRadius || 0,
    Hull: share(target.healthFrac ?? target.health / target.maxHealth, 1),
    Shield: share(target.shield, target.maxShield),
    Has_Shield: target.maxShield > 0,
    Place: fromEye(eye, target.x, target.y, target.z || 0),
    Lead: guns.length ? meeting(shooter, eye, guns[0], target) : undefined,
    Weapon_Lead: gun2.length ? meeting(shooter, eye, gun2[0], target) : undefined,
    Nose: axis(1, 0, 0),
    Top: axis(0, 0, 1),
    Side: axis(0, -1, 0)
  };
}

function weaponState(shooter) {
  const { armedLaunchers, ammo, ammoMax, lockT, locked, control, repairShips } = shooter,
    [weapon] = armedLaunchers;
  if (!weapon) return undefined;
  return {
    Kind: weapon.bomb ? 'Bomb' : weapon.homing ? 'Missile' : 'Rocket',
    Is_Torpedo: isTorpedo(weapon.proj),
    Needs_Lock: !!weapon.homing && shooter.needsLock(weapon),
    Left: Math.floor(ammo),
    Most: ammoMax,
    Reloads: control.Missile_Reload > 0,
    Can_Rearm: repairShips.canRearm,
    Range: weapon.range * (weapon.homing ? LOCK.reach : 1),
    Lock: locked ? 1 : Math.min(0.99, share(lockT, LOCK.time))
  };
}

const powerState = ({ pow, sys, control }) => control.Power_Split &&  ({ Engines: pow[0], Weapons: pow[1], Shields: sys === 3 ? pow[2] : undefined, Most: sys === 3 ? 4 : 3 });

// The heat of the guns in a mode where they run hot; Share is what is left of the wait while they are locked.
const heatState = ({ control, gunHeat, world }) =>
  control.Gun_Heat > 0 ? { Share: gunHeat.share(control, world.time), Is_Locked: gunHeat.isLocked(world.time) } : undefined;

// The strong shot of a craft without missiles.
const strongShotState = ({ alternate }) => (alternate.kind ? { Kind: alternate.kind, Charge: alternate.share, Wait: alternate.wait } : undefined);

// Which fields of the map the craft is in, and whether its shields are out: in an ion storm and for some seconds after.
export function fieldState({ me, world }) {
  const fields = world.fieldsNear(me.x, me.y).filter(field => world.inField(field, me));
  return {
    Is_In_Nebula: fields.some(field => field.nebula),
    Is_In_Ion_Storm: fields.some(field => field.ion),
    Is_In_Asteroid_Field: fields.some(field => field.asteroid),
    Are_Shields_Out: !!me.shieldBarDown
  };
}

// The way a player in a VR headset looks; undefined without one.
const gazeOf = ({ r }) => (r?.headset ? inCraft(_gaze.set(0, 0, -1).applyQuaternion(r.headset.head.quaternion)) : undefined);

export function flightState(shooter, book) {
  const { me, ent, target, sq, score, offers, world } = shooter,
    top = me.maxSpeed * me.bonus.speed * me.mods.speed || 1;
  _inverse.copy(shooter.qShow).invert();
  return {
    Time: performance.now() / 1000,
    Name: ent.name,
    Speed: me.speed || 0,
    Top_Speed: top,
    Throttle: shooter.throttle,
    Boost: shooter.boost,
    Is_Boosting: !!shooter.boosting,
    Can_Boost: !!shooter.canBoost,
    Cruise: shooter.cruising,
    Cruise_Speed: shooter.cruiseSpeed,
    Is_Drifting: !!shooter.drifting,
    Is_Inside: !!shooter.cockpit?.isInside,
    Camera: shooter.views?.current?.name,
    Is_In_Headset: !!shooter.r?.headset,
    Holds_VR_Controllers: !!shooter.holdsHands,
    Gaze: gazeOf(shooter),
    Is_Ionized: me.ionUntil > world.time,
    // seconds until countermeasures are ready again, and until the protection of a new craft ends
    Countermeasures: shooter.control.Countermeasures && shooter.allows('Countermeasures') ? Math.max(0, shooter.cm || 0) : undefined,
    Switched_Off: shooter.switchedOff,
    Protected: Math.max(0, Math.max(offers?.buyer.safe?.until || 0, shooter.safeUntil || 0) - world.time),
    Power: powerState(shooter) || undefined,
    Kills: score.kills,
    Assists: score.assists,
    Deaths: score.deaths,
    Score: score.points,
    Points: offers?.buyer.points ?? score.points,
    X: me.x || 0,
    Y: me.y || 0,
    Z: me.z || 0,
    Heading: (me.view || me).heading || 0,
    Roll: (me.view || me).roll || 0,
    Hull: share(me.health, me.maxHealth),
    Shield: share(me.shield, me.maxShield),
    Has_Shield: me.maxShield > 0,
    Gun_Charge: share(shooter.gunCharge, 1),
    Can_Fire: shooter.gunsReady,
    Gun_Heat: heatState(shooter),
    Strong_Shot: strongShotState(shooter),
    Gun_Range: shooter.armedGuns[0]?.range || 0,
    Weapon: weaponState(shooter),
    Wingmen: Math.max(0, (sq?.fighters.length || 1) - 1) + (shooter.director?.playerFlight?.()?.members.length || 0),
    Wingmen_Attack: shooter.control.Wing_Orders ? shooter.wingOrders.order === 'Attack' : shooter.wingMode === 'attack',
    Wing: shooter.control.Wing_Orders ? { Order: shooter.wingOrders.order, Formation: shooter.wingOrders.formation, Spacing: shooter.wingOrders.spacing } : undefined,
    Is_Hero: !!me.type.bool('Is_Named_Hero') || !!ent.type.bool('Is_Named_Hero') || !!shooter.fliesHero,
    Is_Repairing: !!shooter.repairShips.mine,
    Missile_Warning: !!shooter.warnings?.missile,
    Is_Over_Land: !!shooter.world?.ground,
    Weather: weatherState(world),
    ...fieldState(shooter),
    Strain: shooter.feel.strain,
    Held_Key: shooter.ownKeys?.state(),
    Ion: shooter.feel.ion(),
    Abilities: Object.fromEntries((ent.abilities || []).map(ability => [ability.def.kind, !!ability.active])),
    Target: target && !target.dead ? targetState(shooter, book) : undefined
  };
}

// What the radar shows within `range`, seen from above with the nose up.
export function contactsAround({ me, world, target }, range) {
  const cos = Math.cos((me.view || me).heading || 0),
    sin = Math.sin((me.view || me).heading || 0),
    contacts = [];
  for (const unit of world.units) {
    if (unit.dead || unit === me || unit.hyper || unit.player.id < 0 || unit.isPad || isDecor(unit)) continue;
    const enemy = unit.player.team !== me.player.team;
    if (enemy && (unit.cloaked || isInWeather(me, unit))) continue;
    const dx = unit.x - me.x,
      dy = unit.y - me.y;
    if (dx * dx + dy * dy > range * range) continue;
    contacts.push({ Ahead: dx * cos + dy * sin, Right: dx * sin - dy * cos, Is_Enemy: enemy, Is_Target: unit === target, Is_Craft: !!unit.isFighter });
  }
  return contacts;
}
