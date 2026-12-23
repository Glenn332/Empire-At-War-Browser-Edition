// Deep Strike: an asymmetric raid on a small map. One side attacks with fighters, bombers and its bomber strikes, on a
// limited pool of tickets; the other defends a mostly isolated target and respawns without limit. The target is one of
// three: its faction's Flagship (alone but for its cruisers, with a heavier hull), its Tech 5 Starbase, or a convoy of
// six transports with two light escorts.
// The Flagship (slowly) and the convoy (faster) are under way to the point they will jump from, on a course of their
// own (see dsCourse), and both sides' launch points keep level with them.
// The raid is fought in three phases, each against its own clock. Against a Flagship or a Starbase:
//   1. Break the screen: destroy the cruisers guarding the target.
//   2. Cripple the target: destroy its key systems (shield generators, and the Flagship's engines or the Starbase's
//      fighter bays).
//   3. Destroy the target, before the Flagship jumps away or the Starbase's reinforcements arrive.
// Against a convoy:
//   1. Break the escort: destroy both escorts.
//   2. Split the convoy: destroy its three rear transports.
//   3. Stop the escape: destroy the last three before they jump. One that gets away wins it for the defenders.
// Each phase won on its clock gives the attackers tickets; a phase missed costs them tickets and starts its clock
// again (the raid goes on, its objective unchanged), and missing the last one loses the raid. Until the last phase
// the target's hull holds at a floor, so the raid cannot be won early by ignoring the objectives.
// Pilots' guns hurt the target and its cruisers, but it is the bomber strikes that do the real damage: each carries a
// set share of the work (see strikeHit). Methods of StarfighterMode (mixed in by sfmode.js); `this` is the mode.

import { db } from '../gamedata.js';
import { diminishingFirepower, normalDamage } from './diminishing.js';
import { simRandom } from './simrandom.js';
import { matchStation, pilotArmor } from './sfshipguns.js';
import { sfOwn } from './sffactions.js';
import { floorAt } from './sffloor.js';
import { sfFleetSpan } from './sffleet.js';
import { noReinforcements } from './sfstats.js';
import { DS_VARIANTS } from './sfmodes.js';
import { squadSizeFor } from './sfdefs.js';
import { flakShare, GROUND_STAGES, GROUND_TARGET, RAID, raidFor } from './sflandraid.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const live = u => !!u && !u.dead;

// How near a key system with no mesh of its own an unaimed hit must be to damage it (systemNear).
export const DS_NEAR_SYSTEM = 150;
const _at = { x: 0, y: 0, z: 0 };

// Attacker tickets at the start (base game; per-mod overrides live in DS_MOD), given per phase won, and lost per miss.
export const DS_TICKETS = 56;
export const DS_STATION_TICKETS = 58;
// Factions whose raids need other numbers than the shared ones, by who attacks: one row a faction, one field a number
// (a raid's tickets, `intercept`, or `stationGuns` and `flagshipGuns`: gunsScale against a Starbase and a Flagship, for a
// faction whose enemy's has far more guns than its own, or far fewer; and `strike`, any of the strike's shares, for one
// whose bombers mostly get shot down on the way). Any field or faction left out has the shared number.
export const DS_ATTACKERS = {
  // (an Empire Flagship's guns shot down less than one craft a raid at DS_GUNS_SCALE)
  REBELLION: { tickets: 30, stationTickets: 45, convoyTickets: 42, flagshipGuns: 0.9 },
  // (its bombers fly with no shields: at DS_INTERCEPT, near half were lost on the way in. A person's takes 1 as well.)
  EMPIRE: { tickets: 34, stationTickets: 53, convoyTickets: 68, intercept: 1 }
};
export const DS_PHASE_BONUS = 10;
export const DS_MISS = 15;
// Each phase's clock (seconds), and the clock a missed phase starts again with. The last is longer: it takes three or
// four strikes (one for each transport of a convoy), and at 300 s many raids ran out of it with the target nearly gone.
export const DS_PHASE_TIME = [0, 300, 300, 360];
export const DS_RETRY_TIME = 210;
// The last phase's alert: this many seconds before its clock runs out.
export const DS_ALERT = 60;
// Cruisers guarding the target.
export const DS_CRUISERS = 2;
// They are ships at most this share of the target's length: the first of these slots of the fleet that has one, or
// else the smallest ship of any of them (screenType). The target is meant to stand out, nearly alone.
export const DS_SCREEN = 0.4;
const DS_SCREEN_SLOTS = ['cruiser', 'frigate', 'escortFrigate', 'corvette'];
// What a whole bomber strike does to each kind of objective, as a share of everything it can take: every bomber with
// all its torpedoes home. Two strikes destroy a cruiser (one leaves it badly damaged), and one destroys a transport or
// a convoy's light escort. The phase two systems count together, and the last phase's target by its hull.
export const DS_STRIKE = { cruiser: 0.8, escort: 1.08, transport: 1.01, systems: 0.9, capital: 0.8, station: 0.44 };
// A strike bomber has done its part of that once this many of its torpedoes have hit.
export const DS_STRIKE_HITS = 2;
// Any other hit of a strike bomber's on them, its guns' above all, does this share of its usual damage.
export const DS_STRIKE_GUNS = 0.1;
// On a convoy, where one bomber strike is worth a whole ship, the defenders' fighters hit its bombers this many times
// harder: going after them is how the convoy is saved. (One nobody goes after still does all its work.)
export const DS_INTERCEPT = 1.77;
// Any other fighter's hits on the target and its cruisers do this share.
export const DS_PILOT_SCALE = 0.65;
// The target's and its cruisers' guns do this share of their usual damage to fighters.
export const DS_GUNS_SCALE = 0.3;
// Any ship's guns hit a craft at full strength out to DS_FLAK_NEAR, less and less further out, down to
// DS_FLAK_FAR_SCALE at DS_FLAK_FAR and beyond: flak is a close-in danger, whatever range a mod gives its batteries.
export const DS_FLAK_NEAR = 900,
  DS_FLAK_FAR = 2000,
  DS_FLAK_FAR_SCALE = 0.15;
export function dsFlakFalloff(from, target) {
  if (!Number.isFinite(target?.x) || !Number.isFinite(from?.x)) return 1;
  const d = Math.hypot(target.x - from.x, target.y - from.y, (target.z || 0) - (from.z || 0));
  if (d <= DS_FLAK_NEAR) return 1;
  return 1 - (1 - DS_FLAK_FAR_SCALE) * Math.min(1, (d - DS_FLAK_NEAR) / (DS_FLAK_FAR - DS_FLAK_NEAR));
}
// The Flagship target's hull and shields, as shares of a Flagship's usual pools: the last phase's work. (The Starbase's
// are sfshipguns.js STATION.)
const DS_FLAGSHIP_HULL = 10.5;
const DS_FLAGSHIP_SHIELD = 2.2;
// Its cruisers' hull and shields, as a share of their usual pools.
const DS_CRUISER_POOL = 1.5;
// The target's hull cannot be brought below this share of it before the last phase.
const DS_FLOOR = [0, 0.85, 0.7];
// In the last phase the target is beaten when its hull is down to this share.
const DS_LAST_HULL = 0.002;
// A Flagship's key systems are this many times tougher than the same hardpoints elsewhere (a Starbase's are
// tough enough already).
const DS_SYSTEM_HEALTH = 6;
// A whole attacking AI squadron lost costs this many tickets, shared between its craft, so a seven-ship TIE wing
// costs no more than a five-ship X-Wing flight.
export const DS_SQUAD_TICKETS = 5;
// Seconds from one bomber strike to the next (sfmode.js keeps to it whatever happens on the way).
export const DS_STRIKE_EVERY = 80;
// The first comes this long into the battle.
const DS_STRIKE_FIRST = 30;
// A strike lasts this long (seconds), and then what is left of it jumps out. A bomber that has done its part leaves
// sooner (see strikeHit).
export const DS_STRIKE_TIME = 68;
// The longest a commander may hold a strike for an opening, whatever its difficulty: the one before it is always over.
export const DS_STRIKE_HOLD = 12;
// A Flagship's or a Starbase's strike jumps in no further than this from what it is sent at. From further off, a slow
// bomber came into range only as DS_STRIKE_TIME ran out, and left with its torpedoes unused.
export const DS_STRIKE_FROM = 6600;
// The raiders have no ship of their own: they jump in this far inside their edge of the battle, whatever their faction,
// and for a Starbase this far to one side of it.
const DS_LAUNCH_IN = 1440;
const DS_LAUNCH_ASIDE = 2000;
// (a launch point that moves with the target stays this far inside the map's edges, less levelWith's own margin)
const DS_LAUNCH_ROOM = 580;
// Objective ships within this of each other are fought over as one area, which reaches this far past their hulls.
const DS_AREA_JOIN = 3000;
const DS_AREA_PAD = 1500;
// A cruiser comes round to the fighters it can reach when fewer than half of its guns bear on them, once they are this
// far (radians) off the heading it last chose.
const DS_FACE_SLACK = 0.6;
// On a convoy, the raiders' AI squadrons jump in this far from its nearest ships, as far as the map allows.
const DS_CONVOY_STANDOFF = 3700;
// How far the Flagship travels over a raid won on its clocks, at most. (The convoy crosses most of the map.)
const DS_FLAGSHIP_RUN = 3000;

