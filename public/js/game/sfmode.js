// The Starfighter modes' rules: Flash Action (the morale tug of war), Fleet Battle (sffleetbattle.js) and Deep Strike
// (sfdeepstrike.js). Part of the simulation, so it draws only on simRandom. In multiplayer it runs on the host's page
// alone, and joined pilots see its state through sfnet.js.
// The rules live here (phases, morale, scoring, victory, Hangar and Hero rules, HUD and scoreboard state); fleet ships
// are in sffleet.js, AI squadrons in sfai.js, and the factions' fleets in sfstats.js.

import { sfModeArea, sfModeKey, sfSquadsPerSide } from './sfmodes.js';
import { db } from '../gamedata.js';
import { simRandom } from './simrandom.js';
import { displayName, seconds } from './sfnotices.js';
import { HYPER, LOGIC_FPS } from './sim.js';
import { gunsVsFighter, shipHitLimit, strayCapVsFighter } from './sfshipguns.js';
import { isGun } from './sfheat.js';
// (a mod's proton rockets are torpedoes here too)
const ORDNANCE = /TORPEDO|MISSILE|BOMB|ROCKET/i;
import { squadSizeFor, starfighterProfileForType } from './sfdefs.js';
import { spreadSquad } from './sfsquadlayout.js';
import { fleetMethods, sfFleetSpan, DS_LAUNCH_FIGHTER_GAP, LAUNCH_FIGHTER_GAP } from './sffleet.js';

// How far above and below the battle's middle craft may fly in Flash Action, Deep Strike and the other modes, at least.
const SF_ZROOM = 1600;
import { aiMethods } from './sfai.js';
import { FLY_IN, RAID, landRaidMethods, tendBase } from './sflandraid.js';
import { deepStrikeMethods, DS_STRIKE_EVERY, DS_STRIKE_HOLD, DS_STRIKE_TIME } from './sfdeepstrike.js';
import { bf2Methods, BF2_TICKETS, OPENING_AFTER } from './sffleetbattle.js';
import { academyMethods } from './sfacademy.js';
import { endingMethods } from './sfending.js';
import { wreckMethods } from './sfwrecks.js';
import { pushMethods } from './sfpush.js';
import { corvetteMethods } from './sfcorvette.js';
import {
  HERO_COOLDOWN_S,
  RESPAWN_DELAY_BASE,
  RESPAWN_DELAY_NO_HANGAR,
  SPAWN_PROTECT_AFTER_JUMP,
  callsignAt,
  callsignsForFaction,
  fleetForFaction,
  rosterForFaction,
  normalizeSquadStats,
  SF_FACTIONS
} from './sfstats.js';

export * from './sfstats.js';

// Flash Action: the whole battle's clock. When it runs out the side that has taken more of the other's fleet wins.
export const FA_MATCH_TIME = 1200;
export const BF2_MATCH_TIME = 1200; // a Fleet Battle's clock: tickets normally end it long before

// The scoreboard's order, the same in every mode and on every page. Highest score first (every BP earned: kills,
// assists, ships, hardpoints and objectives, spent BP included). Ties go to more kills, then more assists, then fewer
// deaths, then whoever reached the score first, then a pilot over an AI pilot, then seat order. No two rows tie.
export function rankRows(rows) {
  return rows.sort(
    (a, b) =>
      b.score - a.score ||
      b.kills - a.kills ||
      b.assists - a.assists ||
      a.deaths - b.deaths ||
      a.scoreAt - b.scoreAt ||
      (b.human ? 1 : 0) - (a.human ? 1 : 0) ||
      a.id - b.id
  );
}
// Morale a Flash Action side gains for each kind of kill (a human pilot's craft counts the same as an AI's).
const FA_MORALE = { fighter: 8, bomber: 10, streak: 4 };
// The bar starts level at every stage and whenever the offense changes hands, so ground lost in one stage does not make
// the next harder to hold. The side on offense can build up this much of it at most, enough to hold off a few kills: the
// defenders take the offense back at FA_FLIP on their side (the far end of the bar as drawn: sftopbar.js), so they never
// need more than this and FA_FLIP to reach it.
export const FA_LEAD = 30;
export const FA_FLIP = 70;
// During an offense the defending side's lost AI squadrons come back this many at a time (the attackers' one), and its
// fighter kills move the bar this many times as far, so the side that opens on offense does not simply keep it.
export const FA_DEFEND_WAVE = 2;
export const FA_DEFEND_MORALE = 1.5;
// Why a side wins Flash Action on time (flashTimeLead's steps, in order), as this pilot's side reads it when it is
// the side that wins, and when the other side is.
const TIME_LEAD_WHY = [
  ['MORE OF THEIR FLEET DESTROYED', 'MORE OF OUR FLEET DESTROYED'],
  ['THEIR FLAGSHIP MORE DAMAGED', 'OUR FLAGSHIP MORE DAMAGED'],
  ['AHEAD ON MORALE', 'AHEAD ON MORALE'],
  ['MORE KILLS', 'MORE KILLS'],
  ['HIGHER SCORE', 'HIGHER SCORE'],
  ['FEWER PILOTS LOST', 'FEWER PILOTS LOST'],
  ['LEVEL, WE DEFENDED LAST', 'LEVEL, THEY DEFENDED LAST']
];
// Flash Action shows who wins on time in the battle clock's last this many seconds.
const TIME_LEAD_SHOWN = 60;
// How long the dogfight after a stalled attack lasts (seconds).
export const FA_STALL_DOGFIGHT = 45;
// A pilot who hit something in the last this many seconds before it died gets an assist, worth this many BP.
const ASSIST_WINDOW = 10;
const ASSIST_BP = 30;
// A pilot's third kill inside this many seconds is a streak.
const STREAK_WINDOW = 25;
// Morale for wearing down a Flash Action target, per whole hull of it (so a frigate taken from full to nothing is +45).
const DAMAGE_MORALE = { flagship: 70, frigate: 45, escort: 25 };
// The opening: the cameras watch the fleets arrive (sfcinema.js), and the pilots' own jump waits it out. Its length is
// each mode's `opening` (MODE_RULES).
// In Flash Action the Hangar ships come in this far into it, one side's a moment after the other's. A pilot's own jump
// starts OPENING_RIDE before its end: they ride the tunnel in as the cameras let go.
const OPENING_HANGARS = [0.2, 0.7],
  OPENING_RIDE = 2.5;

