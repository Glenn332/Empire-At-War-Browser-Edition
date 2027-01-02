import { isFor } from './onlookers.js';
import * as THREE from '../../vendor/three/build/three.module.js';
import { madeTypes } from './madetypes.js';
import { db } from '../gamedata.js';
import { spawnedType } from './groundbuildings.js';
import { LEAVING_FLAG, takeDeparture } from './departure.js';
import { CLOSED_FLAG, closeShip, takeHardpointState, worksIn } from './closedtargets.js';
import { PLACED_FLAG } from './unitposes.js';
import { takeHeldAim } from './craftturrets.js';
import { refreshMods } from './abilities.js';
import { takeJump } from './portalrules.js';
import { applySideRows } from './shieldsides.js';
import { buildListFor, Player, Team } from './sim.js';
import { UNIT, SHOT, POINT, ABILITY, beamFromMessage } from './spacerecord.js';
import { battleSnapshot } from './spaceprobe.js';
import { TURN } from './netgame.js';
import { answerWorkerFile } from '../vfs.js';
import { activeLanguage } from '../language.js';
import { edition } from '../edition.js';
import { joinFlights } from './singleunits.js';
import { ownText } from '../ownlabels.js';

const battleWorker = () => new Worker(new URL('./spacebattleworker.js', import.meta.url), { type: 'module' });

// Read the battle data while the page prepares models and effects.
export function prepareBattleWorker(game) {
  const worker = (game.loadingWorker = battleWorker());
  worker.onmessage = event => {
    if (event.data.k === 'vfs') answerWorkerFile(worker, event.data);
  };
  worker.onerror = () => {
    worker.terminate();
    game.loadingWorker = null;
  };
  worker.postMessage({ k: 'prepare', base: new URL('.', location.href).href, edition: edition(), language: activeLanguage });
}

const MAX_IN_FLIGHT = 4,
  STALL_TICKS = 3;
const TICK = 1 / 30,
  BASE_TICK = TICK;
// how long a battle that should be running goes without a step before its thread counts as stopped, in ms: long enough for
// a slow computer, and short once the thread has reported an error of its own
const SILENCE = 10000,
  SILENCE_AFTER_ERROR = 1500;
const SAVE_WAIT = 20000; // the longest wait for a save from the battle thread, in ms
const SMOOTH_LOCK = typeof location === 'undefined' || !new URLSearchParams(location.search).has('nolocksmooth');

export class SpaceMirror {
  static headless(game) {
    const m = Object.create(SpaceMirror.prototype);
    m.init(game);
    m.ready = true;
    return m;
  }

  init(game) {
    this.game = game;
    this.world = game.world;
    this.byW = new Map();
    this.toW = new WeakMap();
    this.shots = new Map();
    // the first flight seen of each squadron that parted before this page joined
    this.firstFlights = new Map();
    this.queue = [];
    // where the movement of the last record shown began, and how far apart records have been coming
    this.from = 0;
    this.spacing = 0;
    this.ready = false;
    this.lastAt = 0;
    this.stats = { records: 0, applyMs: 0, events: 0, failed: 0, stepMs: 0 };
    this.jobWorkers = [];
    this.held = new Set();
    this.pending = [];
    this.flights = [];
    this.answeredAt = 0;
    this.warned = new Set();
  }

