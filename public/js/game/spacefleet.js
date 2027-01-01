import { db } from '../gamedata.js';
import { isSquadronType, createdTeam, spacePop, isCompanyType, isUpgradeType, buildListFor, sizeClass, buildCost } from './sim.js';
import { Hangar, unitTypeOf, Walker, crewOf, Launcher } from './hangar.js';
import { autoCombatant } from './galacticautoresolve.js';
import { reserveCombatants, skirmishWinner } from './battlefrontresolve.js';
import { controlRulesOf } from './controlrules.js';
import { decidedByHost } from './battlefrontsettings.js';
import { fitCraft } from './craftfit.js';
import { NO_RULES } from './forcerules.js';
import { rosterOf } from './fleetroster.js';
import { cruisingOf } from './pilotcruise.js';
import { simRandom } from './simrandom.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const PACE = { speed: 0.6, turn: 0.55, lift: 0.6, roll: 0.5, pilot: 0.72 };
// AI pilots: rookies swing into turns slowly and weave lazily, aces turn crisply and weave hard. `share` gives the
// veteran and ace odds at the lowest and highest Enemy pilot skill setting.
export const SKILL = {
  spin: [0.55, 0.42, 0.3],
  vet: [0.1, 0.4],
  ace: [0.02, 0.2]
};
const FILL = { every: 0.6, out: 260 };
const FLIGHT = { size: 4, reach: 1400, keep: 2600, every: 1 };
const FORCE = { size: 3, reach: 2800, keep: 5000, every: 2 };
const SHIPS = new Set(['CORVETTE', 'FRIGATE', 'CAPITAL', 'SUPER']);
// Warships: both sides keep the same number active. The side behind is refilled first, one ship a pass, and the
// shared goal follows the bigger side (when the side's AI buys extra) up to `over` above the cap.
const NAVY = { every: 4, refresh: 30, ahead: 2, over: 2 };
// Two warship pools with their own per-side numbers: frigates (corvettes and frigates) and capital ships (capital
// and super capital). Each keeps both sides even on its own. Capitals come from what the side's stations could
// build two levels up, or from any of its station levels when none is in reach yet.
const POOLS = [
  { key: 'frigate', kind: 'Frigate', classes: new Set(['CORVETTE', 'FRIGATE']), wide: false },
  { key: 'capital', kind: 'Capital', classes: new Set(['CAPITAL', 'SUPER']), wide: true }
];
let BASES = null;
// A fighter or bomber (or a squadron of them): the craft the director keeps at the quota and the player flies.
export const craftType = t => {
  const m = unitTypeOf(t);
  if (!m || !m.behaviors().has('FIGHTER_LOCOMOTOR')) return false;
  const c = sizeClass(m);
  return c === 'FIGHTER' || c === 'BOMBER';
};
// Fighters a type puts on the field: the members of a squadron, 1 for a lone fighter, 0 for anything else.
const fightersIn = t => {
  if (!t) return 0;
  if (isSquadronType(t)) return Math.max(1, t.list('Squadron_Units').length);
  return t.behaviors().has('FIGHTER_LOCOMOTOR') ? 1 : 0;
};
export const basesOf = () => (BASES ||= [...db.types.values()].filter(t => t.tag.toLowerCase() === 'starbase'));
export const shipType = t => {
  if (isSquadronType(t) || isCompanyType(t) || isUpgradeType(t) || t.bool('Is_Named_Hero')) return false;
  const c = t.categories ? t.categories() : null;
  if (c && (c.has('SPACEHERO') || c.has('HERO'))) return false;
  const b = t.behaviors();
  return !b.has('FIGHTER_LOCOMOTOR') && (b.has('STARSHIP_LOCOMOTOR') || b.has('SIMPLE_SPACE_LOCOMOTOR'));
};
const ALT = { pitch: (15 * Math.PI) / 180, rate: (6 * Math.PI) / 180, look: 800, deck: 140, range: 1000, near: 25 };
// How the crew of a hangar runs to its craft; when craft leave and which are rules of the mode (Control, On_Stock_Hangar).
const WAVE = { gap: 0.35, run: 5.5, tall: 0.15 };
const SAVING = 'Saving for the next station level';
const OK_WHY = new Set([null, 'Not enough credits', 'Population cap reached', 'Build queue full', 'Limit reached', SAVING]);
// An upgrade that takes the station up a level or raises the side's tech level.
const raisesLevel = t =>
  isUpgradeType(t) &&
  (t.bool('Tactical_Build_Increments_Tech_Level') || t.sub('Abilities').some(ab => ab.children.some(a => a.tag.toLowerCase() === 'starbase_upgrade_ability')));
// A craft the side could buy except for money, room or the mode's own fighter quota counts as one it can build.
const CRAFT_OK = new Set([...OK_WHY, 'Fighter quota reached']);
const CRAFT = { every: 3 };
const SLOTS = [
  [-55, 50, 10],
  [-55, -50, -10],
  [-110, 0, 18]
];

// How long a ship of this size takes to build up to its full turn rate, and to settle out of it (seconds):
// about 1 s for a corvette, 2.5 s for a Victory Destroyer, up to 3.5 s for the largest hulls.
const SPIN = { base: 0.8, per: 0.9, from: 30, min: 0.9, max: 3.5 };
export const spinTime = u => {
  const len = u.halfLen || u.radius || 100;
  return Math.min(SPIN.max, Math.max(SPIN.min, SPIN.base + SPIN.per * Math.log2(Math.max(1, len / SPIN.from))));
};
// AI ships reach full turn rate over this share of their spin time, and stop turning on their heading.
const TURN = { ramp: 0.6, stop: 0.9 };
// A warship keeps an order at least `hold` seconds before the director or AI may change it; a finished order
// (idle, dead target, within `near` of its move point) and the player's own commands go through at once.
const HOLD = { hold: 12, near: 300 };

export const isDecor = u => {
  if (u.isMobile || u.isStation || u.hasWeapons || u.isPad || u.income) return false;
  const t = u.type;
  if (t._decor === undefined) {
    const b = t.behaviors();
    t._decorKind = !b.has('CAPTURE_POINT') && !b.has('TACTICAL_BUILD_OBJECTS') && !t.has('Spawned_Squadron_Location_Flyout_Distances');
    // Unarmed obstacle props (docks, wrecks) count as scenery even when a mod leaves Victory_Relevant unset.
    t._decor = t._decorKind && (!t.bool('Victory_Relevant', true) || b.has('SPACE_OBSTACLE'));
  }
  // Some mods give the map's props to a map-side faction of their own (Halo's "Sarlacc") instead of Neutral.
  const decor = t._decor || (t._decorKind && !!(u.player && u.player.team && u.player.team.mapSide));
  return decor && !(u.garrison && u.garrison.length) && !(u.buildList && u.buildList.length);
};

const rulesOf = world => world.forceRules || NO_RULES;
const fighterLimit = (world, team) => rulesOf(world).limit('Fighter', team.id);

function activeFighters(world, team) {
  let count = 0;
  for (const unit of world.units)
    if (unit.isFighter && !unit.dead && unit.player.team === team && unit.player.id >= 0) count++;
  return count;
}

// Only fighters and bombers share a per-team limit in conquest. Keep a partial
// squadron tied to its fleet record so survivors return to the correct company.
export class ConquestFleet {
  constructor(world) {
    this.world = world;
    this.pending = [];
    this.launches = [];
    this.arrivals = new Map();
    this.classifications = new Map();
  }

  classify(type) {
    if (this.classifications.has(type)) return this.classifications.get(type);
    const fighters = fightersIn(createdTeam(type) || type);
    const behaviors = type.behaviors();
    const mobile = behaviors.has('STARSHIP_LOCOMOTOR') || behaviors.has('SIMPLE_SPACE_LOCOMOTOR');
    const classification = { fighters, count: fighters || (mobile ? 1 : 0), population: spacePop(type) };
    this.classifications.set(type, classification);
    return classification;
  }

  room(team) {
    return fighterLimit(this.world, team) - activeFighters(this.world, team);
  }

  placement(team) {
    let room = this.room(team);
    return type => {
      const { fighters } = this.classify(type);
      if (!fighters) return true;
      if (room <= 0) return false;
      room -= fighters;
      return true;
    };
  }

  blocked(player, type) {
    return this.classify(type).fighters > 0 && this.room(player.team) <= 0;
  }

  deferLaunch(carrier, group, count) {
    this.launches.push({ carrier, group, count: group.remaining < 0 ? count : Math.min(count, group.remaining) });
  }

  // Individual flights share the squadron population. Summing those fractions
  // can leave an otherwise available slot a few decimal places short.
  fits(type, room) {
    return this.classify(type).population <= room + 1e-8;
  }

