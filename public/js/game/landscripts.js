import { db } from '../gamedata.js';
import { revealApplies } from './fogreveal.js';
import { ScriptProjectile } from './landprojectiles.js';
import { ScriptHost } from './scripts.js';
import { costOf, timeOf, isUpgrade, buildsFor, isLandProjectile, landHealth } from './land.js';
import { Mind, target } from './landbrain.js';
import { FLAG } from './landgoals.js';
import { bombingRun, orbitalBombard, garrison, ungarrison, canGarrison } from './landbase.js';
import { bribeCost, setSide as changeSide } from './landabilities.js';
import { simRandom } from './simrandom.js';
import { SPACE_LAYER } from './tacticalcinematics.js';
import { remember } from './campaignland.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const power = q =>
  q.members.reduce((a, u) => a + Math.max(1, u.type.num('AI_Combat_Power', 30)) * Math.max(0, u.health / (u.maxHealth || 1)), 0);

const later = (q, go) => {
  if (!q || !q.forming || q.members.length) return false;
  (q.scriptQueue ||= []).push(go);
  return true;
};

function march(w, q, x, y, fight = true) {
  if (later(q, () => march(w, q, x, y, fight))) return;
  const need = Math.max(1, ...q.members.map(u => u.need || 1)),
    o = w.isOpen(x, y, need) ? { x, y } : w.nearestOpen(x, y, need) || w.nearestOpen(x, y);
  if (!o) return;
  q.foe = null;
  q.post = null;
  q.legs = null;
  w.order(q, o.x, o.y);
  q.march = fight ? { x: o.x, y: o.y } : null;
}

// A guard order: the squad holds a spot (post) or follows a guarded unit (post.follow), fights what comes within the
// guard range of it and goes back to it after a chase (World.tickOrders). A structure is guarded from where it stands.
function guardAt(w, q, x, y, follow = null) {
  if (later(q, () => guardAt(w, q, x, y, follow))) return;
  const need = Math.max(1, ...q.members.map(u => u.need || 1)),
    spot = w.isOpen(x, y, need) ? { x, y } : w.nearestOpen(x, y, need) || w.nearestOpen(x, y);
  if (!spot) return;
  q.foe = null;
  q.march = null;
  q.leash = null;
  q.legs = null;
  q.post = follow ? { x: spot.x, y: spot.y, follow } : { x: spot.x, y: spot.y };
  const lead = q.members[0];
  if (lead && Math.hypot(lead.x - spot.x, lead.y - spot.y) > 60) w.order(q, spot.x, spot.y);
}

class PointThing {
  constructor(world, pt) {
    this.world = world;
    this.point = pt;
    this.id = 'pt' + (pt.uid ??= world.thingSerial = (world.thingSerial || 0) + 1);
    this.isPoint = true;
    this.isStructure = true;
    this.members = [];
    this.fighters = [];
    this.abilities = [];
    this.hardpoints = [];
  }
  get type() {
    return this.point.type;
  }
  get x() {
    return this.point.x;
  }
  get y() {
    return this.point.y;
  }
  get z() {
    return this.point.z || 0;
  }
  get dead() {
    return false;
  }
  get player() {
    const w = this.world,
      s = this.point.side;
    if (s < 0 && this.point.hostile && w.hostilePlayer) return w.hostilePlayer;
    return w.sidePlayers[s >= 0 ? s : w.wild];
  }
  get health() {
    return 1;
  }
  get healthFrac() {
    return 1;
  }
  cats() {
    return this.point.type.categories();
  }
}

export class SiteThing {
  constructor(world, site) {
    this.world = world;
    this.site = site;
    this.id = 'site' + (site.uid ??= world.thingSerial = (world.thingSerial || 0) + 1);
    this.isPad = true;
    this.isSite = true;
    this.isStructure = true;
    this.members = [];
    this.fighters = [];
    this.abilities = [];
    this.hardpoints = [];
  }
  get type() {
    return this.site.base ? this.site.pad : this.site.point.type;
  }
  get x() {
    return this.site.x;
  }
  get y() {
    return this.site.y;
  }
  get dead() {
    return false;
  }
  get side() {
    return this.site.base ? this.site.side : this.site.point.side;
  }
  get hint() {
    return this.site.hint || '';
  }
  get player() {
    const w = this.world,
      s = this.side;
    return w.sidePlayers[s >= 0 ? s : w.wild];
  }
  get padOwner() {
    return this.player;
  }
  get padChild() {
    return this.site.building ? { construction: true } : this.site.structure ? { construction: false } : null;
  }
  padContents() {
    const s = this.site.structure;
    return s && s.squad ? s.squad : null;
  }
  get health() {
    return 1;
  }
  get healthFrac() {
    return 1;
  }
  cats() {
    return this.type.categories();
  }
}

