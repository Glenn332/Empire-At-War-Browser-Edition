// What a mod's flight HUD can see of its pilot's battle (the Lua object View, see flighthud.js), never more than the HUD
// of the game shows. Places are in points of the screen from its top left corner. Something out of sight has On_Screen
// false and a direction, Toward_X and Toward_Y, that points to it from the middle of the screen.
import { pilotName } from './abilitytext.js';
import * as THREE from 'three';
import { unitById } from './battleids.js';
import { halfOf } from './modehud.js';
import { keyName, keysOf } from './keybinds.js';
import { FIGHTER } from './spaceshooter.js';
import { standardKeyOf } from './flightkeys.js';
import { isDecor } from './spacefleet.js';
import { isInWeather } from './battleweather.js';

const { intercept } = FIGHTER;
const MOST_UNITS = 80;
const FARTHEST = 20000;
const EDGE = 0.02; // of the screen's width: nearer to the edge than this counts as off the screen
const LOOK_EVERY = 250; // milliseconds between looks for new contacts
const SOUND_EVERY = 60;
const WAY_BACK = 800; // how far inside the battle's edge the way back leads
const _point = new THREE.Vector3(),
  _muzzle = new THREE.Vector3(),
  _hardpoint = new THREE.Vector3(),
  _aim = new THREE.Vector3();
const share = (value, most) => (most > 0 ? Math.min(1, Math.max(0, value / most)) : 0);
const hexOf = parts => '#' + parts.map(part => Math.round(Math.min(1, part) * 255).toString(16).padStart(2, '0')).join('');
const age = at => (performance.now() - at) / 1000;
const pretty = name => String(name || '').replace(/_/g, ' ').toLowerCase().replace(/^\w/, letter => letter.toUpperCase());

export class FlightSight {
  constructor(shooter) {
    this.shooter = shooter;
    this.contacts = null;
    this.soundAt = -Infinity;
  }

  // Where a place of the battle is on the screen.
  screenOf(x, y, z) {
    const { camera, width, height } = this.shooter.r;
    _point.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
    const { x: right, y: up, z: back } = _point,
      far = Math.hypot(right, up),
      ahead = back < 0,
      toward = far > 1e-3 ? { Toward_X: right / far, Toward_Y: -up / far } : { Toward_X: 0, Toward_Y: 1 };
    if (!ahead) return { X: width / 2, Y: height / 2, On_Screen: false, Is_Ahead: false, ...toward };
    _point.applyMatrix4(camera.projectionMatrix);
    const X = (_point.x * 0.5 + 0.5) * width,
      Y = (0.5 - _point.y * 0.5) * height,
      edge = width * EDGE;
    return {
      X,
      Y,
      On_Screen: X > edge && Y > edge && X < width - edge && Y < height - edge && !this.shooter.cockpit?.hasInstruments(x, y, z),
      Is_Ahead: true,
      ...toward
    };
  }

  // How far something reaches to each side of its middle on the screen; half: the same in units.
  reachOf(half, distance) {
    const { camera, height } = this.shooter.r;
    return half > 0 ? ((half / Math.max(half, distance)) * camera.projectionMatrix.elements[5] * height) / 2 : 0;
  }

  // Whether the cockpit's instruments are at this point of the screen.
  hasInstruments(x, y) {
    const { cockpit, r } = this.shooter;
    return !!cockpit?.hasInstrumentsAt(r.camera, x / r.width, y / r.height);
  }

  seen(unit) {
    const { me } = this.shooter;
    if (unit.dead || unit === me || unit.hyper || unit.player.id < 0 || unit.isPad || !unit.targetableUnit || isDecor(unit)) return false;
    return unit.player.team === me.player.team || (!unit.cloaked && !isInWeather(me, unit));
  }

  distance({ x, y, z }) {
    const { me } = this.shooter;
    return Math.hypot(x - me.x, y - me.y, (z || 0) - me.z);
  }

  // The nearest craft and ships in view.
  units(range) {
    const { world, me, target, net } = this.shooter,
      found = [];
    for (const unit of world.units) {
      if (!this.seen(unit)) continue;
      const distance = this.distance(unit);
      if (distance <= range) found.push([distance, unit]);
    }
    found.sort((a, b) => a[0] - b[0]);
    const list = [];
    for (const [Distance, unit] of found) {
      if (list.length >= MOST_UNITS) break;
      const spot = this.screenOf(unit.x, unit.y, unit.z || 0);
      if (!spot.On_Screen) continue;
      list.push({ X: spot.X, Y: spot.Y, Distance, Is_Enemy: unit.player.team !== me.player.team, Is_Craft: !!unit.isFighter, Is_Target: unit === target, Pilot: net?.pilotName(unit) || undefined });
    }
    return list;
  }