  fill(team, anchor) {
    const world = this.world;
    if (!anchor || team.defeated || world.retreatState?.player.team === team) return;
    this.pending = this.pending.filter(squad => squad.reserveMembers && !squad.carrier?.dead && !squad.retreated);
    this.launches = this.launches.filter(entry => entry.count && !entry.carrier.dead);
    if (this.pending.length) this.resumeFlights(team, anchor, this.room(team));
    if (this.launches.length) this.launchWaitingGroup(team);
    const fighterRoom = this.room(team);
    for (const player of team.players) {
      const room = world.popRoom(player);
      // Skip waiting squadrons when the flight limit is full so ships can still arrive.
      const entry = player.aiPool?.find(record => {
        const { count, fighters } = this.classify(record.type);
        return count > 0 && (!fighters || fighterRoom > 0) && this.fits(record.type, room);
      });
      if (!entry) continue;
      if (!this.arrivals.has(player)) this.arrivals.set(player, { r: 0 });
      world.reinforceStep(player, [entry], anchor, this.arrivals.get(player));
      return;
    }
  }

  resumeFlights(team, anchor, room) {
    if (room <= 0) return;
    const world = this.world;
    for (const squad of this.pending) {
      const { player, carrier, type } = squad;
      if (player.team !== team || (!carrier && world.reinforcementsOff?.has(player.factionName.toUpperCase()))) continue;
      const origin = carrier || anchor;
      const memberPopulation = spacePop(type) / squad.members.length;
      while (squad.reserveMembers && room > 0) {
        if (!carrier && world.popRoom(player) + 1e-8 < memberPopulation) break;
        const firstMember = squad.members.length - squad.reserveMembers;
        const flight = world.spawn(type, player, origin.x, origin.y, carrier ? carrier.heading : world.startFacing(player), {
          firstMember, flightSize: 1, hyperspace: !carrier
        });
        if (!flight) return;
        flight.carrier = carrier;
        (squad.split ||= []).push(flight);
        squad.reserveMembers--;
        room--;
      }
      if (carrier) world.recountPop();
      if (room <= 0) return;
    }
  }

  launchWaitingGroup(team) {
    const world = this.world;
    for (const entry of this.launches) {
      const { carrier, group } = entry;
      if (carrier.player.team !== team || group.remaining === 0 || this.blocked(carrier.player, group.type)) continue;
      const flight = world.spawn(group.type, carrier.player, carrier.x, carrier.y, carrier.heading);
      if (!flight) return;
      flight.carrier = carrier;
      group.live.push(flight);
      group.spawned = (group.spawned || 0) + 1;
      if (group.remaining > 0) group.remaining--;
      entry.count--;
      world.recountPop();
      return;
    }
  }
}

export class SpaceDirector {
  constructor(shooter) {
    this.s = shooter;
    this.game = shooter.game;
    this.w = shooter.world;
    this.conquest = !!this.game.setup?.campaign;
    this.navyAt = 0;
    // what the mode's script gives each team before the sides are known (reinforcements.js)
    this.granted = new Map();
    this.started = new Map();
    // which craft a team flies and where they arrive, when the script says (fleetscript.js)
    this.ordered = new Map();
    this.arrivals = new Map();
    this.sides = null;
    this.paced = new WeakSet();
    this.fittedVersion = 0; // of the craft numbers of the mode
    this.baseTurn = new WeakMap();
    this.baseSpeed = new WeakMap();
    this.speedK = this.speedSetting();
    this.flights = [];
    this.forces = [];
    this.flightOf = new WeakMap();
    this.forceOf = new WeakMap();
    // what the mode's script is told about at the moment, by its number
    this.told = { groups: new Map(), ships: new Map(), targets: new Map() };
    this.splitAt = 0;
    this.flightAt = 0;
    this.forceAt = 0;
    this.fillAt = 0;
    this.w.flightWing = (u, s, top, low) => this.flightWing(u, s, top, low);
    this.w.altitude = (u, dt) => this.altitude(u, dt);
    this.w.keepOut = (u, dt) => {
      this.keepOut(u, dt);
      this.s.computerCrashes?.step(u, dt);
    };
    this.w.turnWeight = (u, turn, left, rate, dt) => this.turnWeight(u, turn, left, rate, dt);
    this.w.orderGate = (u, order) => this.orderGate(u, order);
    // Galactic conquest battles are fought with the fleets that came: no tickets, no fighters or warships made from
    // nothing, no hangar waves. The player takes over the side's own craft, carriers and stations launch as the
    // battle's rules say, and the battle ends the usual way (retreat, or a side's fleet and station gone).
    if (!this.conquest) {
      this.w.carrierGate = u => this.carrierGate(u);
      this.w.buildGate = (p, type) => this.buildGate(p, type);
    }
    this.w.detour = (u, gx, gy, gz) => this.detour(u, gx, gy, gz);
    this.w.noLoops = true;
    this.w.fighterSpin = SKILL.spin[0];
    this.w.smoothTail = 1;
    this.w.rollScale = PACE.roll;
    this.w.liftScale = PACE.lift;
  }

  init() {
    const w = this.w,
      sides = new Map();
    for (const p of w.players) {
      if (p.id < 0 || p.team.mapSide) continue;
      let S = sides.get(p.team);
      if (!S) sides.set(p.team, (S = { team: p.team, players: [], tickets: this.granted.get(p.team) ?? 0, own: [], craft: [], types: [], mixed: false, next: 0, sent: 0, field: 0, full: false, ships: [], seen: [], shipsAt: -1e9, rulesAt: 0, navyFull: false }));
      S.players.push(p);
    }
    // Only fighter and bomber craft fill the quota and the hangar. Some mods garrison their stations with
    // corvettes or frigates (Halo's UNSC station launches Bucklers and Stalwarts), which stay the station's own.
    const add = (S, t) => {
      if (t && craftType(t)) S.own.push(t);
    };
    for (const u of w.units) {
      const S = !u.dead && sides.get(u.player.team);
      if (!S || !u.garrison || !u.garrison.length) continue;
      for (const g of u.garrison) add(S, g.type);
    }
    for (const q of w.squads) {
      const S = !q.dead && sides.get(q.player.team);
      if (S && !S.own.includes(q.type)) add(S, q.type);
    }
    // Skirmish: every fighter and bomber the side's stations can build right now joins them (see craftTypes).
    for (const S of sides.values()) S.craft = this.conquest ? S.own.slice() : this.craftTypes(S);
    // A side whose station launches no craft and can build none yet gets the squadrons its station family builds.
    for (const S of sides.values()) {
      if (S.craft.length) continue;
      for (const u of w.units) {
        if (u.dead || !u.isStation || u.player.team !== S.team) continue;
        const pre = u.type.name.replace(/\d+$/, ''),
          p = S.players.includes(u.player) ? u.player : S.players[0];
        for (const b of basesOf()) {
          if (b.name.replace(/\d+$/, '') !== pre) continue;
          for (const t of buildListFor(b, p.factionName)) if (isSquadronType(t) && craftType(t) && !S.craft.includes(t)) S.craft.push(t);
        }
      }
    }
    for (const S of sides.values()) this.mix(S);
    for (const u of w.units) {
      const S = !u.dead && sides.get(u.player.team);
      if (S && u.isMobile && !u.isFighter && SHIPS.has(u.sizeClass) && u.hasWeapons && shipType(u.type) && !S.seen.includes(u.type)) S.seen.push(u.type);
    }
    this.sides = sides;
    this.hangars = new Map();
    if (this.conquest) this.countCraft();
    else for (const S of sides.values()) this.openHangar(S);
  }

  // A team's tickets, for the mode's script. A conquest counts its ships and craft instead (countCraft).
  reserve(team) {
    return (this.sides ? this.sides.get(team)?.tickets : this.granted.get(team)) ?? 0;
  }

  grant(team, amount) {
    if (this.conquest) return;
    this.granted.set(team, Math.max(0, amount));
    this.started.set(team, Math.max(this.started.get(team) ?? 0, amount));
    const side = this.sides?.get(team);
    if (side) side.tickets = this.granted.get(team);
  }

  // What the faction of a player can field in the game that runs, for the script of a mode.
  rosterOf(player) {
    return rosterOf(player);
  }

  orderCraft(team, types) {
    this.ordered.set(team, types);
    const side = this.sides?.get(team);
    if (side) {
      side.craft = this.craftTypes(side);
      this.mix(side);
      this.stockFrom(side);
    }
  }

  orderArrival(team, place) {
    this.arrivals.set(team, place);
  }