class LandView {
  constructor(game) {
    this.game = game;
    this.w = game.world;
    this.fields = [];
    this.onEvent = () => {};
    this.points = new Map();
    this.markersAt = undefined;
    this.markerList = [];
    this.heldPoints = new WeakSet();
    // Squads a script spawned whose models are still loading. The original makes a spawned unit whole at once, so
    // the script's own searches find it straight away (Dathomir's intro spawns Tyber Zann, then looks him up with
    // Find_First_Object in the same step).
    this.spawned = [];
  }
  revealScriptObjects(type) {
    this.game.revealScriptObjects?.(type);
  }
  scriptMarkers() {
    const w = this.w,
      at = w.points.length + ':' + (w.mapObjects?.size || 0) + ':' + w.units.length;
    if (this.markersAt !== at) {
      this.markersAt = at;
      const held = this.heldPoints;
      for (const u of w.units) if (u.capturable) held.add(u.capturable);
      const out = w.points.filter(pt => !held.has(pt)).map(pt => this.point(pt));
      for (const list of w.mapObjects?.values() || []) for (const o of list) if (o?.mapMarker || o?.mapSite) out.push(o);
      this.markerList = out;
    }
    return this.markerList;
  }
  get audio() {
    return this.game.audio || { play() {} };
  }
  get retreat() {
    return this.game.landRetreat;
  }
  retreatKey(player) {
    return player.id;
  }
  get time() {
    return this.w.time;
  }
  get spawnsPending() {
    return this.w.spawnsPending;
  }
  get aiSuspended() {
    return !!this.w.aiSuspended;
  }
  get fog() {
    return this.game.setup.fog !== false;
  }
  set fog(on) {
    this.game.setup.fog = on;
    this.game.hudTimer = 0;
  }
  canSee(player, object) {
    const w = this.w,
      side = player.id,
      unit = object.members?.[0] || object;
    if (!unit || unit.dead) return false;
    if (!this.fog || w.ally(unit.side, side) || w.revealUntil[side] > w.time) return true;
    if (unit.cloaked) return false;
    const within = (x, y, r, z) => Math.hypot(unit.x - x, unit.y - y) <= r && (unit.flies || w.sightLine(x, y, z, unit));
    for (const reveal of w.reveals)
      if (
        revealApplies(reveal, side, player.team.id) &&
        reveal.until > w.time &&
        !(reveal.by && (reveal.by.state === 'over' || reveal.by.env !== reveal.env)) &&
        within(reveal.x, reveal.y, reveal.r, 1e6)
      )
        return true;
    for (const eye of w.units)
      if (
        !eye.dead &&
        w.ally(eye.side, side) &&
        within(
          eye.x,
          eye.y,
          eye.type.num('Land_FOW_Reveal_Range', 150) * (eye.structure ? 1 : w.sightMod(eye)),
          eye.z + Math.max(8, eye.aimZ * 1.5)
        )
      )
        return true;
    for (const point of w.points)
      if (
        point.side >= 0 &&
        w.ally(point.side, side) &&
        within(point.x, point.y, point.type.num('Land_FOW_Reveal_Range', 250), point.z + 30)
      )
        return true;
    for (const ping of w.pings) if (w.ally(ping.side, side) && within(ping.x, ping.y, ping.r, 1e6)) return true;
    return false;
  }
  recountPop() {}
  removeUnit(q) {
    if (q instanceof ScriptProjectile) {
      q.done = q.hidden = true;
      return;
    }
    if (q.mapMarker) {
      q.dead = true;
      if (q.prop && this.game.removeProp && q.members[0]) this.game.removeProp(q.members[0]);
      else if (q.prop) {
        this.w.scene.remove(q.prop.grp);
        this.w.vacate(q.prop.cells);
        q.prop.cells = [];
      }
      return;
    }
    q.scriptDespawned = true;
    q.forming = false;
    for (const u of q.members || []) {
      u.dead = u.gone = true;
      u.health = 0;
      u.target = null;
      this.w.unstamp(u);
      if (u.holder) this.w.scene.remove(u.holder);
    }
    if (q.members) q.members.length = 0;
    this.at = undefined;
  }
  mapObjectsAt(index) {
    return this.w.mapObjects?.get(index)?.map(o => (o.point ? this.point(o.point) : o));
  }
  get parentModeDeaths() {
    return (this.w.parentModeDeaths ||= new Set());
  }
  get reveals() {
    return this.w.reveals;
  }
  get tacticalSessions() {
    return this.w.tacticalSessions;
  }
  refresh() {
    this.at = undefined;
  }
  get units() {
    if (this.at !== this.w.time) {
      this.at = this.w.time;
      // Neutral objects count too: the engine's object searches see every owner, and story scripts find neutral
      // characters this way (Find_First_Object("UMP_Chewbacca") on Kessel).
      this.list = this.w.squads.filter(q => q.members.length && !q.arriving);
      if (this.spawned.length) {
        this.spawned = this.spawned.filter(q => !q.dead && q.forming && !this.w.squads.includes(q));
        this.list.push(...this.spawned);
      }
    }
    return this.list;
  }
  get players() {
    return this.game.factions.map((f, i) => this.w.sidePlayers[i]);
  }
  get neutral() {
    return this.w.sidePlayers[this.w.wild];
  }
  get hostile() {
    return this.w.hostilePlayer || this.w.sidePlayers[this.w.wild];
  }
  get teams() {
    return [...new Set(this.players.map(p => p.team))];
  }
  selectables() {
    return this.units;
  }
  spawn() {
    return null;
  }
  point(pt) {
    let e = this.points.get(pt);
    if (!e) this.points.set(pt, (e = new PointThing(this.w, pt)));
    return e;
  }
  site(s) {
    let e = this.points.get(s);
    if (!e) this.points.set(s, (e = s.thing || new SiteThing(this.w, s)));
    return e;
  }
  openPads(p) {
    return this.w.sites.filter(s => this.w.siteOptions(s, p.id).length).map(s => this.site(s));
  }
  bombingRun(p, x, y) {
    return bombingRun(this.w, p.id, x, y);
  }
  orbitalBombard(p, x, y) {
    return orbitalBombard(this.w, p.id, x, y);
  }
  landPool(p) {
    const rd = this.w.ready[p.id];
    if (!rd) return null;
    const all = (this.pools ||= []);
    let E = all[p.id] || (all[p.id] = []);
    if (E.length !== rd.length || E.some((e, i) => e.type !== rd[i])) {
      const old = E.slice();
      E = all[p.id] = rd.map(t => {
        const i = old.findIndex(e => e.type === t);
        return i >= 0 ? old.splice(i, 1)[0] : { type: t, owner: null, since: this.w.time };
      });
    }
    return E;
  }
  landRoom(p) {
    return this.w.popCap(p.id) - this.w.popUsed(p.id);
  }
  landEntry(p, entry, at, onOut) {
    const w = this.w,
      side = p.id,
      t = entry.type,
      rd = w.ready[side];
    if (w.reinforcementsOff?.has(String(w.factions?.[side] || '').toUpperCase())) return;
    const pts = w.points.filter(pt => pt.reinforce && pt.side >= 0 && w.ally(pt.side, side)).sort((a, b) => dist(a, at) - dist(b, at));
    for (const pt of pts) {
      const o = w.nearestOpen(pt.x + 40 + simRandom() * 60, pt.y - 40 + simRandom() * 80);
      if (!o || w.cantReinforce(side, t.name, o.x, o.y)) continue;
      const k = rd.indexOf(t);
      const E = this.pools && this.pools[side];
      if (E) {
        const j = E.indexOf(entry);
        if (j >= 0) E.splice(j, 1);
      }
      // the unit already left the reinforcement pool another way (the side's own drop, or the player)
      if (k < 0) return false;
      rd.splice(k, 1);
      Promise.resolve(w.reinforce(side, t.name, o.x, o.y, Math.atan2(at.y - o.y, at.x - o.x))).then(
        r => {
          if (r && r.typeName) r.onOut = onOut;
          else if (r) onOut(r);
        },
        () => {}
      );
      return true;
    }
    return false;
  }
  terrainEffect(t) {
    const T = this.w.tables && this.w.tables.terrainEff;
    if (!T || !T.size || !t) return 1;
    const planet = db.type(this.game.map.planet),
      row = planet && T.get(planet.str('Terrain').trim().toUpperCase());
    if (!row) return 1;
    const m = t.has('Company_Units') ? db.type(t.list('Company_Units')[0]) : t,
      mc = m ? m.str('MovementClass').trim().toUpperCase() : '';
    return row.get(mc) ?? 1;
  }
  costOf(t) {
    return costOf(t);
  }
  buildersOf(p) {
    return this.units.filter(
      q => q.structure && this.w.ally(q.side, p.id) && buildsFor(q.members[0].type, this.game.factions[p.id]).length
    );
  }
  buildOptions(b, p) {
    if (b.isSite) return this.w.siteOptions(b.site, p.id);
    return b.structure && b.members[0]
      ? buildsFor(b.members[0].type, this.game.factions[p.id]).filter(t => t.has('Company_Units') || isUpgrade(t))
      : [];
  }
  cantBuild(b, t, p) {
    // In the shooter soldiers take the posts: the side's AI does not build on them.
    if (b.isSite && this.w.shooter) return 'Not available';
    if (b.isSite)
      return !this.w.siteOptions(b.site, p.id).includes(t)
        ? 'Not available'
        : this.w.credits[p.id] < costOf(t)
          ? 'Not enough credits'
          : null;
    return this.w.cantBuy(b.members[0], t, p.id);
  }
  startBuild(b, t, p) {
    if (b.isSite && this.w.shooter) return 'Not available';
    return b.isSite ? this.w.startSite(b.site, t, p.id) : this.w.buy(b.members[0], t, p.id);
  }
  ownedCount() {
    return 0;
  }
  queuedCount(p, t) {
    const q = this.w.queues[p.id];
    return q ? [...q.units, ...q.upgrades].filter(i => i.type === t).length : 0;
  }
  queuedPop(p) {
    return this.w.popPlanned ? this.w.popPlanned(p.id) : 0;
  }
}