  lead([gun]) {
    if (!gun) return undefined;
    const { me, target, tTrack, tVel } = this.shooter,
      from = this.shooter.muzzleOf(me, gun, _muzzle, false),
      spot = intercept(from.x, from.y, from.z, target, gun.speed, _aim, target === tTrack.u ? tVel : null);
    return { ...this.screenOf(spot.x, spot.y, spot.z), In_Reach: this.distance(target) <= gun.range * (gun.homing ? FIGHTER.LOCK.reach : 1) };
  }

  hardpoints({ hardpoints }) {
    const { sub } = this.shooter,
      list = [];
    hardpoints.forEach((hardpoint, index) => {
      if (!hardpoint.alive || !hardpoint.destroyable || !hardpoint.targetable) return;
      hardpoint.worldPos(_hardpoint);
      list.push({
        ...this.screenOf(_hardpoint.x, _hardpoint.y, _hardpoint.z),
        Name: pretty((hardpoint.kind || hardpoint.def?.name || 'Hardpoint').replace(/^HARD_POINT_(WEAPON_)?/, '')),
        Hull: share(hardpoint.health, hardpoint.maxHealth),
        Is_Chosen: index === sub
      });
    });
    return list;
  }

  // The point so far ahead of the nose, where shots pass.
  nose(distance) {
    const { me, qShow } = this.shooter;
    _aim.set(1, 0, 0).applyQuaternion(qShow);
    return this.screenOf(me.x + _aim.x * distance, me.y + _aim.y * distance, me.z + _aim.z * distance);
  }

  // The enemy that came within range last, one at a time with a pause between them.
  contact(range, pause) {
    const { me, world } = this.shooter,
      now = performance.now();
    if (this.contacts?.me !== me) this.contacts = { me, known: new WeakSet(), last: null, at: -Infinity, looked: -Infinity };
    const { contacts } = this;
    if (now - contacts.at >= pause * 1000 && now - contacts.looked >= LOOK_EVERY) {
      contacts.looked = now;
      const fresh = world.units.find(unit => unit.player.team !== me.player.team && !contacts.known.has(unit.squad || unit) && this.seen(unit) && this.distance(unit) <= range);
      if (fresh) {
        contacts.known.add(fresh.squad || fresh);
        contacts.last = fresh;
        contacts.at = now;
      }
    }
    if (!contacts.last) return undefined;
    return { Name: (contacts.last.squad || contacts.last).name, Is_Craft: !!contacts.last.isFighter, Distance: this.distance(contacts.last), Age: age(contacts.at) };
  }