  // Craft that come in at a height fly at it until they have an enemy.
  liftTo(craft, height) {
    if (craft.isSquad) craft.flightHeight = height;
    for (const fighter of craft.isSquad ? craft.fighters : [craft]) {
      const { hyper } = fighter;
      // (those on their way in over land come clear of the ground, and the height is over that)
      if (hyper?.least !== undefined) fighter.z = hyper.least += Math.max(0, height);
      else fighter.z = height;
    }
  }

  // A place for a craft to come out of hyperspace.
  arrivalOf(team) {
    const place = this.arrivals.get(team);
    if (!place) return this.sides?.has(team) ? this.entry(this.sides.get(team)) : null;
    const { min, max } = this.w,
      aside = (simRandom() - 0.5) * place.spread;
    return { x: clamp(place.x - Math.sin(place.h) * aside, min.x + 200, max.x - 200), y: clamp(place.y + Math.cos(place.h) * aside, min.y + 200, max.y - 200), h: place.h, z: place.z };
  }

  // Craft or a warship came in for a side: the script decides what that costs. Until a side has filled its ranks once
  // its craft are no replacements.
  reportReinforced(S, sizeClass, count) {
    this.game.scripts?.modes?.reinforced(S.players[0], sizeClass, count, S.full);
  }

  openHangar(S) {
    const w = this.w,
      st = w.units.find(u => !u.dead && u.isStation && !u.scriptOrders && u.player.team === S.team && u.hardpoints.some(h => h.kind === 'HARD_POINT_FIGHTER_BAY'));
    if (!st || !S.types.length) return null;
    let F = 0;
    for (const u of w.units)
      if (!u.dead && u.isFighter && u.player.team === S.team && u.model && u.model.box) {
        const b = u.model.box;
        F = Math.max(F, (b.max.x - b.min.x) * (u.scale || 1), (b.max.y - b.min.y) * (u.scale || 1));
      }
    const crafts = [...new Set(S.types)].map(unitTypeOf),
      H = new Hangar(w, st, crafts, F || 30);
    H.order = S.types.map(unitTypeOf);
    H.squads = S.types;
    H.next = 0;
    H.nextWave = w.time + controlRulesOf(w).values.First_Launch;
    H.crew = [];
    H.side = S;
    for (let i = 0; i < H.slots.length; i++) H.stock(i, H.order[H.next++ % H.order.length]);
    this.hangars.set(S.team, H);
    return H;
  }

  // The order in which a side's craft come: the mode's script makes the list, and may name a craft more than once.
  askMix(S) {
    return (S.craft.length && this.game.scripts?.modes?.stockHangar(S.players[0], S.craft)) || null;
  }

  mix(S, mix = this.askMix(S)) {
    S.mixed = !!mix;
    S.types = mix || S.craft;
    S.next = 0;
  }

  // The craft of a side: what its stations launch and the squadrons it started with, plus every fighter and bomber
  // its builders can build right now. A station that launches a craft from several bays has it on the list as often.
  // A type whose prerequisites are missing or whose tech is not reached yet stays out until the station gets there.
  // Mods often have a garrison squadron and a buildable squadron of the same craft; that craft counts once.
  craftTypes(S) {
    if (this.ordered.has(S.team)) return this.ordered.get(S.team).filter(t => this.allows(S, t));
    const w = this.w,
      out = S.own.slice(),
      seen = new Set(out.map(unitTypeOf));
    for (const u of w.units) {
      if (u.dead || !u.isStation || u.player.team !== S.team || !u.buildList || !u.buildList.length) continue;
      for (const p of S.players) {
        if (p.id < 0) continue;
        for (const t of w.buildOptions(u, p)) {
          if (!craftType(t) || seen.has(unitTypeOf(t)) || !CRAFT_OK.has(w.cantBuild(u, t, p))) continue;
          seen.add(unitTypeOf(t));
          out.push(t);
        }
      }
    }
    return out.filter(t => this.allows(S, t));
  }

  // Makes each side's list again when its stations upgrade or new craft become available, and as long as no script
  // has answered.
  refreshCrafts() {
    for (const S of this.sides.values()) {
      const next = this.craftTypes(S);
      if (!next.length) continue;
      const same = next.length === S.craft.length && next.every((t, i) => t === S.craft[i]);
      if (same && S.mixed) continue;
      S.craft = next;
      const mix = this.askMix(S);
      if (same && !mix) continue;
      this.mix(S, mix);
      this.stockFrom(S);
    }
  }

  restock(team) {
    const S = this.sides?.get(team);
    if (!S?.craft.length) return;
    this.mix(S);
    this.stockFrom(S);
  }

  // The hangar fills its next pads from the side's list.
  stockFrom(S) {
    const H = this.hangarOf(S.team);
    if (H) {
      H.order = S.types.map(unitTypeOf);
      H.squads = S.types;
    } else if (!this.conquest) this.openHangar(S);
  }

  waves(dt) {
    if (!this.hangars) return;
    const w = this.w;
    for (const team of [...this.hangars.keys()]) {
      const H = this.hangarOf(team);
      if (!H) continue;
      H.tick(dt);
      if (w.time >= H.nextWave && !this.game.paused) {
        const { Launch_Delay } = controlRulesOf(w).values;
        H.nextWave += Launch_Delay;
        if (H.nextWave < w.time) H.nextWave = w.time + Launch_Delay;
        this.wave(H.side, H);
      }
      if (!this.game.paused) this.walkCrew(H, dt);
    }
  }

  wave(S, H) {
    for (let i = 0; i < H.slots.length; i++) {
      const sl = H.slots[i];
      if (!sl.type && !sl.busy && !sl.loading) H.stock(i, H.order[H.next++ % H.order.length]);
    }
    if (this.s && this.s.onWave) this.s.onWave(H);
    let need = this.fighterCap(S) - this.count(S) - H.crew.length;
    if (S.full && S.tickets <= 0) need = 0;
    if (!S.full) need = Math.max(need, 2);
    if (need <= 0) return;
    const P = H.F * WAVE.tall,
      color = H.player && H.player.id >= 0 ? H.player.color : null,
      crew = crewOf(H.player.factionName),
      door = H.door,
      free = H.slots
        .map((sl, i) => [sl, i])
        .filter(([, i]) => H.ready(i))
        .sort((a, b) => (a[0].x - door.x) ** 2 + (a[0].y - door.y) ** 2 - ((b[0].x - door.x) ** 2 + (b[0].y - door.y) ** 2));
    const keep = this.s && this.s.wantsPad && this.s.wantsPad(H) ? controlRulesOf(this.w).values.Pads_Kept : 0;
    free.slice(keep, keep + need).forEach(([sl, i], k) => {
      const c = { i, sl, walker: new Walker(H.group, crew, P, color), x: door.x, y: door.y + (k % 3 - 1) * P * 0.8, tx: sl.x - H.F * 0.55, ty: sl.y, delay: k * WAVE.gap, P, face: 0 };
      c.walker.show(false);
      sl.busy = c;
      H.crew.push(c);
    });
  }

  walkCrew(H, dt) {
    for (let k = H.crew.length - 1; k >= 0; k--) {
      const c = H.crew[k];
      if (c.delay > 0) {
        c.delay -= dt;
        continue;
      }
      const dx = c.tx - c.x,
        dy = c.ty - c.y,
        d = Math.hypot(dx, dy),
        step = c.P * WAVE.run * dt;
      if (d <= step) {
        c.walker.dispose();
        H.crew.splice(k, 1);
        this.launchAI(H, c);
        continue;
      }
      c.px = c.x;
      c.py = c.y;
      c.x += (dx / d) * step;
      c.y += (dy / d) * step;
      c.face = Math.atan2(dy, dx);
    }
  }

  // Draws the crews between two steps of the battle. share: how much of the next step has passed
  showCrew(dt, share) {
    if (!this.hangars) return;
    for (const { crew } of this.hangars.values())
      for (const c of crew) {
        if (c.px === undefined) continue;
        c.walker.set(c.px + (c.x - c.px) * share, c.py + (c.y - c.py) * share, 0, c.face);
        c.walker.play('MOVE');
        c.walker.step(dt, 1.25);
        if (!c.walker.want) c.walker.show(true);
      }
  }