// The convoy: each transport's place in it, as shares of the spacing along its course (from its middle, the front first)
// and across it, and its height. The first three are the front ones, which hold until the last phase.
const CONVOY_PLACES = [
  [1, 0, 40],
  [0.55, 1, -70],
  [0.45, -1, 90],
  [-0.55, 0, -30],
  [-1, 1, 80],
  [-1.1, -1, -100]
];
export const DS_TRANSPORTS = CONVOY_PLACES.length;
export const DS_FRONT = 3;
export const DS_ESCORTS = 2;
// The escorts are light anti-fighter ships: their guns go easier still on fighters, or a side that flies unshielded
// craft could not get past them.
export const DS_ESCORT_GUNS = 0.2;

// Per-mod Deep Strike tuning (Deep Strike only): balances each game's fighter attrition, escort firepower, and
// Starbase/Flagship strike pace around 50-50 without changing Fleet Battle, Flash Action, or RTS.
const DS_MOD = {
  '1125571106': {
    tickets: 74,
    stationTickets: 78,
    convoyTickets: 112,
    attackers: {
      NEWREPUBLIC: { tickets: 70 },
      EMPIRE: { stationTickets: 76 }
    },
    gunsScale: 0.28,
    escortGuns: 0.11,
    intercept: 1.5,
    strike: { cruiser: 0.78, escort: 1.25, transport: 1.25, systems: 0.66, stationSystems: 1.0, capital: 0.56, station: 0.9 }
  },
  '1976399102': {
    tickets: 100,
    stationTickets: 86,
    convoyTickets: 104,
    attackers: {
      CIS: { tickets: 95, stationTickets: 74 },
      REPUBLIC: { tickets: 70, stationTickets: 79, convoyTickets: 100 }
    },
    gunsScale: 0.28,
    escortGuns: 0.11,
    intercept: 1.38,
    strike: { cruiser: 0.78, escort: 1.25, transport: 1.25, systems: 0.68, stationSystems: 0.97, capital: 0.68, station: 0.85 }
  },
  '1770851727': {
    tickets: 66,
    stationTickets: 68,
    convoyTickets: 56,
    attackers: {
      EMPIRE: { tickets: 34, stationTickets: 47, convoyTickets: 50 },
      REBELLION: { tickets: 65, stationTickets: 83, convoyTickets: 100, intercept: 1, strike: { systems: 0.78, capital: 0.64 } }
    },
    gunsScale: 0.25,
    escortGuns: 0.14,
    intercept: 1.6,
    strike: { cruiser: 0.8, escort: 1.2, transport: 1.3, systems: 0.56, stationSystems: 0.62, capital: 0.46, station: 1.1 }
  },
  '2712013423': {
    tickets: 53,
    stationTickets: 53,
    convoyTickets: 44,
    attackers: {
      EMPIRE: { tickets: 45, stationTickets: 43, convoyTickets: 30 },
      REBELLION: { tickets: 57, stationTickets: 80, convoyTickets: 68, intercept: 1, stationGuns: 0.065 }
    },
    gunsScale: 0.26,
    escortGuns: 0.12,
    intercept: 1.45,
    strike: { cruiser: 0.78, escort: 1.35, transport: 1.4, systems: 0.65, stationSystems: 1.15, capital: 0.62, station: 1.35 }
  },
  '1397421866': {
    tickets: 88,
    stationTickets: 90,
    convoyTickets: 98,
    attackers: {
      EMPIRE: { tickets: 94, stationTickets: 71, convoyTickets: 118, intercept: 1 },
      REBELLION: { tickets: 93, convoyTickets: 80, stationGuns: 0.08 }
    },
    gunsScale: 0.3,
    escortGuns: 0.12,
    intercept: 1.25,
    strike: { cruiser: 0.8, escort: 1.4, transport: 1.4, systems: 0.8, stationSystems: 0.9, capital: 0.66, station: 0.52 }
  },
  // Humanity's Retaliation: its Starbases and Covenant convoy (warships, not freighters) carry many guns
  '1886416517': {
    tickets: 35,
    stationTickets: 36,
    convoyTickets: 80,
    attackers: {
      COVENANT: { stationTickets: 52, convoyTickets: 56, flagshipGuns: 0.28 },
      UNSC: { convoyTickets: 111, intercept: 1, stationGuns: 0.085, strike: { station: 0.33 } }
    },
    gunsScale: 0.15,
    escortGuns: 0.1,
    intercept: 1.2,
    strike: { cruiser: 0.9, escort: 1.5, transport: 1.6, systems: 0.9, stationSystems: 1.6, capital: 0.36, station: 0.44 }
  }
};
function dsTune() {
  const m = sfOwn(DS_MOD);
  return m || {
    tickets: DS_TICKETS,
    stationTickets: DS_STATION_TICKETS,
    convoyTickets: DS_TICKETS,
    attackers: DS_ATTACKERS,
    gunsScale: DS_GUNS_SCALE,
    escortGuns: DS_ESCORT_GUNS,
    intercept: DS_INTERCEPT,
    strike: DS_STRIKE
  };
}
// A number of the raid's tuning for the side that attacks: its faction's own (`attackers`), or else the shared one.
function dsFor(atk, field) {
  const tune = dsTune();
  return tune.attackers?.[atk?.fleet?.identity]?.[field] ?? tune[field];
}
// The fields that can set a faction's own `gunsScale`, by raid (a convoy has none).
const DS_GUNS_FIELD = { capital: 'flagshipGuns', station: 'stationGuns' };
// The tickets side `atk` starts a raid with.
function dsMaxTickets(variant, atk, def) {
  // (a raid on a base has its own, by both sides)
  if (variant === 'ground') return raidFor(RAID.attackers, atk, def) ?? RAID.tickets;
  return dsFor(atk, variant === 'station' ? 'stationTickets' : variant === 'convoy' ? 'convoyTickets' : 'tickets');
}
// The convoy's course bends no more than lets ships on the inside of a turn close up by this share of their spacing.
const CONVOY_SQUEEZE = 0.4;
// Transports' and their escorts' hull and shields, as shares of their usual pools.
const DS_TRANSPORT_POOL = 3.65;
const DS_ESCORT_POOL = 2.5;
// A transport not yet the objective holds at this share of its hull, by phase.
const DS_CONVOY_FLOOR = [0, 0.85, 0.6];
// A transport is soft: a pilot's bomber does this share of its usual damage to one, any other fighter this one.
export const DS_TRANSPORT_BOMBER = 0.9;
export const DS_TRANSPORT_PILOT = 0.6;