// What each mode does differently. Everything the modes share reads these through `this.rules`; what only one mode has
// is in that mode's own methods, called from its hooks here. A hook takes the mode (StarfighterMode) first.
//   opening          seconds of opening cutscene; openingWave is how many AI squadrons each side opens with, and
//                    openingWaveAt how far into it they start to jump in (s; from its start unless given)
//   phase, phaseTime the phase a battle starts in, and its clock (seconds; 0 for none)
//   matchTime        the battle's clock (seconds; 0 for none), and timeWinner who wins when it runs out
//   waveEvery        seconds between checks for AI squadrons to replace, and waveMost how many come in at once;
//                    defendWaveMost how many come in at once for the side defending against an offense (Flash Action:
//                    the defenders' reinforcements arrive faster, so the side that opens on offense does not keep it)
//   launchGap        how far from enemy fighters squadrons try to jump in
//   strikes          whether there are bomber strikes; strikeTime is how long one lasts and strikeHold the longest a
//                    commander may hold one back. strikeSteady: their timer never waits for the last one to be over.
//                    strikeLeaves: one that runs out of time jumps out
//   strikeVsShips    how much harder a strike's bombers hit ships (0: not this way; Deep Strike's do set shares instead)
//   shipVsShip       ships' fire on each other (so fighters and bombers decide the battle)
//   setPieceVsFighter a set piece's fire on fighters
//   shipRepair       whether ships mend each other or themselves (in Deep Strike a tender would undo a third to two
//                    thirds of the attackers' work, and Humanity's Retaliation's UNSC Starbase all of it)
//   spreadFire       whether set pieces keep their big guns for ships, and spread them over several
//   blockedLooksAgain whether a ship's gun with a hull in its way looks for another target at once
//   shipLaserSize    how big ships' laser bolts are drawn (smaller where the crossfire is dense)
//   canRearm         whether pilots can repair and re-arm
//   hangarMatters    whether losing the Flagship's hangar slows its side's respawns
//   holdsFormation   whether its ships hold a formation (false: they fly lanes), and creeps whether they close slowly
//                    and their corvettes orbit
//   shipMarkers      whether frigates and capital ships are marked as objectives
//   state, side      what only this mode keeps, as a battle starts: the mode's own fields, and each side's
// Hooks: setup (the fleets), launch (as the battle goes live), launched (once every side is in), step (each step; the
// battle may end in it), afterKill (as a unit is lost; the same), hitScale (more on how hard a hit lands), timeWinner,
// launchPoint and wavePoint (where a pilot's and an AI squadron jump in), heroMoment (whether a Tactical commander's
// pilots buy Heroes now) and ending.
export const MODE_RULES = {
  flash_action: {
    opening: 7,
    openingWave: free => free,
    phase: 'dogfight',
    phaseTime: 120,
    matchTime: FA_MATCH_TIME,
    waveEvery: 18,
    waveMost: 1,
    defendWaveMost: FA_DEFEND_WAVE,
    launchGap: LAUNCH_FIGHTER_GAP,
    strikes: true,
    strikeTime: 85,
    strikeHold: Infinity,
    strikeSteady: false,
    strikeLeaves: false,
    strikeVsShips: 1.85,
    shipVsShip: 0.12,
    setPieceVsFighter: 1,
    shipRepair: true,
    spreadFire: false,
    blockedLooksAgain: false,
    shipLaserSize: 1,
    canRearm: true,
    hangarMatters: true,
    holdsFormation: true,
    creeps: true,
    shipMarkers: true,
    state: () => ({}),
    side: () => ({
      corvetteRespawnTimer: 75,
      flagEscortRespawns: 0, // corvettes sent to a Flagship under attack
      heightSeq: -1 // the last of FLASH_HEIGHTS used
    }),
    setup: m => m.setupFlashAction(),
    step: (m, dt) => m.updateFlashAction(dt),
    timeWinner: (m, a, b) => m.flashTimeWinner(a, b),
    launchPoint: (m, st) => m.stagePoint(st),
    wavePoint: (m, st) => m.wavePoint(st),
    heroMoment: (m, st) => m.flashHeroMoment(st),
    ending: (m, E, out, winSt, loseSt) => m.endReason === 'time' && m.retreatEnding(E, out, loseSt)
  },
  bf2_fleet_battle: {
    opening: 9,
    openingWave: () => 8,
    openingWaveAt: 3.2, // (its first big ships come out into empty space)
    phase: 'assault',
    phaseTime: 0,
    matchTime: BF2_MATCH_TIME,
    waveEvery: 7,
    waveMost: 3,
    launchGap: LAUNCH_FIGHTER_GAP,
    strikes: false,
    strikeTime: 85,
    strikeHold: Infinity,
    strikeSteady: false,
    strikeLeaves: false,
    strikeVsShips: 1.85,
    shipVsShip: 0.05,
    setPieceVsFighter: 0.38,
    shipRepair: true,
    spreadFire: true,
    blockedLooksAgain: false,
    shipLaserSize: 0.85,
    canRearm: false,
    hangarMatters: true,
    holdsFormation: false,
    creeps: true,
    shipMarkers: false,
    state: () => ({
      story: null, // the fleet's scene being played, and when the next is due
      storyAt: 0,
      storySeq: 0,
      scenesLost: 0,
      pushAt: 0, // from when this battle's corvette push may be played (0: none), and the one under way (sfpush.js)
      pushNow: null,
      lossSide: 0, // the side whose ship the next scene loses
      lossPlan: [], // the ships still to be lost, in order: { side, kind } (sffleetbattle.js)
      lossDue: 0, // when the next of them falls due
      bf2Tickets: 0, // each side's tickets at the start
      relief: null,
      nextDepart: 0,
      nextArrive: 0,
      corvetteTimer: 50,
      corvetteSide: 0,
      flakTimer: 1.2,
      lastTicketsTo: null, // the side the last tickets went to (bf2TimeWinner)
      bf2Area: null, // where the lanes are, how far up and down the ships and the pilots reach, and the Hangars' place
      bf2Reach: 0,
      bf2Clearance: 0,
      bf2Launched: false,
      bf2ArrivedBy: 0 // when the last command ship is out of its jump
    }),
    side: () => ({
      tickets: 0,
      ticketDebt: 0, // the part of a ticket its losses have come to
      lanes: [],
      roamers: [],
      roamerTimer: 0,
      sectorSeq: 0,
      waveZSeq: 0
    }),
    setup: m => m.setupBf2FleetBattle(),
    launch: m => m.bf2Launch(),
    step: (m, dt) => m.updateBf2(dt),
    afterKill: (m, u, vicSt) => m.bf2Kill(u, vicSt),
    timeWinner: (m, a, b) => m.bf2TimeWinner(a, b),
    launchPoint: (m, st) => m.bf2LaunchPoint(st, null, null, true),
    wavePoint: (m, st, near, height) => m.bf2LaunchPoint(st, near, height),
    heroMoment: (m, st) => m.bf2HeroMoment(st),
    ending: (m, E, out, winSt, loseSt) => m.fleetEnding(E, out, loseSt, winSt)
  },
  deep_strike: {
    opening: 8,
    openingWave: () => 2,
    phase: 'assault',
    phaseTime: 0,
    matchTime: 0,
    waveEvery: 18,
    waveMost: 1,
    launchGap: DS_LAUNCH_FIGHTER_GAP,
    strikes: true,
    strikeTime: DS_STRIKE_TIME,
    strikeHold: DS_STRIKE_HOLD,
    strikeSteady: true,
    strikeLeaves: true,
    strikeVsShips: 0,
    shipVsShip: 0.12,
    setPieceVsFighter: 1,
    shipRepair: false,
    spreadFire: false,
    blockedLooksAgain: true,
    shipLaserSize: 1,
    canRearm: false,
    hangarMatters: false,
    holdsFormation: true,
    creeps: false,
    shipMarkers: true,
    state: () => ({
      variant: null, // 'capital', 'station' or 'convoy'
      tickets: 0, // the attackers'
      ticketDebt: 0,
      dsPhase: 1,
      dsMissed: 0,
      alerted: false,
      dsCruisers: null, // the first phase's objectives
      dsCourse: null, // a moving target's course, and where a convoy jumps out
      jumpPoint: null,
      dsReveal: null, // what each side can see round the target, and at a Starbase's ending
      dsEndReveal: null
    }),
    side: () => ({
      attacking: false,
      target: null,
      transports: [],
      dsLead: null, // how its anchors keep up with a moving target
      dsBack: null
    }),
    setup: m => m.setupDeepStrike(m.options),
    launched: m => m.deepStrikeBanner(),
    step: (m, dt) => m.updateDeepStrike(dt),
    afterKill: (m, u, vicSt) => m.deepStrikeKill(u, vicSt),
    hitScale: (m, target, from, amount, opts) => m.deepStrikeHitScale(target, from, amount, opts),
    launchPoint: (m, st) => m.stagePoint(st),
    wavePoint: (m, st) => m.wavePoint(st),
    strikePoint: (m, st) => (m.world.sfLand ? m.landLaunch(st, RAID.strikeFrom) : m.strikePoint(st)),
    heroMoment: (m, st) => m.deepStrikeHeroMoment(st),
    ending: (m, E, out, winSt, loseSt) => m.strikeEnding(E, out, winSt, loseSt)
  },
  // The lessons (sfacademy.js): the Hangar ship arrives, then the pilot beside it. No AI squadrons, strikes or
  // clock; the pilot's page runs the lessons and ends the battle when they are done.
  flight_academy: {
    opening: 6,
    openingWave: () => 0,
    phase: 'assault',
    phaseTime: 0,
    matchTime: 0,
    waveEvery: Infinity,
    waveMost: 0,
    launchGap: LAUNCH_FIGHTER_GAP,
    strikes: false,
    strikeTime: 85,
    strikeHold: Infinity,
    strikeSteady: false,
    strikeLeaves: false,
    strikeVsShips: 0,
    shipVsShip: 0,
    setPieceVsFighter: 0,
    shipRepair: false,
    spreadFire: false,
    blockedLooksAgain: false,
    shipLaserSize: 1,
    canRearm: true,
    hangarMatters: false,
    holdsFormation: false,
    creeps: false,
    shipMarkers: false,
    // (no AI squadron is ever due, and the pilot launches as soon as the battle starts)
    state: () => ({ fighterWaveTimer: Infinity, preMatchTimer: 0.5, academySide: 0, academyDrone: null, academyFoe: null, academyWingsFree: false }),
    side: () => ({}),
    setup: m => m.setupFlightAcademy(),
    step: m => m.academyStep(),
    launchPoint: (m, st) => m.stagePoint(st),
    wavePoint: (m, st) => m.stagePoint(st),
    heroMoment: () => false,
    ending: (m, E, out) => m.academyEnding(E, out)
  }
};

export class StarfighterMode {
  // `options`: Deep Strike's { attackerTeam: 0 | 1, variant: 'capital' | 'station' | 'convoy' } (the variant is rolled when not set).
  constructor(world, kind = 'bf2_fleet_battle', options = null) {
    this.world = world;
    // (the modes' craft fly with the flight AI, which a plain RTS battle has off: sim.js World)
    world.fotgAI = true;
    // (fought over a land map's ground: sfland.js)
    world.sfLand = world.map?.sfLand || null;
    this.kind = sfModeKey(kind) || 'bf2_fleet_battle';
    this.options = options || {};
    // (Deep Strike on a large map is fought in the middle of it: its edges are the battle's, here and on joined pages)
    const area = sfModeArea(this.kind, world.min, world.max);
    world.min = area.min;
    world.max = area.max;
    this.started = false;
    this.matchLive = false; // false through the Hangar countdown: no waves, and every pick is held until it ends
    this.preMatchTimer = 10.0;
    this.preMatchWait = 0; // pilots still loading, whom a host-run battle holds that countdown for (sfnet.js)
    this.time = 0;

    // Per-team state (indexed by team.id for the 2 active combat teams)
    this.teams = [];
    this.teamState = new Map();
    // Per-player state (BP, active squad, respawn timer, kill/objective stats)
    this.playerState = new Map();

    // Flash Action's tug-of-war
    this.phase = this.rules.phase;
    this.morale = 0; // -100 (team 1 offense) .. +100 (team 0 offense)
    this.attackerTeamIdx = -1; // the side on offense in Flash Action (it stays set through a dogfight that follows)
    this.offenseRound = 0; // Increments every phase flip to progressively tighten timers so matches never stall
    this.phaseTimer = this.rules.phaseTime; // (Flash Action's pushes get shorter as it goes on: beginOffense)
    this.cutsceneTimer = 0;
    this.cutsceneInfo = null;
    this.victoryNearFired = new Set();

    // Bomber Strike events (Flash Action's side on offense, Deep Strike's attackers)
    this.eventTimer = 45;
    this.activeEvent = null; // { kind, attackerTeamId, units, expiresAt }

    // AI wave timers (regular AI spawns are fighters/interceptors only; bombers are special high-impact events.)
    this.fighterWaveTimer = 4;
    this.aiOrderTimer = 1.5;
    Object.assign(this, this.rules.state());
  }

  // This mode's row of MODE_RULES (a getter: it is not part of the battle's state).
  get rules() {
    return MODE_RULES[this.kind];
  }

