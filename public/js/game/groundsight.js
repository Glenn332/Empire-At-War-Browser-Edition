// What a mod's HUD on land can see of its player's battle (the Lua objects View and Soldier, see groundhud.js), never
// more than the HUD of the game shows. Places are in points of the screen from its top left corner. Something out of
// sight has On_Screen false and a direction, Toward_X and Toward_Y, that points to it from the middle of the screen.
import * as THREE from 'three';
import { keyName, keysOf } from './keybinds.js';
import { halfOf } from './modehud.js';
import { absent } from './scripthud.js';
import { ALLY_TAGS, PLAYER_TAG, RADAR, soldier } from './shooter.js';
import { heightAt } from './terrain.js';

const MOST_UNITS = 80;
const MARK_ABOVE = 70; // how far above the ground a point's mark is
const SOUND_EVERY = 60;
const HURT_TIME = 1.2;
const HIT_TIMES = { hitUntil: 120, headUntil: 400, killUntil: 900 }; // milliseconds a mark stays
const _point = new THREE.Vector3();
const share = (value, most) => (most > 0 ? Math.min(1, Math.max(0, value / most)) : 0);
const age = at => (performance.now() - at) / 1000;
const kindOf = unit => (unit.structure ? 'Structure' : soldier(unit) ? 'Soldier' : unit.flies ? 'Aircraft' : 'Vehicle');
const health = unit => ({ Health: share(unit.health, unit.maxHealth), Shield: share(unit.shield, unit.maxShield), Has_Shield: unit.maxShield > 0 });

export class GroundSight {
  constructor(shooter) {
    this.shooter = shooter;
    this.soundAt = -Infinity;
  }

  get camera() {
    return this.shooter.game.camera;
  }

  // Where a place of the battle is on the screen.
  screenOf(x, y, z) {
    const { camera } = this;
    _point.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
    const { x: right, y: up, z: back } = _point,
      far = Math.hypot(right, up),
      toward = far > 1e-3 ? { Toward_X: right / far, Toward_Y: -up / far } : { Toward_X: 0, Toward_Y: 1 };
    if (back >= 0) return { X: innerWidth / 2, Y: innerHeight / 2, On_Screen: false, Is_Ahead: false, ...toward };
    _point.applyMatrix4(camera.projectionMatrix);
    return {
      X: (_point.x * 0.5 + 0.5) * innerWidth,
      Y: (0.5 - _point.y * 0.5) * innerHeight,
      On_Screen: Math.abs(_point.x) <= 1 && Math.abs(_point.y) <= 1,
      Is_Ahead: true,
      ...toward
    };
  }

  distance({ x, y }) {
    const { position } = this.camera;
    return Math.hypot(x - position.x, y - position.y);
  }

  // How far something reaches to each side of its middle on the screen; half: the same in units.
  reachOf(half, distance) {
    return half > 0 ? ((half / Math.max(half, distance)) * this.camera.projectionMatrix.elements[5] * innerHeight) / 2 : 0;
  }

  // The top of a unit, where the game's marks are, and the middle of it.
  topOf(unit) {
    return unit.z + (soldier(unit) ? this.shooter.heightOf(unit) * 1.15 : Math.max(unit.aimZ || 0, unit.hitRadius || 8) * 1.3);
  }

  middleOf(unit) {
    return unit.z + (soldier(unit) ? this.shooter.heightOf(unit) * 0.5 : Math.max(unit.aimZ || 0, 6));
  }

  isFriend(unit) {
    return this.shooter.world.ally(unit.side, this.shooter.me);
  }

  // Everyone near enough to be marked: friends always, foes only in clear sight and not cloaked.
  units(range) {
    const { shooter } = this,
      { world, body, tgtU } = shooter,
      own = shooter.seatOf(),
      players = shooter.game.shooterNet?.playerUnits(),
      found = [];
    for (const unit of world.units) {
      if (unit.dead || unit.inside || unit === body || unit === own || unit.side < 0 || unit.squad?.native || unit.holder?.visible === false) continue;
      const distance = this.distance(unit),
        reach = players?.has(unit) ? (this.isFriend(unit) ? PLAYER_TAG.reach : PLAYER_TAG.foeReach) : ALLY_TAGS.range;
      if (distance <= Math.min(range, reach)) found.push([distance, unit]);
    }
    found.sort((a, b) => a[0] - b[0]);
    const list = [];
    for (const [Distance, unit] of found) {
      if (list.length >= MOST_UNITS) break;
      const place = this.screenOf(unit.x, unit.y, this.topOf(unit));
      if (!place.On_Screen) continue;
      const friend = this.isFriend(unit);
      if (!friend && (unit.cloaked || !shooter.sees(own || body, unit))) continue;
      list.push({ X: place.X, Y: place.Y, Distance, Name: shooter.nameFor(unit), Kind: kindOf(unit), Is_Enemy: !friend, Is_Target: unit === tgtU, Pilot: players?.get(unit)?.n, ...health(unit) });
    }
    return list;
  }

