// A pilot's battle in space on the battle thread (spacebattleworker.js): the steps of its craft, waves and crashes
// (shooterbattle.js) and the host's half of a multiplayer battle (spacehost.js), without anybody's page. The player who
// started the battle is a pilot like the others, number 0, and their page is at the other end of a line of its own
// (pilotthread.js).
import * as THREE from '../../vendor/three/build/three.module.js';
import { BayFlight } from './bayflight.js';
import { CapitalBays } from './capitalbay.js';
import { ControlRules } from './controlrules.js';
import { ControlScreens } from './controlscreens.js';
import { ForceRules } from './forcerules.js';
import { modesWith } from './gamemodes.js';
import { shareOf } from './modshare.js';
import { battlefrontResolveAllowed } from './battlefrontresolve.js';
import { RemotePilot } from './remotepilot.js';
import { rowsFrom, ScoreTally } from './scoretally.js';
import { readTold } from './settingsview.js';
import { ShooterBattle } from './shooterbattle.js';
import { SEND_EVERY, SpaceHost } from './spacehost.js';
import { SeatBoard } from './spacegunner.js';

const STARTER = 0; // the player who started the battle
const SCORES_EVERY = 30; // steps between the rows of the scoreboard
const MOST_AGO = 0.1; // seconds at the most that a shot is taken to have been fired before it is heard of
const FORWARD = new THREE.Vector3(1, 0, 0);
// What a script is asked or told by the page of the player who runs the battle, which has no script here.
const PAGE_CALLS = ['On_Quit', 'On_Deploy_Choice'];
const NOBODY = { show() {}, step() {}, dispose() {} };

// What a battle of pilots has in its world, before any ship is placed. The page does the same (main.js).
export async function readyWorld(world, setup) {
  world.forceRules = await ForceRules.of(setup);
  world.controlScreens = new ControlScreens();
  world.controlRules = new ControlRules();
  const [sized] = await modesWith('trueSizes', setup);
  if (sized) world.trueSizes = await (await import('./truesizes.js')).loadTrueSizes(sized, world);
  if ((await modesWith('pilotAbilities', setup)).length) {
    const [{ loadPilotAbilities }, { PilotAbilities }] = await Promise.all([import('./abilityfile.js'), import('./pilotabilities.js')]),
      file = await loadPilotAbilities(setup);
    if (file) world.pilotAbilities = new PilotAbilities(world, file);
  }
}

// The craft of the player who started the battle is where their page has it: its messages are never late.
class NearPilot extends RemotePilot {
  follow = Infinity;
}

class ThreadBattle extends ShooterBattle {
  constructor(game, settings) {
    super(game);
    this.cfg = settings;
    this.seats = new SeatBoard(this.world);
    this.capitalBays = new CapitalBays(game);
    this.bayFlight = new BayFlight(this.capitalBays);
  }

  // The scoreboard of a mode's own is drawn on the pages (scorescreen.js); who did what is counted here.
  async loadScores() {
    if (!(await modesWith('scoreScreen', this.game.setup)).length) return;
    this.scoreScreen = { tally: new ScoreTally(this), seats: () => this.net.seated(), next: { countVote() {}, forget() {} } };
  }

  battleStep(seconds) {
    if (this.controlRules.allows('Ship_Hangar')) this.capitalBays.update();
    super.battleStep(seconds);
  }

  // Nobody but their pages has something to say to the pilots.
  announceTo(player, text, tone, detail) {
    this.net.announce(player, text, tone, detail);
  }

  speakTo(player, occasion) {
    this.net.speak(player, occasion);
  }

  showSceneTo(player, scene) {
    this.net.showScene(player, scene);
  }

  cutSceneTo(player, shot) {
    this.net.cutScene(player, shot);
  }

  wingmanScored(peer, what, points) {
    this.net.sales.award(peer || STARTER, points, what);
  }

  wore(peer, points) {
    this.net.sales.award(peer || STARTER, points);
  }

  // Whether a player waits in this hangar for a craft of their own.
  wantsPad(hangar) {
    return [...this.net.feet.keys()].some(peer => this.net.playerOf(peer).team === hangar.team);
  }

  resolveFor(player) {
    const { game } = this;
    return !game.over && !this.world.winner && !!player && battlefrontResolveAllowed(game) && this.director.resolveSkirmish(player);
  }

  // Enemies attack the player who started the battle two at a time and weave in front of their guns, as on a page.
  evade(unit, top) {
    const pilot = this.net.remote.get(STARTER);
    if (!pilot?.me || pilot.me.dead) return null;
    const { heading, pitch = 0 } = pilot.me,
      level = Math.cos(pitch);
    _forward.set(Math.cos(heading) * level, Math.sin(heading) * level, Math.sin(pitch));
    this.q.setFromUnitVectors(FORWARD, _forward);
    const { me, ent, kind, target } = pilot;
    Object.assign(this, { me, ent, kind, target, state: 'fly' });
    try {
      return super.evade(unit, top);
    } finally {
      Object.assign(this, { me: null, ent: null, kind: null, target: null, state: 'deploy' });
    }
  }
}
const _forward = new THREE.Vector3();

// Sends to the page at the other end instead of over a network; the page passes on what is for the other players.
class PageLine {
  constructor(post) {
    this.id = STARTER;
    this.post = post;
  }

  on() {
    return () => {};
  }

  send(peer, message) {
    this.post({ k: 'pilot', to: peer, m: message });
  }

  // for what may get lost on the way to another player
  sendFast(peer, message) {
    this.post({ k: 'pilot', to: peer, m: message, fast: true });
  }
}

class ThreadHost extends SpaceHost {
  // Every page is elsewhere, also that of the player who started the battle.
  isPageless = true;
  starter = STARTER;

