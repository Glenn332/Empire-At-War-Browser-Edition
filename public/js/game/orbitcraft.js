import { preloadModels } from '../model.js';
import { ENTRY, smooth } from './orbitentry.js';
import { showAtOnce } from './fogfade.js';
import { db, ObjType } from '../gamedata.js';
import { heightAt } from './terrain.js';
import { AIR } from './shooter.js';
import { SpaceFlight } from './orbitflight.js';
import { FIGHTER } from './spaceshooter.js';
import { CraftEngines } from './craftengines.js';

// Orbital Battlefront: a fighter flown in the space battle (the Space Battlefront, see orbitlink.js) can dive down
// to the land battle and climb back up, the same craft all the way.
//  - down: flown nose down to the bottom of the space battle, the craft leaves it and comes out over the
//    battlefield, under the place it is drawn in the sky above (see skybattle.js drawnOver), with its own wear
//  - over the battlefield it is the same model, guns, health and name, from the space craft's own type (landTypeOf),
//    and the player flies it as in space, picking up where the dive left it (its pose, throttle and speed, see
//    orbitflight.js)
//  - up: held nose up at the fliers' ceiling, it leaves the battlefield and comes back into the space battle above
//    the place it left, nose up, with its wear
// DIVE: how near the bottom of the space battle (space units from its limit) the dive takes the craft down, how far
// nose down it must be (radians), where the hint first shows and where the planet's air starts (space units from
// the limit: from there down the craft comes into it as a drop ship does on its way down, see orbitentry.js, and
// out of it again climbing back up; at `edge` it is in the cloud the land battle is under at first), and how far
// past the craft the eye keeps clear of the air (times the camera's distance to it), and how long (s) a dive that did
// not happen waits before the next try
// CLIMB: how near the ceiling (world units) and how far nose up (the flier's pitch) the climb counts, how long it
// must be held (s), how far under the ceiling the climb hint starts (`hint`), where the craft
// comes out in space (space units up from the bottom limit, its nose up, and at least `inside` times the battle's
// turn-back margin in from its edges), how high over the ground a craft from space flies (`ceil`: well over the
// land fliers' own ceiling and over the capital ships drawn above the battlefield, room to fight up there before
// the cloud), how far below that hint a craft coming down from space starts (`arrive`), and how long (s) another
// player's page in multiplayer waits at most for its craft to come back into its copy of the space battle (`wait`)

// A longer approach leaves the last stretch through the clouds at its usual pace.
// Altitude drives both directions so pulling up retraces the same view.
const DIVE = { edge: 260, nose: -0.3, hint: 2300, air: 2900, cloudSpan: 1584, depth: 750, drag: 0.34, clear: 1.3, retry: 2 };
function entryProgress(below) {
  const remaining = below - DIVE.edge;
  const cloudDistance = DIVE.cloudSpan * (1 - ENTRY.cloud);
  if (remaining <= cloudDistance) return Math.min(1, 1 - remaining / DIVE.cloudSpan);

  const approach = DIVE.air - DIVE.edge - cloudDistance;
  const fraction = Math.max(0, (DIVE.air - below) / approach);
  // Start slowly during the planet zoom. Match the cloud speed and position
  // at the boundary, where the derivative of (fraction^5 - fraction) is 4.
  const blend = (approach / DIVE.cloudSpan - ENTRY.cloud) / 4;
  return ENTRY.cloud * fraction + blend * (fraction ** 5 - fraction);
}

export const CLIMB = { near: 25, nose: 0.3, hold: 1.4, hint: 300, out: DIVE.edge + 144, pitch: 0.5, inside: 1.5, ceil: 3000, arrive: 100, wait: 120 };

// A single altitude scale for the two halves of the descent.
const descentLabel = 'Atmospheric entry';
export function descentProgress(remaining) {
  return 1 - clamp(remaining / (DIVE.hint - DIVE.edge + DIVE.depth), 0, 1);
}