  launchAI(H, c) {
    const w = this.w,
      S = H.side,
      sl = c.sl,
      i = c.i,
      type = sl.type;
    if (!type || H.gone) {
      sl.busy = null;
      return;
    }
    const at = H.padWorld(i),
      player = S.players.includes(this.game.human) ? this.game.human : H.player,
      q = w.spawn(type, player, at.x, at.y, H.yaw);
    const slot = { x: sl.x, y: sl.y, rest: sl.rest };
    H.handoff(i, q && q.isSquad ? q.fighters : []);
    if (!q || !q.isSquad || !q.fighters[0]) return;
    for (const f of q.fighters) {
      f.z = at.z;
      f.speed = 0;
    }
    this.reportReinforced(S, 'FIGHTER', 1);
    S.sent++;
    new Launcher(H, slot, q, (sq, u) => {
      // Restock the pad as soon as the craft is out, so it is ready for the next wave.
      const sl2 = H.slots[i];
      if (!H.gone && sl2 && !sl2.type && !sl2.busy && !sl2.loading) H.stock(i, H.order[H.next++ % H.order.length]);
      const m = H.mouthWorld(),
        dx = Math.cos(H.yaw),
        dy = Math.sin(H.yaw);
      u.speed = Math.max(u.speed, u.maxSpeed * 0.6);
      sq.setOrder({ kind: 'attackmove', x: clamp(m.x + dx * 2500, w.min.x, w.max.x), y: clamp(m.y + dy * 2500, w.min.y, w.max.y) });
    });
  }

  waveIn(team) {
    const H = this.hangarOf(team);
    return H ? Math.max(0, H.nextWave - this.w.time) : null;
  }

  hangarOf(team) {
    const H = this.hangars && this.hangars.get(team);
    if (H && !H.gone && H.station.dead) {
      const old = H.station,
        next = this.w.units.find(u => !u.dead && u.isStation && u.player.team === team && Math.hypot(u.x - old.x, u.y - old.y) < (old.radius || 300) + 200);
      if (next) {
        H.station = next;
        H.player = next.player;
        H.place();
      }
    }
    if (H && (H.gone || H.station.dead)) {
      H.dispose();
      this.hangars.delete(team);
      return null;
    }
    return H || null;
  }

  step(dt) {
    const w = this.w;
    // a multiplayer client mirrors the host's battle: its director only sets the craft to the mode's pace, so the
    // craft this page flies handles as it does on the host
    if (this.client) {
      this.pace();
      return;
    }
    if (!this.sides) {
      if (w.time < 0.5) return;
      this.init();
    }
    this.pace();
    if (w.time - (this.outAt || 0) >= 1) {
      this.outAt = w.time;
      if (this.conquest) this.countCraft();
    }
    const k = this.speedSetting();
    if (k !== this.speedK) this.respeed(k);
    if (w.time - this.splitAt >= 0.25) {
      this.splitAt = w.time;
      this.split();
    }
    if (!this.conquest && w.time - (this.craftAt || 0) >= CRAFT.every) {
      this.craftAt = w.time;
      this.levelUp();
      this.refreshCrafts();
    }
    if (this.conquest && w.conquestFleet && w.time - this.fillAt >= FILL.every) {
      this.fillAt = w.time;
      for (const side of this.sides.values()) w.conquestFleet.fill(side.team, this.game.campaignBook.anchors[side.team.id]);
    }
    if (!this.conquest) this.waves(dt);
    if (!this.conquest && w.time - this.fillAt >= FILL.every) {
      this.fillAt = w.time;
      this.fill();
    }
    if (w.time - this.flightAt >= FLIGHT.every) {
      this.flightAt = w.time;
      this.organize();
    }
    if (!this.conquest && w.time - this.navyAt >= NAVY.every) {
      this.navyAt = w.time;
      this.navy();
    }
    if (w.time - this.forceAt >= FORCE.every) {
      this.forceAt = w.time;
      this.taskForces();
    }
  }

  pace() {
    this.fitLate();
    for (const u of this.w.units) {
      if (this.paced.has(u)) continue;
      this.paced.add(u);
      if (!u.isFighter) {
        if (u.targetableUnit && !u.dead && isDecor(u)) u.targetableUnit = false;
        continue;
      }
      const numbers = this.w.controlRules?.craft.of(u),
        fit = numbers && fitCraft(u, numbers);
      if (fit) this.givePace(u, fit);
      this.baseTurn.set(u, fit?.turn ? fit.turn / PACE.pilot : u.turnRate);
      this.payCarrier(u);
      if (!numbers?.Hull) this.armour(u);
      if (u.fstate) {
        const k = clamp(decidedByHost(this.game.setup, 'pilotSkill', this.s?.cfg?.skill ?? 0.5), 0, 1),
          ace = SKILL.ace[0] + (SKILL.ace[1] - SKILL.ace[0]) * k,
          vet = SKILL.vet[0] + (SKILL.vet[1] - SKILL.vet[0]) * k,
          h = Math.sin(u.id * 91.17 + 7.3) * 43758.5453,
          r = h - Math.floor(h);
        u.fstate.skill = r < ace ? 2 : r < ace + vet ? 1 : 0;
        u.fstate.spin = SKILL.spin[u.fstate.skill];
      }
      this.baseSpeed.set(u, { max: u.maxSpeed, min: u.minSpeed });
      u.maxSpeed *= PACE.speed * this.speedK;
      u.minSpeed *= PACE.speed * this.speedK;
      u.turnRate *= PACE.turn;
      u.speed = Math.min(u.speed, u.maxSpeed);
      const q = u.squad;
      if (q) q.speed = Math.min(...q.fighters.map(f => f.maxSpeed));
    }
  }

  // Craft that were here before the numbers of their mode were: on the page of a joined player those come by message.
  fitLate() {
    const known = this.w.controlRules?.craft;
    if (!known || known.version === this.fittedVersion) return;
    this.fittedVersion = known.version;
    for (const craft of this.w.units) {
      const numbers = craft.isFighter && !craft.numbers && this.paced.has(craft) ? known.of(craft) : null;
      if (!numbers) continue;
      const { speed, turn } = fitCraft(craft, numbers),
        base = this.baseSpeed.get(craft);
      if (speed && base?.max > 0) {
        const change = speed / PACE.speed / base.max;
        base.max *= change;
        base.min *= change;
        craft.maxSpeed = base.max * PACE.speed * this.speedK;
        craft.minSpeed = base.min * PACE.speed * this.speedK;
      }
      if (turn) {
        this.baseTurn.set(craft, turn / PACE.pilot);
        craft.turnRate = turn;
      }
    }
  }

  // The speed and turning a mode gave a craft are those it flies with in the end.
  givePace(u, { speed, turn }) {
    if (speed && u.maxSpeed > 0) {
      const change = speed / PACE.speed / u.maxSpeed;
      u.maxSpeed *= change;
      u.minSpeed *= change;
    }
    if (turn) u.turnRate = turn / PACE.turn;
  }

  // The Fighter speed setting (1 = our pace) scales every fighter's top and minimum speed, at once for those
  // already flying.
  speedSetting() {
    const own = this.s?.cfg?.speed;
    return clamp(decidedByHost(this.game.setup, 'fighterSpeed', Number.isFinite(own) ? own : 1), 0.5, 2);
  }

  respeed(k) {
    this.speedK = k;
    const squads = new Set();
    for (const u of this.w.units) {
      const b = this.baseSpeed.get(u);
      if (!b || u.dead) continue;
      u.maxSpeed = b.max * PACE.speed * k;
      u.minSpeed = b.min * PACE.speed * k;
      u.speed = Math.min(u.speed, u.maxSpeed);
      if (u.squad) squads.add(u.squad);
    }
    for (const q of squads) if (q.fighters.length) q.speed = Math.min(...q.fighters.map(f => f.maxSpeed));
  }

  // Skirmish auto resolve, asked for by `player`: each side's craft, warships and stations in the field, plus its
  // tickets spent as its own fighter types, weighed as galactic auto resolve weighs a fight. Every team but the
  // winner is defeated and the battle ends the usual way.
  resolveSkirmish(player) {
    const w = this.w;
    if (!this.sides || !player || this.conquest) return false;
    const rosters = new Map();
    for (const S of this.sides.values()) {
      if (S.team.defeated) continue;
      const roster = [];
      for (const unit of w.units) {
        if (unit.dead || unit.isPad || unit.underConstruction || unit.player.team !== S.team || unit.player.id < 0 || isDecor(unit)) continue;
        const combatant = autoCombatant(unit.type, unit.player.factionName, { station: !!unit.isStation, space: true });
        combatant.entity = unit;
        roster.push(combatant);
      }
      roster.push(...reserveCombatants(S.types.map(unitTypeOf), S.tickets, S.players[0]?.factionName, { tickets: S.team, dead: false }));
      rosters.set(S.team, roster);
    }
    const winner = skirmishWinner(rosters, player.team, true);
    for (const team of rosters.keys()) if (team !== winner && !team.defeated && !w.winner) w.checkVictory(team);
    return true;
  }

