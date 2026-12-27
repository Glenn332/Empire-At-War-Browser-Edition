import * as THREE from 'three';
import { db } from '../gamedata.js';
import { SpaceShooter, FIGHTER } from './spaceshooter.js';
import { controlRulesOf } from './controlrules.js';
import { gunKind, isIonCannon, launcherKind } from './fighterguns.js';
import { OrbitSelfAimedGuns, selfAimedGuns } from './orbitguns.js';
import { ownText } from '../ownlabels.js';

// Orbital Battlefront: the fighter flown down from the space battle keeps its Space Battlefront cockpit over the
// battlefield. The same HUD (reticle, lead pip, target bracket and panel, gauges, radar, power, weapons, warnings,
// hit and kill marks, hurt arcs, feed and tickets), drawn by the Space Battlefront's own drawing, and the same
// fighter rules: lasers fired fast on a shared charge at a share of their damage each, the aim helped onto the lead
// within a few degrees, missiles that need a lock held, a reload for them, countermeasures, power shared between
// speed, weapons and shields, the same targeting keys. What it draws and aims at is the land battle (its units seen the
// way the space battle sees its own: a side, a team, a colour, hull and shields), and what it fires are the land
// battle's own shots.
// The cockpit is the land craft's flight's (see orbitflight.js `pit`); it takes over while the player flies it.

const { RAPID, ENERGY, CM, ASSIST, COL, CFG, intercept, isMissile, isHoming, isBomb } = FIGHTER;
const X = new THREE.Vector3(1, 0, 0);
const _f = new THREE.Vector3(),
  _v = new THREE.Vector3(),
  _p = new THREE.Vector3();
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// how near (world units) an enemy aircraft makes Tab take aircraft first
const AIR_FIRST = 4000;

const CSS = `.orbit-pit { position: fixed; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 41; display: none; }`;

// a land shot's aim point (the land battle's own kind of spot, as its Battlefront aims at)
const spot = (x, y, z) => ({ x, y, z, aimZ: 0, hitRadius: 0, kind: 'INFANTRY', dead: true, side: -1, mvx: 0, mvy: 0, mvz: 0, path: [], spot: true });

// A land unit as the space HUD sees a unit.
class Seen {
  constructor(u, pit) {
    this.u = u;
    this.pit = pit;
    this.hardpoints = [];
    this.abilities = [];
    this.hyper = false;
    this.isPad = false;
    this.cloaked = false;
    this.targetableUnit = true;
    this.pitch = 0;
    this.type = u.type;
    this.name = pit.shooter.nameOf(u.type);
    // (troops, vehicles and fliers are the land battle's small craft: a small marker, no name, a dot on the radar;
    // its structures its ships)
    this.isFighter = !u.structure;
    this.isStation = !!u.structure;
    this.isMobile = !u.structure;
    this.hasWeapons = !!(u.weapon || u.guns?.length);
  }
  get player() {
    return this.pit.playerOf(this.u.side);
  }
  // (what it is after, as the space HUD asks of a squadron: the player's craft when it is on it)
  get squad() {
    const u = this.u,
      on = u.target === this.pit.v || u.squad?.target === this.pit.v || u.squad?.foe?.members?.includes?.(this.pit.v);
    return on ? { target: this.pit.me } : null;
  }
  // an aircraft of the land battle
  get flier() {
    return !!this.u.flies;
  }
  get x() {
    return this.u.x;
  }
  get y() {
    return this.u.y;
  }
  get z() {
    return (this.u.z || 0) + (this.u.flies ? 0 : this.u.aimZ || 0);
  }
  get dead() {
    return !!(this.u.dead || this.u.gone);
  }
  get heading() {
    return this.u.heading || 0;
  }
  get speed() {
    return Math.hypot(this.u.mvx || 0, this.u.mvy || 0, this.u.mvz || 0);
  }
  get health() {
    return this.u.health;
  }
  get maxHealth() {
    return this.u.maxHealth || 1;
  }
  get healthFrac() {
    return clamp(this.u.health / (this.u.maxHealth || 1), 0, 1);
  }
  get shield() {
    return this.u.shield || 0;
  }
  get maxShield() {
    return this.u.maxShield || 0;
  }
  get visualRadius() {
    return this.u.hitRadius > 0 ? this.u.hitRadius * 1.6 : 0;
  }
}