  constructor(game, loaded = null) {
    this.init(game);
    const w = this.world;
    const start = battleSnapshot(game, loaded && loaded.save, loaded && loaded.refs);
    this.saves = new Map();
    this.pace = '';
    const page = new Map();
    for (const q of w.squads) {
      page.set(q.id, q);
      for (const f of q.fighters) page.set(f.id, f);
    }
    for (const u of w.units) page.set(u.id, u);
    this.worker = game.loadingWorker || battleWorker();
    game.loadingWorker = null;
    this.worker.onmessage = e => {
      const m = e.data;
      if (m.k === 'ready') {
        this.initialIds = m.ids;
        for (const [wid, pid] of m.ids) {
          const x = page.get(pid);
          if (x) this.match(wid, x);
        }
        this.ready = true;
        this.setupMs = m.ms;
        this.scriptsFrom = m.scriptsFrom;
        this.onReady();
      } else if (m.k === 'step') {
        this.queue.push(m);
        this.arrivedAt = performance.now();
        if (game.lock) this.lockStepped(m);
      } else if (m.k === 'held') this.heldFor = m.why;
      else if (m.k === 'pilot') this.hearPilot(m);
      else if (m.k === 'modeScreen') game.modeScreen(...m.screen);
      else if (m.k === 'log') console[m.level === 'warn' ? 'warn' : 'error']('[battle thread] ' + m.text);
      else if (m.k === 'pong') {
        const s = this.saves.get('p' + m.id);
        this.saves.delete('p' + m.id);
        s?.res(m.state);
      }
      else if (m.k === 'saved') {
        const s = this.saves.get(m.id);
        this.saves.delete(m.id);
        if (s) {
          if (m.save) s.res(m.save);
          else s.rej(new Error(m.error));
        }
      } else if (m.k === 'diag') {
        const s = this.saves.get('d' + m.id);
        this.saves.delete('d' + m.id);
        s?.res(m);
      } else if (m.k === 'replaylog') {
        const s = this.saves.get('r' + m.id);
        this.saves.delete('r' + m.id);
        s?.res(m);
      } else if (m.k === 'replayed') game.replayFinished?.(m);
      else if (m.k === 'result') {
        if (game.lock?.tacticalStream) game.lock.tacticalStream.feedback(m.pid, m.cmd, { why: m.why });
        else game.commandResult(m.cmd, { why: m.why });
      }
      else if (m.k === 'vfs') answerWorkerFile(this.worker, m);
      else if (m.k === 'spawnJobs') {
        for (let i = 0; i < m.n; i++) {
          const wk = new Worker(new URL('./jobworker.js', import.meta.url), { type: 'module' });
          wk.onerror = e => console.error('job worker', e.message);
          wk.postMessage({ sh: m.sh, slot: i });
          this.jobWorkers.push(wk);
        }
      } else if (m.k === 'spawnRoute') {
        const wk = new Worker(new URL('./pathworker.js', import.meta.url), { type: 'module' });
        wk.onerror = e => console.error('route thread', e.message);
        wk.postMessage({ kind: 'port', port: m.port }, [m.port]);
        this.jobWorkers.push(wk);
      } else if (m.ok === false) {
        console.error('space worker:', m.error);
        if (!this.ready) this.onFail(new Error('the battle thread could not set up the battle'));
      }
    };
    this.worker.onerror = e => {
      console.error('space worker', e.message);
      this.erredAt = performance.now();
      // a battle thread that dies before it is ready (out of memory, a script that failed to load) would leave the
      // loading screen waiting for it for ever
      if (!this.ready) this.onFail(new Error('the battle thread stopped while setting up the battle' + (e.message ? ': ' + e.message : '')));
    };
    this.worker.postMessage({
      ...start,
      k: 'run',
      madeTypes: madeTypes(),
      base: new URL('.', location.href).href,
      nojobs: new URLSearchParams(location.search).has('nojobs')
    });
    this.whenReady = new Promise((res, rej) => {
      this.onReady = res;
      this.onFail = rej;
    });
    game.execute = (pid, cmd) => {
      this.pending.push([pid, game.lock?.tacticalStream ? cmd : this.ours(cmd)]);
      return {};
    };
    game.hashState = () => {
      this.wantHash = true;
      return undefined;
    };
    game.takeOver = p => {
      p.human = false;
      return true;
    };
  }

  save(name = '') {
    if (!this.saves) return Promise.reject(new Error("a copy of another player's battle cannot be saved"));
    const g = this.game,
      rig = g.renderer.rig,
      wid = e => this.toW.get(e);
    const view = {
      speed: g.speed,
      camera: { x: rig.x, y: rig.y, dist: rig.dist, yaw: rig.yaw, pitch: rig.pitch },
      groups: [...(g.ui?.groups || [])].map(([n, list]) => [n, list.map(wid).filter(x => x !== undefined)]),
      selection: (g.ui?.selection || []).map(wid).filter(x => x !== undefined)
    };
    const id = (this.saveIds = (this.saveIds || 0) + 1);
    return new Promise((res, rej) => {
      // (a pause hides that the thread has stopped, so the save looks at the time itself)
      const giveUp = () => {
        this.saves.delete(id);
        rej(new Error(ownText('The battle stopped responding. Please save a battle report and send it to us.')));
      };
      const timer = setTimeout(giveUp, SAVE_WAIT);
      const answered = done => value => {
        clearTimeout(timer);
        done(value);
      };
      this.saves.set(id, { res: answered(res), rej: answered(rej), giveUp: answered(giveUp) });
      this.worker.postMessage({ k: 'save', id, name, view });
    });
  }

  // The battle thread's state, or null when it does not answer within `ms`.
  ping(ms) {
    const id = (this.saveIds = (this.saveIds || 0) + 1);
    return new Promise(res => {
      const timer = setTimeout(() => {
        this.saves.delete('p' + id);
        res(null);
      }, ms);
      this.saves.set('p' + id, {
        res: state => {
          clearTimeout(timer);
          res(state);
        }
      });
      this.worker.postMessage({ k: 'ping', id });
    });
  }

  diag(step) {
    const id = (this.saveIds = (this.saveIds || 0) + 1);
    return new Promise((res, rej) => {
      this.saves.set('d' + id, { res, rej });
      this.worker.postMessage({ k: 'diag', id, step });
    });
  }

  replayLog() {
    const id = (this.saveIds = (this.saveIds || 0) + 1);
    return new Promise(res => {
      this.saves.set('r' + id, { res });
      this.worker.postMessage({ k: 'replaylog', id });
    });
  }

  match(wid, x) {
    this.byW.set(wid, x);
    this.toW.set(x, wid);
  }

  command(cmd) {
    this.worker.postMessage({ k: 'cmd', cmd: this.ours(cmd) });
  }

  steer(e, D) {
    const id = this.toW.get(e);
    if (id === undefined || !this.worker) return;
    let m = null;
    if (D) {
      const t = D.target,
        tid = t && t !== D.spot ? this.toW.get(t) || 0 : 0;
      m = [D.turn, D.throttle, D.firing ? 1 : 0, tid, t && !tid ? 1 : 0, D.spot.x, D.spot.y, D.spot.z];
    }
    const key = id + ':' + (m ? m.join(',') : '-');
    if (key === this.steerKey) return;
    this.steerKey = key;
    this.worker.postMessage({ k: 'direct', id, m });
  }

  setRules(rules) {
    this.worker?.postMessage({ k: 'rules', rules });
  }