  init() {
    if (this.started) return;
    this.started = true;
    const w = this.world;

    // Identify the two opposing combat teams
    const activeTeams = w.teams.filter(t => !t.mapSide && w.players.some(p => p.id >= 0 && p.team === t));
    this.teams = activeTeams.slice(0, 2);
    if (this.teams.length < 2) return;
    // Room to fight above and below the battle's middle (a Fleet Battle works out its own from its stacked ships): the
    // leashes are never narrower than SF_ZROOM, and widen further for any ship that reaches beyond (widenZLeash).
    if (this.kind !== 'bf2_fleet_battle') {
      this.zLeashHalf = w.sfLand ? w.sfLand.ceiling : SF_ZROOM;
      this.applyZLeash();
    }

    // Remove all vanilla skirmish starbases, build pads, turrets, mining asteroids, merchant docks, sensor nodes, and neutral structures.
    // Keep only visual environmental props (Nebulas, Ion Storms, Asteroid Fields).
    for (const u of [...w.units]) {
      if (u.dead) continue;
      if (u.type && (u.type.bool('Is_Nebula') || u.type.bool('Is_Ion_Storm') || u.type.bool('Is_Asteroid_Field'))) continue;
      u.dead = true;
      w.removeUnit(u);
    }
    for (const sq of [...w.squads]) {
      if (sq.dead) continue;
      for (const f of sq.fighters) {
        f.dead = true;
        w.removeUnit(f);
      }
      sq.dead = true;
    }

    // The two fleets' anchors, from the map's bounds: far enough apart that each side's ships sit deep in its own half.
    const cx = (w.min.x + w.max.x) * 0.5;
    const cy = (w.min.y + w.max.y) * 0.5;
    const halfW = (w.max.x - w.min.x) * 0.5;
    const spanX = sfFleetSpan(w);
    const hangarSpanX = Math.min(halfW - 200, spanX * 1.12);
    const matchDiff = w.players.find(p => !p.human && p.difficulty)?.difficulty || 'medium';

    for (let i = 0; i < this.teams.length; i++) {
      const team = this.teams[i];
      const sign = i === 0 ? -1 : 1;
      const anchor = { x: cx + sign * spanX, y: cy, heading: i === 0 ? 0 : Math.PI };
      const midAnchor = { x: cx + sign * spanX * 0.68, y: cy, heading: i === 0 ? 0 : Math.PI };
      const stageAnchor = { x: cx + sign * hangarSpanX, y: cy, heading: i === 0 ? 0 : Math.PI };
      const facName = team.factionName || team.faction || w.players.find(p => p.team === team)?.factionName || 'Rebel';
      const PlayerCtor = w.players[0]?.constructor;
      const baseP = w.players.find(p => p.team === team);
      const teamHumans = w.players.filter(p => p.team === team && p.human);
      const existingBots = w.players.filter(p => p.team === team && !p.human && p.id >= 0);
      const aiPilots = [...existingBots];
      const names = callsignsForFaction(facName);
      // Fill each team's roster (humans + named AI pilots) to one pilot a squadron, so the scoreboard ranks all pilots,
      // AI pilots earn BP for Heroes, and a player joining takes an AI pilot's seat.
      const targetTeamSize = sfSquadsPerSide(this.kind, this.options);
      let nameIdx = 0;
      // The battle's own AI player keeps its seat but flies under a callsign, not its lobby name ("Bot 1").
      for (const p of existingBots) if (/^Bot \d+$/.test(p.name || '')) p.name = callsignAt(names, nameIdx++);
      while (teamHumans.length + aiPilots.length < targetTeamSize && PlayerCtor) {
        const nextId = w.players.reduce((m, p) => Math.max(m, p.id), -1) + 1;
        const botName = callsignAt(names, nameIdx++);
        const botP = w.addPlayer(
          new PlayerCtor(nextId, team, {
            human: false,
            credits: 0,
            color: baseP?.color,
            difficulty: matchDiff,
            name: botName
          })
        );
        aiPilots.push(botP);
      }
      // The side's fleet (capital ships, strikes, AI waves) answers to a commander who is never a pilot's seat, so every
      // squadron can be flown by a player and no human ends up owning the fleet.
      let aiOwner = null;
      if (PlayerCtor) {
        const cmdId = w.players.reduce((m, p) => Math.max(m, p.id), -1) + 1;
        aiOwner = w.addPlayer(new PlayerCtor(cmdId, team, { human: false, credits: 0, color: baseP?.color, difficulty: matchDiff, name: 'Fleet Command' }));
        aiOwner.sfCommander = true;
      }
      aiOwner = aiOwner || aiPilots[0] || baseP;
      const fleet = fleetForFaction(facName);
      this.teamState.set(team.id, {
        index: i,
        team,
        owner: aiOwner,
        aiPilots,
        aiWaveSeq: 0,
        fleet,
        anchor,
        midAnchor,
        stageAnchor,
        score: 0,
        tier: 0, // Flash Action: 0=none, 1=light frigates, 2=heavy frigates, 3=flagship
        hangarShip: null,
        flagship: null,
        capitals: [], // Fleet Battle: the side's capital ships cruising in their lanes
        frigates: [],
        escorts: [],
        raider: null,
        heroActives: [],
        heroCooldown: 0,
        aiFighters: [],
        aiBombers: [],
        launchSeq: 0,
        ...this.rules.side()
      });
      team.station = null;
    }

    for (const p of w.players) {
      if (p.id < 0 || p.sfCommander) continue;
      this.playerState.set(p.id, {
        player: p,
        bp: 0,
        score: 0, // every BP earned this battle, spent or not: what the scoreboard ranks by (rankRows)
        scoreAt: 0, // when the score last went up, for the tie-break
        capDmgAccum: 0,
        rearmAccum: 0,
        kills: 0,
        assists: 0,
        deaths: 0,
        hardpoints: 0,
        squad: null,
        respawnTimer: 0,
        needsPick: !!p.human,
        lastShipKey: null
      });
    }

    this.rules.setup(this);
  }

  // The pre-match Hangar timer has run out (or a test starts the battle): everything jumps in together. A Fleet
  // Battle's fleets, the opening AI squadrons, and every pilot in the squadron they picked in the Hangar (or the last
  // one they flew, or the first on the list, if they picked none).
  beginLiveBattle() {
    if (this.matchLive) return;
    this.matchLive = true;
    this.preMatchTimer = 0;
    const R = this.rules;
    R.launch?.(this);
    // (a Fleet Battle's opening lasts until the fleets it watches are in, sffleetbattle.js bf2Launch; a part of Flight
    // Academy with no target ship has none)
    const open = this.world.sfNoOpening || (this.academyPart && !this.academyPart.ship) ? 0 : Math.max(R.opening, this.bf2ArrivedBy ? this.bf2ArrivedBy - this.world.time + OPENING_AFTER : 0);
    this.openingUntil = this.world.time + open;
    // Flash Action's Hangar ships have waited in hyperspace through the Hangar (sffleet.js): now they come in.
    for (const st of this.teamState.values()) {
      const hs = st.hangarShip;
      if (hs?.hyper && !hs.hyper.out) hs.hyper.holdUntil = this.world.time + (OPENING_HANGARS[st.index] ?? 0) * Math.min(1, open);
    }
    for (const st of this.teamState.values()) {
      // All opening squadrons jump in via hyperspace so the battle feels like both forces arriving. A Flash Action side
      // opens with every AI seat filled, so its dogfight is a full one from the start.
      const humans = [...this.playerState.values()].filter(x => x.player.human && x.player.team === st.team).length;
      this.spawnAiWave(st, false, R.openingWave(this.aiSquadsWanted(st, humans)), null, open > 0 ? R.openingWaveAt || 0 : 0);
    }
    for (const ps of this.playerState.values()) {
      if (!ps.player.human || ps.player.left || (ps.squad && !ps.squad.dead)) continue;
      const st = this.teamState.get(ps.player.team?.id);
      if (!st) continue;
      // Only a pilot who picked a craft in the Hangar jumps in now; the others stay in the Hangar until they pick one.
      // (a pick can fail by now, as when two pilots of a side both picked its one Hero: that pilot stays and picks again)
      const key = ps.queuedShip;
      ps.queuedShip = null;
      if (key) this.spawnPlayerSquadron(ps.player, key);
    }
    R.launched?.(this);
    if (open > 0) this.world.onEvent('sfOpening', { duration: open, kind: this.kind, variant: this.variant || null, commandIds: this.bf2CommandIds || [] });
  }

  // Called by lockstep command `sfSpawn` (or directly in SP) when a human player picks a squadron from the Hangar Picker.
  spawnPlayerSquadron(player, shipKey) {
    if (!player || this.world.winner) return { ok: false, why: 'Battle ended' };
    const ps = this.playerState.get(player.id);
    const st = this.teamState.get(player.team?.id);
    if (!ps || !st) return { ok: false, why: 'Invalid player' };
    if (ps.respawnTimer > 0) return { ok: false, why: 'Not ready to launch yet' };
    if (ps.squad && !ps.squad.dead) return { ok: false, why: 'Squadron still active' };

    const roster = rosterForFaction(st.team.factionName || st.team.faction || player.factionName);
    const entry = roster.find(r => r.key === shipKey);
    if (!entry) return { ok: false, why: 'Ship unavailable' };

    const humansOnTeam = [...this.playerState.values()].filter(x => x.player.human && x.player.team === st.team).length;
    const maxHeroes = humansOnTeam >= 4 ? 2 : 1;
    st.heroActives = st.heroActives.filter(h => h && !h.dead && (!h.isSquad || h.fighters.some(f => !f.dead)));
    // Elite and Hero craft both cost Battle Points; only Heroes have a team limit and cooldown.
    if (entry.bp > 0 && ps.bp < entry.bp) return { ok: false, why: `Needs ${entry.bp} BP` };
    if (entry.hero) {
      if (st.heroActives.length >= maxHeroes) return { ok: false, why: maxHeroes > 1 ? 'Your team already has two Heroes out' : 'Your team already has a Hero out' };
      if (st.heroCooldown > 0) return { ok: false, why: `Hero ready in ${seconds(st.heroCooldown).toLowerCase()}` };
    }

    const t = db.type(entry.key);
    if (!t) return { ok: false, why: 'Craft not found' };

    // Before the pre-match timer runs out a pick is only remembered: every pilot jumps in together when it does.
    if (!this.matchLive && this.preMatchTimer > 0) {
      ps.queuedShip = entry.key;
      return { ok: true, queued: true };
    }

    // Pilots jump in clear of enemies and of their own fleet's hulls (sffleet.js).
    const at = this.launchPoint(st);
    const sq = this.world.spawn(t, player, at.x, at.y, at.heading);
    if (!sq) return { ok: false, why: 'Launch failed' };
    normalizeSquadStats(sq, !!entry.hero);
    spreadSquad(sq);

    // A pilot's jump waits out the opening, so they come in as it ends.
    const hold = Math.max(0, (this.openingUntil || 0) - OPENING_RIDE - this.world.time);
    // Spawn protection: the whole jump plus 4.5s of flight after it (firing ends it early, see sim.js).
    const protectUntil = this.world.time + hold + (this.world.sfLand ? FLY_IN : HYPER.frames / LOGIC_FPS) + SPAWN_PROTECT_AFTER_JUMP;
    // (Some squadrons stack their craft one above another: they keep their heights round their leader's.)
    const crew = sq.isSquad ? sq.fighters : [sq],
      z0 = crew[0].slot?.z || 0;
    for (const f of crew) {
      f.spawnProtectUntil = protectUntil;
      f.z = at.z + (f.slot?.z || 0) - z0;
    }

    // Use EaW's native hyperspace jump-in so the player's camera rides their squadron out of hyperspace into battle.
    this.jumpIn(sq, { now: true, hold });

    if (entry.bp > 0) ps.bp = Math.max(0, ps.bp - entry.bp);
    if (entry.hero) st.heroActives.push(sq);
    sq.sfPlayerOwner = player.id;
    ps.squad = sq;
    ps.needsPick = false;
    ps.lastShipKey = entry.key;

    this.world.onEvent('sfPlayerSpawned', { player, squad: sq, entry });
    if (entry.hero) {
      const name = String(entry.name || entry.key).toUpperCase();
      this.world.onEvent('sfPhaseBanner', {
        kind: 'hero_arrival',
        heroKey: entry.key,
        pilotId: player.id,
        attackerTeamId: st.team.id,
        atkTitle: 'FRIENDLY HERO ARRIVED',
        atkSubtitle: name,
        defTitle: 'ENEMY HERO ARRIVED',
        defSubtitle: name
      });
    }
    return { ok: true, squad: sq };
  }