// The player's own craft as the space HUD sees it: the land craft, at the speed its flight gives it.
class Own extends Seen {
  get squad() {
    return null;
  }
  constructor(u, pit) {
    super(u, pit);
    this.bonus = { speed: 1, fireRate: 1 };
    this.mods = { speed: 1, weaponDelay: 1 };
    this.ionUntil = 0;
  }
  get z() {
    return this.u.z || 0;
  }
  get speed() {
    // Keep the gauge in space units after switching simulation scales.
    const flight = this.pit.flight;
    return flight ? flight.v / flight.unitScale : 0;
  }
  get maxSpeed() {
    return Math.max(1, this.u.speed || 1) / (this.pit.flight?.unitScale || 1);
  }
  get visualRadius() {
    return this.pit.flight?.size || super.visualRadius;
  }
}

export class OrbitCockpit {
  constructor(link) {
    this.link = link;
    this.shooter = link.shooter;
    this.v = null;
    this.flight = null;
    this.on = false;
    this.canvas = null;
    this.g = null;
    this.seen = new Map();
    this.players = new Map();
    this.units = [];
    this.r = { width: 1, height: 1, camera: null, project: (x, y, z, out) => this.project(x, y, z, out) };
    this.world = { units: this.units, projectiles: [], players: [], time: 0 };
    this.game = { audio: link.game.audio, human: { team: 0, factionName: '' } };
    this.ov = { drawPull() {} };
    this.net = null;
    this.ent = null;
    this.sq = null;
    this.lift = null;
    this.oobAt = 0;
    this.help = true;
    this.passenger = false;
    // (scenes of a mode are shown by the space battle)
    this.scenes = { draw: () => false };
    this.kind = 'fighter';
    this.state = 'fly';
    this.pad = { active: false, focus: false };
    this.keys = new Set();
    this.mouse = { dx: 0, dy: 0 };
    this.dust = [];
    this.pcol = new Map();
    this.calmed = new Map();
    this.flybys = new Map();
    this.flybyAt = 0;
    this.voAt = -1e9;
    this.beepAt = 0;
    this.marks = [];
    this.killMarks = [];
    this.arcsHurt = [];
    this.popups = [];
    this.feed = [];
    this.warnings = { six: 0, missile: 0, edge: false, crash: 0 };
    this.flash = { text: '', color: COL.warn, until: 0 };
    this.pip = { x: 0, y: 0, ok: false, at: 0 };
    this.tTrack = { u: null };
    this.tVel = new THREE.Vector3();
    this.score = { kills: 0, assists: 0, deaths: 0, points: 0 };
    this.guns = [];
    this.gun2 = [];
    this.gunChoice = null;
    this.launcherChoice = null;
    this.selfAimed = null;
  }

  // ---- taking the craft ----

  // The craft's flight gets this cockpit; it is fresh each time the player takes it (as a craft taken in space).
  attach(v, flight, systems) {
    flight.pit = this;
    this.v = v;
    this.flight = flight;
    this.me = new Own(v, this);
    // (the craft is its own squadron: what enemies are after, the red dot over their markers)
    this.ent = this.me;
    this.seen.clear();
    this.target = null;
    this.sub = -1;
    this.lockT = 0;
    this.locked = false;
    this.energy = 1;
    this.energyWait = 0;
    this.cm = 0;
    this.hurtBy = null;
    this.hurtAt = -1e9;
    this.hitFlash = null;
    this.pain = 0;
    this.fire2 = false;
    this.sys = v.maxShield > 0 ? 3 : 2;
    this.pow = this.sys === 3 ? [2, 2, 2] : [2, 2];
    if (systems) {
      this.energy = systems.energy;
      this.energyWait = systems.energyWait;
      this.cm = systems.cm;
      if (systems.power.length === this.sys) this.pow = systems.power;
    }
    this.applyPower();
    this.buildGuns();
    if (systems && this.ammoMax) {
      this.ammo = Math.min(this.ammoMax, systems.ammo);
      this.ammoT = systems.ammoTime;
    }
    const sh = this.shooter;
    this.was = { hit: sh.hitUntil || 0, kills: sh.kills, assists: sh.assists, points: sh.matchScore || 0, hurt: performance.now(), life: this.lifeOf(v) };
    return this;
  }