class Commander {
  constructor(scripts, side) {
    this.scripts = scripts;
    this.side = side;
    this.world = scripts.view;
    this.tried = new Map();
    this.mind = null;
    this.places = [];
    this.enemies = [];
    this.targetOf = q => target.unit(q.members ? q.members[0] : q);
  }
  get player() {
    return this.scripts.game.world.sidePlayers[this.side];
  }
  get difficulty() {
    const p = this.scripts.game.players[this.side];
    return (p && p.difficulty) || 'normal';
  }
  mine() {
    const w = this.scripts.game.world;
    return w.squads.filter(
      q =>
        q.side === this.side &&
        q.members.length &&
        !q.structure &&
        !q.arriving &&
        !q.native &&
        !q.noAI &&
        !q.loose &&
        !q.members[0].inside &&
        !q.members[0].flies
    );
  }
  value(q) {
    return power(q);
  }
  strengthAt(enemies, at, r = 500) {
    let s = 0;
    for (const q of enemies) if (!q.structure && q.members.length && dist(q, at) < r) s += power(q);
    return s;
  }
  get waveSize() {
    return this.mine().reduce((a, q) => a + power(q), 0) * 0.6;
  }
  look(mind, enemies) {
    const w = this.scripts.game.world;
    this.mind = mind;
    this.enemies = enemies;
    const zones = w.map && w.map.zones;
    this.places =
      zones && zones.length ? zones.map(z => z.target || (z.target = target.zone(z))) : w.points.map(pt => target.place(pt.x, pt.y));
  }
  findable(kinds) {
    const goals = this.scripts.game.goals;
    if (!goals || !goals.findable) return null;
    let bits = 0;
    for (const k of String(kinds || '')
      .toUpperCase()
      .split('|')
      .map(s => s.trim()))
      bits |=
        k === 'ENEMY'
          ? FLAG.ENEMY_UNIT | FLAG.ENEMY_STRUCTURE
          : k === 'FRIENDLY'
            ? FLAG.FRIENDLY_UNIT | FLAG.FRIENDLY_STRUCTURE
            : FLAG[k] || 0;
    const zones = this.scripts.game.world.map?.zones;
    const out = goals
      .findable(this.side, bits)
      .map(target => ({ t: target, thing: target.zone ? null : goals.thingOf(target) }));
    if (bits & FLAG.TACTICAL_LOCATION && !(zones && zones.length)) for (const t of this.places) out.push({ t, thing: null });
    return out;
  }
  plan(goal, thing = null, most = 1) {
    const P = this.scripts.host.plans;
    if (!P.ready || !P.can(goal)) return false;
    if (P.running(this, goal, thing) || P.count(this, goal) >= most || P.count(this) >= 12) return true;
    const key = goal + '|' + (thing ? (thing.id ?? thing.key ?? Math.round(thing.x) + ',' + Math.round(thing.y)) : ''),
      t = this.world.time;
    if (t - (this.tried.get(key) ?? -99) < 8) return true;
    this.tried.set(key, t);
    const inst = P.start(this, goal, thing);
    if (inst) inst.tryKey = key;
    return true;
  }
}