// What each side is told as each stage of the raid starts (`title`, `sub`), and what it has to do, on the bar at the top
// (`goal`).
const STAGES = {
  // (a raid over a land map: sflandraid.js)
  ground: GROUND_STAGES,
  capital: {
    1: {
      atk: { title: 'RAID THE ENEMY FLAGSHIP', sub: 'DESTROY ITS CRUISERS', goal: 'DESTROY THE CRUISERS' },
      def: { title: 'DEFEND THE FLAGSHIP', sub: 'PROTECT ITS CRUISERS', goal: 'PROTECT THE CRUISERS' }
    },
    2: {
      atk: { title: 'THEIR COVER IS DOWN', sub: 'PRESS ON TO THE FLAGSHIP', goal: 'DESTROY ITS KEY SYSTEMS' },
      def: { title: 'WE LOST OUR COVER', sub: 'PROTECT THE FLAGSHIP', goal: 'PROTECT ITS KEY SYSTEMS' }
    },
    3: {
      atk: { title: 'THEIR FLAGSHIP IS CRIPPLED', sub: 'DESTROY IT BEFORE IT JUMPS', goal: 'DESTROY THE FLAGSHIP' },
      def: { title: 'OUR FLAGSHIP IS CRIPPLED', sub: 'PROTECT IT UNTIL IT JUMPS', goal: 'PROTECT IT UNTIL IT JUMPS' }
    }
  },
  station: {
    1: {
      atk: { title: 'RAID THE ENEMY STARBASE', sub: 'DESTROY ITS CRUISERS', goal: 'DESTROY THE CRUISERS' },
      def: { title: 'DEFEND THE STARBASE', sub: 'PROTECT ITS CRUISERS', goal: 'PROTECT THE CRUISERS' }
    },
    2: {
      atk: { title: 'THEIR COVER IS DOWN', sub: 'PRESS ON TO THE STARBASE', goal: 'DESTROY ITS KEY SYSTEMS' },
      def: { title: 'WE LOST OUR COVER', sub: 'PROTECT THE STARBASE', goal: 'PROTECT ITS KEY SYSTEMS' }
    },
    3: {
      atk: { title: 'THEIR STARBASE IS CRIPPLED', sub: 'DESTROY IT BEFORE HELP ARRIVES', goal: 'DESTROY THE STARBASE' },
      def: { title: 'OUR STARBASE IS CRIPPLED', sub: 'PROTECT IT UNTIL HELP ARRIVES', goal: 'PROTECT IT UNTIL HELP ARRIVES' }
    }
  },
  convoy: {
    1: {
      atk: { title: 'RAID THE ENEMY CONVOY', sub: 'DESTROY ITS ESCORTS', goal: 'DESTROY THE ESCORTS' },
      def: { title: 'DEFEND THE CONVOY', sub: 'PROTECT ITS ESCORTS', goal: 'PROTECT THE ESCORTS' }
    },
    2: {
      atk: { title: 'THEIR ESCORTS ARE DESTROYED', sub: 'DESTROY THE REAR TRANSPORTS', goal: 'DESTROY THE REAR TRANSPORTS' },
      def: { title: 'WE LOST OUR ESCORTS', sub: 'PROTECT THE REAR TRANSPORTS', goal: 'PROTECT THE REAR TRANSPORTS' }
    },
    3: {
      atk: { title: 'THE REST ARE RUNNING', sub: 'DESTROY THEM BEFORE THEY JUMP', goal: 'DESTROY THE LAST TRANSPORTS' },
      def: { title: 'WE LOST THE REAR TRANSPORTS', sub: 'PROTECT THE REST', goal: 'PROTECT THE LAST TRANSPORTS' }
    }
  }
};
const NO_STAGE = { atk: { title: '', sub: '', goal: '' }, def: { title: '', sub: '', goal: '' } };
// The target's name on the HUD, and the last minute's warning.
const TARGETS = {
  ground: GROUND_TARGET,
  capital: { name: 'FLAGSHIP', alert: 'THE FLAGSHIP IS ABOUT TO JUMP' },
  station: { name: 'STARBASE', alert: 'ENEMY REINFORCEMENTS ARE CLOSE', defAlert: 'OUR REINFORCEMENTS ARE CLOSE' },
  convoy: { name: 'CONVOY', alert: 'THE CONVOY IS ABOUT TO JUMP' }
};