  setViewer(p) {
    this.worker?.postMessage({ k: 'viewer', id: p ? p.id : -1 });
  }

  ours(cmd) {
    const page = new Map();
    for (const u of this.world.units) page.set(u.id, u);
    for (const q of this.world.squads) {
      page.set(q.id, q);
      for (const f of q.fighters) page.set(f.id, f);
    }
    const wid = id => {
      const x = id ? page.get(id) : null,
        w = x && this.toW.get(x);
      return w === undefined ? 0 : w;
    };
    const out = { ...cmd };
    if (Array.isArray(cmd.u)) out.u = cmd.u.map(wid).filter(Boolean);
    if (cmd.t) out.t = wid(cmd.t);
    if (cmd.b) out.b = wid(cmd.b);
    if (Array.isArray(cmd.p)) out.p = cmd.p.map(([id, ...rest]) => [wid(id), ...rest]).filter(([id]) => id);
    return out;
  }

  hardpointLost(unit, hp) {
    hp.alive = false;
    hp.health = 0;
    for (const px of unit.proxies)
      if (px.hp === hp && !px.on) {
        px.on = true;
        unit.pendingProxies.push(px);
      }
    if (hp.part) hp.part.visible = false;
    if (hp.decal) hp.decal.visible = true;
    hp.smoke = !unit.proxies.some(px => px.hp === hp);
    if (hp.smoke) unit.smokingPoints++;
  }

  frame(real = 0) {
    const g = this.game;
    if (!this.ready) return;
    if (g.lock?.tacticalStream && !g.lock.host) {
      this.steady(real, Infinity, false);
      return;
    }
    if (g.lock) this.lockFrame(real);
    else {
      const pace = (g.paused || g.tacticalMovies?.pausesMode ? 'p' : '') + g.speed;
      if (pace !== this.pace) {
        this.pace = pace;
        this.worker.postMessage({ k: 'pace', speed: g.speed, paused: pace[0] === 'p' });
      }
      this.playback(real, pace[0] === 'p' ? 0 : g.speed);
      return;
    }
    if (SMOOTH_LOCK) {
      this.lockPlayback(real);
      return;
    }
    if (this.queue.length) {
      const t = performance.now();
      for (const m of this.queue.splice(0)) {
        g.settle();
        this.apply(m);
        g.remember();
      }
      this.lastAt = performance.now();
      this.stats.applyMs += this.lastAt - t;
    }
    g.present(Math.min(1, (performance.now() - this.lastAt) / (TICK * 1000)));
  }

  playback(real, rate) {
    this.steady(real, rate, true);
  }

  lockPlayback(real) {
    this.steady(real, Infinity, false);
  }

  // Steps reach the page unevenly: in bunches in lockstep (several steps in flight on the battle thread), and slower
  // than the chosen speed when the battle thread cannot keep up (fast forward in a big battle). Applying them as they
  // come drew units in stops and jumps. They are shown on a steady clock that follows the measured arrival rate,
  // never faster than the game speed, about one and a half steps behind the newest. Only the drawing waits: the
  // battle thread, the commands and the hashes are untouched.
  steady(real, cap, single) {
    const g = this.game,
      Q = this.queue,
      now = performance.now(),
      // records come once a step from the battle thread; a network host sends one every few steps (spacenet.js)
      TICK = this.tick || BASE_TICK,
      // a network host's records may lie further apart than it means to send them, so the drawing waits longer for them
      spacing = this.tick ? Math.max(TICK, this.spacing) : TICK,
      LAG = 1.5 * spacing,
      LAG_MAX = 6 * spacing;
    const hasSteps = Q.length > 0 || this.shown !== undefined;
    // (when the thread stops before its first step, a battle of pilots has to end as well: pilotthread.js)
    if (!hasSteps && !this.onStopped) return;
    // `real` goes from picture to picture, however late in it this runs. It is capped at a tenth of a second for the
    // simulation; drawing follows the wall clock then so slow frames do not fall behind
    const gap = this.playedAt === undefined ? 0 : now - this.playedAt,
      dt = this.playedAt === undefined || real < 0.1 ? real : Math.min(1, gap / 1000);
    this.playedAt = now;
    const newest = Q.length ? Q[Q.length - 1].time : this.shown,
      held = cap <= 0;
    // the silence a stopped battle thread is judged by counts only while the battle should be running: a pause, a
    // step arriving or a break in page frames (menus, another window) starts it again
    if (held || gap > 1000 || this.quietFrom === undefined || (this.arrivedAt || 0) > this.quietFrom) this.quietFrom = now;
    if (!hasSteps) return this.checkSilence(now, single && !held);
    const r = (this.arrival ||= { at: now, time: newest, rate: cap < Infinity ? cap : g.speed || 1, cap });
    if (held || cap > r.cap) {
      // paused, or sped up: start the new pace from the chosen speed and let the arrivals correct it
      r.at = now;
      r.time = newest;
      if (!held) r.rate = cap;
    } else if (now - r.at >= 300) {
      r.rate += ((newest - r.time) / ((now - r.at) / 1000) - r.rate) * 0.4;
      r.at = now;
      r.time = newest;
    }
    r.cap = cap;
    const pace = held ? 0 : Math.max(0, Math.min(cap, r.rate));
    if (this.clock === undefined) this.clock = Q[0].time - TICK;
    // The newest step gets older until the next one comes. Left out, the clock would swing with every step.
    const age = Math.min(3 * spacing, ((now - (this.arrivedAt || now)) / 1000) * pace);
    const lag = newest + age - spacing / 2 - this.clock,
      // nothing new for several step intervals: the battle ended or stalled, so show what is here
      idle = !held && Q.length && now - (this.arrivedAt || now) > Math.max(500, (4000 * TICK) / Math.max(pace, 0.01));
    if (idle) this.clock = newest;
    else if (lag > LAG_MAX) this.clock = newest - LAG;
    else {
      // Steps come a little early or late as the page and the thread are busy, so a small difference is made up over a
      // second, which nobody sees; a large one at once, as the picture would be late or run dry.
      const off = lag - LAG;
      const change = Math.abs(off) < 1.5 * spacing ? off : off / (4 * spacing);
      this.clock += dt * pace * (1 + Math.max(-0.5, Math.min(0.5, change)));
    }
    if (this.clock > newest) this.clock = newest;
    const due = () => Q.length && this.startOf(Q[0], TICK) <= this.clock + 1e-6;
    if (due()) {
      const t = performance.now();
      let n = 0;
      while (due()) {
        this.showNext(TICK);
        n++;
      }
      if (single) this.worker.postMessage({ k: 'seen', n });
      this.lastAt = performance.now();
      this.stats.applyMs += this.lastAt - t;
    }
    this.checkSilence(now, single && !held);
    g.present(this.shown === undefined ? 0 : Math.max(0, Math.min(1, (this.clock - this.from) / Math.max(1e-6, this.shown - this.from))));
  }