  onPlayerLeft(player) {
    if (!player) return;
    const ps = this.playerState.get(player.id);
    if (ps) {
      ps.squad = null;
      ps.needsPick = false;
    }
    const st = this.teamState.get(player.team?.id);
    // (a hero the pilot flew flies on for the side, and still counts against its Heroes until it is shot down)
    if (st) st.heroActives = st.heroActives.filter(h => h && !h.dead);
  }

  // BP to spend, and the same to the score that ranks the pilot.
  earn(ps, amount) {
    if (!(amount > 0)) return;
    ps.bp += amount;
    ps.score = (ps.score || 0) + amount;
    ps.scoreAt = this.time;
  }

  awardBP(player, amount, reason = '') {
    if (!player) return;
    const ps = this.playerState.get(player.id);
    if (!ps) return;
    this.earn(ps, amount);
    if (player.human) this.world.onEvent('sfScore', { player, bp: amount, totalBp: ps.bp, reason });
  }

  // How much of a hit lands, in this mode (World.damage).
  damageScale(target, amount, opts) {
    const from = opts?.from;
    if (!from) return 1;
    const R = this.rules;
    let k = 1;
    // A strike's bombers' torpedoes and missiles hit ships harder (the Protect/Intercept objective), weighted so each
    // faction's strike lands about as hard (sfstats.js strikeWeight); their guns hit as any craft's do. A Deep
    // Strike strike's torpedoes do set shares of their objective instead (sfdeepstrike.js strikeHit).
    if (R.strikeVsShips && !target.isFighter && from.sfEventBomber && ORDNANCE.test(opts.proj?.name || '')) k *= R.strikeVsShips * (from.sfStrikeWeight || 1);
    // Deep Strike: the bomber strikes do the real damage to the target and its cruisers, pilots' guns much less, and
    // their guns go a little easier on fighters.
    if (R.hitScale && (!target.isFighter !== !from.isFighter || target.sfLoad !== undefined)) k *= R.hitScale(this, target, from, amount, opts);
    // Fleets trade volleys without melting each other: starfighters and bombers decide the objectives.
    if (!target.isFighter && !from.isFighter) k *= R.shipVsShip;
    // Fleet Battle's set pieces go easier on fighters, so the corvettes are the real anti-fighter threat.
    if (target.isFighter && from.sfSetPiece) k *= R.setPieceVsFighter;
    // A stray hit from a ship gun that cannot aim at craft lands no harder than the ship's heaviest gun that can.
    if (target.isFighter && !from.isFighter) {
      const cap = strayCapVsFighter(this.world, from, target, opts.proj, amount);
      if (cap > 0) k *= cap / amount;
    }
    // Each game's ships are about as dangerous to fighters as others of their class (sfshipguns.js).
    if (target.isFighter && !from.isFighter && isGun(opts.proj)) k *= gunsVsFighter(from);
    if (target.isFighter && !from.isFighter) k *= shipHitLimit(target, opts.proj, opts.damageType, amount * k);
    return k;
  }

  onCapitalDamaged(victim, attacker, amount) {
    // (once the battle is won nothing more is scored: the ending is only to be watched)
    if (!this.started || this.world.winner || !victim || victim.isFighter || victim.sfInvincible || !(amount > 0)) return;
    const victimTeam = victim.player?.team;
    const atkPlayer = attacker?.player || (attacker?.team ? attacker : null);
    if (!victimTeam || !atkPlayer?.team || atkPlayer.team === victimTeam) return;
    const ps = this.playerState.get(atkPlayer.id);
    if (ps) {
      ps.capDmgAccum = (ps.capDmgAccum || 0) + amount;
      const bpGain = Math.floor(ps.capDmgAccum / 25);
      if (bpGain > 0) {
        ps.capDmgAccum -= bpGain * 25;
        this.earn(ps, bpGain);
      }
    }
    // Flash Action: wearing down the ships of the side under attack moves morale, so an attack that is hurting the
    // enemy fleet holds its push even before anything breaks.
    const per = DAMAGE_MORALE[victim.sfRole];
    if (this.kind === 'flash_action' && this.phase !== 'dogfight' && per && victim.maxHealth > 0) {
      const atkSt = this.teamState.get(atkPlayer.team.id);
      if (atkSt && atkSt.index === this.attackerTeamIdx) this.shiftMorale(atkSt.index, (Math.min(amount, victim.maxHealth) / victim.maxHealth) * per);
    }
    // Fire one-shot "Victory Near" voice cue when an enemy Flagship drops below 30% hull.
    if (victim.sfRole === 'flagship' && victim.maxHealth > 0 && victim.health / victim.maxHealth < 0.3) {
      const key = `flag_${victimTeam.id}`;
      if (!this.victoryNearFired.has(key)) {
        this.victoryNearFired.add(key);
        this.world.onEvent('sfVictoryNear', { teamId: atkPlayer.team.id });
      }
    }
  }

  onHardpointDestroyed(hp, attacker) {
    if (!this.started || this.world.winner || !hp?.unit || !attacker) return;
    const victimTeam = hp.unit.player?.team;
    const atkPlayer = attacker.player || (attacker.team ? attacker : null);
    const atkTeam = atkPlayer?.team;
    if (!victimTeam || !atkTeam || victimTeam === atkTeam) return;
    const atkSt = this.teamState.get(atkTeam.id);
    if (atkPlayer) this.awardBP(atkPlayer, 100, 'HARDPOINT DESTROYED');
    const ps = atkPlayer && this.playerState.get(atkPlayer.id);
    if (ps) ps.hardpoints++;
    if (atkSt) this.shiftMorale(atkSt.index, 4);
  }