// Collect live controls as late as possible. Both model preparation and a
// multiplayer acknowledgement can span several frames of steering.
function flightState(pilot, craft) {
  return {
    q: pilot.q.toArray(),
    velocity: pilot.vel.toArray(),
    angular: { ...pilot.av },
    camera: pilot.cam.ready ? pilot.cam.q.toArray() : null,
    camDist: pilot.cam.dist || 1,
    fov: pilot.cam.fov,
    shake: pilot.cam.shake,
    shaking: pilot.liking?.shake ?? 1,
    pull: pilot.pull,
    throttle: pilot.throttle,
    pitch: craft.pitch,
    meter: pilot.boost,
    stick: { ...pilot.stick },
    systems: {
      energy: pilot.energy,
      energyWait: pilot.energyWait,
      cm: pilot.cm,
      power: pilot.pow.slice(),
      ammo: pilot.ammo,
      ammoTime: pilot.ammoT
    }
  };
}

const CUE_CSS = `
.orbit-cue { position: fixed; left: 50%; top: 24%; transform: translateX(-50%); z-index: 100000; pointer-events: none;
  padding: 7px 18px; font: 600 13px Bahnschrift, "DIN Alternate", Rajdhani, "Segoe UI", system-ui, sans-serif;
  letter-spacing: 0.14em; text-transform: uppercase; white-space: nowrap; color: #eef3f8; background: rgba(6,10,16,0.6);
  border: 1px solid rgba(255,255,255,0.22); display: none; }
.orbit-cue i { display: block; height: 3px; margin-top: 6px; background: #8fd0ff; width: 0; }
`;

// The land craft for a space craft: its own type with the land fields it lacks, drawn from its space ones (the
// space model, flying, its behaviours with a flier's locomotor, its size the way the install sizes a model on land
// against space). Made once per type.
const made = new Map();
let landScale = 0;

// How much larger the install draws a craft on land than in space: the middle of the ratios of the land fliers
// that use a space craft's model to that craft (1 when none share one).
function modelScale() {
  if (landScale) return landScale;
  const space = new Map();
  for (const t of db.types.values()) {
    const m = t.str('Space_Model_Name').toUpperCase();
    if (m && /space/i.test(t.str('MovementClass')) && !space.has(m)) space.set(m, t);
  }
  const ratios = [];
  for (const t of db.types.values()) {
    const m = t.str('Land_Model_Name').toUpperCase(),
      s = m && space.get(m);
    if (!s || s === t || t.parent === s || !/flying/i.test(t.str('MovementClass'))) continue;
    const r = t.num('Scale_Factor', 1) / Math.max(1e-3, s.num('Scale_Factor', 1));
    if (r > 0 && Number.isFinite(r)) ratios.push(r);
  }
  ratios.sort((a, b) => a - b);
  landScale = ratios.length ? ratios[ratios.length >> 1] : 1;
  return landScale;
}

// The land flight fields a craft flown by the land battle's AI needs (how high it flies and strafes, climbs, banks,
// slows and speeds up), and each one's middle value over the install's own armed land fliers: a space craft has
// none of them. Its reach is one too, always: a space craft's is in space distances.
const FLIGHT = ['Hover_Offset', 'Prepare_Strafe_Height', 'Max_Lift', 'Bank_Turn_Angle', 'Min_Speed', 'Max_Rate_Of_Roll', 'OverrideAcceleration', 'OverrideDeceleration'];
const REACH = ['Targeting_Max_Attack_Distance'];
let flight = null;

function landFlight() {
  if (flight) return flight;
  const seen = new Map([...FLIGHT, ...REACH].map(k => [k, []]));
  for (const t of db.types.values()) {
    if (!/flying/i.test(t.str('MovementClass')) || !t.has('Land_Model_Name') || !t.has('Projectile_Types') || t.parent) continue;
    for (const k of seen.keys()) {
      const v = parseFloat(t.str(k));
      if (Number.isFinite(v)) seen.get(k).push(v);
    }
  }
  flight = new Map();
  for (const [k, list] of seen) {
    if (!list.length) continue;
    list.sort((a, b) => a - b);
    flight.set(k, list[list.length >> 1]);
  }
  return flight;
}