  showNext(tick) {
    const record = this.queue.shift();
    this.from = this.startOf(record, tick);
    this.spacing += (Math.min(record.time - this.from, 6 * tick) - this.spacing) * 0.2;
    this.game.settle();
    this.apply(record);
    this.game.remember();
    this.shown = record.time;
  }

  // Shows all that has come at once: nothing was drawn for a while, as in a hidden tab or while the battle loads.
  catchUp() {
    while (this.queue.length) this.showNext(this.tick || BASE_TICK);
    this.clock = this.shown;
  }

  // Everything here is shown, the battle runs and nothing holds it, yet no step for too long: the battle thread
  // has stopped. Say so instead of leaving a frozen battle. (A copy of another player's battle has no thread of its
  // own here: a quiet host is the network's, not a stopped battle.)
  checkSilence(now, isRunning) {
    const g = this.game,
      longest = this.erredAt > (this.arrivedAt || 0) ? SILENCE_AFTER_ERROR : SILENCE;
    if (isRunning && this.saves && !this.queue.length && !this.heldFor && !g.over && now - this.quietFrom > longest) {
      if (!this.silent) {
        this.silent = true;
        const seconds = Math.round((now - this.quietFrom) / 1000);
        console.error(`space worker: no battle step for ${seconds} s at game time ${this.shown ?? 0}`);
        g.message?.(ownText('The battle stopped responding. Please save a battle report and send it to us.'), 'bad');
        this.onStopped?.();
        // whether the battle thread still answers tells a thread that waits for something from one that is stuck in
        // its own work; the answer goes in the log so a bug report has it
        this.ping(3000).then(state =>
          state
            ? console.error('space worker: the battle thread answers but does not step:', JSON.stringify(state))
            : console.error('space worker: the battle thread does not answer: it is stuck in a step or a job thread')
        );
      }
    } else this.silent = false;
  }

  // The time a record's movement starts at. A record of a network host covers all the time since the one before it,
  // however many steps that was; the battle thread sends one for every step.
  startOf(record, tick) {
    return this.tick && this.shown !== undefined ? Math.min(this.shown, record.time) : record.time - tick;
  }

  lockFrame(real) {
    const g = this.game,
      lock = g.lock,
      behind = lock.behind();
    if (g.paused) g.owed = 0;
    g.owed = Math.min((g.owed || 0) + (g.paused ? 0 : real * g.speed), (4 + behind * TURN) * TICK);
    if (behind > 1) g.owed = Math.max(g.owed, Math.min(behind, 3) * TICK);
    this.pump();
    // With steps on the battle thread, the battle is stalled when that thread has not answered for a while;
    // a steady lag of a few steps while it keeps pace is not a stall. Without, the unsent backlog counts.
    const waiting = this.flights.length ? (performance.now() - this.answeredAt) / 1000 / TICK : g.owed / TICK;
    lock.frame(waiting, STALL_TICKS, this.flights.length ? this.heldFor || 'the battle thread' : null, 0);
    if (lock.started && !g.paused && waiting >= STALL_TICKS + 1) {
      if ((g.stalled = (g.stalled || 0) + real) > 2 && !g.stallSaid) {
        g.stallSaid = true;
        const who = lock.waitingFor();
        g.message(who.length ? ownText('Waiting for {who}…', { who: who.join(', ') }) : ownText('Waiting…'), 'bad');
      }
    } else {
      g.stalled = 0;
      g.stallSaid = false;
    }
  }