export class LandScripts {
  static async create(game) {
    const s = new LandScripts(game);
    s.host = await ScriptHost.create({
      land: true,
      world: s.view,
      map: game.map,
      setup: game.setup,
      renderer: null,
      get human() {
        return game.world.sidePlayers[
          game.setup.net
            ? Math.max(
                0,
                game.players.findIndex(p => p.human)
              )
            : (game.me ?? 0)
        ];
      },
      cmd: s.cmd(),
      modeHud: elements => game.modeHud(elements),
      modeScreen: (...screen) => game.modeScreen(...screen),
      get editor() {
        return game.editor;
      },
      get fronts() {
        return game.fronts;
      },
      get shooter() {
        return game.shooter;
      },
      modeMessage: (...line) => game.modeMessage(...line),
      perceive: (p, name, e) => s.perceive(p, name, e),
      spawnNow: (t, p, at, all) => s.spawnNow(t, p, at, all),
      reinforceAt: (type, player, at, obeyZones) => s.reinforceAt(type, player, at, obeyZones),
      spawnFromPool: (t, p, at) => s.spawnFromPool(t, p, at),
      grantUpgrade: (t, p) => game.world.grant(p.id, t),
      targetThing: t => (t.unit && t.unit.squad ? t.unit.squad : t.site ? s.view.site(t.site) : t.point ? s.view.point(t.point) : null)
    }).catch(e => {
      console.warn('land scripts', e);
      return null;
    });
    if (!s.host) return null;
    s.view.scripts = s.host;
    game.world.scriptHost = s.host;
    const w = game.world,
      before = w.onDeath;
    const hurt = w.onHurt;
    s.view.reportsHits = true;
    w.onHurt = (u, from, amount) => {
      if (hurt) hurt(u, from, amount);
      const q = u.squad;
      if (!q || !q.aiPlan || !s.view.onUnitHit) return;
      const a = from && from !== u && from.type && !from.dead && from.squad && from.squad !== q ? from.squad : null,
        aim = a && from.target;
      s.view.onUnitHit(q, a, !!a && ((!!aim && (aim === u || aim.squad === q)) || a.foe === q));
    };
    w.onDeath = u => {
      if (before) before(u);
      const q = u.squad;
      if (q && q.side >= 0 && w.companyLost(u))
        s.view.onEvent('killed', { unit: q, killer: u.hitBy !== undefined ? w.sidePlayers[u.hitBy] : null });
    };
    return s;
  }