export function landTypeOf(space) {
  if (!space) return null;
  const key = space.name.toUpperCase();
  if (made.has(key)) return made.get(key);
  const model = space.str('Space_Model_Name');
  let t = null;
  if (model) {
    t = new ObjType(space.tag, `${space.name}_Over_Land`);
    t.parent = space;
    // (drawn in the space battle's colours, see orbitlink.js colorOf)
    t.orbitSpace = true;
    const set = (k, v) => t.props.set(k.toLowerCase(), [String(v)]);
    const kinds = (space.str('SpaceBehavior') + ',' + space.str('Behavior'))
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(b => (/LOCOMOTOR$/i.test(b) ? 'FLYING_LOCOMOTOR' : b.toUpperCase()));
    set('Land_Model_Name', model);
    set('MovementClass', 'Flying');
    set('LandBehavior', [...new Set([...kinds, 'FLYING_LOCOMOTOR', 'UNIT_AI', 'REVEAL'])].join(', '));
    set('Scale_Factor', space.num('Scale_Factor', 1) * modelScale());
    for (const [k, v] of landFlight()) if (REACH.includes(k) || !space.has(k)) set(k, v);
    db.addType(t);
  }
  made.set(key, t);
  return t;
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class OrbitCraft {
  constructor(link) {
    this.link = link;
    this.hold = 0;
    this.busy = false;
    this.cues = new Map();
    this.descentSpeedFactor = 1;
  }

  // the sky battle over the battlefield, while it copies the space battle
  get battle() {
    const b = this.link.shooter.sky?.space;
    return b?.mirror ? b : null;
  }

  frame(dt) {
    if (this.busy) return;
    if (!this.link.ready || !this.battle) return this.cue(null);
    if (this.link.inSpace) this.watchSpace();
    else {
      this.link.entry.stop(this);
      this.watchLand(dt);
    }
    this.lightEngines();
  }

  // the craft from space over the battlefield, their engines lit as up there
  lightEngines() {
    const { game } = this.link.shooter;
    if (!game.fx || !game.camera) return;
    this.engines ||= new CraftEngines(game.fx);
    this.engines.frame(game.world.units, game.camera.position);
  }

  // ---- down ----

  watchSpace() {
    this.descentSpeedFactor = 1;
    const pilot = this.link.space.spaceShooter,
      craft = pilot.me,
      flying = pilot.state === 'fly' && craft && !craft.dead && craft.isFighter && !pilot.lift,
      entry = this.link.entry;
    // A map takeover can leave the surface without flying out through the deck.
    if (entry.up > 0) entry.clearLand();
    if (!flying) {
      entry.stop(this);
      pilot.noBoost = false;
      return this.cue(null);
    }
    const limit = pilot.flightLimits.z,
      below = limit + (craft.z || 0),
      progress = entryProgress(below),
      eye = pilot.r.camera.position;
    if (progress > .25 && this.prepared !== craft.type && craft.type) {
      this.prepared = craft.type;
      entry.prepareSurface();
      preloadModels([craft.type.str('Space_Model_Name')]).catch(() => {});
      this.engines?.prepare(craft.model);
    }
    // into the planet's air on the way down (and out of it again climbing back up)
    const descent = clamp(-pilot.vel.z / Math.max(1, craft.maxSpeed), 0, 1);
    if (progress > 0 && entry.step(this, progress, Math.hypot(eye.x - craft.x, eye.y - craft.y, eye.z - (craft.z || 0)) * DIVE.clear)) {
      // Air resistance builds with depth and dive angle. The normal throttle
      // response applies the change, including recovery when pulling up.
      const pressure = smooth(0, 0.65, descent);
      this.descentSpeedFactor = 1 - DIVE.drag * smooth(0.08, 0.68, progress) * pressure;
      entry.heat *= pressure * 0.35;
      entry.place(this, eye, craft, DIVE.edge - limit);
      const turbulence = entry.heat + smooth(0.42, 0.95, progress) * pressure * 0.1;
      pilot.cam.shake = Math.max(pilot.cam.shake, turbulence);
    } else entry.stop(this);
    // (no boosting through the cloud: it is passed at the craft's own pace)
    pilot.noBoost = entry.clouded();
    // (after a dive the host turned down, a moment before asking again)
    if (below < DIVE.edge && (craft.pitch || 0) < DIVE.nose && !(performance.now() < this.retryAt)) return this.dive(pilot, craft);
    if (below >= DIVE.hint || craft.pitch > 0.1) return this.cue(null);
    this.cue(descentLabel, descentProgress(below - DIVE.edge + DIVE.depth));
  }

  async dive(ss, u) {
    const shooter = this.link.shooter,
      battle = this.battle,
      e = ss.ent,
      type = landTypeOf(db.type(u.type.name));
    if (!type) return;
    this.busy = true;
    this.cue(descentLabel, descentProgress(DIVE.depth));
    const w = shooter.world,
      top = (w.n - 1) * 20,
      over = battle.drawnOver(u),
      at = { x: clamp(over.x, 200, top - 200), y: clamp(over.y, 200, top - 200) },
      heading = (u.heading || 0) + battle.theta,
      wear = { health: u.maxHealth > 0 ? u.health / u.maxHealth : 1, shield: u.maxShield > 0 ? (u.shield || 0) / u.maxShield : 1 },
      from = { type: e?.isSquad ? e.type : u.type, name: e?.name || '' },
      F = this.link.space.world.flight(u),
      fast = u.maxSpeed || 1,
      fly = {
        ...flightState(ss, u),
        theta: battle.theta,
        turn: ss.director.pilotTurn(u),
        lift: F.lift,
        roll: F.roll,
        lo: u.minSpeed > 0 ? Math.min(u.minSpeed, fast * 0.6) / fast : 0.12,
        scale: modelScale(),
        // the space camera's framing: the craft's size as it frames it, drawn larger on land, and its distance setting
        size: FIGHTER.sizeOf(u) * modelScale(),
        ceil: CLIMB.ceil
      };
    try {
      // (another player's page in multiplayer: the host takes the craft out of its space battle and makes it over the
      // battlefield, with this player in it, see remoteDown)
      const v = this.link.host ? await this.flyIn(type, at, heading, wear, fly) : await this.netFlyIn(ss, u, at, heading, wear, fly);
      if (!v) {
        this.retryAt = performance.now() + DIVE.retry * 1000;
        return;
      }
      v.fromSpace = from;
      // out of the space battle: the craft left it (its copy over the battlefield goes quietly, see skymirror.js)
      u.leftSpace = true;
      ss.leave();
      this.link.space.world.removeUnit(u);
      // Start inside the same bank before exposing the surface camera.
      this.link.entry.crossing(fly.theta);
      this.fighterCloud(v, 1);
      this.link.entry.stop(this);
      this.link.goSurface();
      this.link.cover?.holdUntil(() => !this.engines || this.engines.isBurning(v));
      for (const key of fly.held) shooter.keys.add(key);
      this.cue(descentLabel, descentProgress(DIVE.depth));
      shooter.panel.style.display = 'none';
    } finally {
      this.busy = false;
    }
  }

  // The craft over the battlefield at `at`, the player in it as a deploy into a vehicle puts them in one (a pilot of
  // the side's first trooper class), high up and nose down.
  async flyIn(type, at, heading, wear, fly) {
    const shooter = this.link.shooter,
      side = shooter.me,
      w = shooter.world,
      squad = shooter.single(await shooter.spawnKept(type.name, at.x, at.y, heading, side)),
      v = squad?.members?.[0];
    if (!v) return null;
    const classes = shooter.classes(),
      foot = classes.find(c => !c.hero && !c.heroSpawn && !c.vehicle);
    shooter.role = foot ? shooter.roleOf(foot, classes) : 'trooper';
    const ground = w.nearestOpen?.(at.x, at.y) || shooter.home(side) || at,
      made = foot ? await shooter.spawnClassRaw(foot, ground, heading, side) : null,
      pilot = made?.members?.[0] || (await shooter.rideBody(squad, side, null));
    if (v.holder.userData.preparing) await v.holder.userData.preparing;
    if (!pilot || v.dead) {
      if (made) shooter.discard(made);
      shooter.discard(squad);
      return null;
    }
    v.health = Math.max(1, v.maxHealth * wear.health);
    if (v.maxShield > 0) v.shield = v.maxShield * wear.shield;
    shooter.possess(pilot.squad, pilot, false);
    return this.takeOver(v, heading, fly);
  }

  // The player at the controls of craft `v` over the battlefield (in it already): flown as in space, high up and
  // nose down.
  takeOver(v, heading, fly) {
    const shooter = this.link.shooter,
      w = shooter.world;
    if (fly) {
      const pilot = this.link.space.spaceShooter;
      if (pilot.state === 'fly' && pilot.me) Object.assign(fly, flightState(pilot, pilot.me));
      fly.held = [...pilot.keys].filter(key => ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight'].includes(key));
      v.handling = new SpaceFlight(fly);
      this.link.cockpit.attach(v, v.handling, fly.systems);
    }
    shooter.drive(v.squad);
    v.z = heightAt(w.terrain, v.x, v.y) + (v.handling ? v.handling.ceil - CLIMB.hint - CLIMB.arrive : AIR.ceil);
    v.heading = heading;
    shooter.yaw = heading;
    const controls = shooter.A;
    controls.yaw = heading;
    controls.pitch = shooter.pitch = fly?.pitch ?? -0.4;
    controls.v = v.handling?.v ?? v.speed * AIR.cruise;
    v.handling?.pose(v);
    this.engines?.light(v);
    return v;
  }

  // Another player's page: the host makes the craft over the battlefield and seats this player in it (see
  // remoteDown); this page takes its controls.
  async netFlyIn(ss, u, at, heading, wear, fly) {
    const shooter = this.link.shooter,
      N = shooter.game.shooterNet,
      id = this.link.space.spaceNet?.hostId(u);
    if (!N || id === undefined) return null;
    // (let go of the space craft as soon as the host says yes: its going from the space battle is no death)
    const got = await N.requestOrbit({ a: 'down', id, x: Math.round(at.x), y: Math.round(at.y), h: Math.round(heading * 1000) / 1000, hp: wear.health, sp: wear.shield }, () => {
      u.leftSpace = true;
      if (ss.me === u) {
        Object.assign(fly, flightState(ss, u));
        ss.leave();
      }
    });
    const pilot = got?.unit,
      v = got?.v;
    if (v?.holder?.userData.preparing) await v.holder.userData.preparing;
    if (!pilot || !v || v.dead) return null;
    const classes = shooter.classes(),
      foot = classes.find(c => !c.hero && !c.heroSpawn && !c.vehicle);
    shooter.role = foot ? shooter.roleOf(foot, classes) : 'trooper';
    shooter.possess(pilot.squad, pilot, false);
    return this.takeOver(v, heading, fly);
  }

  // The multiplayer host, for another player's fighter diving out of the space battle (the dive as their page saw
  // it): out of the space battle, and over the battlefield under where it was, with the player in it as a deploy
  // into a vehicle seats them (see shooter.js remoteDeploy). The pilot, or null.
  async remoteDown(peer, m) {
    const link = this.link,
      shooter = link.shooter,
      SN = link.space?.spaceNet,
      R = SN?.remote.get(peer),
      e = R?.ent,
      u = R?.me,
      battle = this.battle;
    if (!u || u.dead || !u.isFighter || u.id !== +m.id || !battle || !link.ready) return null;
    const had = shooter.remotes.get(peer);
    if (had && !had.dead) return null;
    const type = landTypeOf(db.type(u.type.name)),
      w = shooter.world,
      top = (w.n - 1) * 20,
      side = shooter.peerSide(peer),
      num = (v, d) => (Number.isFinite(+v) ? +v : d);
    if (!type) return null;
    const x = clamp(num(m.x, 0), 200, top - 200),
      y = clamp(num(m.y, 0), 200, top - 200),
      heading = num(m.h, 0),
      squad = shooter.single(await shooter.spawnKept(type.name, x, y, heading, side)),
      v = squad?.members?.[0];
    if (!v) return null;
    v.health = Math.max(1, v.maxHealth * clamp(num(m.hp, 1), 0, 1));
    if (v.maxShield > 0) v.shield = v.maxShield * clamp(num(m.sp, 1), 0, 1);
    v.z = heightAt(w.terrain, v.x, v.y) + CLIMB.ceil - CLIMB.hint - CLIMB.arrive;
    v.heading = heading;
    v.fromSpace = { type: e?.isSquad ? e.type : u.type, name: e?.name || '' };
    const foot = shooter.classes(side).find(c => !c.hero && !c.heroSpawn && !c.vehicle),
      pilot = await shooter.remoteDeploy(peer, foot ? foot.company.name : '', x, y, shooter.game.shooterNet.idOf(v));
    if (!pilot || v.dead) {
      shooter.discard(squad);
      return null;
    }
    // out of the space battle (its copy over the battlefield goes quietly, see skymirror.js)
    SN.free(peer);
    u.leftSpace = true;
    link.space.world.removeUnit(u);
    return pilot;
  }

  // ---- up ----

  fighterCloud(craft, density, cloudHeight = craft.z) {
    const { shooter, entry } = this.link;
    if (density > 0 && !entry.flightLights) entry.takeSpaceLights(this.battle?.theta || 0);
    entry.rise(density, () => {
      const eye = shooter.game.camera?.position;
      return eye && !craft.dead ? Math.hypot(eye.x - craft.x, eye.y - craft.y, eye.z - craft.z) * DIVE.clear : 0;
    }, cloudHeight, craft.handling?.unitScale);
    const flight = craft.handling;
    if (!flight) return;
    const descent = clamp(-flight.vel.z / Math.max(1, craft.speed), 0, 1);
    flight.noBoost = density > 0;
    flight.descentSpeedFactor = 1 - DIVE.drag * density * smooth(0, 0.65, descent);
    flight.shake = Math.max(flight.shake, density * Math.sqrt(descent) * 0.13);
  }

  watchLand(seconds) {
    const shooter = this.link.shooter,
      craft = shooter.state === 'alive' && shooter.rideQ?.members?.[0];
    if (!craft || craft.dead || !craft.fromSpace || craft.pilot !== shooter.A) {
      this.hold = 0;
      this.link.entry.rise(0);
      return this.cue(null);
    }
    const ceiling = heightAt(shooter.world.terrain, craft.x, craft.y) + (craft.handling?.ceil || AIR.ceil),
      high = craft.z > ceiling - CLIMB.near,
      up = shooter.A.pitch > CLIMB.nose;
    this.hold = high && up ? this.hold + seconds : 0;
    // The pilot can level off inside a bank, reverse course or dive straight
    // through. Use height above terrain so even a fast dive clears in time.
    const cloudHeight = ceiling - CLIMB.hint - CLIMB.arrive;
    const distance = cloudHeight - craft.z;
    const density = 1 - smooth(0, DIVE.depth, distance);
    this.fighterCloud(craft, density, cloudHeight);
    if (this.hold >= CLIMB.hold) return this.climb(craft);
    if (this.hold > 0) this.cue('Climbing out to the space battle', this.hold / CLIMB.hold);
    else if (density && (up || craft.z > ceiling - CLIMB.hint)) this.cue('Pull up to climb back to the space battle');
    else this.cue(density ? descentLabel : null, descentProgress(DIVE.depth - distance));
  }

  climb(v) {
    const link = this.link,
      shooter = link.shooter,
      battle = this.battle,
      ss = link.space.spaceShooter,
      w = link.space.world,
      from = v.fromSpace,
      { z: lim, edge } = ss.flightLimits,
      m = edge * CLIMB.inside,
      under = battle.spaceUnder(v.x, v.y),
      at = { x: clamp(under.x, w.min.x + m, w.max.x - m), y: clamp(under.y, w.min.y + m, w.max.y - m) },
      heading = v.heading - battle.theta,
      wear = { health: v.maxHealth > 0 ? v.health / v.maxHealth : 1, shield: v.maxShield > 0 ? (v.shield || 0) / v.maxShield : 1 };
    this.hold = 0;
    // (a craft that never came from the space battle has no type up there to go back as)
    if (!from?.type) return this.cue(null);
    this.cue(null);
    this.link.entry.rise(0);
    if (!link.host) return this.netClimb(v, ss);
    if (ss.state !== 'deploy') ss.leave();
    const q = this.backUp(w, from.type, link.space.human, at, heading, -lim, wear);
    if (!q) return;
    shooter.departed();
    this.toSpace(ss, q);
  }

  // The craft that went down, back in space battle `w` for `player` at `at`, nose up over the battle's bottom limit
  // (`low`), with its wear: the one craft of its squadron (the others stayed up there).
  backUp(w, type, player, at, heading, low, wear) {
    const q = w.spawn(type, player, at.x, at.y, heading);
    const craft = q?.isSquad ? q.fighters[0] : q;
    if (!craft) return null;
    if (q.isSquad) {
      for (const other of q.fighters.slice(1)) w.removeUnit(other);
      q.fighters.length = 1;
    }
    craft.z = low + CLIMB.out;
    craft.pitch = CLIMB.pitch;
    craft.roll = 0;
    craft.speed = craft.maxSpeed || 0;
    craft.health = Math.max(1, craft.maxHealth * wear.health);
    if (craft.maxShield > 0) craft.shield = craft.maxShield * wear.shield;
    return q;
  }

  // the player off the battlefield and at the controls of `q` in the space battle
  toSpace(ss, q) {
    this.link.goSpace(true);
    // (its first picture is from before the planet's air is laid round the craft)
    let pictures = 0;
    this.link.cover?.holdUntil(() => ++pictures > 1);
    this.link.entry.comeUp();
    // (the battle area's edge timer from the dive down is over: the craft comes back well inside it)
    ss.oobAt = 0;
    if (ss.warnings) ss.warnings.edge = false;
    const { world } = this.link.space;
    showAtOnce(q.isSquad ? q.fighters[0] : q, world.viewer, world.time);
    ss.take(q);
  }

  // Another player's page: the host puts the craft back in its space battle under this player's control (see
  // remoteUp); this page takes it there once its copy of the battle has it.
  async netClimb(v, ss) {
    const link = this.link,
      shooter = link.shooter,
      N = shooter.game.shooterNet,
      SN = link.space.spaceNet;
    if (!N || !SN || this.busy) return;
    this.busy = true;
    try {
      const id = await N.requestOrbit({ a: 'up' });
      if (!id) return;
      // (off the battlefield at once, as the host has it; the craft is taken once this page's copy of the space
      // battle has it)
      if (ss.state !== 'deploy') ss.leave();
      shooter.departed();
      link.goSpace(true);
      let q = null;
      for (let i = 0; i < CLIMB.wait * 20 && !q && link.inSpace && !ss.me && !link.game.over; i++) {
        q = SN.mirror?.byW?.get(id) || null;
        if (!q) await new Promise(r => setTimeout(r, 50));
      }
      // (unless the player took another craft up there meanwhile)
      if (q && !ss.me) this.toSpace(ss, q);
      else if (!ss.me) ss.unlockPointer();
    } finally {
      this.busy = false;
    }
  }

  // The multiplayer host, for another player's craft climbing out from over the battlefield: off the battlefield
  // (the craft and its pilot), and back in the space battle above where it left, theirs to fly. Its id there, or 0.
  remoteUp(peer) {
    const link = this.link,
      shooter = link.shooter,
      SN = link.space?.spaceNet,
      pilot = shooter.remotes.get(peer),
      q = pilot?.remote?.ride,
      v = q?.members?.[0],
      battle = this.battle;
    if (!SN || !battle || !v || v.dead || !v.fromSpace?.type) return 0;
    const ss = link.space.spaceShooter,
      w = link.space.world,
      { z: lim, edge } = ss.flightLimits,
      m = edge * CLIMB.inside,
      under = battle.spaceUnder(v.x, v.y),
      at = { x: clamp(under.x, w.min.x + m, w.max.x - m), y: clamp(under.y, w.min.y + m, w.max.y - m) },
      wear = { health: v.maxHealth > 0 ? v.health / v.maxHealth : 1, shield: v.maxShield > 0 ? (v.shield || 0) / v.maxShield : 1 },
      up = this.backUp(w, v.fromSpace.type, SN.playerOf(peer), at, v.heading - battle.theta, -lim, wear);
    if (!up) return 0;
    shooter.remoteExit(peer);
    shooter.remotes.delete(peer);
    if (pilot.squad) shooter.discard(pilot.squad);
    shooter.discard(q);
    SN.take(peer, up);
    return up.id;
  }

  // ---- hints ----

  // A line over the middle of the screen the player is on (with a bar, `k` from 0 to 1), or none.
  cue(text, k = 0) {
    const doc = this.link.inSpace ? this.link.frameEl?.contentDocument : document;
    for (const [d, el] of this.cues) if (d !== doc || !text) el.style.display = 'none';
    if (!text || !doc) return;
    let el = this.cues.get(doc);
    if (!el) {
      const style = doc.createElement('style');
      style.textContent = CUE_CSS;
      doc.head.appendChild(style);
      el = doc.createElement('div');
      el.className = 'orbit-cue';
      el.append(doc.createElement('span'), doc.createElement('i'));
      doc.body.appendChild(el);
      this.cues.set(doc, el);
    }
    el.style.display = 'block';
    if (el.firstChild.textContent !== text) el.firstChild.textContent = text;
    el.lastChild.style.width = `${Math.round(clamp(k, 0, 1) * 100)}%`;
  }

  dispose() {
    this.link.entry?.stop(this);
    this.engines?.dispose();
    for (const el of this.cues.values()) el.remove();
    this.cues.clear();
  }
}