  // Who the crosshair is on, or was a moment ago.
  target() {
    const { tgtU: unit } = this.shooter;
    if (!unit || unit.dead) return undefined;
    const Distance = this.distance(unit);
    return { ...this.screenOf(unit.x, unit.y, this.middleOf(unit)), Distance, Reach: this.reachOf(halfOf(unit), Distance), Name: this.shooter.nameFor(unit), Kind: kindOf(unit), Is_Enemy: !this.isFriend(unit), ...health(unit) };
  }

  aim() {
    const { shooter } = this,
      on = { foe: 'Enemy', friend: 'Friend' }[shooter.aimState()];
    return { X: innerWidth / 2, Y: innerHeight / 2, Spread: shooter.spreadOnScreen, On: on, Is_Zoomed: !!shooter.zoom, Is_Scoped: !!shooter.isScoped, Has_Pad: !!shooter.padOn };
  }

  // The vehicle a rocket launcher is locking on to.
  lock() {
    const { lockT: unit, lockK } = this.shooter;
    if (!unit || unit.dead) return undefined;
    const Distance = this.distance(unit);
    return { ...this.screenOf(unit.x, unit.y, this.middleOf(unit)), Distance, Reach: this.reachOf(halfOf(unit), Distance), Share: lockK, Is_Locked: lockK >= 1 };
  }

  ownerOf(side) {
    if (!(side >= 0)) return undefined;
    return this.shooter.world.ally(side, this.shooter.me) ? 'Friend' : 'Enemy';
  }

  // The points both sides fight over.
  points() {
    const { shooter } = this,
      { world } = shooter,
      at = shooter.seatOf() || shooter.body;
    return world.points
      .filter(point => !point.locked)
      .map(point => ({
        ...this.screenOf(point.x, point.y, (point.z || heightAt(world.terrain, point.x, point.y)) + MARK_ABOVE),
        Distance: this.distance(point),
        Letter: shooter.letterOf(point) || undefined,
        Owner: this.ownerOf(point.side),
        Taken_By: this.ownerOf(point.taker),
        Is_Fought_Over: point.taker < -1,
        Progress: point.taker === -1 ? 0 : Math.min(1, point.progress || 0),
        Is_Inside: Math.hypot(point.x - at.x, point.y - at.y) <= (point.radius || 100) * 1.15
      }));
  }

  // The marks of the battle's script (HUD.Marker).
  markers() {
    const { modeDisplay } = this.shooter.game;
    return (modeDisplay?.markers || []).map(marker => {
      const place = modeDisplay.placeOf(marker),
        Distance = this.distance(place);
      return { ...this.screenOf(place.x, place.y, place.z), Distance, Reach: this.reachOf(place.half, Distance), Text: marker.text, Color: marker.color, Is_Edge: !!marker.edge };
    });
  }

  // Where shots came from, as seen from above: up is ahead.
  hurts() {
    const { hurtMarks, yaw } = this.shooter,
      at = this.shooter.seatOf() || this.shooter.body;
    return hurtMarks
      .filter(({ from, at: when }) => from?.x !== undefined && age(when) < HURT_TIME)
      .map(({ from, at: when }) => {
        const turned = Math.atan2(from.y - at.y, from.x - at.x) - yaw;
        return { Age: age(when), Toward_X: -Math.sin(turned), Toward_Y: -Math.cos(turned) };
      });
  }

  // The last hit of the player.
  hits() {
    const { shooter } = this,
      now = performance.now(),
      shown = ['killUntil', 'headUntil', 'hitUntil'].find(until => now < shooter[until]);
    return shown ? [{ Age: (HIT_TIMES[shown] - (shooter[shown] - now)) / 1000, Is_Kill: shown === 'killUntil', Is_Head: now < shooter.headUntil }] : [];
  }

  results() {
    return this.shooter.results.map(({ text, kind, at }) => ({ Text: text, Is_Kill: kind === 'kill', Age: age(at) }));
  }

  feed() {
    const isEnemy = side => this.ownerOf(side) === 'Enemy';
    return this.shooter.feed.map(({ a, as, v, vs, mine, at }) => ({ Killer: a || undefined, Killer_Is_Enemy: isEnemy(as), Victim: v, Victim_Is_Enemy: isEnemy(vs), Is_Own: !!mine, Age: age(at) }));
  }

  news() {
    return this.shooter.announces.map(({ text, tone, at }) => ({ Text: text, Tone: tone, Age: age(at) }));
  }

  abilities() {
    return this.shooter.shownAbilities.map((state, index) => ({
      Name: this.shooter.abilityName(state),
      Kind: state.def.kind,
      Key: this.shooter.keyText('SHOOTER_ABILITY_' + (index + 1)),
      Is_Active: !!state.active,
      Wait: Math.max(0, state.cooldown || 0)
    }));
  }