  target() {
    const { target, armedLaunchers: gun2, armedGuns: guns } = this.shooter;
    if (!target || target.dead) return undefined;
    const Distance = this.distance(target);
    return {
      ...this.screenOf(target.x, target.y, target.z || 0),
      Distance,
      Reach: this.reachOf(halfOf(target), Distance),
      Lead: this.lead(guns),
      Weapon_Lead: this.lead(gun2),
      Hardpoints: target.isFighter ? [] : this.hardpoints(target)
    };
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

  wayBack() {
    const { world, me } = this.shooter,
      inside = (value, low, high) => Math.max(low + WAY_BACK, Math.min(high - WAY_BACK, value));
    return this.screenOf(inside(me.x, world.min.x, world.max.x), inside(me.y, world.min.y, world.max.y), Math.max(-WAY_BACK, Math.min(WAY_BACK, me.z)));
  }

  warnings() {
    const { warnings, oobAt, control, world } = this.shooter,
      where = from => ({ Distance: this.distance(from), ...this.screenOf(from.x, from.y, from.z || 0) });
    return {
      Missile: warnings.missile && warnings.missileFrom ? where(warnings.missileFrom) : undefined,
      Enemy_Behind: warnings.six && warnings.sixFrom ? where(warnings.sixFrom) : undefined,
      Is_Near_Edge: !!warnings.edge,
      Leaving: oobAt ? { Seconds: Math.max(0, control.Leave_Area_Time - (world.time - oobAt)), ...this.wayBack() } : undefined
    };
  }

  // What hit the pilot's craft lately, and what the pilot hit.
  hurts() {
    return this.shooter.arcsHurt.map(({ x, y, z, at, shield }) => ({ Age: age(at), Is_Shield: !!shield, ...this.screenOf(x, y, z) }));
  }

  hits() {
    return this.shooter.marks.map(({ at, kill, shield, big }) => ({ Age: age(at), Is_Kill: !!kill, Is_Shield: !!shield, Is_Heavy: !!big }));
  }

  results() {
    return this.shooter.popups.map(({ text, at }) => ({ Text: text, Age: age(at) }));
  }

  feed() {
    return this.shooter.feed.map(({ text, color, at, mine }) => ({ Text: text, Color: color, Age: age(at), Is_Own: !!mine }));
  }

  news() {
    return this.shooter.news.map(({ text, detail, tone, script, at }) => ({ Text: text, Is_Mode: script, Detail: detail || undefined, Tone: tone, Age: age(at) }));
  }

  message() {
    const { text, color, until } = this.shooter.flash,
      left = (until - performance.now()) / 1000;
    return left > 0 ? { Text: text, Color: color, Left: left } : undefined;
  }

  abilities() {
    const { ent, heroSkills } = this.shooter;
    return (ent.abilities || []).slice(0, 4).map((state, index) => ({
      Name: pilotName(state.def),
      Kind: state.def.kind,
      Key: String(index + 1),
      Is_Active: !!state.active,
      Wait: Math.max(0, state.cooldown || 0),
      ...(state.def.skill ? heroSkills?.statusOf(state) : undefined)
    }));
  }

  // What an ability of an enemy does to the pilot's craft now, in a mode with <Pilot_Abilities>.
  threat() {
    const threat = this.shooter.heroSkills?.threat();
    if (!threat) return undefined;
    const { warning, name, user, seconds, far } = threat;
    return { Name: name, Text: warning.text || name, Way_Out: warning.wayOut, Color: hexOf(warning.color), Screen: warning.screen || undefined, Seconds: seconds, Distance: far ?? undefined, From: { Distance: this.distance(user), ...this.screenOf(user.x, user.y, user.z || 0) } };
  }

  controls() {
    return { Is_Open: this.shooter.help, Rows: this.shooter.controlRows().map(([Key, Text, Group]) => ({ Key, Text, Group })) };
  }

  // The key of one of the key settings, or of something a pilot can do.
  key(action) {
    const { flightKeys, holdsHands } = this.shooter,
      [first] = keysOf(String(action).toUpperCase());
    return flightKeys?.keyOf(action, holdsHands) || (first ? keyName(first) : standardKeyOf(action));
  }

  playSound(name) {
    if (performance.now() < this.soundAt + SOUND_EVERY) return;
    this.soundAt = performance.now();
    this.shooter.sound(String(name || ''));
  }

  // The height of the ground or the water over it, or undefined in space.
  heightAt(x, y) {
    const { ground } = this.shooter.world || {};
    if (!ground?.surfaceAt) return undefined;
    const atX = +x,
      atY = +y;
    return Number.isFinite(atX) && Number.isFinite(atY) ? ground.surfaceAt(atX, atY) : undefined;
  }

  functions() {
    const { shooter } = this,
      reach = range => Math.min(FARTHEST, Math.max(0, +range || 0));
    return {
      Get_Units: range => this.units(reach(range)),
      Get_Target: () => this.target(),
      Get_Nose: distance => this.nose(reach(distance)),
      Get_Contact: (range, pause) => this.contact(reach(range), Math.min(60, Math.max(0.5, +pause || 4.5))),
      Get_Scene: () => shooter.scenes.state(),
      Get_Arrival: () => shooter.scenes.arrival(),
      Play_Sound: name => this.playSound(name),
      Get_Aim: () => ({
        X: shooter.aimScreen?.x,
        Y: shooter.aimScreen?.y,
        Is_Behind: !!shooter.aimScreen?.isBehind,
        Stick_X: shooter.stick.x,
        Stick_Y: shooter.stick.y,
        Has_Pad: shooter.pad.active
      }),
      Get_Markers: () => this.markers(),
      Get_Value: name => shooter.game.modeDisplay?.values.get(String(name)),
      Get_Warnings: () => this.warnings(),
      Get_Hurts: () => this.hurts(),
      Get_Hits: () => this.hits(),
      Get_Results: () => this.results(),
      Get_Feed: () => this.feed(),
      Get_News: () => this.news(),
      Get_Message: () => this.message(),
      Get_Abilities: () => this.abilities(),
      Get_Threat: () => this.threat(),
      Get_Controls: () => this.controls(),
      Get_Key: action => this.key(action),
      Is_Over_Land: () => !!shooter.world.ground,
      Get_Height: (x, y) => this.heightAt(x, y),
      Has_Instruments: (x, y) => this.hasInstruments(+x || 0, +y || 0)
    };
  }
}