  // In conquest the score bar counts each side's craft and warships still in the fight.
  countCraft() {
    const n = new Map();
    for (const u of this.w.units) {
      if (u.dead || u.player.id < 0 || !u.isMobile || u.isStation || isDecor(u) || u.retreated) continue;
      n.set(u.player.team, (n.get(u.player.team) || 0) + 1);
    }
    for (const side of this.sides.values()) {
      let remaining = n.get(side.team) || 0;
      const fleet = this.w.conquestFleet;
      if (fleet) {
        for (const player of side.players) for (const type of player.reinforcements) remaining += fleet.classify(type).count;
        for (const squad of fleet.pending) if (squad.player.team === side.team && !squad.carrier?.dead) remaining += squad.reserveMembers;
      }
      side.tickets = remaining;
    }
  }

  // A team's craft and ships still in the fight.
  flying(team) {
    let count = 0;
    for (const u of this.w.units) if (!u.dead && u.player.team === team && u.player.id >= 0 && u.isMobile && !u.isStation && !isDecor(u)) count++;
    return count;
  }

  // Fighters without shields get extra hull equal to the average shield of the shielded fighter types in the
  // battle, so a side of unshielded fighters (TIEs) holds up as well as one with shields at the same numbers.
  shieldEquivalent() {
    if (this.shieldEq !== undefined) return this.shieldEq;
    // a multiplayer client keeps no sides: its craft's hull comes from the host
    if (!this.sides) return 0;
    let sum = 0,
      n = 0;
    for (const S of this.sides.values())
      for (const sq of S.types) {
        const t = unitTypeOf(sq),
          sh = t ? t.num('Shield_Points', 0) : 0;
        if (sh > 0) {
          sum += sh;
          n++;
        }
      }
    return (this.shieldEq = n ? sum / n : 0);
  }

  armour(u) {
    if (!u.isFighter || u.maxShield > 0 || !(u.maxHealth > 0)) return;
    const extra = this.shieldEquivalent();
    if (extra > 0) u.rescaleHealth((u.maxHealth + extra) / u.maxHealth);
  }

  fighterCap(S) {
    return fighterLimit(this.w, S.team);
  }

  // Whether the mode lets a side send this craft or ship.
  allows(S, type) {
    return rulesOf(this.w).allows(S.team.id, type, unitTypeOf(type));
  }

  // A fighter launched by a carrier costs its side a ticket like any other replacement, once the side has filled
  // its quota; the director's own launches and arrivals are paid where they happen (paid squads).
  payCarrier(u) {
    const q = u.squad;
    if (this.conquest || !q || !q.carrier || q.paid || !this.sides) return;
    const S = this.sides.get(u.player.team);
    if (S) this.reportReinforced(S, 'FIGHTER', 1);
  }

  pilotTurn(u) {
    const b = this.baseTurn.get(u);
    return b === undefined ? u.turnRate : b * PACE.pilot;
  }

  split() {
    const w = this.w,
      list = w.squads;
    for (let i = 0, n = list.length; i < n; i++) {
      const q = list[i];
      if (q.dead || q.fighters.length < 2 || q.pilot || q.hyper || q.fighters.some(f => f.hyper || f.dead)) continue;
      this.s.crews.of(q.fighters[0]);
      w.splitSquad(q);
    }
  }

  count(S) {
    return activeFighters(this.w, S.team);
  }

  source(S) {
    let best = null,
      bv = -1;
    for (const u of this.w.units) {
      if (u.dead || u.hyper || u.player.team !== S.team || u.isFighter) continue;
      let bays = 0;
      for (const h of u.hardpoints) if (h.kind === 'HARD_POINT_FIGHTER_BAY' && h.alive) bays++;
      if (!bays) continue;
      const v = (u.isStation ? 10 : 1) + bays;
      if (v > bv) {
        bv = v;
        best = u;
      }
    }
    return best;
  }

  fill() {
    const w = this.w,
      human = this.game.human;
    for (const S of this.sides.values()) {
      const cap = this.fighterCap(S);
      S.field = this.count(S);
      if (S.field >= cap) S.full = true;
      // With a hangar the waves replace losses; only a gap bigger than one hangar-load arrives by hyperspace.
      const H = this.hangarOf(S.team);
      if (S.full && H && cap - S.field <= H.slots.length) continue;
      if (S.field >= cap || (S.full && S.tickets <= 0) || !S.types.length) continue;
      const type = S.types[S.next++ % S.types.length],
        player = S.players.includes(human) ? human : S.players.find(p => !p.dead && p.id >= 0) || S.players[0],
        src = this.arrivals.has(S.team) ? null : this.source(S);
      let q = null;
      if (src) {
        let bay = null;
        const bays = src.hardpoints.filter(h => h.kind === 'HARD_POINT_FIGHTER_BAY' && h.alive);
        bay = bays[Math.floor(simRandom() * bays.length)];
        const p = bay.worldPos({}),
          h = src.heading || 0;
        q = w.spawn(type, src.player.team === player.team ? player : src.player, p.x, p.y, h);
        if (q && q.isSquad) {
          q.carrier = src;
          for (const f of q.fighters) {
            f.z = src.z;
            f.launchZ = 1;
          }
          const out = FILL.out + (src.radius || 0);
          q.setOrder({ kind: 'move', x: clamp(p.x + Math.cos(h) * out, w.min.x, w.max.x), y: clamp(p.y + Math.sin(h) * out, w.min.y, w.max.y) });
        }
      } else {
        const at = this.arrivalOf(S.team);
        if (at) q = w.spawn(type, player, at.x, at.y, at.h, { hyperspace: true });
        if (q && at.z !== undefined) this.liftTo(q, at.z);
      }
      if (q) {
        q.paid = true;
        // craft a mode's script chose take orders from it, not from the computer player's own plans
        if (this.ordered.has(S.team)) q.noAI = true;
        const n = q.isSquad ? q.fighters.length : 1;
        this.reportReinforced(S, 'FIGHTER', n);
        S.sent += n;
        S.field += n;
      }
    }
  }

  shipTypes(S) {
    const w = this.w,
      out = new Set();
    for (const u of w.units) {
      if (u.dead || u.player.team !== S.team || !u.buildList || !u.buildList.length) continue;
      for (const p of S.players) {
        if (p.id < 0) continue;
        for (const t of w.buildOptions(u, p)) {
          if (out.has(t) || isSquadronType(t) || isCompanyType(t) || isUpgradeType(t)) continue;
          const b = t.behaviors();
          if (b.has('FIGHTER_LOCOMOTOR') || !(b.has('STARSHIP_LOCOMOTOR') || b.has('SIMPLE_SPACE_LOCOMOTOR'))) continue;
          if (!OK_WHY.has(w.cantBuild(u, t, p))) continue;
          out.add(t);
        }
      }
    }
    let top = 1;
    for (const u of w.units) if (!u.dead && u.isStation) top = Math.max(top, +u.type.str('Base_Level') || 1);
    for (const u of w.units) {
      if (u.dead || !u.isStation || u.player.team !== S.team) continue;
      const pre = u.type.name.replace(/\d+$/, ''),
        lvl = top,
        p = S.players.includes(u.player) ? u.player : S.players[0];
      for (const b of basesOf()) {
        const bl = +b.str('Base_Level') || 1;
        if (b.name.replace(/\d+$/, '') !== pre || bl > lvl + NAVY.ahead) continue;
        for (const t of buildListFor(b, p.factionName)) if (shipType(t)) out.add(t);
      }
    }
    // Types seen on the field count too, but never a hero: the side's AI may buy its unique ships, and the
    // director must not copy them.
    for (const t of S.seen) if (shipType(t)) out.add(t);
    return [...out];
  }

  navy() {
    for (const P of POOLS) this.navyPool(P);
  }

  navyPool(P) {
    const w = this.w,
      human = this.game.human,
      rules = rulesOf(w),
      caps = new Map([...this.sides.values()].map(S => [S, rules.limit(P.kind, S.team.id)])),
      // sides with the same limit are kept level; a mode can also give them fleets of different sizes
      level = new Set(caps.values()).size === 1,
      counts = new Map();
    for (const S of this.sides.values()) counts.set(S, this.warships(S.team, P.classes));
    const ns = [...counts.values()],
      least = Math.min(...ns);
    for (const S of this.sides.values()) {
      const n = counts.get(S),
        cap = caps.get(S),
        goal = level ? Math.min(cap + NAVY.over, Math.max(cap, ...ns)) : cap;
      if (!cap) continue;
      if (P.key === 'frigate' && n >= cap) S.navyFull = true;
      if (n >= goal || (level && n > least) || S.tickets <= 0) continue;
      if (w.time - S.shipsAt > NAVY.refresh || S.rulesAt !== rules.version) {
        S.shipsAt = w.time;
        S.rulesAt = rules.version;
        S.ships = this.shipTypes(S);
        S.pools = {};
      }
      const pools = (S.pools ||= {});
      let list = (pools[P.key] ||= S.ships.filter(t => P.classes.has(sizeClass(t)) && this.allows(S, t)));
      if (!list.length && P.wide) list = pools[P.key] = this.anyLevel(S, P.classes).filter(t => this.allows(S, t));
      if (!list.length) continue;
      const type = this.chooseShip(S, P.kind, list);
      const player = S.players.includes(human) ? human : S.players.find(p => !p.dead && p.id >= 0) || S.players[0],
        at = this.entry(S);
      if (!at) continue;
      const u = w.spawn(type, player, at.x, at.y, at.h, { hyperspace: true });
      if (u) this.reportReinforced(S, u.sizeClass, 1);
    }
  }