  onUnitKilled(u, attacker) {
    if (!this.started || !u || this.world.winner) return;
    const victimTeam = u.player?.team;
    const atkPlayer = attacker ? attacker.player || (attacker.team ? attacker : null) : null;
    const atkTeam = atkPlayer?.team;
    const atkSt = atkTeam && this.teamState.get(atkTeam.id);
    const vicSt = victimTeam && this.teamState.get(victimTeam.id);

    // Track Hero death -> start cooldown
    // (an AI pilot's Hero lost only holds back the AI's next one: the pilots' own slot is not theirs to cool down)
    if (vicSt && vicSt.heroActives.length) {
      const lost = vicSt.heroActives.filter(h => !(h && !h.dead && (!h.isSquad || h.fighters.some(f => !f.dead))));
      vicSt.heroActives = vicSt.heroActives.filter(h => !lost.includes(h));
      if (lost.some(h => h?.player?.human)) vicSt.heroCooldown = HERO_COOLDOWN_S;
      else if (lost.length) vicSt.aiHeroCooldown = HERO_COOLDOWN_S;
    }

    // Track player fighter death & squadron wipe -> trigger Killer Death Cam + Hangar Respawn Picker
    const hitFrom = u.hitFrom && atkPlayer && u.hitFrom.player === atkPlayer ? u.hitFrom : attacker;
    const killerUnit = hitFrom && hitFrom.x !== undefined && !hitFrom.dead ? hitFrom : null;
    const killerType = killerUnit && (killerUnit.squad?.type || killerUnit.type);
    const killerCraft = killerType ? displayName(killerType) : null;
    const killerPilot = killerUnit?.player && !killerUnit.player.sfCommander && killerUnit.isFighter ? killerUnit.player.name : null;
    const killerName = killerCraft ? (killerPilot ? `${killerPilot} · ${killerCraft}` : killerCraft).toUpperCase() : null;
    for (const ps of this.playerState.values()) {
      if (ps.squad && (ps.squad === u || ps.squad === u.squad)) {
        if (u.isFighter && (u.sfPiloted || !ps.squad.isSquad)) ps.deaths++;
        const alive = ps.squad.isSquad ? ps.squad.fighters.some(f => !f.dead) : !ps.squad.dead;
        if (!alive) {
          ps.squad = null;
          const hangarAlive = this.teamHangarAlive(vicSt);
          ps.respawnTimer = hangarAlive ? RESPAWN_DELAY_BASE : RESPAWN_DELAY_NO_HANGAR;
          ps.needsPick = true;
          this.world.onEvent('sfSquadWiped', { player: ps.player, respawnTimer: ps.respawnTimer, killer: killerUnit, killerName });
        }
      }
    }

    // An AI pilot dies as a pilot does: when the craft leading its squadron is lost (a wingman lost is not a death).
    if (u.isFighter && u.player && !u.player.human && (!u.squad?.isSquad || u.sfLed)) {
      const vicPs = this.playerState.get(u.player.id);
      if (vicPs) vicPs.deaths++;
    }

    this.rules.afterKill?.(this, u, vicSt);
    if (this.world.winner) return;

    if (!atkSt || !vicSt || atkSt === vicSt) {
      // Still check flagship death even on self-destruct/collision
      if (vicSt && u === vicSt.flagship) this.declareVictory(this.otherTeam(vicSt));
      return;
    }

    // Battle Points to human and AI pilots alike (a human's kill shows in the feed; AI pilots spend theirs on Elite
    // craft and Heroes), and in Flash Action the kill's morale.
    if (u.isFighter) {
      // Only a bomber of a strike event is an intercept; any other bomber is a kill like a fighter.
      const intercept = !!u.sfEventBomber;
      const bp = intercept ? 120 : 80;
      // (a fighter kill goes in the pilot's kill feed, not the objective line: noteKill says it)
      if (atkPlayer) this.awardBP(atkPlayer, bp, intercept ? 'BOMBER INTERCEPT' : '');
      this.noteKill(u, atkPlayer, intercept ? 0 : bp);
      const ps = atkPlayer && this.playerState.get(atkPlayer.id);
      if (ps) ps.kills++;
      let gain = intercept ? FA_MORALE.bomber : FA_MORALE.fighter;
      // Scale non-strike fighter morale by squadron size (5-ship reference) so 7-ship TIE/Vulture wings do not feed
      // extra morale per squadron lost compared to 5-ship flights.
      if (!intercept && this.kind === 'flash_action' && u.squad?.isSquad) {
        const raw = u.squad.members?.length || u.squad.type?.list?.('Squadron_Units')?.length || 5;
        const size = Math.max(3, Math.min(7, Math.max(raw, (u.squad.fighters?.length || 0))));
        gain *= 5 / size;
      }
      // A pilot's third kill in a short time is a streak, worth a little more.
      if (ps && this.kind === 'flash_action') {
        ps.recentKills = (ps.recentKills || []).filter(t => this.time - t < STREAK_WINDOW);
        ps.recentKills.push(this.time);
        if (ps.recentKills.length >= 3) {
          gain += FA_MORALE.streak;
          ps.recentKills = [];
        }
      }
      if (this.kind === 'flash_action' && this.phase !== 'dogfight' && this.attackerTeamIdx >= 0 && atkSt.index !== this.attackerTeamIdx) gain *= FA_DEFEND_MORALE;
      this.shiftMorale(atkSt.index, gain);
    } else if (u.sfRole === 'escort' || u.sfRole === 'raider') {
      if (atkPlayer) this.awardBP(atkPlayer, 180, u.sfCruiser ? 'ESCORT DESTROYED' : 'CORVETTE DESTROYED');
      this.noteKill(u, atkPlayer, 0);
      this.shiftMorale(atkSt.index, u.sfRole === 'raider' ? 22 : 14);
    } else if (u.sfTransport) {
      if (atkPlayer) this.awardBP(atkPlayer, 250, 'TRANSPORT DESTROYED');
      this.noteKill(u, atkPlayer, 0);
    } else if (u.sfRole === 'frigate') {
      if (atkPlayer) this.awardBP(atkPlayer, 250, u.sfCruiser ? 'CRUISER DESTROYED' : 'FRIGATE DESTROYED');
      this.noteKill(u, atkPlayer, 0);
      this.shiftMorale(atkSt.index, 18);
      this.checkFleetBattleTierAdvance(vicSt, atkSt);
    } else if (u.sfRole === 'capital') {
      if (atkPlayer) this.awardBP(atkPlayer, 350, 'CAPITAL SHIP DESTROYED');
      this.noteKill(u, atkPlayer, 0);
    } else if (u.sfRole === 'flagship') {
      if (atkPlayer) this.awardBP(atkPlayer, 500, 'FLAGSHIP DESTROYED');
      this.declareVictory(atkSt);
    }
  }

  // The battle's clock has run out: who wins.
  timeWinner() {
    const [a, b] = this.teams.map(t => this.teamState.get(t.id));
    return this.rules.timeWinner(this, a, b);
  }

  // Flash Action's: the side that has broken more of the other's tiers wins, then the one whose
  // enemy Flagship is worse hurt, then the one morale favours, then the one with more kills, then the higher total
  // score, then the one that lost fewer pilots, then the side defending at the end (in a dogfight, the side that
  // defended last; at the very start, the first side).
  flashTimeWinner(a, b) {
    return this.flashTimeLead(a, b).st;
  }

  // The side flashTimeWinner gives, and which of its steps decided it (TIME_LEAD_WHY).
  flashTimeLead(a, b) {
    // How far a side has got into the other's fleet: the tiers the other has had to send, less one still standing.
    const taken = en => Math.max(0, (en.tier || 0) - ((en.tier >= 3 ? en.flagship && !en.flagship.dead : en.frigates.some(f => f && !f.dead)) ? 1 : 0));
    const hurt = en => (en.flagship && !en.flagship.dead && en.flagship.maxHealth > 0 ? 1 - en.flagship.health / en.flagship.maxHealth : 0);
    const sum = (st, k) => [...this.playerState.values()].filter(ps => ps.player.team === st.team).reduce((n, ps) => n + (ps[k] || 0), 0);
    const holding = st => (this.attackerTeamIdx === 0 || this.attackerTeamIdx === 1 ? st.index !== this.attackerTeamIdx : st.index === 0);
    const score = [
      [taken(b), taken(a)],
      [hurt(b), hurt(a)],
      [this.morale, -this.morale],
      [sum(a, 'kills'), sum(b, 'kills')],
      [sum(a, 'score'), sum(b, 'score')],
      [sum(b, 'deaths'), sum(a, 'deaths')],
      [holding(a) ? 1 : 0, holding(b) ? 1 : 0]
    ];
    for (let i = 0; i < score.length; i++) {
      const [x, y] = score[i];
      if (Math.abs(x - y) > 1e-6) return { st: x > y ? a : b, why: i };
    }
    return { st: a, why: score.length - 1 };
  }

  // Flash Action's last minute, under the top bar: who wins if the clock runs out now, and why.
  flashTimeLeadText(mySt) {
    const [a, b] = this.teams.map(t => this.teamState.get(t.id));
    if (!a || !b || !mySt) return null;
    const { st, why } = this.flashTimeLead(a, b),
      we = st === mySt;
    return `${we ? 'WE' : 'THEY'} WIN ON TIME · ${TIME_LEAD_WHY[why][we ? 0 : 1]}`;
  }

  // The enemy ships and craft that are `player`'s side's objective now (Cycle Targets): in Deep Strike the attackers'
  // ships of the phase; elsewhere the enemy's corvettes, Flash Action's raider, frigates and capital ships where they are
  // marked, and its Flagship (or Starbase); and the craft of an enemy bomber strike.
  objectiveUnits(player) {
    const mySt = player && this.teamState.get(player.team?.id),
      enSt = mySt && this.otherTeam(mySt);
    if (!enSt) return [];
    const out = [];
    if (this.kind === 'deep_strike') {
      if (this.deepStrikeSides().def === enSt) out.push(...this.deepStrikeShips());
    } else {
      out.push(...enSt.escorts);
      if (this.kind === 'flash_action') out.push(enSt.raider);
      if (this.rules.shipMarkers) out.push(...enSt.frigates, ...enSt.capitals);
      out.push(enSt.flagship && !enSt.flagship.dead ? enSt.flagship : enSt.target);
    }
    const ev = this.activeEvent;
    if (ev && ev.attackerTeamId !== mySt.team.id) for (const u of ev.units) out.push(...(u?.isSquad ? u.fighters : [u]));
    return out.filter(u => u && !u.dead);
  }

  // A side's name as players know it: its faction row's (the Confederacy, not the engine's REBEL).
  sideName(st) {
    return st?.fleet?.short || st?.fleet?.label || st?.team?.factionName || st?.team?.faction || 'Fleet';
  }

  // The kill feed: the pilot who made a kill is told so quietly ("KILL · TIE FIGHTER +80"), and so is every other
  // pilot of that side who hit it in the last ASSIST_WINDOW seconds ("ASSIST", worth ASSIST_BP).
  noteKill(u, atkPlayer, bp) {
    const name = displayName(u.type);
    // (no points here: the reward line has told the killer already, so only the assists are left to say)
    if (atkPlayer?.human && bp) this.world.onEvent('sfKillNote', { player: atkPlayer, kind: 'kill', name, bp });
    if (!u.sfHitBy) return;
    for (const [id, at] of u.sfHitBy) {
      if (id === atkPlayer?.id || this.world.time - at > ASSIST_WINDOW) continue;
      const ps = this.playerState.get(id);
      if (!ps || ps.player.team === u.player?.team) continue;
      ps.assists = (ps.assists || 0) + 1;
      this.earn(ps, ASSIST_BP);
      this.world.onEvent('sfKillNote', { player: ps.player, kind: 'assist', name, bp: ASSIST_BP });
    }
  }

  // Where a side's pilots repair and re-arm: its Hangar ship, else its Flagship, else its launch point. There is
  // nowhere to in a Fleet Battle or a Deep Strike: a pilot makes their ordnance last until they are shot down.
  homeOf(st) {
    if (!this.rules.canRearm) return null;
    return [st.hangarShip, st.flagship].find(u => u && !u.dead) || st.stageAnchor;
  }