  key(action) {
    const [first] = keysOf(String(action).toUpperCase());
    return first ? keyName(first) : undefined;
  }

  playSound(name) {
    if (performance.now() < this.soundAt + SOUND_EVERY) return;
    this.soundAt = performance.now();
    this.shooter.game.audio?.play(String(name || ''));
  }

  functions() {
    const { shooter } = this;
    return {
      Get_Units: range => this.units(Math.max(0, +range || 0)),
      Get_Target: () => this.target(),
      Get_Aim: () => this.aim(),
      Get_Lock: () => this.lock(),
      Get_Points: () => this.points(),
      Get_Markers: () => this.markers(),
      Get_Value: name => shooter.game.modeDisplay?.values.get(String(name)),
      Get_Hurts: () => this.hurts(),
      Get_Hits: () => this.hits(),
      Get_Results: () => this.results(),
      Get_Feed: () => this.feed(),
      Get_News: () => this.news(),
      Get_Hint: () => shooter.hint.textContent || undefined,
      Get_Message: () => shooter.tip.textContent || undefined,
      Get_Abilities: () => this.abilities(),
      Get_Key: action => this.key(action),
      Play_Sound: name => this.playSound(name)
    };
  }
}

// The weapon in hand.
function weaponState(shooter) {
  const { gun, body, world, melee, nades, control } = shooter,
    own = { Name: gun.name || '', Grenades: shooter.nadeW ? nades : undefined, Most_Grenades: shooter.nadeW ? control.Grenades : undefined };
  if (melee) return { ...own, Kind: 'Melee', Is_Ready: !(body.weapon?.cooldown > 0) };
  if (gun.kind === 'heat') return { ...own, Kind: 'Heat', Heat: gun.heat, Is_Overheated: !!gun.hot, Is_Ready: !gun.hot && !gun.swapAt };
  const Reload_Left = gun.reloadAt ? Math.max(0, gun.reloadAt - world.time) : 0;
  return { ...own, Kind: 'Rounds', Rounds: gun.ammo, Most_Rounds: gun.max, Reload_Left, Is_Ready: gun.ammo > 0 && !gun.reloadAt };
}

function vehicleState(shooter) {
  const seat = shooter.rideQ || shooter.gunQ,
    unit = seat?.members[0];
  if (!unit || unit.dead) return undefined;
  const { ready, speed, height, shots, mostShots } = shooter.vehicleReadings(unit);
  return {
    Name: shooter.nameOf(unit.type),
    Type: unit.type.name,
    ...health(unit),
    Is_Gunner: shooter.gunQ === seat,
    Is_Aircraft: !!unit.flies,
    Is_Boosting: !!(unit.flies && shooter.A.boost),
    Speed: speed,
    Height: height ?? undefined,
    Ready: ready,
    Shots: shots,
    Most_Shots: mostShots,
    Warning: shooter.warning || undefined
  };
}

function soldierState(shooter) {
  const { body, world, game, me, tickets } = shooter;
  return {
    Name: shooter.nameOf(body.type),
    Type: body.type.name,
    Is_Hero: shooter.role === 'hero',
    ...health(body),
    Health_Points: Math.ceil(Math.max(0, body.health)),
    Is_Healing: !!shooter.healing,
    Is_Crouching: !!shooter.crouched,
    Weapon: weaponState(shooter),
    Vehicle: vehicleState(shooter),
    Side: String(game.factions[me] || ''),
    Kills: shooter.kills,
    Deaths: shooter.deaths,
    Score: shooter.matchScore,
    Reinforcements: tickets ? tickets[me] : undefined,
    Credits: tickets ? undefined : Math.floor(world.credits[me]),
    Heading: shooter.yaw,
    Time: world.time
  };
}

// Who the radar shows, from above: Ahead and Right of the player.
function contacts(shooter, range) {
  const { world, body, yaw, me } = shooter,
    at = shooter.seatOf() || body,
    most = Math.min(RADAR.range, Math.max(0, +range || 0)),
    cos = Math.cos(yaw),
    sin = Math.sin(yaw),
    list = [];
  for (const unit of world.units) {
    if (unit.dead || unit.inside || unit === body || unit === at || unit.side < 0) continue;
    const x = unit.x - at.x,
      y = unit.y - at.y;
    if (x * x + y * y > most * most) continue;
    list.push({ Ahead: x * cos + y * sin, Right: x * sin - y * cos, Kind: kindOf(unit), Is_Enemy: !world.ally(unit.side, me), Is_Wild: unit.side === world.wild });
  }
  return list;
}

// The Lua object Soldier: the player on foot or in a vehicle.
export const soldierObject = shooter => ({
  __wrap: true,
  __name: 'Soldier',
  Get_State: () => soldierState(shooter),
  Get_Contacts: range => contacts(shooter, range),
  __missing: absent
});