export const deepStrikeMethods = {
  // The attacking side: team index 0 or 1 (from the battle's options; the first team by default).
  setupDeepStrike(opts = {}) {
    const atkIdx = opts.attackerTeam === 1 ? 1 : 0;
    this.attackerTeamIdx = atkIdx;
    this.phase = 'deep_strike';
    // Lockstep: every client rolls the same variant from the shared simulation seed.
    const variants = Object.keys(DS_VARIANTS).filter(k => k !== 'ground');
    this.variant = this.world.sfLand ? 'ground' : variants.includes(opts.variant) ? opts.variant : variants[Math.min(variants.length - 1, Math.floor(simRandom() * variants.length))];
    const defSt = [...this.teamState.values()].find(s => s.index !== atkIdx);
    // (a faction with no transport fields its Flagship)
    if (this.variant === 'convoy' && defSt && !db.type(this.slotFallbackName(defSt, 'convoy'))) this.variant = 'capital';
    this.tickets = dsMaxTickets(this.variant, [...this.teamState.values()].find(s => s.index === atkIdx), defSt);
    this.phaseTimer = this.phaseTimes()[1];
    this.eventTimer = DS_STRIKE_FIRST;
    for (const st of this.teamState.values()) {
      st.attacking = st.index === atkIdx;
      if (st.attacking) {
        const a = st.stageAnchor,
          side = st.index === 0 ? -1 : 1;
        st.stageAnchor = this.clearPoint(a.x - side * DS_LAUNCH_IN, a.y + (this.variant === 'station' ? side * DS_LAUNCH_ASIDE : 0), st.anchor.heading);
        continue;
      }
      if (this.variant === 'convoy') {
        this.setupConvoy(st);
        continue;
      }
      if (this.variant === 'ground') {
        this.setupGround(st);
        continue;
      }
      const pickedStation = this.variant === 'station' ? this.pickFor(st, 'station') : null;
      const station = pickedStation && db.type(pickedStation) ? pickedStation : null;
      st.target = station ? this.spawnStation(st, station) : this.spawnCapital(st.owner, this.pickFor(st, 'capital'), st.anchor.x, st.anchor.y, st.anchor.heading, 1.0, 'flagship');
      if (!st.target) continue;
      const u = st.target;
      u.sfHullFloor = DS_FLOOR[1];
      // Its hull is its own: losing hardpoints does not pull it down (they are still there to be destroyed).
      u.hpDies = false;
      if (!station) {
        st.flagship = u;
        u.maxHealth = Math.round(u.maxHealth * DS_FLAGSHIP_HULL);
        if (u.maxShield > 0) {
          u.maxShield = Math.round(u.maxShield * DS_FLAGSHIP_SHIELD);
          u.shield = u.maxShield;
        }
      } else matchStation(u);
      u.health = u.maxHealth;
      this.markSystems(u);
      const side = st.index === 0 ? -1 : 1,
        dir = -side;
      const course = station ? null : this.setupFlagshipCourse(u);
      const b = this.hullBox(u);
      // Its cruisers lie between it and the raiders, one off each end of it. Each is placed by the larger one's reach
      // (half its diagonal), so that neither can meet the target or the other however it turns (cruiserFacing).
      const screens = db.type(this.slotFallbackName(st, 'cruiser')) ? Array.from({ length: DS_CRUISERS }, () => this.screenType(st, u)) : [];
      const reach = Math.max(0, ...screens.map(n => Math.hypot(this.hullOf(n)?.hx || 300, this.hullOf(n)?.hy || 150)));
      const ahead = b.hx + reach + 300,
        apart = reach + 250;
      for (const [k, name] of screens.entries()) {
        const flank = k % 2 ? 1 : -1;
        const want = { x: u.x + dir * Math.max(course ? b.hx + 1000 : b.hx * 0.6 + 1100, ahead), y: u.y + flank * Math.max(course ? b.hy * 0.6 + 400 : b.hy + 900, apart) };
        // Keep the cruiser clear of asteroid fields and scenery props without pulling it onto the target or off-map.
        const ch = this.hullOf(name);
        const cPad = Math.max(260, (ch ? Math.max(ch.hx, ch.hy) : 0) + 120);
        const safe = this.clearOfHazards(want.x, want.y, cPad, false, null, flank);
        const at =
          dir * (safe.x - u.x) >= ahead && flank * (safe.y - u.y) >= apart
            ? safe
            : {
                x: clamp(dir * (safe.x - u.x) >= ahead ? safe.x : u.x + dir * ahead, this.world.min.x + 260, this.world.max.x - 260),
                y: clamp(flank * (safe.y - u.y) >= apart ? safe.y : u.y + flank * apart, this.world.min.y + 260, this.world.max.y - 260)
              };
        const c = this.spawnCapital(st.owner, name, at.x, at.y, course ? course.heading : st.anchor.heading, 1.0, 'frigate', false, { exact: true });
        if (c) {
          c.sfCruiser = true;
          if (course) this.joinCourse(c, c.z || 0);
          c.maxHealth = Math.round(c.maxHealth * DS_CRUISER_POOL);
          c.health = c.maxHealth;
          if (c.maxShield > 0) {
            c.maxShield = Math.round(c.maxShield * DS_CRUISER_POOL);
            c.shield = c.maxShield;
          }
          st.frigates.push(c);
        }
      }
      // Defenders launch from beside the target (ahead of its bow, when it is under way).
      st.stageAnchor = this.clearPoint(u.x - dir * b.hx * 0.3, u.y + (course?.way ?? side) * (b.hy + (course ? 800 : 420)), st.anchor.heading);
    }
    const { atk, def } = this.deepStrikeSides();
    if (atk && def?.target) {
      const C = this.dsCourse;
      // How far each side's launch points are from the target, up the map: the defenders' stay that far from it as it
      // moves, and the raiders' stay level with it.
      if (C) {
        atk.stageAnchor = this.clearPoint(atk.stageAnchor.x, this.levelWith(DS_LAUNCH_ROOM), atk.anchor.heading);
        for (const st of [atk, def]) {
          st.midAnchor = { ...st.midAnchor, y: this.coursePoint().y };
          if (this.variant === 'convoy' && st.attacking) st.midAnchor.x = this.coursePoint().x - (def.index === 0 ? -1 : 1) * (C.wide + DS_CONVOY_STANDOFF);
          st.dsLead = [st.stageAnchor.y - this.coursePoint().y, st.midAnchor.y - this.coursePoint().y];
        }
        this.moveAnchors();
      }
      // The raid is fought under fog, but the attackers' intelligence has the target: it and the space around it are
      // always in their sight.
      const b = this.hullBox(def.target);
      this.dsReveal = { team: atk.team.id, x: 0, y: 0, r: (this.variant === 'convoy' ? C.reach : Math.hypot(b.hx, b.hy)) + 1800 };
      this.moveReveal();
    }
  },

  // A course for the target: a path (points `pts`, `length` long in all), how far along it the target is (`at`) and how
  // fast it is going. It is laid up or down the map (`way`) across the defenders' half, so both sides' launch points
  // keep the same distance from it all the way.
  layCourse(pts, way) {
    let length = 0;
    for (let i = 1; i < pts.length; i++) {
      length += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      pts[i].d = length;
    }
    pts[0].d = 0;
    const C = (this.dsCourse = { pts, length, way, at: 0, speed: length / this.courseTime() });
    C.heading = this.coursePoint().heading;
    return C;
  },

  // The time left until the target would reach its jump point: this phase's clock and the ones still to come.
  courseTime() {
    let t = this.phaseTimer;
    const times = this.phaseTimes();
    for (let p = this.dsPhase + 1; p < times.length; p++) t += times[p];
    return t;
  },

  // The place `along` ahead of the target's (or behind it, when negative) on its course and `across` to the left of it,
  // and the way it runs there. It runs straight on past either end.
  coursePoint(along = 0, across = 0) {
    const C = this.dsCourse,
      P = C.pts,
      d = C.at + along;
    let i = 1;
    while (i < P.length - 1 && P[i].d < d) i++;
    const a = P[i - 1],
      b = P[i],
      span = b.d - a.d,
      k = span > 1e-6 ? (d - a.d) / span : 0;
    // (the heading turns evenly from one stretch to the next)
    const way = j => Math.atan2(P[j].y - P[j - 1].y, P[j].x - P[j - 1].x);
    const here = way(i),
      near = k < 0.5 ? (i > 1 ? way(i - 1) : here) : i < P.length - 1 ? way(i + 1) : here,
      turn = Math.atan2(Math.sin(near - here), Math.cos(near - here));
    const heading = here + turn * Math.min(0.5, Math.abs(k - 0.5));
    return {
      x: a.x + (b.x - a.x) * k - Math.sin(heading) * across,
      y: a.y + (b.y - a.y) * k + Math.cos(heading) * across,
      heading
    };
  },

  // How far up the map something `half` long stays level with the target: as far as the map's edges let it.
  levelWith(half) {
    const w = this.world,
      m = half + 120;
    return clamp(this.coursePoint().y, w.min.y + m, Math.max(w.min.y + m, w.max.y - m));
  },

  // Gives ship `u` its place on the target's course: where it lies now.
  joinCourse(u, z = 0) {
    const p = this.coursePoint(),
      c = Math.cos(p.heading),
      s = Math.sin(p.heading);
    u.sfFlight = { course: true, along: (u.x - p.x) * c + (u.y - p.y) * s, across: -(u.x - p.x) * s + (u.y - p.y) * c, z: z || u.z || 0 };
  },

  // The Flagship runs slowly across the defenders' rear for its jump point.
  setupFlagshipCourse(u) {
    const w = this.world;
    let way = simRandom() < 0.5 ? -1 : 1;
    const cy = (w.min.y + w.max.y) / 2;
    const run = clamp(w.max.y - w.min.y - 2 * ((u.hitA || 500) + 1200), 400, DS_FLAGSHIP_RUN);
    const pad = Math.max(260, Math.max(u.hitA || 0, u.hitB || 0) + 120);
    const safe = this.clearOfHazards(u.x, cy - (way * run) / 2, pad, false, u);
    u.x = safe.x;
    u.y = safe.y;
    const fl = floorAt(w, u.x, u.y);
    if (Number.isFinite(fl)) u.z = Math.max(u.z || 0, fl + (u.hitC || 0) - (u.hitZ || 0));
    this.widenZLeash((u.z || 0) + (u.hitZ || 0) + (u.hitC || 0), (u.z || 0) + (u.hitZ || 0) - (u.hitC || 0));
    let endY = clamp(u.y + way * run, w.min.y + 260, w.max.y - 260);
    if (Math.abs(endY - u.y) < 400) {
      way = -way;
      endY = clamp(u.y + way * run, w.min.y + 260, w.max.y - 260);
    }
    const C = this.layCourse([{ x: u.x, y: u.y }, { x: u.x, y: endY }], way);
    u.heading = C.heading;
    u.syncObj?.();
    this.joinCourse(u, u.z || 0);
    return C;
  },

  // The convoy: six transports in two groups, its escorts on the raiders' side of it, on a winding course across the
  // defenders' half. Its middle is what keeps to the course.
  setupConvoy(st) {
    const w = this.world,
      side = st.index === 0 ? -1 : 1,
      way = simRandom() < 0.5 ? -1 : 1,
      cx = (w.min.x + w.max.x) / 2,
      cy = (w.min.y + w.max.y) / 2,
      span = sfFleetSpan(w);
    const hull = this.slotHull(st.fleet, 'convoy') || { hx: 150, hy: 80 },
      escort = this.slotHull(st.fleet, 'escortFrigate') || { hx: 150, hy: 80 };
    const gapA = Math.max(650, 2 * hull.hx + 350),
      gapB = Math.max(480, 2 * hull.hy + 320);
    const reach = gapA * 1.1 + hull.hx;
    const run = Math.max(1200, (w.max.y - w.min.y) / 2 - reach - 500);
    // How far out the escorts fly, across and along the course: clear of the transports, and of each other in a turn.
    const escB = gapB + hull.hy + escort.hy + 350,
      escA = Math.max(0.6 * gapA, (escort.hx + 100) / (1 - CONVOY_SQUEEZE));
    // (a sine this wide turns by at most 4 * PI^2 * bend * span / (2 * run)^2 for each unit along it)
    const bend = Math.min(0.2, (CONVOY_SQUEEZE * (2 * run) ** 2) / (4 * Math.PI ** 2 * span * escB));
    const pts = [];
    for (let i = 0; i <= 48; i++) {
      const t = i / 48;
      pts.push({ x: cx + side * span * (0.3 + 0.28 * t + bend * Math.sin(2 * Math.PI * t)), y: cy + way * run * (2 * t - 1) });
    }
    const C = this.layCourse(pts, way);
    C.reach = reach;
    C.wide = escB + escort.hy;
    this.jumpPoint = { x: pts[48].x, y: pts[48].y, z: 0 };
    CONVOY_PLACES.forEach(([a, b, z], k) => {
      const p = this.coursePoint(a * gapA, b * gapB);
      const safe = this.clearOfHazards(p.x, p.y, Math.max(220, Math.max(hull.hx, hull.hy) + 100), true);
      const u = this.spawnCapital(st.owner, this.pickFor(st, 'convoy'), safe.x, safe.y, p.heading, 1.0, 'convoy', false, { exact: true });
      if (!u) return;
      u.sfTransport = true;
      u.sfRear = k >= DS_FRONT;
      // Every hit is on its hull, so a transport with hardpoints is no tougher than one without.
      u.hpDies = false;
      u.sfNoHp = true;
      this.scalePools(u, DS_TRANSPORT_POOL);
      const fl = floorAt(w, u.x, u.y);
      const uz = Number.isFinite(fl) ? Math.max(z, fl + (u.hitC || 0) - (u.hitZ || 0)) : z;
      if (Number.isFinite(fl)) this.widenZLeash(uz + (u.hitC || 0));
      u.z = uz;
      this.joinCourse(u, uz);
      u.syncObj?.();
      st.transports.push(u);
    });
    // (left of the course is the raiders' side when it runs up the map and they are on the left, or the reverse)
    const raiders = way * side;
    for (let k = 0; k < DS_ESCORTS; k++) {
      const a = k ? -escA : escA,
        b = raiders * escB,
        z = k ? -60 : 60;
      const p = this.coursePoint(a, b);
      const safe = this.clearOfHazards(p.x, p.y, Math.max(220, Math.max(escort.hx, escort.hy) + 100), true);
      const u = this.spawnCapital(st.owner, this.pickFor(st, 'escortFrigate'), safe.x, safe.y, p.heading, 1.0, 'escort', false, { exact: true });
      if (!u) continue;
      u.sfCruiser = true;
      this.scalePools(u, DS_ESCORT_POOL);
      const fl = floorAt(w, u.x, u.y);
      const uz = Number.isFinite(fl) ? Math.max(z, fl + (u.hitC || 0) - (u.hitZ || 0)) : z;
      if (Number.isFinite(fl)) this.widenZLeash(uz + (u.hitC || 0));
      u.z = uz;
      this.joinCourse(u, uz);
      u.syncObj?.();
      st.escorts.push(u);
    }
    this.holdConvoy(st);
    // Defenders launch on the far side of the convoy from the raiders.
    const at = this.coursePoint();
    st.midAnchor = { ...st.midAnchor, x: at.x + side * (gapB + hull.hy + 900) };
    st.stageAnchor = this.clearPoint(cx + side * span, at.y, st.anchor.heading);
  },

  scalePools(u, k) {
    u.maxHealth = u.health = Math.round(u.maxHealth * k);
    if (u.maxShield > 0) u.maxShield = u.shield = Math.round(u.maxShield * k);
  },

  // Which transport leads the convoy (the target, as the rest of the mode sees it), and how far each can be hurt: those
  // not yet the objective hold, and the last of all is left for the ending to break up.
  holdConvoy(def) {
    const left = (def.transports || []).filter(live);
    def.target = left[0] || null;
    for (const u of left) {
      const open = this.dsPhase >= 3 || (this.dsPhase === 2 && u.sfRear);
      u.sfHullFloor = !open ? DS_CONVOY_FLOOR[this.dsPhase] : left.length === 1 ? DS_LAST_HULL : 0;
    }
  },

  // The ships that are this phase's objective, those still alive.
  deepStrikeShips() {
    const def = this.deepStrikeSides().def;
    if (!def) return [];
    if (this.variant === 'ground') return this.groundShips(def);
    const convoy = this.variant === 'convoy';
    if (this.dsPhase === 1) return (convoy ? def.escorts : def.frigates).filter(c => live(c) && c.sfCruiser);
    if (convoy) return (def.transports || []).filter(u => live(u) && (this.dsPhase === 3 || u.sfRear));
    return live(def.target) ? [def.target] : [];
  },

  // Where this phase is fought: its objective ships, those near each other together, each area with its middle and how
  // far from it its squadrons fight (`x`, `y`, `z`, `r`).
  deepStrikeAreas() {
    const areas = [];
    for (const u of this.deepStrikeShips()) {
      let a = areas.find(q => q.ships.some(v => Math.hypot(v.x - u.x, v.y - u.y) < DS_AREA_JOIN));
      if (!a) areas.push((a = { ships: [] }));
      a.ships.push(u);
    }
    for (const a of areas) {
      for (const k of ['x', 'y', 'z']) a[k] = a.ships.reduce((n, u) => n + (u[k] || 0), 0) / a.ships.length;
      a.r = Math.max(...a.ships.map(u => Math.hypot(u.x - a.x, u.y - a.y) + (u.hitA || 150))) + DS_AREA_PAD;
    }
    return areas;
  },

  // A ship to screen `target` (DS_SCREEN): a seeded pick of those that are small enough in the first of DS_SCREEN_SLOTS
  // to have any, or else the smallest of them all.
  screenType(st, target) {
    const b = this.hullBox(target),
      most = 2 * Math.max(b.hx, b.hy) * DS_SCREEN;
    const size = n => {
      const h = db.type(n) && this.hullOf(n);
      return h ? 2 * Math.max(h.hx, h.hy) : Infinity;
    };
    let least = null;
    for (const slot of DS_SCREEN_SLOTS) {
      const names = (st.fleet.ships?.[slot] || []).map(e => (Array.isArray(e) ? e[0] : e)).filter(n => size(n) < Infinity);
      const fit = names.filter(n => size(n) <= most);
      if (fit.length) return fit[Math.floor(simRandom() * fit.length)];
      for (const n of names) if (!least || size(n) < size(least)) least = n;
    }
    return least || this.pickFor(st, 'cruiser');
  },

  // The heading a cruiser wants: `home`, its usual one, unless there are fighters in reach that fewer than half of its
  // guns bear on. Then it brings its bow round to them. (A Victory's guns all fire forward: with the fight astern of
  // it, none of them could.)
  cruiserFacing(u, home) {
    const near = u.enemies.filter(e => !e.dead && !e.hyper);
    if (!near.length) return (u.sfFace = home);
    const at = { x: 0, y: 0, z: 0 };
    for (const e of near) for (const k of ['x', 'y', 'z']) at[k] += (e[k] || 0) / near.length;
    const guns = u.hardpoints.filter(h => h.isWeapon && h.alive);
    const want = Math.atan2(at.y - u.y, at.x - u.x),
      off = Math.abs(Math.atan2(Math.sin(want - (u.sfFace ?? home)), Math.cos(want - (u.sfFace ?? home))));
    if (off > DS_FACE_SLACK && guns.filter(h => this.world.hpInCone(u, h, at.x, at.y, at.z)).length < guns.length / 2) u.sfFace = want;
    return u.sfFace ?? home;
  },

  // Moves the target along its course. Its speed is always what brings it to the jump point as the last phase's clock
  // runs out: a phase won early hurries it, and one missed slows it down.
  advanceCourse(dt) {
    const C = this.dsCourse;
    if (!C) return;
    if (!this.world.winner) {
      const t = this.courseTime();
      if (t > 1) C.speed += clamp(Math.max(0, C.length - C.at) / t - C.speed, -0.5 * dt, 0.5 * dt);
    }
    C.at += C.speed * dt;
    this.moveReveal();
  },

  // A ship on the target's course (sim.js calls this, through flyShip, in place of its own movement).
  flyCourse(u, dt) {
    const F = u.sfFlight,
      C = this.dsCourse;
    if (!C || u.hyper) return;
    const was = { x: u.x, y: u.y };
    if (u.sfDoom) {
      // Breaking up: it loses way, sinks and rolls.
      u.speed *= Math.max(0, 1 - 0.25 * dt);
      u.x += Math.cos(u.heading) * u.speed * dt;
      u.y += Math.sin(u.heading) * u.speed * dt;
      u.z += (u.sfDoom.z - 120 - u.z) * Math.min(1, dt * 0.15);
      u.roll = (u.roll || 0) + (u.sfDoom.roll - (u.roll || 0)) * Math.min(1, dt * 0.35);
    } else {
      const p = this.coursePoint(F.along, F.across);
      u.x = p.x;
      u.y = p.y;
      u.z = F.z;
      // The target points the way it is going. A cruiser may swing round to fire as it goes (see cruiserFacing), with
      // the weight its turn rate gives it.
      if (!u.sfCruiser || this.variant !== 'capital') u.heading = Math.atan2(Math.sin(p.heading), Math.cos(p.heading));
      else {
        const off = (u.sfFace ?? p.heading) - u.heading,
          turn = Math.atan2(Math.sin(off), Math.cos(off)),
          most = u.turnRate,
          step = most * 0.45 * dt;
        u.sfYaw = (u.sfYaw || 0) + clamp(clamp(turn * 0.6, -most, most) - (u.sfYaw || 0), -step, step);
        u.heading = Math.atan2(Math.sin(u.heading + u.sfYaw * dt), Math.cos(u.heading + u.sfYaw * dt));
      }
      u.speed = dt > 0 ? Math.hypot(u.x - was.x, u.y - was.y) / dt : 0;
    }
    u.going = u.speed > 1;
    u.syncObj?.();
  },

  // Both sides' launch points, level with the target. Every couple of seconds is enough at its pace.
  moveAnchors() {
    if (!this.dsCourse) return;
    const w = this.world,
      p = this.coursePoint();
    const y = v => clamp(v, w.min.y + 700, w.max.y - 700);
    for (const st of this.teamState.values()) {
      if (!st.dsLead) continue;
      st.stageAnchor = { ...st.stageAnchor, y: st.attacking ? this.levelWith(DS_LAUNCH_ROOM) : y(p.y + st.dsLead[0]) };
      st.midAnchor = { ...st.midAnchor, y: y(p.y + st.dsLead[1]) };
      // the convoy's course also runs across the map, and both sides' squadrons keep their distance from it
      if (this.variant === 'convoy') {
        st.dsBack ??= st.midAnchor.x - p.x;
        st.midAnchor.x = clamp(p.x + st.dsBack, w.min.x + 650, w.max.x - 650);
      }
    }
  },

  // The raiders' sight of the target moves with it. A page that joined the battle gets `dsReveal` from its host and
  // calls syncReveal itself (sfnet.js).
  moveReveal() {
    const def = this.deepStrikeSides().def,
      R = this.dsReveal;
    if (!R) return;
    const p = this.dsCourse ? this.coursePoint() : def?.target;
    if (p) {
      R.x = p.x;
      R.y = p.y;
    }
    this.syncReveal();
  },

  syncReveal() {
    const R = this.dsReveal,
      w = this.world,
      team = R && w.teams.find(t => t.id === R.team);
    // (the end of a Starbase held lifts the fog round it for the defenders too: sfstationending.js)
    const E = this.dsEndReveal,
      eTeam = E && w.reveals && w.teams.find(t => t.id === E.team);
    if (eTeam) {
      let q = w.reveals.find(v => v.dsEnd);
      if (!q) w.reveals.push((q = { dsEnd: true, until: 1e9 }));
      Object.assign(q, { team: eTeam, x: E.x, y: E.y, r: E.r });
    }
    if (!team || !w.reveals) return;
    let r = w.reveals.find(q => q.deepStrike);
    if (!r) w.reveals.push((r = { deepStrike: true, until: 1e9 }));
    Object.assign(r, { team, x: R.x, y: R.y, r: R.r });
  },

  // The target's key systems, phase two's objective: its shield generators, and its engines (a Flagship) or fighter
  // bays (a Starbase); a hull with fewer than two of those makes up the number with its toughest guns.
  markSystems(u) {
    const parts = (u.hardpoints || []).filter(h => h.destroyable);
    const kind = h => String(h.kind || h.def?.name || '');
    const want = this.variant === 'station' ? /SHIELD_GENERATOR|FIGHTER_BAY|HANGAR/i : /SHIELD_GENERATOR|ENGINE/i;
    const list = parts.filter(h => want.test(kind(h)));
    const guns = parts.filter(h => !list.includes(h) && /WEAPON/i.test(kind(h))).sort((a, b) => b.maxHealth - a.maxHealth);
    while (list.length < 2 && guns.length) list.push(guns.shift());
    // Bombers take them in one order whatever the hull's layout: a Starbase's fighter bays first, then shield
    // generators, then the rest.
    const rank = h => (/FIGHTER_BAY|HANGAR/i.test(kind(h)) ? 0.2 : /SHIELD_GENERATOR/i.test(kind(h)) ? 0.1 : 0);
    for (const h of list) {
      h.sfObjective = true;
      h.sfObjectiveRank = rank(h);
      if (this.variant !== 'station') h.maxHealth *= DS_SYSTEM_HEALTH;
      h.health = h.maxHealth;
    }
    u.sfSystems = list;
  },

  // The key system that a fighter's hit on `u` at (x, y, z) damages when the shot was not at one and struck no part: the
  // nearest still there within DS_NEAR_SYSTEM, of those with no mesh of their own to hit. Null when there is none.
  systemNear(u, x, y, z) {
    let best = null,
      near = DS_NEAR_SYSTEM;
    for (const h of u.sfSystems || []) {
      if (!h.alive || h.route !== h || u.hpColl?.some(q => q.hp === h || q.hp?.route === h)) continue;
      const p = h.worldPos(_at),
        d = Math.hypot(p.x - x, p.y - y, p.z - z);
      if (d <= near) {
        near = d;
        best = h;
      }
    }
    return best;
  },

  // The Tech 5 Starbase, with its own shields and weapons, deep in the defenders' half.
  spawnStation(st, typeName) {
    const t = db.type(typeName);
    const flank = st.index === 0 ? -1 : 1;
    const me = this.hullOf(typeName);
    const pad = Math.max(260, (me ? Math.max(me.hx, me.hy) : 0) + 120);
    const safe = this.clearOfHazards(st.anchor.x, st.anchor.y, pad, false, null, flank);
    let at = this.placeHull(typeName, safe.x, safe.y, flank);
    // If placeHull clamped back toward an edge hazard, push radially clear and keep the hull in-bounds.
    if (Math.hypot(at.x - safe.x, at.y - safe.y) > 10) {
      const pushed = this.clearOfHazards(at.x, at.y, pad, false, null, 0);
      const mx = (me?.hx || 140) + 120, my = (me?.hy || 140) + 120;
      at = {
        x: clamp(pushed.x, this.world.min.x + mx, Math.max(this.world.min.x + mx, this.world.max.x - mx)),
        y: clamp(pushed.y, this.world.min.y + my, Math.max(this.world.min.y + my, this.world.max.y - my))
      };
    }
    const u = this.world.spawn(t, st.owner, at.x, at.y, st.anchor.heading);
    if (!u || u.isSquad) return null;
    const fl = floorAt(this.world, u.x, u.y);
    if (Number.isFinite(fl)) {
      u.z = Math.max(u.z || 0, fl + (u.hitC || 0) - (u.hitZ || 0));
      u.syncObj?.();
    }
    this.widenZLeash((u.z || 0) + (u.hitZ || 0) + (u.hitC || 0), (u.z || 0) + (u.hitZ || 0) - (u.hitC || 0));
    u.sfRole = 'station';
    // No garrison of its own: the defenders are the battle order the mode sets up (its squadrons and cruisers), so a
    // mod's Starbase launches no patrol craft of its own.
    u.noGarrison = true;
    noReinforcements(u);
    return u;
  },

  deepStrikeSides() {
    let atk = null,
      def = null;
    for (const st of this.teamState.values()) {
      if (st.attacking) atk = st;
      else def = st;
    }
    return { atk, def };
  },

  // Where a side's bomber strike jumps in: with its squadrons, but within DS_STRIKE_FROM of its first target (on the line
  // from there to where it would have been, at the same height).
  strikePoint(st) {
    const p = this.wavePoint(st),
      t = this.deepStrikeShips().find(live) || this.deepStrikeSides().def?.target;
    // (a raid over land places its own arrivals)
    if (!t || this.world.sfLand) return p;
    const d = Math.hypot(p.x - t.x, p.y - t.y);
    if (!(d > DS_STRIKE_FROM)) return p;
    const k = DS_STRIKE_FROM / d;
    return { ...p, ...this.clearPoint(t.x + (p.x - t.x) * k, t.y + (p.y - t.y) * k, Math.atan2(t.y - p.y, t.x - p.x)) };
  },

  // How hard a hit on `target` lands (sim.js damage): the objective takes a strike's torpedoes by strikeHit. The target
  // and its cruisers take any other fighter's hits at DS_PILOT_SCALE (a transport, at its own shares), and their own
  // guns hit fighters at DS_GUNS_SCALE. Fighters hit each other as usual, but a convoy strike's bombers at DS_INTERCEPT.
  deepStrikeHitScale(target, from, amount = 0, opts = null) {
    const tune = dsTune();
    const { atk, def } = this.deepStrikeSides();
    if (target.isFighter && from.isFighter) return this.variant === 'convoy' && target.sfLoad !== undefined ? dsFor(atk, 'intercept') : 1;
    if (target.isFighter && from.sfGround) return flakShare();
    if (target.isFighter && from.sfCruiser && this.variant === 'convoy') return tune.escortGuns * dsFlakFalloff(from, target);
    if (target.isFighter) {
      const guns = dsFor(atk, DS_GUNS_FIELD[this.variant]) ?? tune.gunsScale;
      return (def && (from === def.target || from.sfCruiser || from.sfTransport) ? guns : 1) * dsFlakFalloff(from, target);
    }
    if (!def || !(target === def.target || target.sfCruiser || target.sfTransport || target.sfGround)) return 1;
    // (told by its load, which stays with it: its shots may still be in flight once it has left the strike)
    if (from.sfLoad !== undefined) return this.strikeHit(target, from, amount, opts) || DS_STRIKE_GUNS;
    // A human pilot flying a bomber counts toward the strike on direct torpedo/bomb hits just as an AI strike bomber does.
    const humanLoad = opts?.blast ? 0 : this.humanBomberHitLoad(from);
    if (humanLoad > 0) {
      const k = this.strikeHit(target, from, amount, opts, humanLoad);
      if (k > 0) return k;
    }
    if (target.sfGround) return RAID.pilots;
    if (!target.sfTransport) return DS_PILOT_SCALE;
    return this.fliesBomber(from) ? DS_TRANSPORT_BOMBER : DS_TRANSPORT_PILOT;
  },

  // Per-torpedo strike share for a human-piloted bomber (equal to one AI strike bomber's sfLoadHit), or 0 otherwise.
  humanBomberHitLoad(from) {
    if (!from?.player?.human || !(from.sfPiloted || this.world.isPossessed?.(from)) || !this.fliesBomber(from)) return 0;
    const fleet = this.teamState.get(from.player.team?.id)?.fleet;
    const key = fleet?.aiBombers?.[0];
    // (the craft a strike squadron really flies: a mod's twelve-craft squadron flies at our own size, squadSizeFor)
    const type = key && db.type(key),
      members = type?.list?.('Squadron_Units') || [];
    const sqSize = (type && (squadSizeFor(type, db.type(members[0])) ?? members.length)) || 3;
    const strikeBombers = Math.max(2, sqSize * 2);
    return 1 / (strikeBombers * DS_STRIKE_HITS);
  },

  // What a torpedo of a bomber strike does to one of the phase's objectives, as a scale for its usual damage, or 0
  // when it is neither (its guns, or another ship). In phase two one that hits the target anywhere counts against the
  // key system it was sent at: the others are in the way of most shots.
  // Each bomber carries an equal share of its strike's work (`sfLoad`, of the whole strike's 1) and uses a
  // DS_STRIKE_HITS'th of it with every torpedo that hits, so a whole strike always does its DS_STRIKE share: whatever
  // it flies and however many, with shields or not, at any difficulty and against any armour. (The same torpedo does
  // up to eight times as much to one faction's cruiser as to a transport.) A bomber shot down takes the rest of its
  // share with it.
  strikeHit(target, from, amount, opts, fixedLoad = 0) {
    if ((!(from.sfLoad > 0) && !(fixedLoad > 0)) || !(amount > 0) || !/TORP|MISSILE|ROCKET|BOMB/i.test(opts?.proj?.name || '') || !this.deepStrikeShips().includes(target)) return 0;
    const w = this.world,
      systems = this.dsPhase === 2 && !target.sfTransport && !target.sfGround;
    if (systems && !opts.hp?.route?.sfObjective) {
      const open = target.sfSystems.filter(h => h.alive && h.route === h);
      if (!open.length) return 0;
      const sent = from.fstate?.aimHp;
      opts.hp = open.includes(sent) ? sent : open[0];
    }
    const hp = opts.hp && opts.hp.unit === target && !target.sfNoHp ? opts.hp.route : null,
      part = hp?.destroyable ? hp : null;
    if (part && !part.alive) return 0;
    const strike = { ...dsTune().strike, ...dsTune().attackers?.[this.deepStrikeSides().atk?.fleet?.identity]?.strike };
    let pool = part ? target.hardpoints.reduce((n, h) => n + (h.destroyable ? h.maxHealth : 0), 0) : target.maxHealth,
      share = target.sfGround ? RAID.stages[target.sfGround].strike / (raidFor(RAID.tough, this.deepStrikeSides().atk, this.deepStrikeSides().def) ?? 1) : target.sfTransport ? strike.transport : target.sfCruiser ? (this.variant === 'convoy' ? strike.escort : strike.cruiser) : strike[this.variant];
    if (systems) {
      pool = target.sfSystems.reduce((n, h) => n + h.maxHealth, 0);
      share = this.variant === 'station' && strike.stationSystems ? strike.stationSystems : strike.systems;
    }
    // (a torpedo usually goes through shields; one that does not has them to get through as well)
    const shielded = opts.shields !== false && target.shield > 0;
    if (shielded) pool += target.maxShield;
    // what it would do unscaled, as sim.js applyDamage works it out
    let does = amount * target.mods.damageTaken * w.defenseOf(target) * (pilotArmor(target, from, opts.proj, opts.damageType, shielded) ?? db.damageMod(opts.damageType, shielded ? target.shieldArmor : target.armor));
    if (from.mods && from.mods.diminish !== false && normalDamage(opts.proj)) does *= diminishingFirepower(target.lastNormalHit >= 0 ? w.time - target.lastNormalHit : 1e6);
    if (!(does > 0)) return 0;
    const load = fixedLoad > 0 ? fixedLoad : Math.min(from.sfLoad, from.sfLoadHit),
      want = Math.min(load * share * pool, shielded ? Infinity : part ? part.health : target.health);
    if (!(fixedLoad > 0)) {
      // (what a hardpoint or ship about to go does not need is kept for the next; a sliver is let go)
      from.sfLoad -= Math.max(want / (share * pool), load * 0.05);
      if (from.sfLoad < from.sfLoadHit * 0.02) from.sfLoad = 0;
    }
    opts.sfStrike = true; // (sim.js applyDamage: none of it goes to the ship's power)
    return want / does;
  },

  // Whether a craft is one of its side's bombers, as the Hangar lists them (so a mod's are too).
  fliesBomber(u) {
    const fleet = this.teamState.get(u.player?.team?.id)?.fleet,
      key = (u.squad?.type || u.type)?.name;
    return !!fleet && (fleet.aiBombers.includes(key) || fleet.roster.some(r => r.key === key && r.kind === 'bomber'));
  },

  // A unit has died in a Deep Strike: the target's loss ends it, and attacking fighters cost tickets, two for a human
  // pilot's own craft and DS_SQUAD_TICKETS a squadron for the AI's (its share for each craft, the fractions carried).
  deepStrikeKill(u, vicSt) {
    if (!vicSt) return;
    if (u.sfTransport) {
      this.holdConvoy(vicSt);
      if (!vicSt.target) this.declareVictory(this.otherTeam(vicSt));
      return;
    }
    if (u === vicSt.target) {
      this.declareVictory(this.otherTeam(vicSt));
      return;
    }
    if (!vicSt.attacking || !u.isFighter) return;
    // (a craft a person flies costs what an AI's does)
    // The squadron's full size: its type's list of craft (its `fighters` loses each one as it dies).
    const sq = u.squad?.isSquad ? u.squad : null;
    const size = sq ? Math.max(sq.members?.length || sq.type?.list?.('Squadron_Units')?.length || 0, sq.fighters.filter(f => f !== u).length + 1) : 1;
    this.ticketDebt += DS_SQUAD_TICKETS / Math.max(1, size);
    const whole = Math.floor(this.ticketDebt + 1e-9);
    if (whole > 0) {
      this.ticketDebt -= whole;
      this.spendTickets(whole);
    }
  },

  // A bomber strike is over: its bombers jump out. They cost no tickets.
  withdrawStrike(units) {
    for (const u of units) {
      if (u.dead || u.hyper) continue;
      u.sfEventBomber = false;
      this.world.startHyperOut(u);
    }
  },

  spendTickets(n) {
    const { atk, def } = this.deepStrikeSides();
    this.tickets = Math.max(0, this.tickets - n);
    const max = dsMaxTickets(this.variant, atk, def);
    if (def && this.tickets <= Math.round(max * 0.2) && !this.victoryNearFired.has('tickets')) {
      this.victoryNearFired.add('tickets');
      this.world.onEvent('sfVictoryNear', { teamId: def.team.id });
    }
    if (def && this.tickets <= 0) this.declareVictory(def);
  },

  // What this stage is counted in: how many of its cruisers, escorts, systems or transports there were, and how many
  // are lost. Null for a target's last stage, which goes by its hull.
  stageCount() {
    const def = this.deepStrikeSides().def,
      t = def?.target;
    const of = all => ({ lost: all.filter(c => !live(c)).length, total: all.length });
    if (!t) return null;
    if (this.variant === 'ground') return this.dsPhase < 3 ? of(def.ground[this.dsPhase]) : null;
    if (this.dsPhase === 1) return of((this.dsCruisers ||= (this.variant === 'convoy' ? def.escorts : def.frigates).filter(c => c?.sfCruiser)));
    if (this.variant === 'convoy') {
      const all = def.transports || [];
      return of(this.dsPhase === 2 ? all.slice(-(all.length - DS_FRONT)) : all.slice(0, DS_FRONT));
    }
    if (this.dsPhase !== 2) return null;
    const sys = t.sfSystems || [];
    return { lost: sys.filter(h => !h.alive).length, total: sys.length };
  },

  // How far the current phase's objective is done, 0 to 1.
  // (On a page that joined the battle, a ship already gone is null in these lists.)
  phaseProgress() {
    const def = this.deepStrikeSides().def,
      t = def?.target;
    if (!t) return 0;
    const n = this.stageCount();
    if (n) return n.total ? n.lost / n.total : 1;
    return t.dead ? 1 : Math.max(0, Math.min(1, 1 - (t.health / t.maxHealth - DS_LAST_HULL) / (1 - DS_LAST_HULL)));
  },

  updateDeepStrike(dt) {
    const { atk, def } = this.deepStrikeSides();
    if (!def || !atk) return;
    this.advanceCourse(dt);
    // Strike bombers that have done their part jump out.
    if (this.activeEvent?.kind === 'bomber_raid') this.withdrawStrike(this.activeEvent.units.filter(u => u.sfEventBomber && !(u.sfLoad > 0)));
    if (this.dsPhase === 3 && this.deepStrikeBeaten(def.target)) {
      this.declareVictory(atk);
      return;
    }
    if (this.dsPhase < 3 && this.phaseProgress() >= 1) {
      this.advancePhase(atk, def);
      return;
    }
    this.phaseTimer = Math.max(0, this.phaseTimer - dt);
    if (this.dsPhase === 3 && !this.alerted && this.phaseTimer <= DS_ALERT) {
      this.alerted = true;
      const { alert, defAlert = alert } = TARGETS[this.variant];
      this.world.onEvent('sfPhaseBanner', {
        kind: 'deep_strike_alert',
        attackerTeamId: atk.team.id,
        atkTitle: `${DS_ALERT} SECONDS LEFT`,
        atkSubtitle: alert,
        defTitle: `${DS_ALERT} SECONDS LEFT`,
        defSubtitle: defAlert
      });
    }
    if (this.phaseTimer > 0) return;
    if (this.dsPhase === 3) {
      // Out of time on the last phase: the Flagship or the convoy jumps away, or the Starbase's reinforcements arrive.
      if (this.variant !== 'station' && this.variant !== 'ground') this.endReason = 'escaped';
      this.declareVictory(def);
      return;
    }
    // A phase missed: tickets lost, and its clock starts again.
    this.dsMissed++;
    this.phaseTimer = DS_RETRY_TIME;
    this.world.onEvent('sfPhaseBanner', {
      kind: 'deep_strike_missed',
      attackerTeamId: atk.team.id,
      atkTitle: 'OUT OF TIME',
      atkSubtitle: `LOST ${this.missCost()} TICKETS · ${this.stageText().atk.goal}`,
      defTitle: 'THE ATTACKERS RAN OUT OF TIME',
      defSubtitle: `THEY LOST ${this.missCost()} TICKETS · ${this.stageText().def.goal}`
    });
    this.spendTickets(this.missCost());
  },

  phaseTimes() {
    return this.variant === 'ground' ? RAID.time : DS_PHASE_TIME;
  },

  missCost() {
    return this.variant === 'ground' ? RAID.miss : DS_MISS;
  },

  // The words for this stage of the raid (or another), for each side.
  stageText(p = this.dsPhase) {
    return STAGES[this.variant]?.[p] || NO_STAGE;
  },

  advancePhase(atk, def) {
    this.dsPhase++;
    this.phaseTimer = this.phaseTimes()[this.dsPhase];
    this.tickets += DS_PHASE_BONUS;
    const t = def.target;
    if (this.variant === 'convoy') this.holdConvoy(def);
    else if (this.variant === 'ground') this.holdGround(def);
    else if (t) {
      t.sfHullFloor = this.dsPhase >= 3 ? DS_LAST_HULL : DS_FLOOR[this.dsPhase];
      // In the last phase every hit is on its hull, wherever it lands.
      if (this.dsPhase >= 3) t.sfNoHp = true;
    }
    const text = this.stageText();
    this.world.onEvent('sfPhaseBanner', {
      kind: 'deep_strike_phase',
      attackerTeamId: atk.team.id,
      atkTitle: text.atk.title,
      atkSubtitle: `${text.atk.sub} · +${DS_PHASE_BONUS} TICKETS`,
      defTitle: text.def.title,
      defSubtitle: text.def.sub
    });
  },

  // (Of a convoy, only the last transport left counts: its hull floor is what stops it short.)
  deepStrikeBeaten(t) {
    if (t?.sfTransport && !(t.sfHullFloor > 0)) return false;
    return !!t && (t.dead || t.health <= t.maxHealth * DS_LAST_HULL + 1e-6);
  },

  deepStrikeBanner() {
    const { atk, def } = this.deepStrikeSides();
    if (!atk || !def) return;
    const text = this.stageText(1);
    this.world.onEvent('sfPhaseBanner', {
      kind: 'deep_strike',
      attackerTeamId: atk.team.id,
      atkTitle: text.atk.title,
      atkSubtitle: `${text.atk.sub} · ${this.tickets} TICKETS`,
      defTitle: text.def.title,
      defSubtitle: `${text.def.sub} · UNLIMITED LAUNCHES`
    });
  },

  // The Deep Strike part of the HUD state: tickets, what each side has to do, the count and clock for it, and the target's hull (a
  // convoy's is its transports' together, shown as how many are left).
  deepStrikeHud() {
    const { atk, def } = this.deepStrikeSides();
    const ships = this.variant === 'convoy' ? def?.transports || [] : [def?.target],
      left = ships.filter(live),
      name = TARGETS[this.variant]?.name || '',
      text = this.stageText(),
      n = this.stageCount();
    const pct = left.length ? Math.round((left.reduce((n, u) => n + (u.maxHealth > 0 ? u.health / u.maxHealth : 0), 0) / ships.length) * 100) : 0;
    // (a single target held at its hull floor until this stage is done: its bar has stopped, the target's name says so,
    // and the attackers' line says what has to go first)
    const t = this.variant === 'convoy' ? null : left[0],
      held = !!t && t.sfHullFloor > DS_LAST_HULL && t.health <= t.maxHealth * t.sfHullFloor + 1;
    return {
      variant: this.variant,
      attackerIdx: atk?.index ?? 0,
      tickets: this.tickets,
      maxTickets: dsMaxTickets(this.variant, this.deepStrikeSides().atk, this.deepStrikeSides().def),
      targetPct: pct,
      targetFloor: t && t.sfHullFloor > DS_LAST_HULL ? t.sfHullFloor : 0,
      targetLabel: name,
      targetText: this.variant === 'convoy' ? `${name} ${left.length}/${ships.length} LEFT` : `${name} ${pct}%${held ? ' · HULL HOLDING' : ''}`,
      targetHeld: held,
      phase: this.dsPhase,
      objective: { atk: held && text.atk.goal ? `${text.atk.goal} FIRST` : text.atk.goal, def: text.def.goal },
      // (how many are lost; a last stage against one target goes by its hull, which the bar already shows)
      count: n?.total ? `${n.lost}/${n.total} DESTROYED` : '',
      clock: this.phaseTimer
    };
  }
};