  // The guns the space battle gives a fighter, from the land craft's own weapons: its primary (and any hardpoint
  // lasers) fired fast at a share of the damage on one charge; its missiles, torpedoes and bombs as secondaries. Ion
  // cannons keep their own pulses, recharge and damage; turrets and rear guns aim and fire by themselves.
  buildGuns() {
    const u = this.v,
      // (the reach the space battle gives a craft's guns, from its own type there)
      from = u.type.orbitSpace ? u.type.parent : u.type,
      reach = from.num('Targeting_Max_Attack_Distance', 800),
      guns = [],
      gun2 = [],
      make = (w, hp) => {
        const proj = w.proj,
          prim = !isMissile(proj),
          hardpoint = w.hp ? db.hardpoint(w.hp) : null,
          ion = prim && isIonCannon(hardpoint && { kind: hardpoint.str('Type').trim().toUpperCase() }, proj),
          ownRate = ion && !!w.hp && !!this.control.Ion_Fire_Rate,
          cycle = Math.max(0.12, w.recharge + (w.pulses - 1) * (w.pulseDelay || 0)),
          shot = Object.create(w),
          range = hp ? w.range : Math.min(reach, proj.num('Projectile_Max_Flight_Distance', 600));
        shot.reach = range;
        (prim ? guns : gun2).push({
          w,
          hp,
          shot,
          proj,
          primary: prim,
          ion,
          ownRate,
          pulsesLeft: 0,
          wait: 0,
          homing: isHoming(proj),
          bomb: isBomb(proj),
          speed: Math.max(60, w.speed || 0),
          range,
          damage: w.damage,
          every: prim ? cycle / w.pulses / RAPID : Math.max(2, hp ? cycle / w.pulses : w.recharge),
          cd: 0,
          mi: 0
        });
      };
    for (const w of u.weapons || []) if (w && (isMissile(w.proj) || w === u.weapon)) make(w, null);
    // (a craft's only forward hardpoint gun is its weapon in the land battle, but not in its list of weapons)
    const mounted = [...(u.weapon?.hp ? [u.weapon] : []), ...(u.guns || [])].filter(gun => gun.proj),
      selfAimed = this.control.Self_Aimed_Guns ? selfAimedGuns(u, mounted.filter(gun => !isMissile(gun.proj)), guns.length > 0) : [];
    for (const gun of mounted) if (!selfAimed.includes(gun)) make(gun, gun.hp || true);
    this.selfAimed = selfAimed.length ? new OrbitSelfAimedGuns(this.shooter.world, u, selfAimed, (gun, target) => this.shootOwn(u, gun, target)) : null;
    this.gunChoice = null;
    this.launcherChoice = null;
    const groups = new Map();
    for (const g of guns) {
      const key = g.proj.name + '|' + (g.damage || 0) + (g.ownRate ? '|' + g.w.hp + groups.size : ''),
        G = groups.get(key);
      if (!G) groups.set(key, { ...g, src: [g], si: 0 });
      else {
        G.src.push(g);
        G.every = Math.min(G.every, g.every);
      }
    }
    this.guns = [...groups.values()];
    for (const G of this.guns) G.every /= G.src.length;
    this.gun2 = gun2;
    this.ammoMax = gun2.length ? (gun2.some(g => g.bomb) ? 6 : 4) : 0;
    this.ammo = this.ammoMax;
    this.ammoT = 0;
    let rate = 0;
    for (const g of this.guns) if (!g.ownRate) rate += 1 / g.every;
    this.shotCost = rate > 0 ? 1 / (rate * ENERGY.secs) : 0;
  }

  // Power, as in space: to speed, to the guns (fire rate, charge and damage) and to the shields.
  applyPower() {
    const P = this.pow,
      ke = P[0] / 2,
      kw = P[1] / 2;
    this.wDelay = 1 / (0.8 + 0.2 * kw);
    this.dealt = 1 + 0.08 * (kw - 1);
    if (this.flight) this.flight.power = 0.85 + 0.15 * ke;
  }