  constructor(game, cfg, events) {
    super(game, cfg);
    this.told = events;
    this.recent = [];
    this.crew = NOBODY;
    this.names.set(STARTER, cfg.name);
  }

  // Only for the player at this computer, whose picture is always a little behind.
  firedAgo(peer, { seen }) {
    return peer === STARTER && Number.isFinite(seen) ? Math.max(0, Math.min(MOST_AGO, this.world.time - seen)) : 0;
  }

  seatOf(peer) {
    return peer === STARTER ? this.game.human : super.seatOf(peer);
  }

  seated() {
    return [STARTER, ...[...this.peers].filter(peer => peer !== STARTER)]
      .filter(peer => this.seatOf(peer))
      .map(peer => ({ peer, name: this.peerName(peer), team: this.playerOf(peer).team }));
  }

  // The thread records every step for the page as it is (spacebattlehooks.js); only this is a pilot's battle's own.
  hookRecord() {
    const { world, told } = this,
      split = world.splitSquad;
    world.splitSquad = squad => {
      const parts = split.call(world, squad);
      if (parts?.length) told.push(['net', 'split', [squad.id, parts.map(part => [part.id, part.fighters[0]?.id || 0])]]);
      return parts;
    };
  }

  pilotFor(peer, craft) {
    return peer === STARTER ? new NearPilot(this, peer, craft) : super.pilotFor(peer, craft);
  }

  hostMessage(from, message) {
    if (from === STARTER && message?.k === 'ss-flight') this.hearFlight(message);
    else super.hostMessage(from, message);
  }

  // How the player who started the battle has set the game, which they can change while they fly.
  hearFlight({ settings, moved }) {
    if (settings) Object.assign(this.game.spaceShooter.cfg, readTold(settings));
    if (moved) this.world.forceRules.move(readTold(moved));
  }

  hearSettings(peer, settings) {
    super.hearSettings(peer, settings);
    if (peer === STARTER) this.game.ownSettings = settings;
  }

  recall(peer = STARTER) {
    if (peer === STARTER) this.session.send(peer, { k: 'ss-recall' });
    else super.recall(peer);
  }

  // The seats of the other players, which are handed out on the page.
  takeSeats(players, names) {
    this.game.setup.players = players;
    for (const [peer, name] of names) this.names.set(peer, name);
  }

  // The step the page gets, for the other players as well: they are told less often, so what happened is kept until then.
  passOn(message) {
    if (this.peers.size < 2) return;
    this.battleState.update({ ...message, units: message.units.slice(), shots: message.shots.slice() });
    this.recent.push(...message.events);
    if (this.steps % SEND_EVERY && !this.game.over) return;
    if (this.game.over && !this.endSent) {
      this.endSent = true;
      this.recent.push(['net', 'end', [this.winner ? this.winner.id : -1]]);
    }
    this.battle.publish(this.recent.splice(0));
  }

  // The connection is the page's, so nobody but the page says here that a player has left.
  drop(peer) {
    super.drop(peer);
    this.battle.forget(peer);
  }

  tellScores() {
    const board = this.game.spaceShooter.scoreScreen;
    if (!board) return;
    const message = { k: 'ss-score', r: rowsFrom(board.tally.rows(board.seats())) };
    for (const peer of this.peers) this.session.send(peer, message);
  }

  step() {
    this.tend();
    if (this.steps % SCORES_EVERY === 0) this.tellScores();
    this.steps++;
  }
}

// Says which functions of the modes are never called here. Returns the scripts that have yet to be loaded.
function warnOfPageCalls({ vm }, waiting) {
  return waiting.filter(({ name, env }) => {
    if (env === undefined) return true;
    for (const call of PAGE_CALLS)
      if (vm.defines(env, call)) console.warn(`${name}: ${call} is never called in a battle with Battle_Thread`);
    return false;
  });
}

// game: what the scripts of the thread know the battle by. pilot: what the page sent about its player (pilotthread.js).
export async function startPilotBattle(game, pilot, events, post) {
  const battle = (game.spaceShooter = new ThreadBattle(game, pilot.flight)),
    net = (battle.net = game.spaceNet = new ThreadHost(game, { role: 'host', session: new PageLine(post), name: pilot.name }, events)),
    { world } = game,
    told = world.onEvent;
  // what the scripts show goes to every page the same way
  const share = shareOf(game);
  Object.assign(game, {
    modeHud: elements => share.showHud(elements),
    modeScreen: (...screen) => share.showScreen(...screen),
    modeMessage: (...line) => share.say(...line),
    runModeInput: (...input) => game.scripts?.modes?.input(...input)
  });
  // the page hears of it from the world as well and ends the battle there
  game.gameOver = () => {
    if (game.over) return;
    game.over = true;
    battle.records.tell();
    net.tellScores();
  };
  world.onEvent = (kind, data) => {
    const answer = told(kind, data);
    if (kind === 'gameover' || (kind === 'teamDefeated' && data.team === game.human.team)) game.gameOver(data.winner);
    return answer;
  };
  await Promise.all([battle.loadPilots(), battle.loadScores()]);
  net.connect();
  net.hookHost();
  let waiting = [...(game.scripts?.modes?.running || [])];
  return {
    net,
    hear({ from = STARTER, m: message, left, seats, names }) {
      if (seats) return net.takeSeats(seats, names);
      if (left) return net.drop(from);
      if (!net.battle.receive(from, message) && !share.receive(from, message)) net.hostMessage(from, message);
    },
    step(seconds) {
      battle.battleStep(seconds);
      net.step();
      if (waiting.length) waiting = warnOfPageCalls(game.scripts, waiting);
    }
  };
}