  // How many AI squadrons side `st` flies with `humans` pilots of its own: one for each seat they leave, except that a
  // side whose faction row asks for it (`evenCraft`, sffactions.js) and whose AI squadrons are bigger than the other's
  // flies fewer of them: that share of the way to as many craft as the other in a Fleet Battle, all the way in a Deep
  // Strike (squadron sizes stay as each game has them).
  aiSquadsWanted(st, humans) {
    const want = Math.max(0, sfSquadsPerSide(this.kind, this.options) - humans);
    const even = this.kind === 'deep_strike' ? +(st.fleet?.evenCraft > 0) : this.kind === 'bf2_fleet_battle' ? st.fleet?.evenCraft : 0;
    if (!(even > 0)) return want;
    if (st.evenShare === undefined) {
      const size = side => {
        const list = side?.fleet?.aiFighters || [];
        // (the craft a squadron of each really flies: sfdefs.js squadSizeFor, once its profile is known)
        const n = list.map(k => {
          const t = db.type(k),
            members = t?.list?.('Squadron_Units') || [];
          if (!t) return 1;
          starfighterProfileForType(t);
          return squadSizeFor(t, db.type(members[0])) ?? (members.length || 1);
        });
        return n.length ? n.reduce((a, b) => a + b, 0) / n.length : 1;
      };
      const mine = size(st),
        theirs = size(this.otherTeam(st));
      st.evenShare = mine > theirs ? 1 - even * (1 - theirs / mine) : 1;
    }
    return Math.round(want * st.evenShare);
  }

  otherTeam(st) {
    for (const o of this.teamState.values()) if (o !== st) return o;
    return null;
  }

  teamHangarAlive(st) {
    // Deep Strike's defenders respawn at full pace whatever happens to the target's hangar.
    if (!this.rules.hangarMatters || !st || !st.flagship || st.flagship.dead) return true;
    const hangars = (st.flagship.hardpoints || []).filter(h => /HANGAR|FIGHTER/i.test(h.kind || h.def?.name || ''));
    return !hangars.length || hangars.some(h => h.alive);
  }

  declareVictory(winSt) {
    if (!winSt || this.world.winner) return;
    const loseSt = this.otherTeam(winSt);
    if (loseSt) loseSt.team.defeated = true;
    this.world.winner = winSt.team;
    this.world.onEvent('sfEndCutscene', { winnerTeamId: winSt.team.id, ...this.beginEnding(winSt, loseSt) });
    this.world.onEvent('gameover', { winner: winSt.team });
  }

  // Flash Action morale: team 0 pushes toward +100, team 1 toward -100. A dogfight goes to the side that reaches 100;
  // during an offense the defenders take it back at FA_FLIP (their end of the bar as drawn).
  shiftMorale(teamIdx, amount) {
    if (this.kind !== 'flash_action' || this.world.winner) return;
    const sign = teamIdx === 0 ? 1 : -1;
    this.morale = Math.max(-100, Math.min(100, this.morale + sign * amount));
    if (this.phase !== 'dogfight') this.morale = this.attackerTeamIdx === 0 ? Math.min(FA_LEAD, this.morale) : Math.max(-FA_LEAD, this.morale);
    if (this.phase === 'dogfight') {
      if (this.morale >= 100) this.beginOffense(0);
      else if (this.morale <= -100) this.beginOffense(1);
    } else if (this.attackerTeamIdx === 0 && this.morale <= -FA_FLIP) {
      this.beginOffense(1);
    } else if (this.attackerTeamIdx === 1 && this.morale >= FA_FLIP) {
      this.beginOffense(0);
    }
  }

  // Who takes the offense when a dogfight's time runs out: the side ahead on morale; level, the side that was not just
  // attacking, and in the opening the side whose pilots have scored more (then the first side).
  dogfightWinner() {
    if (this.morale > 0) return 0;
    if (this.morale < 0) return 1;
    if (this.attackerTeamIdx >= 0) return 1 - this.attackerTeamIdx;
    const score = i => [...this.playerState.values()].filter(ps => ps.player.team === this.teams[i]).reduce((n, ps) => n + (ps.score || 0), 0);
    return score(1) > score(0) ? 1 : 0;
  }

  // The attack has run out of time: a short dogfight, at level morale, for the next offense. The attackers' bomber
  // strike ends with their attack.
  stallOffense() {
    const atkSt = this.teams[this.attackerTeamIdx] && this.teamState.get(this.teams[this.attackerTeamIdx].id);
    if (!atkSt) return;
    if (this.activeEvent?.kind === 'bomber_raid' && this.activeEvent.attackerTeamId === atkSt.team.id) {
      this.withdrawStrike(atkSt.aiBombers.flatMap(sq => (!sq || sq.dead ? [] : sq.isSquad ? [...sq.fighters] : [sq])));
      atkSt.aiBombers = [];
      this.activeEvent = null;
    }
    this.phase = 'dogfight';
    this.morale = 0;
    this.phaseTimer = FA_STALL_DOGFIGHT;
    this.world.onEvent('sfPhaseBanner', {
      attackerTeamId: atkSt.team.id,
      atkTitle: 'OUR ATTACK HAS STALLED',
      atkSubtitle: 'WIN THE DOGFIGHT TO TAKE THE OFFENSE',
      defTitle: 'THEIR ATTACK HAS STALLED',
      defSubtitle: 'WIN THE DOGFIGHT TO TAKE THE OFFENSE'
    });
  }

  beginOffense(atkIdx) {
    const atkSt = this.teams[atkIdx] && this.teamState.get(this.teams[atkIdx].id);
    const defSt = this.teams[1 - atkIdx] && this.teamState.get(this.teams[1 - atkIdx].id);
    if (!atkSt || !defSt) return;
    // The other side's bomber strike ends with its offense: its bombers jump out.
    if (this.activeEvent?.kind === 'bomber_raid' && this.activeEvent.attackerTeamId !== atkSt.team.id) {
      this.withdrawStrike(defSt.aiBombers.flatMap(sq => (!sq || sq.dead ? [] : sq.isSquad ? [...sq.fighters] : [sq])));
      defSt.aiBombers = [];
      this.activeEvent = null;
    }
    this.attackerTeamIdx = atkIdx;
    this.offenseRound++;
    this.morale = 0;
    this.eventTimer = this.time > 600 ? 25 : 35; // Guarantee 1st Bomber Strike arrives promptly into each offense push

    // Spawn offensive Raider Escort for attackers if missing
    if (!atkSt.raider || atkSt.raider.dead) {
      const dir = atkSt.index === 0 ? 1 : -1;
      atkSt.raider = this.spawnCapital(
        atkSt.owner,
        atkSt.fleet.raider,
        atkSt.midAnchor.x + dir * 160,
        atkSt.midAnchor.y,
        atkSt.anchor.heading,
        0.85,
        'raider',
        true
      );
    }

    // Check if defenders need their next reinforcement tier jumped in.
    const hasLiveFrigates = defSt.frigates.some(f => f && !f.dead);
    const hasLiveFlagship = !!(defSt.flagship && !defSt.flagship.dead);
    let warped = false;
    if (defSt.tier === 0) {
      this.warpInDefenseTier(defSt, 1);
      warped = true;
    } else if (defSt.tier === 1 && !hasLiveFrigates) {
      this.warpInDefenseTier(defSt, 2);
      warped = true;
    } else if (defSt.tier === 2 && !hasLiveFrigates && !hasLiveFlagship) {
      this.warpInDefenseTier(defSt, 3);
      warped = true;
    }

    this.phase = defSt.tier >= 3 ? 'flagship' : defSt.tier === 2 ? 'heavy_frigates' : 'light_frigates';
    // Scale offense timers progressively shorter as phases go on (-20s per push after round 2) so matches never drag forever.
    const decay = Math.max(0, this.offenseRound - 2) * 20;
    this.phaseTimer = defSt.tier >= 3 ? Math.max(120, 240 - decay) : Math.max(90, 210 - decay);
    if (!warped) {
      this.world.onEvent('sfPhaseBanner', {
        attackerTeamId: atkSt.team.id,
        atkTitle: 'WE HAVE THE OFFENSE',
        atkSubtitle: this.phase === 'flagship' ? 'DESTROY THE FLAGSHIP' : this.phase === 'heavy_frigates' ? 'DESTROY THE HEAVY FRIGATES' : 'DESTROY THE LIGHT FRIGATES',
        defTitle: 'THEY HAVE THE OFFENSE',
        defSubtitle: this.phase === 'flagship' ? 'PROTECT THE FLAGSHIP' : this.phase === 'heavy_frigates' ? 'PROTECT THE HEAVY FRIGATES' : 'PROTECT THE LIGHT FRIGATES'
      });
    }
  }

  checkFleetBattleTierAdvance(defSt, atkSt) {
    if (this.kind !== 'flash_action' || this.world.winner) return;
    // only jump in the next enemy tier immediately if atkSt is actively ON OFFENSE.
    // If defenders finish off a weakened enemy frigate while on defense, the next tier waits until they flip back to offense.
    // Nor in the dogfight after a stalled attack: beginOffense sends it when the dogfight is won.
    if (atkSt.index !== this.attackerTeamIdx || this.phase === 'dogfight') return;
    const aliveFrigates = defSt.frigates.some(f => f && !f.dead);
    if (aliveFrigates) return;
    if (defSt.tier === 1) {
      this.warpInDefenseTier(defSt, 2);
      this.phase = 'heavy_frigates';
      this.morale = 0;
      this.phaseTimer = Math.max(90, 210 - Math.max(0, this.offenseRound - 2) * 20);
    } else if (defSt.tier === 2) {
      this.warpInDefenseTier(defSt, 3);
      this.phase = 'flagship';
      this.morale = 0;
      this.phaseTimer = Math.max(120, 240 - Math.max(0, this.offenseRound - 2) * 20);
    }
  }

  // Flash Action's phase clock: a dogfight's end gives one side the offense. An attack that runs out of time stalls,
  // and a short dogfight decides who attacks next.
  updateFlashAction(dt) {
    if (!(this.phaseTimer > 0)) return;
    this.phaseTimer = Math.max(0, this.phaseTimer - dt);
    if (this.phaseTimer > 0) return;
    if (this.phase === 'dogfight') this.beginOffense(this.dogfightWinner());
    else this.stallOffense();
  }