  constructor(game) {
    this.game = game;
    this.view = new LandView(game);
    this.commanders = game.factions.map((f, side) => new Commander(this, side));
  }

  cmd() {
    const w = this.game.world;
    const squads = us => us.filter(q => q.members && (q.members.length || q.forming) && !q.structure);
    const retag = side => {
      const p = w.sidePlayers?.[side],
        id = w.team[side];
      if (p) p.team = (w.teamTags ||= new Map()).get(id) || w.teamTags.set(id, { id }).get(id);
    };
    return {
      joinTeam: (q, p) => {
        w.team[q.id] = w.team[p.id];
        retag(q.id);
      },
      leaveTeam: q => {
        w.team[q.id] = Math.max(...Object.values(w.team).map(Number).filter(Number.isFinite)) + 1;
        retag(q.id);
      },
      move: (us, x, y, attack) => {
        const l = squads(us);
        if (attack && l.length > 1) {
          for (const [q, p] of w.places(l, x, y)) march(w, q, p.x, p.y, true);
          w.startMarch(l);
        } else
          for (const q of l) {
            march(w, q, x, y, !!attack);
            if (attack) w.startMarch([q]);
          }
      },
      attack: (us, t) => {
        // A target a script has just spawned is still loading; the original has it whole at once, so the attack
        // waits for it rather than turning into a walk to its spot (Silri's attack on the governor at Dathomir).
        if (later(t, () => this.cmd().attack(us, t))) return;
        const all = squads(us).filter(q => !later(q, () => this.cmd().attack([q], t))),
          // an attack on a unit of its own team (a plan sending a task force to a friendly structure) is an attack-move
          // to it: closing on a target it will never shoot would leave the squad pressing into it for good
          own = q => t.side >= 0 && w.ally(q.side, t.side),
          l = all.filter(q => !own(q));
        for (const q of all) if (own(q)) march(w, q, t.x, t.y, true);
        if (!l.length) return;
        if (t.members && t.members.length) {
          for (const q of l) q.march = q.post = null;
          if (l.length > 1) w.attackGroup(l, t);
          else for (const q of l) w.attack(q, t);
        } else for (const q of l) march(w, q, t.x, t.y, true);
      },
      guard: (us, t, through, spot) => {
        const list = squads(us),
          at = t ? { x: t.x, y: t.y } : spot;
        if (!at || !list.length) return;
        const follow = t && t.members && !t.structure && !t.isPoint ? t : null,
          places = list.length > 1 ? w.places(list, at.x, at.y) : null;
        for (const q of list) {
          const p = places?.get(q) || at;
          guardAt(w, q, p.x, p.y, follow);
        }
      },
      stop: us => {
        for (const q of squads(us)) if (q.members.length) w.stop(q);
      },
      canGarrison: (q, t) => !!(q && q.members && t && t.members && t.members[0] && canGarrison(w, q, t.members[0])),
      garrison: (q, t) => {
        if (q && q.members && t && t.members && t.members[0]) garrison(w, q, t.members[0]);
      },
      leaveGarrison: q => {
        for (const u of (q && q.members) || []) if (u.holds && u.holds.length) ungarrison(w, u);
        const h = q && q.members && q.members.find(u => u.inside)?.inside;
        if (h && h.holds) ungarrison(w, h, null, null, q);
      },
      inGarrison: q => !!(q && q.members && q.members[0] && q.members[0].inside),
      garrisoned: q => {
        const h = q && q.members && q.members[0];
        return h && h.holds ? h.holds.filter(x => x.members.some(u => u.inside === h)) : [];
      },
      hide: (q, on) => {
        q.scriptHidden = on;
        if (q instanceof ScriptProjectile) q.hidden = w.shotHidden(q);
        for (const u of q.members || []) {
          u.scriptHidden = on;
          if (u.holder) u.holder.visible = !on && !u.inside;
        }
      },
      face: (q, p) => {
        q.scriptHeading = Math.atan2(p.y - q.y, p.x - q.x);
        if (q instanceof ScriptProjectile) q.heading = q.scriptHeading;
        if (q.box) q.box = undefined;
        for (const u of q.members || []) {
          u.heading = Math.atan2(p.y - u.y, p.x - u.x);
          u.holder.rotation.z = u.heading + Math.PI / 2;
        }
      },
      owner: (q, p) => {
        const hostile = !!p && p === w.hostilePlayer,
          side = hostile ? w.wild : w.sidePlayers.indexOf(p);
        if (side < 0) return;
        if (q instanceof ScriptProjectile) {
          q.from.side = side;
          q.player = p;
          return;
        }
        if (q.isPoint) {
          const pt = q.point,
            was = pt.side;
          pt.side = side === w.wild ? -1 : side;
          pt.hostile = hostile;
          pt.taker = -1;
          pt.progress = 0;
          w.showOwner(pt);
          if (was !== pt.side) w.onCapture?.(pt, was);
          return;
        }
        if (q.mapMarker) {
          q.player = p;
          return;
        }
        if (q.isSite && q.site.base) {
          q.site.side = side;
          q.site.options = side < w.factions.length ? buildsFor(q.site.pad, w.factions[side]) : [];
          return;
        }
        if (!q.members) return;
        changeSide(w, q, side);
        q.native = hostile;
      },
      selectable: (q, on) => {
        q.selectable = on;
      },
      selectFor: (p, q) => {
        const g = this.game;
        if (q.members && g.ui && w.sidePlayers.indexOf(p) === g.me && q.side === g.me) g.ui.select([q], true);
      },
      invulnerable: (q, on) => {
        for (const u of q.members || []) u.invulnUntil = on ? Infinity : 0;
      },
      teleport: (q, x, y, z) => {
        if (q.mapMarker || q instanceof ScriptProjectile) {
          q.x = x;
          q.y = y;
          if (z !== undefined) q.z = z;
          return;
        }
        q.scriptPosition = { x, y, z };
        const off = !(x >= 0 && y >= 0 && x <= (w.n - 1) * 20 && y <= (w.n - 1) * 20);
        const space = z !== undefined && z >= SPACE_LAYER / 2;
        for (const u of q.members || []) {
          u.path = [];
          u.target = null;
          if (space) {
            if (u.inside && u.inside.away) u.inside = null;
            u.x = x;
            u.y = y;
            u.z = z;
            u.scriptZ = z;
          } else if (off) {
            u.inside = { x, y, z: z ?? 0, aimZ: 0, away: true };
            u.gunner = false;
            if (u.holder) u.holder.visible = false;
          } else {
            const o = w.isOpen(x, y, u.need || 1) ? { x, y } : w.nearestOpen(x, y, u.need || 1) || w.nearestOpen(x, y) || { x, y };
            if (u.inside && u.inside.away) u.inside = null;
            u.x = o.x;
            u.y = o.y;
            if (z !== undefined && u.flies) {
              u.z = z;
              u.scriptZ = z;
            }
          }
        }
        q.foe = null;
        q.march = null;
        q.post = null;
        if (q.box) q.box = undefined;
      },
      damage: (squad, amount) => {
        // A prop has a display entry instead of combat units. Its proximity script must stop on lethal damage.
        if (squad.mapMarker && squad.prop) {
          if (squad.dead || amount <= 0) return;
          squad.health = (squad.health ?? landHealth(squad.type, 100)) - amount;
          if (squad.health <= 0) this.view.removeUnit(squad);
          return;
        }
        for (const member of (squad.members || []).slice()) {
          if (member.dead) continue;
          if (member.inside?.away && amount >= member.health + (member.shield || 0)) member.inside = null;
          // Take_Damage bypasses script invulnerability. Apply defenses to the full amount.
          const invulnerableUntil = member.invulnUntil;
          member.invulnUntil = 0;
          w.hurt(member, amount, null);
          if (!member.dead) member.invulnUntil = invulnerableUntil;
        }
      },
      animate: (q, kind, loop, index) => {
        if (q.mapMarker && q.prop) {
          this.game.playPropAnimation?.(q, kind, loop, index);
          return;
        }
        if (q.members) q.scriptAnimation = { kind, loop, index };
        for (const member of q.members || [q]) if (!member.dead && member.inst) w.playOnce?.(member, kind, loop, index);
      },
      sell: q => {
        const u = q.members && q.members[0];
        if (u && q.structure && w.sell) w.sell(u);
      },
      build: (e, type, check) => {
        const site = e.isSite ? e.site : (e.members || []).map(u => u && u.padSite).find(Boolean);
        if (!site || site.structure || site.building || !type) return false;
        const side = e.isSite ? (site.base ? site.side : site.point.side) : e.side;
        if (check && !w.siteOptions(site, side).includes(type)) return false;
        const secs = timeOf(type) * (w.mods[side] ? w.mods[side].build : 1);
        site.building = { uc: type, type, side, left: secs, total: secs };
        return true;
      },
      padContents: e => {
        const site = e.isSite ? e.site : (e.members || []).map(u => u && u.padSite).find(Boolean);
        const s = site && site.structure;
        return s && s.squad ? s.squad : null;
      },
      ability: (q, kind, on, tgt) => {
        if (later(q, () => this.cmd().ability(q, kind, on, tgt))) return;
        const st = q.abilityState && q.abilityState(kind);
        if (st && !!st.active !== !!on && !(st.cooldown > 0)) {
          const aimed = st.def.aim === 'enemy' || st.def.aim === 'friend',
            at =
              aimed && tgt
                ? tgt.unit
                  ? tgt
                  : tgt.members
                    ? { unit: tgt.members.find(u => !u.dead) }
                    : tgt.squad
                      ? { unit: tgt }
                      : tgt
                : tgt;
          w.useAbility(q, kind, at && at.members ? at : at || null);
        }
      },
      bribeCost: (q, type) => bribeCost(w, q, { type })
    };
  }