  // The warship a side brings in next: the mode's script chooses, else any of them.
  chooseShip(S, kind, types) {
    const choices = types.map(type => ({ Type: type, Kind: kind, Cost: type.num('Build_Cost_Credits', 1000) })),
      chosen = this.game.scripts?.modes?.chooseUnit(S.players[0], choices) ?? -1;
    return types[chosen] || types[Math.floor(simRandom() * types.length)];
  }

  // Every ship of these classes the side's station family can build at any level (heroes excluded).
  anyLevel(S, classes) {
    const out = new Set();
    for (const u of this.w.units) {
      if (u.dead || !u.isStation || u.player.team !== S.team) continue;
      const pre = u.type.name.replace(/\d+$/, ''),
        p = S.players.includes(u.player) ? u.player : S.players[0];
      for (const b of basesOf()) {
        if (b.name.replace(/\d+$/, '') !== pre) continue;
        for (const t of buildListFor(b, p.factionName)) if (shipType(t) && classes.has(sizeClass(t))) out.add(t);
      }
    }
    return [...out];
  }


  warships(team, classes = SHIPS) {
    let n = 0;
    for (const u of this.w.units) if (!u.dead && u.player.team === team && u.player.id >= 0 && u.isMobile && !u.isFighter && classes.has(u.sizeClass)) n++;
    return n;
  }

  fleetValue(team) {
    let v = 0;
    for (const u of this.w.units)
      if (!u.dead && u.player.team === team && u.player.id >= 0 && u.isMobile && !u.isFighter && SHIPS.has(u.sizeClass)) v += Math.max(200, u.type.num('Build_Cost_Credits', 1000));
    return v;
  }

  // Asks the mode's script what the flights led by the AI do next (On_Command_Flights, scriptorders.js).
  commandFlights() {
    const flights = new Map(),
      now = this.w.time;
    for (const F of this.flights) {
      const L = F.lead,
        u = L.fighters[0];
      if (!u || L.pilot) continue;
      const fighting = L.mode === 'combat',
        chasing = !!F.prey && !F.prey.dead && L.order?.kind === 'attack' && L.order.target === F.prey;
      if (fighting) F.calm = now;
      F.calm ??= now;
      this.told.groups.set(u.id, F);
      const own = flights.get(L.player) || flights.set(L.player, []).get(L.player);
      own.push({ Id: u.id, X: u.x, Y: u.y, Size: F.members.length + 1, Bombers: !!F.bomber, Fighting: fighting, Chasing: chasing, Calm: now - F.calm, Since_Order: now - (F.sent ?? -1e9) });
    }
    this.command('On_Command_Flights', flights);
  }

  command(name, groups) {
    const modes = this.game.scripts?.modes,
      targets = new Map();
    for (const [player, own] of groups) {
      if (!targets.has(player.team)) targets.set(player.team, this.targetsOf(player.team));
      modes?.command(name, player, own, targets.get(player.team));
    }
    this.told.groups.clear();
    this.told.ships.clear();
    this.told.targets.clear();
  }

  // Every enemy a team could attack, as its script sees it.
  targetsOf(team) {
    const out = [];
    for (const o of this.w.units) {
      if (o.dead || o.hyper || o.player.id < 0 || o.player.team === team || !o.targetableUnit || isDecor(o)) continue;
      this.told.targets.set(o.id, o);
      const Kind = o.isFighter ? 'Fighter' : o.isPad ? 'Pad' : o.isMobile ? 'Warship' : o.isStation ? 'Station' : 'Structure';
      out.push({ Id: o.id, X: o.x, Y: o.y, Kind, Armed: !!o.hasWeapons, Bomber: !!o.squad?.isBomber, Person: !!o.pilot || o === this.s.me, Type: this.game.scripts?.type(o.type) });
    }
    return out;
  }

  // The orders of the script (scriptorders.js), by the numbers it was told.
  toldOf(kind, id) {
    const found = this.told[kind].get(id);
    if (!found) throw new Error('no such ' + (kind === 'targets' ? 'target' : kind === 'ships' ? 'warship' : 'flight or group'));
    return found;
  }

  sendGroup(id, order) {
    const F = this.toldOf('groups', id);
    F.sent = F.calm = this.w.time;
    F.prey = F.lead.isSquad ? order.target : undefined;
    F.lead.setOrder(order);
  }

  orderAttack(id, target) {
    const unit = this.toldOf('targets', target);
    this.sendGroup(id, { kind: 'attack', target: unit.isFighter && unit.squad ? unit.squad : unit });
  }

  orderMove(id, x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Orders.Attack_Move needs a place on the map');
    this.sendGroup(id, { kind: 'attackmove', x, y });
  }

  orderShip(id, target) {
    const ship = this.toldOf('ships', id),
      unit = this.toldOf('targets', target);
    this.bypass = true;
    ship.setOrder({ kind: 'attack', target: unit.isFighter && unit.squad ? unit.squad : unit, held: !!ship.tfHeld });
    this.bypass = false;
  }

  entry(S) {
    const w = this.w;
    let x = 0,
      y = 0,
      n = 0,
      ex = 0,
      ey = 0,
      en = 0;
    for (const u of w.units) {
      if (u.dead || u.player.id < 0 || (!u.isMobile && !u.isStation)) continue;
      if (u.player.team === S.team) {
        x += u.x;
        y += u.y;
        n++;
      } else {
        ex += u.x;
        ey += u.y;
        en++;
      }
    }
    const cx = (w.min.x + w.max.x) / 2,
      cy = (w.min.y + w.max.y) / 2;
    let home = null;
    for (const u of w.units) if (!u.dead && u.isStation && u.player.team === S.team) home = u;
    const ox = home ? home.x : n ? x / n : cx,
      oy = home ? home.y : n ? y / n : cy,
      tx = en ? ex / en : cx,
      ty = en ? ey / en : cy,
      h = Math.atan2(ty - oy, tx - ox),
      j = (simRandom() - 0.5) * 900;
    return {
      x: clamp(ox - Math.cos(h) * 900 - Math.sin(h) * j, w.min.x + 200, w.max.x - 200),
      y: clamp(oy - Math.sin(h) * 900 + Math.cos(h) * j, w.min.y + 200, w.max.y - 200),
      h
    };
  }

  singleOk(q) {
    return !q.dead && q.fighters.length === 1 && !q.ovHeld && !q.hyper && !q.fighters[0].hyper && !q.fighters[0].dead && q.player.id >= 0 && !(this.s.fleet && this.s.fleet.has(q));
  }

  release(q) {
    const F = this.flightOf.get(q);
    if (F) {
      const i = F.members.indexOf(q);
      if (i >= 0) F.members.splice(i, 1);
    }
    this.flightOf.delete(q);
    if (q.wingLead) {
      q.wingLead = undefined;
      q.flight = undefined;
      q.held = false;
      q.noAI = q.aiWas;
      if (!q.dead && !q.pilot) q.setOrder({ kind: 'idle' });
    }
  }

  playerFlight() {
    const me = this.s.ent;
    return me && me.isSquad ? this.flights.find(F => F.lead === me) || null : null;
  }

  wingmen(n = 3) {
    const me = this.s.ent,
      u = this.s.me;
    if (!me || !me.isSquad || !u) return;
    let F = this.flightOf.get(me);
    if (F && F.lead !== me) {
      const old = F;
      this.release(me);
      if (!old.members.length) this.flights.splice(this.flights.indexOf(old), 1);
      F = null;
    }
    if (!F) {
      for (const G of this.flights)
        if (G.lead === me) F = G;
      if (!F) {
        F = { lead: me, members: [], team: me.player.team, bomber: !!me.isBomber };
        this.flights.push(F);
      }
      this.flightOf.set(me, F);
    }
    const pool = this.w.squads
      .filter(q => q !== me && this.singleOk(q) && q.player === me.player && !q.pilot && !this.flightOf.has(q))
      .map(q => [q, (q.fighters[0].x - u.x) ** 2 + (q.fighters[0].y - u.y) ** 2])
      .filter(([, d]) => d < 3000 * 3000)
      .sort((a, b) => a[1] - b[1]);
    for (const [q] of pool) {
      if (F.members.length >= n) break;
      this.join(F, q);
    }
  }