  // ---- the space battle's view of the land battle ----

  // A land side as a space player: its id, its team, the colour its craft are drawn in in the space battle (its
  // land colour when the space battle has no player of its faction) and its faction's name.
  playerOf(side) {
    let p = this.players.get(side);
    if (p) return p;
    const w = this.shooter.world,
      faction = String(this.link.game.factions?.[side] ?? ''),
      color = this.link.colorOf(side) || w.colors?.[side] || null;
    p = { id: side >= 0 ? side : -1, team: side >= 0 ? (w.team?.[side] ?? side) : -1, color, factionName: faction };
    this.players.set(side, p);
    return p;
  }

  seenOf(u) {
    let s = this.seen.get(u);
    if (!s) this.seen.set(u, (s = new Seen(u, this)));
    return s;
  }

  // the units the HUD sees: every land unit drawn on the battlefield but the craft and its pilot
  look() {
    const w = this.shooter.world,
      list = this.units,
      body = this.shooter.body;
    list.length = 0;
    for (const u of w.units) {
      if (u.dead || u.gone || u === this.v || u === body || u.inside || u.side < 0) continue;
      if (u.holder && u.holder.visible === false) continue;
      list.push(this.seenOf(u));
    }
    if (this.seen.size > list.length * 2 + 64) for (const [u, s] of this.seen) if (u.dead || u.gone) this.seen.delete(u);
    this.world.time = w.time;
    // (every side, for the tickets' names)
    if (!this.world.players.length) this.world.players = (this.link.game.factions || []).map((_, s) => this.playerOf(s));
    const mine = this.playerOf(this.shooter.me);
    this.game.human.team = mine.team;
    this.game.human.factionName = mine.factionName;
  }

  project(x, y, z, out) {
    _p.set(x, y, z).project(this.r.camera);
    out.x = (_p.x * 0.5 + 0.5) * this.r.width;
    out.y = (-_p.y * 0.5 + 0.5) * this.r.height;
    out.behind = _p.z > 1;
    return out;
  }

  get q() {
    return this.flight.q;
  }
  get qShow() {
    return this.flight.q;
  }
  get vel() {
    return this.flight.vel;
  }
  get stick() {
    return this.flight.stick;
  }
  get throttle() {
    return this.flight.throttle;
  }
  get boosting() {
    return this.flight.boosting;
  }
  get boost() {
    return this.flight.meter;
  }
  get drifting() {
    return false;
  }
  get av() {
    return this.flight.av;
  }

  // The instruments stay in place. Bring in the surface contacts and feed
  // as the eye adapts, without flashing the entire battle through the cloud.
  drawMarkers(context, width, height) {
    SpaceShooter.prototype.drawMarkers.call(this, context, width, height, 1 - this.flight.orbitalLight);
  }

  drawFeed(context, width, height) {
    SpaceShooter.prototype.drawFeed.call(this, context, width, height, 1 - this.flight.orbitalLight);
  }

  get screens() {
    return this.shooter.screens;
  }

  get controlRules() {
    return controlRulesOf(this.shooter.world);
  }

  get control() {
    return this.controlRules.values;
  }

  tickets() {
    const all = this.shooter.tickets ? this.shooter.teamTickets() : null;
    if (!all || !all.length) return null;
    let ours = 0,
      theirs = 0;
    for (const e of all)
      if (e.mine) ours += e.t;
      else theirs += e.t;
    return { ours, theirs };
  }

  // How much the mouse turns the craft: slower as the reticle closes on the target's lead (the space battle's help).
  slowFor(dx, dy) {
    this.mouse.dx = dx;
    this.mouse.dy = dy;
    return this.on ? this.mouseSlow() : 1;
  }

  // Tab: the enemy's aircraft first while there are any near (a dogfight over the battlefield), as Tab in space
  // takes its fighters; Shift+Tab: anything, ground targets included.
  cycleTarget(small = true) {
    const me = this.me;
    this.airOnly = small && this.enemies().some(o => o.flier && Math.hypot(o.x - me.x, o.y - me.y, o.z - me.z) < AIR_FIRST);
    try {
      SpaceShooter.prototype.cycleTarget.call(this, true);
    } finally {
      this.airOnly = false;
    }
  }