  // Sends the battle thread up to MAX_IN_FLIGHT steps ahead of its answers, so it keeps stepping while this
  // page is busy drawing a frame. Each step still carries exactly its own commands, in order.
  pump() {
    const g = this.game,
      lock = g.lock;
    while (this.flights.length < MAX_IN_FLIGHT && g.owed >= TICK && !g.paused) {
      const turn = Math.floor(lock.tick / TURN);
      if (!lock.step() || g.paused) return;
      const hash = this.wantHash;
      this.wantHash = false;
      g.owed -= TICK;
      if (!this.flights.length) this.answeredAt = performance.now();
      this.flights.push({ hashTurn: hash ? turn : -1, logAt: hash ? lock.log.length - 1 : -1, ended: lock.advance() });
      this.worker.postMessage({ k: 'lockstep', cmds: this.pending.splice(0), hash });
    }
  }

  lockStepped(m) {
    const lock = this.game.lock,
      flight = this.flights.shift();
    if (!flight) return;
    lock.tacticalStream?.step(m);
    this.answeredAt = performance.now();
    if (m.hash !== undefined && flight.hashTurn >= 0) {
      lock.hashes.set(flight.hashTurn, m.hash);
      if (flight.logAt >= 0 && lock.log[flight.logAt] === undefined) lock.log[flight.logAt] = m.hash;
    }
    if (flight.ended >= 0) lock.ackTurn(flight.ended);
    this.pump();
  }

  // The battle thread's player by id: Neutral, a fighting player, or a bystander a story script brought in.
  playerById(id, missing = this.world.neutral) {
    const w = this.world;
    if (id === -1) return w.neutral;
    return (id >= 0 ? w.players : w.bystanders || []).find(p => p.id === id) || missing;
  }

  // Players and teams as the battle thread has them (see SpaceRecorder.recordRoster).
  applyRoster({ teams, players }) {
    const w = this.world;
    for (const [id, faction] of teams) if (!w.teams.some(t => t.id === id)) w.addTeam(new Team(id, faction));
    for (const [id, teamId, teamFaction, faction] of players) {
      const team =
        w.teams.find(t => t.id === teamId) || (w.bystanders || []).map(p => p.team).find(t => t.id === teamId) || new Team(teamId, teamFaction);
      let player = this.playerById(id, null);
      if (!player) {
        player = new Player(id, team, { credits: 0, name: faction });
        if (db.faction(faction)) {
          player.faction = db.faction(faction);
          player.factionName = player.faction.name;
        }
        if (id >= 0) w.addPlayer(player);
        else (w.bystanders ||= []).push(player);
      } else if (player.team !== team) {
        player.team.players = player.team.players.filter(other => other !== player);
        player.team = team;
        team.players.push(player);
      }
    }
  }

  applyProps(m) {
    const w = this.world,
      player = id => this.playerById(id),
      order = o =>
        o
          ? { kind: o[0], x: o[1] ?? undefined, y: o[2] ?? undefined, target: o[3] >= 0 ? this.byW.get(o[3]) || null : null }
          : { kind: 'idle' };
    for (const [wid, v] of m.props || []) {
      const e = this.byW.get(wid);
      if (!e || e.dead) continue;
      const pl = player(v[0]);
      if (e.isSquad) {
        e.player = pl;
        e.fighters = v[1].map(id => this.byW.get(id)).filter(f => f && !f.dead);
        e.order = order(v[2]);
        e.queue = v[3].length ? v[3].map(order) : undefined;
        e.mode = v[4] || undefined;
        e.about = v[5] ? { x: v[5][0], y: v[5][1], cell: !!v[5][2] } : undefined;
        e.target = v[6] >= 0 ? this.byW.get(v[6]) || null : null;
        e.dogKey = v[7] ?? -1;
        continue;
      }
      if (e.player !== pl) {
        e.player = pl;
        if (!e.isPad && e.capture) {
          e.buildList = pl.id >= 0 ? buildListFor(e.type, pl.factionName) : [];
          e._lists = null;
        }
      }
      if (e.capture) {
        e.capture.progress = v[1];
        e.capture.by = v[2] >= 0 ? player(v[2]) : null;
      }
      if (v[3] > (e.lastHitTime ?? -100)) e.radarHit = 3;
      e.lastHitTime = v[3];
      e.inNebula = !!v[4];
      e.ionUntil = v[5];
      e.scriptHidden = !!v[6];
      if (v[7]) e.maxHealth = v[7];
      if (v[8] || e.maxShield) e.maxShield = v[8];
      e.order = order(v[9]);
      e.queue = v[10].length ? v[10].map(order) : undefined;
      const t = v[11] && this.byW.get(v[11][0]);
      e.targetHp = (t && t.hardpoints && t.hardpoints[v[11][1]]) || null;
    }
    (m.teams || []).forEach((id, i) => {
      const t = w.teams[i];
      if (t) t.station = id >= 0 ? this.byW.get(id) || t.station : null;
    });
    const st = m.state;
    if (st) {
      w.sidedFog = !!st[8];
      const combat = st[8] ? st[8][w.teams.indexOf(w.viewer?.team)] : st[0];
      if (combat !== null && combat !== undefined) w.lastViewerCombat = combat;
      w.reveals = st[1]
        .map(([ti, x, y, r, until, playerOnly]) => ({ playerOnly: playerOnly ?? undefined, team: w.teams[ti], x, y, r, until: until < 0 ? Infinity : until }))
        .filter(r => r.team);
      w.reveal = !!st[2];
      w.fogLifted = st[3];
      const cells = w.dogGrid().cells;
      cells.clear();
      for (const [k, ids] of st[5] || []) {
        const l = ids.map(id => this.byW.get(id)).filter(q => q && !q.dead);
        cells.set(k, l);
      }
      (st[4] || []).forEach(([firedAt, readyAt, left], i) => {
        const sw = w.specialWeapons && w.specialWeapons[i];
        if (!sw) return;
        sw.firedAt = firedAt;
        sw.readyAt = readyAt;
        sw.left = left;
      });
      // Radar blips the battle's scripts placed.
      if (st[7] || w.storyBlips?.size) {
        w.storyBlips = new Map();
        for (const [name, id, x, y, until] of st[7] || []) {
          const obj = id >= 0 ? this.byW.get(id) : null;
          if (id >= 0 && !obj) continue;
          w.storyBlips.set(name, obj ? { obj } : { x, y, ...(until !== null ? { until } : {}) });
        }
      }
      for (const [id, start, span] of st[6] || []) {
        const p = w.players.find(x => x.id === id);
        if (!p) continue;
        p.manualStart = start;
        p.manualSpan = span;
      }
    }
  }