  join(F, q) {
    const was = this.flightOf.get(q);
    if (was === F) return;
    if (was) this.release(q);
    F.members.push(q);
    this.flightOf.set(q, F);
    q.aiWas = q.noAI;
    q.noAI = true;
    q.aiPlan = null;
    q.held = true;
    q.wingLead = F.lead;
    q.flight = F;
  }

  organize() {
    const w = this.w,
      Fs = this.flights;
    for (let i = Fs.length - 1; i >= 0; i--) {
      const F = Fs[i],
        L = F.lead,
        lu = L.fighters[0],
        playerLed = !!L.pilot;
      if (L.dead || !lu || lu.dead) {
        const rest = F.members.slice();
        for (const q of rest) this.release(q);
        this.flightOf.delete(L);
        Fs.splice(i, 1);
        continue;
      }
      for (const q of F.members.slice()) {
        const f = q.fighters[0];
        if (!this.singleOk(q) || q.pilot || !f || (f.x - lu.x) ** 2 + (f.y - lu.y) ** 2 > FLIGHT.keep * FLIGHT.keep) this.release(q);
      }
      if (!F.members.length && !playerLed && this.flightOf.get(L) === F) {
        this.flightOf.delete(L);
        Fs.splice(i, 1);
      }
    }
    for (const q of w.squads) {
      if (!this.singleOk(q) || q.pilot || this.flightOf.has(q)) continue;
      const f = q.fighters[0];
      let best = null,
        bd = FLIGHT.reach * FLIGHT.reach;
      for (const F of Fs) {
        if (F.team !== q.player.team || F.lead.pilot || !!F.bomber !== !!q.isBomber || F.members.length >= FLIGHT.size - 1 || F.lead.player !== q.player) continue;
        const lu = F.lead.fighters[0],
          d = (lu.x - f.x) ** 2 + (lu.y - f.y) ** 2;
        if (d < bd) {
          bd = d;
          best = F;
        }
      }
      if (best) this.join(best, q);
      else {
        const F = { lead: q, members: [], team: q.player.team, bomber: !!q.isBomber };
        Fs.push(F);
        this.flightOf.set(q, F);
      }
    }
    this.commandFlights();
    for (const F of Fs) this.sync(F);
  }

  sync(F) {
    const L = F.lead,
      sh = this.s,
      playerLed = !!L.pilot;
    let T = null;
    if (playerLed) T = sh.control.Wing_Orders ? sh.wingOrders.targetFor(1) : sh.wingMode === 'attack' && sh.target && !sh.target.dead ? sh.target : null;
    else if (L.order && L.order.kind === 'attack' && L.order.target && !L.order.target.dead) T = L.order.target;
    else if (L.mode === 'combat' && L.target && !L.target.dead) T = L.target;
    if (T && T.isFighter && T.squad) T = T.squad;
    const lu = L.fighters[0],
      O = L.order,
      go = !T && !playerLed && O && (O.kind === 'move' || O.kind === 'attackmove') && O.x !== undefined ? O : null;
    for (const q of F.members) {
      if (T) {
        if (!(q.order && q.order.kind === 'attack' && q.order.target === T)) q.setOrder({ kind: 'attack', target: T, held: true });
      } else if (go) {
        const o = q.order;
        if (!(o && o.kind === 'attackmove' && Math.abs(o.x - go.x) < 300 && Math.abs(o.y - go.y) < 300)) q.setOrder({ kind: 'attackmove', x: go.x, y: go.y, held: true });
      } else if (q.mode !== 'combat' && lu && !(q.order && q.order.kind === 'attackmove' && Math.abs(q.order.x - lu.x) < 400 && Math.abs(q.order.y - lu.y) < 400))
        q.setOrder({ kind: 'attackmove', x: lu.x, y: lu.y, held: true });
    }
  }

  flightWing(u, q, top, low) {
    const F = q.flight,
      L = q.wingLead,
      lu = L && L.fighters[0];
    if (!F || !lu || lu.dead) return null;
    const i = Math.max(0, F.members.indexOf(q));
    if (L.pilot) return L.pilot.wing(u, lu, top, low, i);
    const sl = SLOTS[i % SLOTS.length],
      ch = Math.cos(lu.heading),
      sn = Math.sin(lu.heading),
      px = lu.x + ch * sl[0] - sn * sl[1],
      py = lu.y + sn * sl[0] + ch * sl[1],
      ahead = Math.max(lu.speed, u.speed, 30) / Math.max(0.1, u.turnRate),
      behind = (px - u.x) * ch + (py - u.y) * sn,
      v = clamp((lu.speed || 0) + clamp(behind * 1.2, -top * 0.5, top * 0.8), low * 0.6, Math.max(top * 1.5, cruisingOf(u))),
      out = (this.wOut ||= { x: 0, y: 0, z: 0, v: 0, k: 1, fire: null });
    out.x = px + ch * ahead;
    out.y = py + sn * ahead;
    out.z = lu.z + sl[2];
    out.v = v;
    out.k = v > top && top > 0 ? v / top : 1;
    out.fire = null;
    return out;
  }

  shipOk(u) {
    const sh = this.s;
    return (
      !u.dead &&
      !u.hyper &&
      !u.suspended &&
      !u.scriptOrders &&
      u.isMobile &&
      !u.isFighter &&
      !u.squad &&
      u.player.id >= 0 &&
      SHIPS.has(u.sizeClass) &&
      u.hasWeapons &&
      !u.isSpecialWeapon &&
      !u.pilot &&
      !u.ovHeld &&
      !(sh.fleet && sh.fleet.has(u))
    );
  }

  freeShip(u) {
    const F = this.forceOf.get(u);
    if (F) {
      const i = F.members.indexOf(u);
      if (i >= 0) F.members.splice(i, 1);
    }
    this.forceOf.delete(u);
    if (u.tfHeld) {
      u.tfHeld = false;
      u.held = false;
      u.noAI = u.aiWas;
      if (!u.dead && !u.pilot) u.setOrder({ kind: 'idle' });
    }
  }

  taskForces() {
    const w = this.w,
      Fs = this.forces;
    for (let i = Fs.length - 1; i >= 0; i--) {
      const F = Fs[i],
        L = F.lead;
      if (!this.shipOk(L)) {
        for (const u of F.members.slice()) this.freeShip(u);
        this.forceOf.delete(L);
        Fs.splice(i, 1);
        continue;
      }
      for (const u of F.members.slice()) if (!this.shipOk(u) || (u.x - L.x) ** 2 + (u.y - L.y) ** 2 > FORCE.keep * FORCE.keep) this.freeShip(u);
    }
    for (const u of w.units) {
      if (!this.shipOk(u) || this.forceOf.has(u)) continue;
      let best = null,
        bd = FORCE.reach * FORCE.reach;
      for (const F of Fs) {
        if (F.lead.player !== u.player || F.members.length >= FORCE.size - 1) continue;
        const d = (F.lead.x - u.x) ** 2 + (F.lead.y - u.y) ** 2;
        if (d < bd) {
          bd = d;
          best = F;
        }
      }
      if (best) {
        best.members.push(u);
        this.forceOf.set(u, best);
        u.aiWas = u.noAI;
        u.noAI = true;
        u.aiPlan = null;
        u.held = true;
        u.tfHeld = true;
      } else {
        const F = { lead: u, members: [] };
        Fs.push(F);
        this.forceOf.set(u, F);
      }
    }
    this.commandWarships();
    for (const F of Fs) {
      const L = F.lead;
      let T = L.order && L.order.kind === 'attack' && L.order.target && !L.order.target.dead ? L.order.target : null;
      if (!T && L.target && !L.target.dead && L.target.player && L.target.player.team !== L.player.team) T = L.target;
      if (T && (T.isSquad || T.isFighter)) T = null;
      for (const u of F.members) {
        if (T) {
          if (!(u.order && u.order.kind === 'attack' && u.order.target === T)) u.setOrder({ kind: 'attack', target: T, held: true });
        } else if (!(u.order && u.order.kind === 'guard' && u.order.target === L)) u.setOrder({ kind: 'guard', target: L, held: true });
      }
    }
  }

  claim(e) {
    if (e.isSquad) {
      const F = this.flightOf.get(e);
      if (F && F.lead !== e) this.release(e);
      return;
    }
    const F = this.forceOf.get(e);
    if (!F) return;
    if (F.lead === e) {
      for (const u of F.members.slice()) this.freeShip(u);
      this.forceOf.delete(e);
      this.forces.splice(this.forces.indexOf(F), 1);
    } else this.freeShip(e);
  }