  enemies() {
    const out = SpaceShooter.prototype.enemies.call(this);
    if (!this.airOnly) return out;
    let n = 0;
    for (const o of out) if (o.flier) out[n++] = o;
    out.length = n;
    return out;
  }

  muzzleOf(u, g, out) {
    return out.set(u.x, u.y, u.z);
  }

  calm() {}
  drawDock() {}

  // ---- each step of the land battle (from the craft's flight) ----

  step(u, dt, D) {
    const me = this.me;
    this.energyWait -= dt;
    if (this.energyWait <= 0) this.energy = Math.min(1, this.energy + ENERGY.fill * dt * (0.4 + 0.6 * this.kW));
    if (this.cm > 0) this.cm = Math.max(0, this.cm - dt);
    if (this.ammo < this.ammoMax) {
      const g = this.gun2[0],
        every = g ? Math.max(4, g.every * 2.5) : 8;
      if ((this.ammoT += dt) >= every) {
        this.ammoT = 0;
        this.ammo++;
      }
    } else this.ammoT = 0;
    this.track();
    this.sticky(me, dt);
    this.lockStep(me, dt);
    for (const g of this.guns) g.cd -= dt;
    for (const g of this.gun2) g.cd -= dt;
    if (this.selfAimed) {
      const T = this.target;
      this.selfAimed.step(dt, this.q, T && !T.dead ? T.u : null, () => this.enemies().map(seen => seen.u), this.wDelay);
    }
    if (D && D.firing) this.shoot(u);
    if (this.fire2) {
      this.fire2 = false;
      this.shoot2(u);
    }
  }

  // the target's own velocity (the land battle keeps it), for the lead
  track() {
    const T = this.target;
    if (T && !T.dead) {
      this.tTrack.u = T;
      this.tVel.set(T.u.mvx || 0, T.u.mvy || 0, T.u.mvz || 0);
    } else this.tTrack.u = null;
  }

  shoot(u) {
    const w = this.shooter.world,
      me = this.me;
    for (const G of this.armedGuns) {
      if (G.cd > 0) continue;
      const g = G.src[G.si];
      G.si = (G.si + 1) % G.src.length;
      if (!G.ownRate && this.energy < this.shotCost) {
        if (!this.emptySaid) {
          this.emptySaid = true;
          this.tone('empty');
        }
        continue;
      }
      if (G.ownRate) {
        G.pulsesLeft = (G.pulsesLeft || G.w.pulses) - 1;
        G.wait = G.cd = G.pulsesLeft > 0 ? G.w.pulseDelay : G.w.recharge * this.wDelay;
      } else {
        this.emptySaid = false;
        const every = G.every * this.wDelay;
        G.cd = G.cd < -every ? every : G.cd + every;
        this.energy -= this.shotCost;
        this.energyWait = ENERGY.wait;
      }
      const D = this.aimDistance(g);
      _f.copy(X).applyQuaternion(this.q);
      let at = null;
      const T = this.target;
      if (CFG.assist && T && !T.dead && T.player.team !== me.player.team) {
        const L = intercept(me.x, me.y, me.z, T, g.speed, _v, this.tVel),
          lx = L.x - me.x,
          ly = L.y - me.y,
          lz = L.z - me.z,
          ld = Math.hypot(lx, ly, lz) || 1;
        if (ld < g.range * 1.1 && (lx * _f.x + ly * _f.y + lz * _f.z) / ld > Math.cos(ASSIST)) at = spot(L.x, L.y, L.z);
      }
      at ||= spot(me.x + _f.x * D, me.y + _f.y * D, me.z + _f.z * D);
      g.shot.damage = (G.ownRate ? g.w.damage : g.w.damage / RAPID) * this.dealt;
      this.muzzles(u, g);
      this.fired(u, g, w.fire(u, at, g.shot));
      this.flight.shake = Math.max(this.flight.shake || 0, 0.06);
    }
  }