  // A fighter that left its squadron to take orders alone. A page that joined late may never have seen the squadron: it
  // makes the fighter, and the first such flight stands for the squadron.
  partFighter(row, type, owner) {
    const world = this.world,
      first = this.byW.get(row.partOf) || this.firstFlights.get(row.partOf),
      fighter = this.byW.get(row.fighters[0]);
    let flight;
    if (fighter?.squad) flight = world.partFighter(fighter.squad, fighter);
    else {
      flight = world.spawn(type, owner, row.x, row.y, row.heading, { firstMember: row.member, flightSize: 1 });
      if (!flight) return;
      this.match(row.fighters[0], flight.fighters[0]);
      joinFlights(first, flight);
    }
    if (!first) this.firstFlights.set(row.partOf, flight);
    this.match(row.wid, flight);
  }

  apply(m) {
    const w = this.world,
      st = this.stats;
    st.records++;
    if (m.stepMs !== undefined) st.stepMs = m.stepMs;
    if (m.stepPhases !== undefined) st.stepPhases = m.stepPhases;
    if (m.jobs) st.jobs = m.jobs;
    w.time = m.time;
    if (m.roster) this.applyRoster(m.roster);
    for (const s of m.spawns) {
      const ty = spawnedType(w, s),
        owner = this.playerById(s.player, null);
      if (!ty || !owner || this.byW.has(s.wid)) continue;
      if (s.partOf) {
        this.partFighter(s, ty, owner);
        continue;
      }
      const en = w.spawn(ty, owner, s.x, s.y, s.heading, s.flight);
      if (!en) continue;
      this.match(s.wid, en);
      if (en.isSquad && s.fighters)
        en.fighters.forEach((f, i) => {
          if (s.fighters[i] !== undefined) this.match(s.fighters[i], f);
        });
    }
    const fx = w.fx,
      audio = w.audio;
    for (const [to, name, args, audience] of m.events) {
      if (!isFor(audience, w.viewer)) continue;
      const a = args.map(x => this.back(x)),
        target =
          to === 'fx'
            ? fx
            : to === 'audio'
              ? audio
              : to === 'game'
                ? this.game
                : to === 'world'
                  ? w
                  : to === 'speech'
                    ? this.game.audio?.speech
                    : to === 'movies'
                      ? this.game.movies
                      : to === 'ui'
                        ? this.game.ui
                        : a.shift(),
        f = target && target[name];
      if (typeof f !== 'function') continue;
      try {
        f.apply(target, a);
        st.events++;
      } catch (err) {
        st.failed++;
        const key = to + '.' + name;
        if (!this.warned.has(key)) {
          this.warned.add(key);
          console.warn('space mirror: the page could not play', key, err);
        }
      }
    }
    if (m.wrecks) this.game.world.wrecks = m.wrecks;
    applySideRows(m.sides, id => this.byW.get(id));
    const U = m.units,
      seen = new Set(),
      seeAll = this.game.reveal && w.viewer ? w.viewer.bit : 0;
    for (let o = 0; o < U.length; o += UNIT) {
      const e = this.byW.get(U[o]);
      if (!e) continue;
      seen.add(U[o]);
      const flags = U[o + 1];
      // a multiplayer page flies its own craft itself (spacenet.js): only its hull, shield and death come from here
      if (this.netOwn && this.netOwn.has(e)) {
        if (flags & 1) {
          if (!e.dead && !e.isSquad) w.removeUnit(e);
          continue;
        }
        if (!(flags & 16)) {
          if (e.maxHealth) e.health = U[o + 8] * e.maxHealth;
          if (e.maxShield) e.shield = U[o + 9] * e.maxShield;
          e.shieldBarDown = (flags & 128) !== 0;
          // the pilot always sees their own craft (it may have been taken before the host's first row of it came)
          e.seenBy = U[o + 13] | seeAll | (w.viewer ? w.viewer.bit : 0);
        }
        continue;
      }
      if (flags & 16) {
        e.x = U[o + 2];
        e.y = U[o + 3];
        e.heading = U[o + 5];
        e.hyper = flags & 4 ? U[o + 12] : 0;
        e.carrier = U[o + 14] >= 0 ? this.byW.get(U[o + 14]) || null : null;
        if (flags & 1) e.dead = true;
        continue;
      }
      if (flags & 1) {
        if (!e.dead) w.removeUnit(e);
        continue;
      }
      e.x = U[o + 2];
      e.y = U[o + 3];
      e.z = U[o + 4];
      e.heading = U[o + 5];
      e.roll = U[o + 6];
      e.pitch = U[o + 7];
      if (e.maxHealth) e.health = U[o + 8] * e.maxHealth;
      if (e.maxShield) e.shield = U[o + 9] * e.maxShield;
      e.shieldBarDown = (flags & 128) !== 0;
      e.speed = U[o + 10];
      e.shieldFlash = U[o + 11];
      if (flags & 4) {
        e.hyper ||= { f: 0, tx: e.x, ty: e.y, h: e.heading, shown: true };
        takeJump(e, U[o + 12]);
        const shown = !(flags & 64);
        if (e.hyper.shown !== shown) {
          e.hyper.shown = shown;
          e.obj.scale.setScalar(shown ? e.scale || 1 : 1e-4);
          e.obj.updateMatrix();
        }
      } else if (e.hyper) {
        e.hyper = null;
        e.obj.scale.setScalar(e.scale || 1);
      }
      if (e.departs || flags & LEAVING_FLAG) takeDeparture(e, flags, U[o + 12]);
      e.cloaked = !!(flags & 8);
      closeShip(e, !!(flags & CLOSED_FLAG));
      if (flags & 32) e.flip = true;
      if (flags & PLACED_FLAG) e.isPlaced = true;
      e.seenBy = U[o + 13] | seeAll;
      e.target = U[o + 14] >= 0 ? this.byW.get(U[o + 14]) || null : null;
      e.aim = Number.isNaN(U[o + 15]) ? undefined : U[o + 15];
    }
    for (const [wid, e] of this.byW) {
      if (seen.has(wid)) continue;
      this.byW.delete(wid);
      if (e.dead) continue;
      if (e.isSquad) e.dead = true;
      else w.removeUnit(e);
    }
    // The battle thread sends a hardpoint only when it changed (see SpaceRecorder), a unit's hardpoints and abilities
    // one after the other: the unit is looked up once for each run.
    const H = m.points;
    let lastId = -1,
      lastUnit = null;
    for (let o = 0; o < H.length; o += POINT) {
      if (H[o] !== lastId) {
        lastId = H[o];
        lastUnit = this.byW.get(lastId);
      }
      const u = lastUnit,
        hp = u && !u.dead && u.hardpoints && u.hardpoints[H[o + 1]];
      if (!hp) continue;
      if (!worksIn(H[o + 2]) && hp.alive) this.hardpointLost(u, hp);
      takeHardpointState(hp, H[o + 2]);
      if (hp.maxHealth) hp.health = H[o + 4] * hp.maxHealth;
      // (the guns of a craft this page flies aim here)
      if (u.isFighter && this.netOwn?.has(u)) continue;
      hp.target = H[o + 3] >= 0 ? this.byW.get(H[o + 3]) || null : null;
      takeHeldAim(u, hp, H[o + 2], H[o + 5], H[o + 6]);
      const told = (hp.toldAim ||= { yaw: 0, pitch: 0 });
      told.yaw = H[o + 5];
      told.pitch = H[o + 6];
      if (hp.turretPivot) Object.assign(hp.turretPivot, told);
    }
    if (m.beams || w.beams.length)
      w.beams = (m.beams || []).flatMap(entry => {
        const beam = beamFromMessage(this.byW, entry);
        return beam ? [beam] : [];
      });
    for (const [wid, child, a, b, side] of m.pads || []) {
      const e = this.byW.get(wid);
      if (!e || e.dead) continue;
      if (child === -5) {
        if (side !== undefined && side !== w.viewer?.bit) continue;
        e.viewSees = a === 1;
        e.viewOwner = b >= 0 ? w.players.find(p => p.id === b) || null : null;
        continue;
      }
      if (child === -4) {
        const fresh = !e.construction;
        e.construction ||= { result: db.type(e.type.str('Tactical_Buildable_Constructed')) };
        e.construction.left = a;
        e.construction.total = b;
        if (fresh && e.construction.result && w.bring) w.bring(e.construction.result);
        continue;
      }
      const c = child >= 0 ? this.byW.get(child) || null : null;
      e.padChild = c;
      if (c) c.padOf = e;
      if (a !== -3) e.padOwner = a === -2 ? null : w.players.find(p => p.id === a) || null;
      if (e.obj) e.obj.visible = !c || !e.type.bool('Hides_When_Built_On', true);
    }
    const A = m.abilities;
    lastId = -1;
    for (let o = 0; o < A.length; o += ABILITY) {
      if (A[o] !== lastId) {
        lastId = A[o];
        lastUnit = this.byW.get(lastId);
      }
      const u = lastUnit,
        st = u && u.abilities && u.abilities[A[o + 1]];
      if (!st) continue;
      const wasActive = st.active;
      st.active = !!(A[o + 2] & 1);
      st.auto = !!(A[o + 2] & 2);
      st.timer = A[o + 3];
      st.cooldown = A[o + 4];
      if (st.def.skill && st.active !== wasActive) refreshMods(u);
    }
    w.pilotAbilities?.take(m.marks, id => this.byW.get(id), this.netOwn);
    for (const [id, credits, pop, popCap, popExtra, called, upgrades, bought, stats, bounty, locked, unlocked] of m.players) {
      const p = w.players.find(x => x.id === id);
      if (!p) continue;
      p.credits = credits;
      p.pop = pop;
      p.popCap = popCap;
      p.popExtra = popExtra;
      if (p.mirrorCalled !== called) {
        p.mirrorCalled = called;
        p.reinforcements = called
          ? called
              .split('|')
              .map(n => db.type(n))
              .filter(Boolean)
          : [];
      }
      if (p.mirrorUpgrades !== upgrades) {
        p.mirrorUpgrades = upgrades;
        p.upgrades.clear();
        for (const n of upgrades ? upgrades.split('|') : []) p.upgrades.add(n);
      }
      if (p.mirrorBought !== bought) {
        p.mirrorBought = bought;
        p.everBought = new Map();
        for (const kv of bought ? bought.split('|') : []) {
          const i = kv.lastIndexOf('='),
            t = db.type(kv.slice(0, i));
          if (t) p.everBought.set(t, +kv.slice(i + 1));
        }
      }
      if (stats) Object.assign(p.stats, stats);
      p.bounty = bounty || 0;
      const types = l => new Set((l || []).map(n => db.type(n)).filter(Boolean));
      if (locked && (locked.length || p.lockedTech)) p.lockedTech = types(locked);
      if (unlocked && (unlocked.length || p.unlockedTech)) p.unlockedTech = types(unlocked);
    }
    this.applyProps(m);
    if (seeAll) w.reveal = true;
    this.game.advisor?.update(TICK);
    const held = new Set();
    for (const [wid, qs] of m.queues) {
      const u = this.byW.get(wid);
      if (!u || u.dead || !u.buildQueues) continue;
      held.add(u);
      const names = new Set();
      for (const [k, items] of qs) {
        names.add(k);
        let q = u.buildQueues.get(k);
        if (!q) u.buildQueues.set(k, (q = []));
        q.length = Math.min(q.length, items.length);
        items.forEach(([type, total, left, pid], i) => {
          let it = q[i];
          if (!it || it.type.name !== type) {
            const ty = db.type(type);
            if (!ty) return;
            it = q[i] = { type: ty };
            if (w.bring) w.bring(ty);
          }
          it.total = total;
          it.left = left;
          it.player = w.players.find(p => p.id === pid) || null;
        });
      }
      for (const k of [...u.buildQueues.keys()]) if (!names.has(k)) u.buildQueues.delete(k);
      w.holdQueues(u);
    }
    for (const u of this.held) if (!held.has(u) && u.buildQueues) u.buildQueues.clear();
    this.held = held;
    if (st.records % 30 === 0) {
      w.units = w.units.filter(u => !u.dead);
      w.squads = w.squads.filter(q => !q.dead);
    }
    for (const f of m.fresh) {
      // (a network host names a shot until it hears that the page has it)
      if (this.shots.has(f.id)) continue;
      const def = db.type(f.def);
      if (def)
        this.shots.set(f.id, {
          id: f.id,
          def,
          x: 0,
          y: 0,
          z: 0,
          vx: 0,
          vy: 0,
          vz: 1,
          speed: f.speed || 1,
          width: f.width,
          length: f.length,
          r: f.r,
          g: f.g,
          b: f.b,
          missile: f.missile,
          shownFrom: f.shownFrom || null,
          sx: f.gun?.[0],
          sy: f.gun?.[1],
          sz: f.gun?.[2],
          fuse: f.fuse,
          from: f.from || 0,
          age: 0,
          hidden: false,
          fxs: null,
          fxSeen: 0,
          style: null,
          track: null,
          look: null,
          leaving: null,
          framesWaited: 0,
          seenLate: false
        });
    }
    const S = m.shots,
      now = [];
    for (let o = 0; o < S.length; o += SHOT) {
      const p = this.shots.get(S[o]);
      if (!p) continue;
      p.x = S[o + 1];
      p.y = S[o + 2];
      p.z = S[o + 3];
      p.vx = S[o + 4];
      p.vy = S[o + 5];
      p.vz = S[o + 6];
      p.age = S[o + 7];
      p.hidden = (w.sidedFog ? (S[o + 8] & (w.viewer?.bit || 0)) !== 0 : S[o + 8] > 0) && !seeAll;
      now.push(p);
    }
    if (this.shots.size > now.length * 2 + 1024) {
      const live = new Set(now.map(p => p.id));
      for (const id of this.shots.keys()) if (!live.has(id)) this.shots.delete(id);
    }
    w.projectiles = now;
  }

  back(a) {
    if (a === null || typeof a !== 'object') return a;
    if (a.$w !== undefined) return this.world;
    if (a.$u !== undefined) return this.byW.get(a.$u);
    if (a.$pl !== undefined) return this.playerById(a.$pl, undefined);
    if (a.$tm !== undefined) return this.world.teams.find(t => t.id === a.$tm) || null;
    if (a.$t !== undefined) return db.type(a.$t) || null;
    if (a.$v) return new THREE.Vector3(a.$v[0], a.$v[1], a.$v[2]);
    if (a.$c !== undefined) return new THREE.Color(a.$c);
    if (a.$p !== undefined) return this.shots.get(a.$p) || null;
    if (Array.isArray(a)) return a.map(x => this.back(x));
    const o = {};
    for (const k in a) o[k] = this.back(a[k]);
    return o;
  }

  stop() {
    for (const wk of this.jobWorkers) wk.terminate();
    this.worker.terminate();
    for (const { giveUp } of [...(this.saves?.values() || [])]) giveUp?.();
  }
}