  // The same for the groups of warships (On_Command_Warships).
  commandWarships() {
    const groups = new Map(),
      now = this.w.time;
    for (const F of this.forces) {
      const L = F.lead,
        target = L.order?.kind === 'attack' ? L.order.target : null,
        fighting = !!target && !target.dead && !target.isFighter && !target.isSquad;
      if (fighting) F.calm = now;
      F.calm ??= now;
      const ships = [L, ...F.members].filter(u => this.shipOk(u));
      for (const u of ships) this.told.ships.set(u.id, u);
      this.told.groups.set(L.id, F);
      const own = groups.get(L.player) || groups.set(L.player, []).get(L.player);
      own.push({ Id: L.id, X: L.x, Y: L.y, Fighting: fighting, Calm: now - F.calm, Since_Order: now - (F.sent ?? -1e9), Ships: ships.map(u => this.describeShip(u)) });
    }
    this.command('On_Command_Warships', groups);
  }

  describeShip(u) {
    const target = u.order?.kind === 'attack' && u.order.target && !u.order.target.dead ? u.order.target : null;
    return { Id: u.id, X: u.x, Y: u.y, Type: this.game.scripts?.type(u.type), Target_Distance: target ? Math.hypot(target.x - u.x, target.y - u.y) : undefined };
  }

  // Carriers launch their squadrons only while their side is under the fighter quota, so a fleet with carriers
  // does not end up with far more fighters than one without.
  carrierGate(u) {
    const S = this.sides && this.sides.get(u.player.team);
    if (S && S.full && S.tickets <= 0) return false;
    if (!S) return true;
    // Mods fly squadrons of up to 16 fighters, so the whole next squadron has to fit under the quota.
    let n = 1;
    for (const g of u.garrison || []) if (g.live.length < g.want && g.remaining !== 0) n = Math.max(n, fightersIn(g.type));
    return this.count(S) + n <= this.fighterCap(S);
  }

  // The sides' AIs buy and bring in fighter squadrons only while the whole squadron fits under the quota; the
  // director tops the field up itself, so an AI that favours fighters cannot outnumber the other side.
  // While a side saves up for its next station or tech level (see levelUp), its credits go to nothing else.
  buildGate(p, type) {
    const S = this.sides && p.team && this.sides.get(p.team);
    if (!S) return null;
    if (S.saveFor && !raisesLevel(type)) return SAVING;
    const n = fightersIn(type);
    if (!n) return null;
    return this.count(S) + n > this.fighterCap(S) ? 'Fighter quota reached' : null;
  }

  // Each side climbs its station levels: the next upgrade that raises the station or the tech level is bought as
  // soon as the side can pay for it, and until then the side saves for it. The director supplies the fighters
  // and warships, so the side's AI would otherwise spend everything on craft and stay at level 1.
  levelUp() {
    const w = this.w;
    for (const S of this.sides.values()) {
      S.saveFor = null;
      let best = null;
      for (const u of w.units) {
        if (u.dead || !u.isStation || u.player.team !== S.team || !u.buildList || !u.buildList.length) continue;
        for (const p of S.players) {
          if (p.id < 0) continue;
          for (const t of w.buildOptions(u, p)) {
            if (!raisesLevel(t)) continue;
            const why = w.cantBuild(u, t, p);
            if (why !== null && why !== 'Not enough credits') continue;
            const cost = buildCost(t, p.factionName);
            if (!best || cost < best.cost) best = { u, t, p, cost, why };
          }
        }
      }
      if (!best) continue;
      if (best.why === null) w.startBuild(best.u, best.t, best.p);
      else S.saveFor = best.t;
    }
  }

  orderGate(u, order) {
    // A flight the director sent after an enemy keeps going until that enemy is gone: mod scripts that keep a
    // station's squadrons at home (the Remake's shipyard spawners re-issue guard and move orders every few
    // seconds) would otherwise pull it back before it ever meets the other side. Attack orders still pass.
    if (u.isSquad) {
      const F = this.flightOf && this.flightOf.get(u);
      return !(F && F.lead === u && order.kind !== 'attack' && !order.now && !this.bypass && F.prey && !F.prey.dead);
    }
    if (u.isFighter || !u.isMobile || order.now || this.bypass) {
      u.orderAt = this.w.time;
      return true;
    }
    const o = u.order,
      t = this.w.time;
    if (o && o.kind === order.kind && o.target === order.target && (order.x === undefined || (o.x === order.x && o.y === order.y))) return true;
    const done =
      !o ||
      o.kind === 'idle' ||
      ((o.kind === 'attack' || o.kind === 'guard') && (!o.target || o.target.dead || o.target.hyper)) ||
      ((o.kind === 'move' || o.kind === 'attackmove') && (o.x - u.x) ** 2 + (o.y - u.y) ** 2 < HOLD.near * HOLD.near);
    if (!done && t - (u.orderAt ?? -1e9) < HOLD.hold) return false;
    u.orderAt = t;
    return true;
  }

  // Capital ships swing into a turn and ease out of it rather than snapping to the full rate. `left` is the angle
  // still to turn when the ship knows it (0 otherwise), so the turn slows in time to stop on the heading.
  turnWeight(u, turn, left, rate, dt) {
    if (u.isFighter || !(dt > 0) || !(rate > 0)) return turn;
    const accel = rate / (spinTime(u) * TURN.ramp),
      v = u.turnVel || 0;
    let want = turn / dt;
    if (left) want = Math.sign(left) * Math.min(Math.abs(want), Math.sqrt(2 * accel * Math.abs(left)) * TURN.stop);
    const nv = v + Math.max(-accel * dt, Math.min(accel * dt, want - v));
    u.turnVel = nv;
    return nv * dt;
  }

  keepOut(u, dt) {
    if (!this.hangars || u.hyper || u.pilot || (u.squad && u.squad.pilot && u.squad.pilot !== this.s)) return;
    if (this.s && this.s.me === u) return;
    for (const H of this.hangars.values()) if (!H.gone && H.keepOut(u, dt)) return;
  }

  detour(u, gx, gy, gz) {
    if (!this.hangars || u.pilot || (u.squad && u.squad.pilot && u.squad.pilot !== this.s)) return null;
    for (const H of this.hangars.values()) {
      if (H.gone) continue;
      const D = H.detour(u, gx, gy, gz);
      if (D) return D;
    }
    return null;
  }

  altitude(u, dt) {
    // (a ship that keeps a height of its own, e.g. a drop ship under the hulls on its way, see orbitdrops.js, is left be)
    if (u.isFighter || !u.isMobile || u.hyper || u.keepZ || !SHIPS.has(u.sizeClass)) return;
    const base = u.type.num('Layer_Z_Adjust', 0),
      o = u.order,
      T = u.target && !u.target.dead ? u.target : o && o.target && !o.target.dead ? o.target : null,
      deck = ((u.id * 7919) % 5) - 2;
    let want = T && !T.isFighter && !T.isSquad ? T.z || 0 : base + deck * ALT.deck;
    want = clamp(want, base - ALT.range, base + ALT.range);
    const dz = want - u.z,
      aim = Math.abs(dz) < ALT.near || !(u.speed > 1) ? 0 : clamp(Math.atan2(dz, ALT.look), -ALT.pitch, ALT.pitch),
      p0 = u.pitch || 0;
    u.pitch = p0 + clamp(aim - p0, -ALT.rate * dt, ALT.rate * dt);
    if (!aim && Math.abs(u.pitch) < 1e-3) u.pitch = 0;
    if (u.pitch) u.z = clamp(u.z + Math.sin(u.pitch) * (u.speed || 0) * dt, base - ALT.range, base + ALT.range);
  }

  forceSize(u) {
    const F = this.forceOf.get(u);
    return F ? F.members.length + 1 : 1;
  }

  dispose() {
    if (this.hangars)
      for (const H of this.hangars.values()) {
        for (const c of H.crew || []) c.walker.dispose();
        H.dispose();
      }
    for (const F of this.flights) for (const q of F.members.slice()) this.release(q);
    for (const F of this.forces) for (const u of F.members.slice()) this.freeShip(u);
    this.flights = [];
    this.forces = [];
    if (this.w.flightWing) this.w.flightWing = null;
    this.w.altitude = null;
    this.w.keepOut = null;
    this.w.turnWeight = null;
    this.w.orderGate = null;
    this.w.carrierGate = null;
    this.w.buildGate = null;
    this.w.detour = null;
    this.w.noLoops = false;
    this.w.fighterSpin = 0;
    this.w.smoothTail = 0;
    this.w.rollScale = 1;
    this.w.liftScale = 1;
  }
}