  // (over land the guns always run on their charge, also in a mode where they overheat in space)
  get gunsReady() {
    const guns = this.armedGuns;
    return (guns.length > 0 && guns.every(gun => gun.ownRate)) || this.energy >= this.shotCost;
  }

  // The keys that switch weapons, for a craft with more than one kind of guns or launchers.
  get switchHint() {
    if (!this.control.Weapon_Choice) return '';
    const several = (weapons, kindOf) => new Set(weapons.map(kindOf)).size > 1;
    return (several(this.guns, gunKind) ? ownText('Z switch guns, ') : '') + (several(this.gun2, launcherKind) ? ownText('N switch launcher, ') : '');
  }

  // One shot of a gun that aims itself. (The gun itself is fired, not a copy: other players' pages know it by that.)
  shootOwn(u, gun, target) {
    const w = this.shooter.world,
      n = w.shots.length,
      ok = this.fired(u, gun, w.fire(u, target, gun), n);
    if (ok !== false && w.shots.length > n) w.shots[w.shots.length - 1].damage *= this.dealt;
    return ok;
  }

  shoot2(u) {
    const w = this.shooter.world,
      g = this.armedLaunchers.find(x => x.cd <= 0) || null;
    if (!g || this.ammo < 1) {
      this.tone('empty');
      if (this.gun2.length && this.ammo < 1) this.say('Reloading', COL.dim, 0.8);
      return;
    }
    const T = this.target && !this.target.dead ? this.target : null;
    if (g.homing && !(this.locked && T)) {
      this.tone('empty');
      this.say(T ? 'Hold the target in the sights to lock on' : 'No target', COL.warn, 1.2);
      return;
    }
    const me = this.me;
    _f.copy(X).applyQuaternion(this.q);
    let at = T && (g.homing || (T.x - me.x) * _f.x + (T.y - me.y) * _f.y + (T.z - me.z) * _f.z > 0) ? T.u : null;
    if (!at) at = spot(me.x + _f.x * g.range * 0.8, me.y + _f.y * g.range * 0.8, me.z + _f.z * g.range * 0.8);
    g.shot.damage = g.w.damage * this.dealt;
    this.muzzles(u, g);
    const n = w.shots.length;
    if (this.fired(u, g, w.fire(u, at, g.shot), n) === false) {
      this.tone('empty');
      return;
    }
    g.cd = g.every * this.wDelay;
    this.ammo--;
    this.ammoT = 0;
  }

  // Its guns fire from the model's muzzles, as in space (the space battle's muzzle bones, found on the land model
  // once it is loaded), for a gun that has none of its own.
  muzzles(u, g) {
    const S = g.shot;
    if (g.hp || S.ownMuzzles || !u.inst?.boneByName) return;
    const list = [];
    for (const [name, bone] of u.inst.boneByName) if (/^MUZZLE[A-Z]?_\d+$/i.test(name) || /^FP_/i.test(name)) list.push({ bone, flash: [] });
    S.ownMuzzles = true;
    if (list.length) S.muzzles = list;
  }

  // The shot just fired flies the gun's reach in the space battle, no farther (the land battle's own reach for a
  // player's shots is longer).
  fired(u, g, ok, n = -1) {
    if (ok === false) return false;
    const shots = this.shooter.world.shots,
      s = shots[shots.length - 1];
    if (s && s.from === u && (n < 0 || shots.length > n) && s.reach > g.range) {
      const over = s.reach - g.range;
      s.reach = s.total = g.range;
      s.left = Math.max(0, s.left - over);
    }
    return ok;
  }

  // countermeasures: land rockets after the craft lose it
  countermeasure() {
    if (this.cm > 0) {
      this.tone('empty');
      return;
    }
    this.cm = this.control.Countermeasure_Delay;
    let n = 0;
    for (const s of this.shooter.world.shots)
      if (s.target === this.v) {
        s.target = spot(s.x + s.vx, s.y + s.vy, s.z + s.vz);
        if (s.path) s.path = null;
        n++;
      }
    this.say(n ? ownText('Countermeasures — missiles that lost lock: {n}', { n }) : ownText('Countermeasures'), COL.own, 1.5);
    this.tone('pip');
  }

  // ---- the player's hands ----