  // With all, every squad the spawn makes (a company can be several), as Spawn_Unit returns them; otherwise the first.
  spawnNow(type, player, at, all = false) {
    const w = this.game.world;
    if (isLandProjectile(type)) {
      const shot = w.placeProjectile(type, at, player === w.hostilePlayer ? w.wild : player.id, player);
      return all ? [shot] : shot;
    }
    if ([...type.list('Behavior'), ...type.list('LandBehavior')].some(name => /^CAPTURE_POINT$/i.test(name))) {
      // a capture point made by a script (the field base pads EaW-X puts on every reinforcement point) is set up
      // as the map would have placed it, so it can be captured and, if it is a pad, built on
      const side = player && player.id >= 0 && player.id < w.factions.length ? player.id : -1;
      w.addCapturePoint({ type, pos: [at.x, at.y, w.groundZ(at.x, at.y)], rot: [0, 0, 0], scale: 1 }, side, { madeByScript: true });
      return null;
    }
    const o = w.isOpen(at.x, at.y) ? at : w.nearestOpen(at.x, at.y) || at;
    const hostile = !!player && player === w.hostilePlayer;
    w.spawning = null;
    const done = w.spawn(type.name, o.x, o.y, 0, hostile ? w.wild : player.id).catch(e => console.warn('script spawn', type.name, e));
    const made = w.spawning || [],
      q = made[0],
      by = this.host?.current?.e;
    if (q) q.scriptPosition = { x: o.x, y: o.y, z: at.z, preserveFormation: true };
    if (hostile) for (const s of made) s.native = true;
    if (q && by && w.onScriptSpawn) w.onScriptSpawn(q, by, made);
    if (made.length && this.view) {
      this.view.spawned.push(...made);
      this.view.refresh();
      done.then(() => this.view.refresh());
    }
    if (all) return made.slice();
    return q || null;
  }