  // Puts each person's name on the craft they fly (sfFlier), for their teammates' HUDs (sfhud.js), and takes it off a
  // craft no one flies now. Every few steps: a handover to a wingman shows within a fraction of a second.
  markFliers() {
    const w = this.world;
    if (w.netCopy || (this.flierAt || 0) > this.time) return;
    this.flierAt = this.time + 0.25;
    const want = new Map();
    for (const [pid, eid] of w.possessedByPlayer || []) {
      if (!eid) continue;
      const p = w.players.find(q => q.id === pid);
      if (p?.human && p.name) want.set(eid, p.name);
    }
    const had = (this.fliers ||= new Set());
    for (const u of had) if (u.dead || want.get(u.id) !== u.sfFlier) (u.sfFlier = undefined), had.delete(u);
    if (!want.size) return;
    for (const u of w.units) {
      const name = want.get(u.id);
      if (name !== undefined && u.sfFlier !== name) {
        u.sfFlier = name;
        had.add(u);
      }
    }
  }

  update(dt) {
    if (!this.started) return;
    if (this.world.sfLand) tendBase(this.world);
    if (this.world.winner) return this.updateEnding(dt);
    // 10s Pre-Match Hangar Lobby countdown before battle goes live (or early launch in SP)
    if (!this.matchLive) {
      if (this.preMatchTimer > 0 && !this.preMatchWait) this.preMatchTimer = Math.max(0, this.preMatchTimer - dt);
      if (this.rules.holdsFormation) this.holdFleetFormation();
      if (this.preMatchTimer > 0) return;
      this.beginLiveBattle();
    }
    this.time += dt;
    const R = this.rules;
    if (R.matchTime && this.time >= R.matchTime) {
      this.endReason = 'time';
      this.declareVictory(this.timeWinner());
      return;
    }
    R.step(this, dt);
    if (this.world.winner) return;
    this.markFliers();
    if (this.cutsceneTimer > 0) {
      this.cutsceneTimer = Math.max(0, this.cutsceneTimer - dt);
      if (this.cutsceneTimer <= 0) this.cutsceneInfo = null;
    }

    // Tick player respawn timers & Hangar repair/re-arm (gradual re-arm after 5s out of combat)
    for (const ps of this.playerState.values()) {
      if (ps.respawnTimer > 0) ps.respawnTimer = Math.max(0, ps.respawnTimer - dt);
      const st = this.teamState.get(ps.player.team?.id);
      if (ps.squad && !ps.squad.dead && st) {
        const lead = ps.squad.isSquad ? ps.squad.fighters.find(f => !f.dead) : ps.squad;
        const home = this.homeOf(st);
        const outOfCombat = this.world.time - (lead?.lastHitTime ?? -99) >= 5.0;
        if (lead && home && outOfCombat && (home.type ? this.hullGap(lead, home) < 300 : Math.hypot(lead.x - home.x, lead.y - home.y) < 300)) {
          lead.sfRepairing = true;
          lead.health = Math.min(lead.maxHealth, lead.health + lead.maxHealth * 0.14 * dt);
          if (lead.maxShield > 0) lead.shield = Math.min(lead.maxShield, lead.shield + lead.maxShield * 0.2 * dt);
          const prof = starfighterProfileForType(lead.type);
          const capMax = prof.torpMax || 0;
          if (capMax > 0) {
            const rate = prof.ordnanceKind === 'missile' ? 2.0 : 1.0;
            ps.rearmAccum = (ps.rearmAccum || 0) + rate * dt;
            const add = Math.floor(ps.rearmAccum);
            if (add > 0) {
              ps.rearmAccum -= add;
              if (lead.fstate) lead.fstate.torpAmmo = Math.min(capMax, (lead.fstate.torpAmmo ?? capMax) + add);
              if (ps.squad.direct) ps.squad.direct.rearmAdd = (ps.squad.direct.rearmAdd || 0) + add;
            }
          }
        } else if (lead) {
          lead.sfRepairing = false;
          ps.rearmAccum = 0;
        }
      }
    }

    // Tick per-team Hero cooldowns and Corvette respawns
    for (const st of this.teamState.values()) {
      if (st.heroCooldown > 0) st.heroCooldown = Math.max(0, st.heroCooldown - dt);
      if (st.aiHeroCooldown > 0) st.aiHeroCooldown = Math.max(0, st.aiHeroCooldown - dt);
      st.frigates = st.frigates.filter(f => f && !f.dead);
      st.capitals = st.capitals.filter(c => c && !c.dead);
      st.escorts = st.escorts.filter(e => e && !e.dead);
      st.aiFighters = st.aiFighters.filter(sq => sq && !sq.dead);
      st.aiBombers = st.aiBombers.filter(sq => sq && !sq.dead);

      // Fleet Battle Defense Escort respawn timers (75s) when destroyed mid-phase
      if (this.kind === 'flash_action') {
        const wantEscorts = st.tier >= 3 ? 3 : st.tier >= 1 ? 1 : 0;
        // The Flagship's screen comes back once at most: a last stand can be broken.
        const spent = st.tier >= 3 && st.flagEscortRespawns >= 1;
        if (wantEscorts > 0 && !spent && st.escorts.length < wantEscorts && (st.frigates.length > 0 || (st.flagship && !st.flagship.dead))) {
          st.corvetteRespawnTimer -= dt;
          if (st.corvetteRespawnTimer <= 0) {
            st.corvetteRespawnTimer = 75;
            if (st.tier >= 3) st.flagEscortRespawns++;
            const dir = st.index === 0 ? 1 : -1;
            const base = st.tier >= 3 ? st.anchor : st.midAnchor;
            const e = this.spawnCapital(st.owner, this.pickFor(st, 'escortFrigate'), base.x + dir * 200, base.y + (simRandom() - 0.5) * 320, st.anchor.heading, st.tier >= 3 ? 0.8 : 0.9, 'escort', true);
            if (e) st.escorts.push(e);
          }
        }
      }
    }

    // Regular AI Fighter waves only (scale down AI fighters as more human pilots join).
    // Bombers are not regular spawns: they arrive as high-damage special Protect/Intercept events.
    this.fighterWaveTimer -= dt;
    if (this.fighterWaveTimer <= 0) {
      // Each side flies sfSquadsPerSide squadrons (64 Fleet Battle, or the 96, 84, 32 or 22 its set-up asks for; 10 Flash Action; 5 Deep Strike): AI squadrons fill
      // the seats human pilots leave, so a full side of players flies no AI squadrons.
      this.fighterWaveTimer = R.waveEvery * (0.7 + simRandom() * 0.6);
      for (const st of this.teamState.values()) {
        const humans = [...this.playerState.values()].filter(x => x.player.human && x.player.team === st.team).length;
        const targetAi = this.aiSquadsWanted(st, humans);
        const have = st.aiFighters.length;
        const defending = R.defendWaveMost && this.phase !== 'dogfight' && this.attackerTeamIdx >= 0 && st.index !== this.attackerTeamIdx;
        if (have < targetAi) this.spawnAiWave(st, false, Math.min(defending ? R.defendWaveMost : R.waveMost, targetAi - have));
      }
    }

    // Special Tactical Events:
    // - Fleet Battle: High-damage Bomber Strike Event every ~75s during Offense phases (Protect vs Intercept.)
    // - Deep Strike: the same for the attackers only
    if (this.activeEvent) {
      this.activeEvent.units = this.activeEvent.units.filter(u => u && !u.dead);
      const over = this.time >= this.activeEvent.expiresAt;
      if (over && R.strikeLeaves) this.withdrawStrike(this.activeEvent.units);
      if (!this.activeEvent.units.length || over) this.activeEvent = null;
    }
    // Bomber strikes: Flash Action's side on offense, or Deep Strike's attackers. A Fleet Battle has corvettes instead.
    const canRunEvent = R.strikes && this.phase !== 'dogfight' && this.attackerTeamIdx >= 0;
    // Flash Action's timer waits for the last strike to be over. Deep Strike's runs all the time, and one held back does
    // not put off the next: they are due DS_STRIKE_EVERY apart all through the raid.
    const steady = R.strikeSteady;
    if (canRunEvent && (steady || !this.activeEvent)) {
      this.eventTimer -= dt;
      if (this.eventTimer <= 0) {
        const atkSt = this.teams[this.attackerTeamIdx] && this.teamState.get(this.teams[this.attackerTeamIdx].id);
        this.strikeDueAt ??= this.time;
        // The attacking commander may hold the strike a few seconds at a time for an opening (sfai.js).
        if (this.activeEvent) this.eventTimer = 1;
        else if (atkSt && this.holdBomberStrike(atkSt)) this.eventTimer = 3;
        else {
          this.eventTimer = steady ? DS_STRIKE_EVERY - (this.time - this.strikeDueAt) : this.time > 600 ? 50 : 75;
          this.strikeDueAt = null;
          if (atkSt) this.triggerBomberStrikeEvent(atkSt);
        }
      }
    }

    // Direct AI Bomber waves with strict priority: Anti-Fighter Escorts -> Frigates -> Flagship
    // and keep Flagships / Frigates / Escorts on station so they never clump or rush to wipe each other out.
    this.aiOrderTimer -= dt;
    if (this.aiOrderTimer <= 0) {
      this.aiOrderTimer = 2.0;
      this.directAiWaves();
      if (R.holdsFormation) this.holdFleetFormation();
      else this.driveLanes();
      this.moveAnchors();
    }
  }