  // A key while flying; 'hold' for a key the flight reads held (yaw), 'exit' for the key that lands the craft, true
  // when the cockpit took it.
  key(e) {
    const code = e.code,
      k = code.replace(/^Key/, '');
    if (code === 'KeyQ' || code === 'KeyE' || code === 'KeyF') return 'hold';
    if (e.repeat) return /^(Tab|Arrow|KeyT|KeyR|KeyX|KeyB|KeyV|KeyZ|KeyN)/.test(code);
    if (code === 'Enter' || code === 'NumpadEnter') return 'exit';
    if (code === 'ArrowLeft') return this.power(0, e.shiftKey), true;
    if (code === 'ArrowUp') return this.power(1, e.shiftKey), true;
    if (code === 'ArrowRight') return this.power(2, e.shiftKey), true;
    if (code === 'ArrowDown') return this.power(-1, e.shiftKey), true;
    if (code === 'Tab') return this.cycleTarget(!e.shiftKey), true;
    if (k === 'R') return this.targetAttacker(), true;
    if (k === 'T') return this.targetAtReticle(false), true;
    if (k === 'X') return this.countermeasure(), true;
    if (k === 'V') return true;
    if (k === 'Z') return this.switchGuns(), true;
    if (k === 'N') return this.switchLauncher(), true;
    if (k === 'B') {
      const f = this.flight;
      f.camDist = f.camDist > 1.3 ? 0.8 : f.camDist > 0.95 ? 1.6 : 1.05;
      return true;
    }
    return false;
  }

  // a mouse button while flying (the left one stays the land battle's trigger); true when the cockpit took it
  button(b, down) {
    if (b === 2) {
      if (down) this.fire2 = true;
      return true;
    }
    if (b === 1) {
      if (down) this.targetAtReticle(false);
      return true;
    }
    return false;
  }

  // ---- each land frame ----

  frame(real) {
    const sh = this.shooter,
      own = sh.ownHandling(),
      on = !!own && own.pit === this && own === this.flight && !this.link.spaceShown;
    if (on !== this.on) this.show(on);
    if (!on) return;
    const cam = this.link.game.camera;
    if (!cam) return;
    this.r.camera = cam;
    this.look();
    this.watch(real);
    this.draw();
  }

  show(on) {
    this.on = on;
    if (on && !this.canvas) {
      const style = document.createElement('style');
      style.textContent = CSS;
      document.head.appendChild(style);
      this.canvas = document.createElement('canvas');
      this.canvas.className = 'orbit-pit';
      document.body.appendChild(this.canvas);
      this.g = this.canvas.getContext('2d');
    }
    if (this.canvas) this.canvas.style.display = on ? 'block' : 'none';
    const hud = this.shooter.hud;
    if (this.shooter.ticketEl) this.shooter.ticketEl.style.visibility = on ? 'hidden' : '';
    if (hud && !this.link.inSpace) hud.style.visibility = on ? 'hidden' : '';
    if (!on) this.keys.clear();
  }