  // Spawn_From_Reinforcement_Pool on land. The pool is the side's waiting reinforcements: in a story battle, the
  // companies that did not land first (Urai Fen at Bespin, where the intro takes him out of the pool beside Tyber).
  // The company leaves the pool and stands at the spot at once, and the campaign keeps it as that company.
  spawnFromPool(type, player, at) {
    const g = this.game,
      w = g.world,
      rd = player && w.ready[player.id],
      same = t => t && t.name.toUpperCase() === type.name.toUpperCase(),
      i = rd ? rd.findIndex(same) : -1;
    if (i < 0) return null;
    rd.splice(i, 1);
    const book = g.invasionBook,
      record = book?.waiting.find(r => r.side === player.id && same(r.type));
    if (record) book.waiting.splice(book.waiting.indexOf(record), 1);
    const made = this.spawnNow(type, player, at, true) || [];
    if (record && made.length) remember(book, record.gid, made[0]);
    return made;
  }

  // ReinforceList grants a new company. The script waits for the shuttle to unload
  // and receives each squad once, including all vehicle squads in the company.
  reinforceAt(type, player, at, obeyZones) {
    const world = this.game.world;
    if (obeyZones && world.cantReinforceAnywhere(player.id, type.name)) return null;
    const valid = (x, y) => world.isOpen(x, y) && (!obeyZones || !world.cantReinforceAt(player.id, x, y));
    let spot = valid(at.x, at.y) ? at : null;
    for (let radius = 50; !spot && radius < 1000; radius += 50) {
      for (let i = 0; i < 16; i++) {
        const angle = i * Math.PI / 8;
        const x = at.x + radius * Math.cos(angle), y = at.y + radius * Math.sin(angle);
        if (valid(x, y)) {
          spot = { x, y };
          break;
        }
      }
    }
    if (!spot) return null;
    let arrived = null, transport = null;
    const unload = squad => {
      arrived = squad ? squad.mates || [squad] : [];
    };
    world.reinforce(player.id, type.name, spot.x, spot.y, 0, null, { scripted: true }).then(
      result => {
        if (result?.typeName) {
          transport = result;
          transport.onOut = unload;
        } else unload(result);
      },
      () => unload(null)
    );
    return this.host.plans.block(
      () => arrived !== null || transport?.craft.dead || !!transport?.out,
      () => (arrived || []).filter(squad => !squad.dead).map(squad => this.host.wrap(squad))
    );
  }