  getHudState(player) {
    if (!this.started || this.teams.length < 2) return null;
    const t0 = this.teamState.get(this.teams[0].id);
    const t1 = this.teamState.get(this.teams[1].id);
    const mySt = player && this.teamState.get(player.team?.id);
    const enSt = mySt && this.otherTeam(mySt);
    const ps = player && this.playerState.get(player.id);

    const objectives = [];
    const arrived = u => !!(u && !u.dead && !(u.hyper && !u.hyper.shown));
    // While a Deep Strike's key systems are the objective they are marked, and the target they are on is not.
    const systems = this.kind === 'deep_strike' && this.dsPhase === 2 ? (this.deepStrikeSides().def?.target?.sfSystems || []).filter(h => h.alive) : [];
    const mark = (u, label, color) => objectives.push({ x: u.x, y: u.y, z: u.z || 0, label, color });
    const convoy = this.variant === 'convoy' || this.variant === 'ground';
    if (this.variant === 'ground' && mySt) objectives.push(...this.groundMarks(!!enSt?.target));
    else if (convoy && mySt) {
      // The ships this phase is about, the convoy itself while they are its escorts, and where it is going.
      const foe = !!enSt?.target;
      for (const u of this.deepStrikeShips()) if (arrived(u)) mark(u, foe ? (u.sfTransport ? 'TRANSPORT' : 'ESCORT') : 'PROTECT', foe ? '#ff5a36' : '#7dff9c');
      const lead = this.deepStrikeSides().def?.target;
      if (this.dsPhase === 1 && arrived(lead)) mark(lead, 'CONVOY', foe ? '#ff9a3c' : '#7dff9c');
      if (this.jumpPoint) mark(this.jumpPoint, 'JUMP POINT', '#ffd87a');
    }
    if (enSt && !convoy) {
      for (const e of enSt.escorts)
        if (arrived(e)) objectives.push({ x: e.x, y: e.y, z: e.z || 0, label: e.sfFocus ? 'FOCUS FIRE' : 'CORVETTE', color: '#ff9a3c' });
      // A Fleet Battle's capital ships and frigates are scenery that cannot be destroyed: no markers for them.
      // Flash Action's raider: the corvette leading the push of the side on offense.
      if (this.kind === 'flash_action' && arrived(enSt.raider)) objectives.push({ x: enSt.raider.x, y: enSt.raider.y, z: enSt.raider.z || 0, label: 'RAIDER', color: '#ff9a3c' });
      if (this.rules.shipMarkers) {
        for (const f of enSt.frigates) if (arrived(f)) objectives.push({ x: f.x, y: f.y, z: f.z || 0, label: f.sfCruiser ? 'CRUISER' : 'FRIGATE', color: '#ff5a36' });
        for (const c of enSt.capitals) if (arrived(c)) objectives.push({ x: c.x, y: c.y, z: c.z || 0, label: 'CAPITAL SHIP', color: '#ff4632' });
      }
      if (arrived(enSt.flagship)) {
        objectives.push({ x: enSt.flagship.x, y: enSt.flagship.y, z: enSt.flagship.z || 0, label: 'FLAGSHIP', color: '#ff3b30' });
      } else if (arrived(enSt.target) && !systems.length) {
        objectives.push({ x: enSt.target.x, y: enSt.target.y, z: enSt.target.z || 0, label: 'STARBASE', color: '#ff3b30' });
      }
    }
    if (mySt && this.kind === 'bf2_fleet_battle') {
      for (const e of mySt.escorts) if (arrived(e) && e.sfFocus) objectives.push({ x: e.x, y: e.y, z: e.z || 0, label: 'PROTECT', color: '#5cf2ff' });
    }
    // Flash Action's side on defense: what the enemy is after.
    const defending = this.kind === 'flash_action' && mySt && this.phase !== 'dogfight' && this.attackerTeamIdx >= 0 && mySt.index !== this.attackerTeamIdx;
    if (defending) {
      for (const f of mySt.frigates) if (arrived(f)) objectives.push({ x: f.x, y: f.y, z: f.z || 0, label: 'PROTECT', color: '#7dff9c' });
      if (mySt.tier >= 3 && arrived(mySt.flagship)) objectives.push({ x: mySt.flagship.x, y: mySt.flagship.y, z: mySt.flagship.z || 0, label: 'PROTECT FLAGSHIP', color: '#7dff9c' });
    }
    if (mySt && !convoy && arrived(mySt.target)) {
      if (!systems.length) objectives.push({ x: mySt.target.x, y: mySt.target.y, z: mySt.target.z || 0, label: 'PROTECT', color: '#7dff9c' });
      for (const f of mySt.frigates) if (arrived(f) && f.sfCruiser) objectives.push({ x: f.x, y: f.y, z: f.z || 0, label: 'PROTECT', color: '#7dff9c' });
    }
    // Flight Academy: what the lessons are flown at, marked so it can be found from anywhere (sfacademy.js).
    if (this.kind === 'flight_academy') objectives.push(...this.academyMarks());
    for (const h of systems) {
      const mine = h.unit === mySt?.target;
      mark(h.worldPos({ x: 0, y: 0, z: 0 }), mine ? 'PROTECT SYSTEM' : 'SYSTEM', mine ? '#7dff9c' : '#ffb03c');
    }
    let activeEventLabel = this.activeEvent?.label || null;
    if (this.activeEvent) {
      const isFriendlyStrike = this.activeEvent.attackerTeamId === mySt?.team?.id;
      if (this.activeEvent.kind === 'bomber_raid') {
        activeEventLabel = isFriendlyStrike ? 'PROTECT FRIENDLY BOMBERS' : 'INTERCEPT ENEMY BOMBERS';
      }
      for (const u of this.activeEvent.units) {
        if (arrived(u))
          objectives.push({
            x: u.x,
            y: u.y,
            z: u.z || 0,
            label: isFriendlyStrike ? 'PROTECT' : 'INTERCEPT',
            color: isFriendlyStrike ? '#5cf2ff' : '#ff4b3e'
          });
      }
    }
    const home = mySt && this.homeOf(mySt);
    if (home) objectives.push({ x: home.x, y: home.y, z: home.z || 0, label: 'HANGAR', color: '#5cf2ff' });

    const flagshipPct = st => (st?.flagship && !st.flagship.dead && st.flagship.maxHealth > 0 ? Math.round((st.flagship.health / st.flagship.maxHealth) * 100) : st?.tier >= 3 ? 0 : 100);

    return {
      kind: this.kind,
      phase: this.phase,
      phaseTimer: this.phaseTimer,
      matchTimeLeft: this.rules.matchTime ? Math.max(0, this.rules.matchTime - this.time) : null,
      nextStep: this.kind === 'flash_action' ? this.flashNextStep(mySt, enSt) : this.kind === 'flight_academy' ? this.academyTally() : null,
      timeLead: this.kind === 'flash_action' && this.rules.matchTime && this.rules.matchTime - this.time <= TIME_LEAD_SHOWN && !this.world.winner ? this.flashTimeLeadText(mySt) : null,
      morale: this.morale,
      attackerTeamIdx: this.attackerTeamIdx,
      myTeamIdx: mySt?.index ?? 0,
      maxTickets: this.bf2Tickets || BF2_TICKETS,
      team0: { name: this.sideName(t0), score: t0.score, tickets: t0.tickets, flagshipPct: flagshipPct(t0), frigates: t0.frigates.length, escorts: t0.escorts.length, tier: t0.tier },
      team1: { name: this.sideName(t1), score: t1.score, tickets: t1.tickets, flagshipPct: flagshipPct(t1), frigates: t1.frigates.length, escorts: t1.escorts.length, tier: t1.tier },
      bp: ps?.bp ?? 0,
      kills: ps?.kills ?? 0,
      respawnTimer: ps?.respawnTimer ?? 0,
      preMatchTimer: this.matchLive ? 0 : this.preMatchTimer,
      preMatchWait: this.matchLive ? 0 : this.preMatchWait,
      canRearm: this.rules.canRearm,
      needsPick: !!ps?.needsPick,
      queuedShip: ps?.queuedShip || null,
      heroCooldown: mySt?.heroCooldown ?? 0,
      heroActive: !!(mySt && mySt.heroActives.filter(h => h && !h.dead).length >= ([...this.playerState.values()].filter(x => x.player.human && x.player.team === mySt.team).length >= 4 ? 2 : 1)),
      activeEvent: activeEventLabel,
      cutscene: this.cutsceneTimer > 0 ? this.cutsceneInfo : null,
      deepStrike: this.kind === 'deep_strike' ? this.deepStrikeHud() : null,
      objectives
    };
  }

  // Flash Action: what the player's side has to do next, in a few words.
  flashNextStep(mySt, enSt) {
    if (!mySt || !enSt) return null;
    if (this.phase === 'dogfight') return 'WIN THE DOGFIGHT TO TAKE THE OFFENSE';
    const offense = mySt.index === this.attackerTeamIdx,
      st = offense ? enSt : mySt,
      verb = offense ? 'DESTROY' : 'PROTECT';
    if (st.tier >= 3) return `${verb} THE FLAGSHIP`;
    const n = st.frigates.filter(f => f && !f.dead).length,
      what = st.tier === 2 ? 'HEAVY FRIGATE' : 'LIGHT FRIGATE';
    // (with none left, the attackers are waiting for the next ships, and the defenders need kills to turn the battle)
    if (!n) return offense ? 'PRESS THE ATTACK' : 'WIN KILLS TO TAKE THE OFFENSE';
    return n > 1 ? `${verb} ${n} ${what}S` : `${verb} THE LAST ${what}`;
  }

  getScoreboard() {
    const rows = [...this.playerState.values()]
      .map(ps => ({
        name: ps.player.name || (ps.player.human ? 'Pilot' : 'AI Pilot'),
        human: !!ps.player.human,
        teamId: ps.player.team?.id ?? 0,
        faction: this.sideName(this.teamState.get(ps.player.team?.id)) || ps.player.factionName || '',
        kills: ps.kills,
        assists: ps.assists || 0,
        deaths: ps.deaths,
        hardpoints: ps.hardpoints,
        bp: Math.floor(ps.bp),
        score: Math.floor(ps.score || 0),
        scoreAt: ps.scoreAt || 0,
        id: ps.player.id
      }));
    rankRows(rows);
    const t0 = this.teams[0] && this.teamState.get(this.teams[0].id);
    const t1 = this.teams[1] && this.teamState.get(this.teams[1].id);
    return {
      kind: this.kind,
      time: this.time,
      maxTickets: this.bf2Tickets || BF2_TICKETS,
      team0: t0 ? { name: this.sideName(t0), score: t0.score, tickets: t0.tickets, tier: t0.tier } : null,
      team1: t1 ? { name: this.sideName(t1), score: t1.score, tickets: t1.tickets, tier: t1.tier } : null,
      deepStrike: this.kind === 'deep_strike' ? this.deepStrikeHud() : null,
      rows
    };
  }
}

Object.assign(StarfighterMode.prototype, fleetMethods, aiMethods, deepStrikeMethods, bf2Methods, endingMethods, academyMethods, wreckMethods, pushMethods, corvetteMethods, landRaidMethods);