  // what happened since the last frame, as the space HUD shows it: hits landed, kills, hits taken, missiles on
  // the craft, a foe on its six, the score
  watch(real) {
    const sh = this.shooter,
      W = this.was,
      now = performance.now(),
      me = this.me,
      T = this.target && !this.target.dead ? this.target : null;
    if ((sh.hitUntil || 0) !== W.hit) {
      W.hit = sh.hitUntil || 0;
      const shield = !!T && T.shield > 0;
      if (T) this.hitFlash = { at: now, shield };
      this.marks.push({ at: now, shield, big: false });
      if (this.marks.length > 6) this.marks.shift();
    }
    // (as the space battle words them: the points, and what was destroyed, from the land battle's own score and feed)
    const pts = (sh.matchScore || 0) - W.points;
    if (sh.kills > W.kills) {
      const dead = this.target && this.target.dead ? this.target : null,
        fed = [...(sh.feed || [])].reverse().find(f => f.mine && f.v !== 'You'),
        name = dead?.name || fed?.v || '';
      if (dead) this.killMarks.push({ at: now, x: dead.x, y: dead.y, z: dead.z });
      if (this.killMarks.length > 4) this.killMarks.shift();
      this.marks.push({ at: now, kill: true });
      this.popups.push({ text: name ? `+${Math.max(0, pts)}  ${name.toUpperCase()} DESTROYED` : `+${Math.max(0, pts)}  KILL`, at: now });
    } else if (sh.assists > W.assists) this.popups.push({ text: `+${Math.max(0, pts)}  ASSIST`, at: now });
    if (this.popups.length > 4) this.popups.shift();
    W.kills = sh.kills;
    W.assists = sh.assists;
    W.points = sh.matchScore || 0;
    for (const m of sh.hurtMarks || [])
      if (m.at > W.hurt && m.from) {
        const from = m.from;
        this.hurtBy = from.side >= 0 && !from.dead ? this.seenOf(from) : this.hurtBy;
        this.hurtAt = this.world.time;
        this.arcsHurt.push({ x: from.x, y: from.y, z: from.z || 0, at: now, shield: this.v.shield > 0 });
        if (this.arcsHurt.length > 8) this.arcsHurt.shift();
      }
    for (const m of sh.hurtMarks || []) W.hurt = Math.max(W.hurt, m.at);
    const life = this.lifeOf(this.v);
    if (life < W.life - 1e-6) {
      const k = (W.life - life) / Math.max(1, (this.v.maxHealth || 1) + (this.v.maxShield || 0));
      this.pain = Math.min(1, this.pain + 0.15 + k * 3);
      const j = Math.min(1.6, 0.35 + k * 6),
        av = this.av;
      av.p += (Math.random() - 0.5) * j;
      av.y += (Math.random() - 0.5) * j;
      av.r += (Math.random() - 0.5) * j * 1.5;
      this.flight.shake = Math.min(1, (this.flight.shake || 0) + 0.25 + k * 4);
      if (this.v.maxShield > 0 && this.v.shield <= 0 && !this.shieldGoneSaid) {
        this.shieldGoneSaid = true;
        this.say('Shields down', COL.foe, 1.6);
      }
    }
    W.life = life;
    this.pain = Math.max(0, this.pain - real * 0.5);
    this.nearby(me, now);
    this.missiles(now);
    this.score.kills = sh.kills || 0;
    this.score.assists = sh.assists || 0;
    this.score.deaths = sh.deaths || 0;
    this.score.points = sh.matchScore || 0;
    const tint = s => (s < 0 ? COL.dim : sh.world.ally(s, sh.me) ? COL.ally : COL.foe);
    this.feed.length = 0;
    for (const f of sh.feed || []) this.feed.push({ text: `${f.a || ownText('Unknown')}  ✕  ${f.v}`, color: f.mine ? COL.text : tint(f.vs), at: f.at, mine: f.mine });
    if (this.target && this.target.dead) this.setTarget(null, true);
  }

  lifeOf(v) {
    return (v.health || 0) + (v.shield || 0);
  }

  // land rockets after the craft, as space missiles on it: the warning and its beeps
  missiles(now) {
    let near = Infinity,
      n = 0;
    const v = this.v;
    for (const s of this.shooter.world.shots) {
      if (s.target !== v || !s.w?.proj || !isMissile(s.w.proj)) continue;
      const d = Math.hypot(s.x - v.x, s.y - v.y, s.z - v.z);
      if (d < CM.reach) {
        n++;
        if (d < near) near = d;
      }
    }
    this.warnings.missile = n ? near : 0;
    if (n && now > this.beepAt) {
      this.tone('warn');
      this.beepAt = now + clamp(near / 3, 120, 700);
    }
  }

  draw() {
    const c = this.canvas,
      dpr = Math.min(2, window.devicePixelRatio || 1),
      W = innerWidth,
      H = innerHeight;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
    }
    this.r.width = W;
    this.r.height = H;
    const g = this.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, c.width, c.height);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.overlay(g);
  }

  dispose() {
    this.show(false);
    this.canvas?.remove();
    this.canvas = null;
  }
}

// the Space Battlefront's own fighter cockpit, drawing and targeting (all but what is the land battle's above)
Object.setPrototypeOf(OrbitCockpit.prototype, SpaceShooter.prototype);