  perceive(p, name, e) {
    const c = p && this.commanders[p.id],
      mind = c && (c.mind || this.mindOf(p.id));
    if (!mind) return 0;
    return mind.fn(name, this.mindTarget(e));
  }
  mindOf(side) {
    const g = this.game,
      brain = g.brains[side];
    return brain ? new Mind(brain, g.world, side, { difficulty: g.players[side].difficulty || 'Normal' }) : null;
  }
  mindTarget(e) {
    return !e
      ? null
      : e.isSite
        ? target.site(e.site, e.type)
        : e.isPoint
          ? target.point(e.point)
          : e.members && e.members[0]
            ? target.unit(e.members[0])
            : e.x !== undefined
              ? target.place(e.x, e.y)
              : null;
  }

  thing(x) {
    return !x
      ? null
      : x.squad
        ? x.squad
        : x.members
          ? x
          : x.type && x.side !== undefined && x.x !== undefined && !x.squad
            ? this.view.point(x)
            : { x: x.x, y: x.y };
  }

  losses() {
    const l = this.host.losses();
    return l ? new Map([...l].map(([team, m]) => [team.id, m])) : null;
  }

  update(dt) {
    const world = this.game.world;
    const first = world.shots.length;
    this.host.update(dt);
    if (world.shots.length > first) world.stepNewScriptShots(first);
  }
}
