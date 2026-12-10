// The page's side of a Starfighter battle run on a thread of its own (sfbattleworker.js): it starts the thread, shows
// its battle as a joined page shows its host's (sfnet.js), and tells it when to run. For a battle fought alone, unless
// the address has ?nosfthread (wantsThread). It is not a multiplayer battle to the rest of the page: game.sfNet is not
// set, so it pauses, and so on, as one run on the page.
import * as THREE from 'three';
import { pageOverlay } from '../vfs.js';
import { activeLanguage } from '../language.js';
import { Player } from './sim.js';
import { SfNet } from './sfnet.js';
import { PAGE_PEER, PORT_LINK, PortSession } from './sfport.js';
import { BattleClock } from './sfpace.js';
import { battleSnapshot } from './spaceprobe.js';
import { SfCopyLink, wantsCopyWorker } from './sfcopylink.js';
import { sfModeKey } from './sfmodes.js';

// How long a thread may take to send its battle (ms), and how long it may go without a word while the battle runs
// (ms of the page's battle clock: a pause, or a hidden tab, does not count).
const START_WAIT = 180000,
  QUIET_MAX = 10000;

// (read as the page loads: going back to the main menu clears the address)
const ON = !new URLSearchParams(location.search).has('nosfthread');

// Whether `setup`'s battle runs on its own thread. (A battle whose thread did not start runs on the page: main.js.)
export function wantsThread(setup) {
  return !!(
    ON &&
    setup.sfThread !== false &&
    setup.starfighterMode &&
    // (Flight Academy's lessons read the pilot's controls each frame, and it has a handful of units: it runs on the page)
    sfModeKey(setup.starfighterMode) !== 'flight_academy' &&
    !(setup.net || setup.sfNet || setup.restore || setup.benchmark || setup.attract || setup.spectate || setup.campaign) &&
    setup.players?.filter(p => p.human).length === 1
  );
}

// A battle thread started while the main menu is up, with the game data loaded, for the next battle fought alone: it
// takes it (SfBattleLink.prepare) rather than starting one and waiting for it to read the game data again.
let spare = null;
const newThread = () => new Worker(new URL('./sfbattleworker.js', import.meta.url), { type: 'module' });
const base = () => new URL('.', location.href).href;

export function spareBattleThread() {
  if (!ON || spare) return;
  const worker = newThread(),
    s = (spare = { worker, language: activeLanguage });
  const drop = why => {
    if (spare !== s) return;
    console.warn('[battle thread] the spare thread failed:', why);
    worker.terminate();
    spare = null;
  };
  worker.onerror = e => drop(e.message);
  worker.onmessage = e => {
    const m = e.data;
    if (m.k === 'vfs') answerFile(worker, m);
    else if (m.k === 'log') console[m.level === 'warn' ? 'warn' : 'error']('[battle thread] ' + m.text);
    else if (m.k === 'failed') drop(m.why);
  };
  worker.postMessage({ k: 'prep', base: base(), language: activeLanguage, setup: null });
}

// A battle that will not use it (on the page, or in multiplayer) ends the spare thread, and the memory it holds.
export function dropSpareBattleThread() {
  spare?.worker.terminate();
  spare = null;
}

// (a file from a mod folder the page has open: workeroverlay.js)
async function answerFile(worker, m) {
  let result;
  try {
    const o = await pageOverlay();
    if (m.op === 'meta') result = o ? { names: o.names, whole: !!o.whole } : null;
    else if (o) result = await o[m.op](...m.args);
  } catch (e) {
    console.warn('battle thread file', m.op, m.args?.[0], e);
  }
  if (result instanceof ArrayBuffer) result = result.slice(0);
  else if (ArrayBuffer.isView(result)) result = result.slice().buffer;
  worker?.postMessage({ k: 'vfsr', id: m.id, result }, result instanceof ArrayBuffer ? [result] : []);
}

export class SfBattleLink {
  constructor(game) {
    this.game = game;
    this.clock = new BattleClock();
    this.rate = 1; // how much of the speed asked for the thread keeps up with
    this.report = null; // what its last steps cost (BattleHost report)
    this.routeThreads = [];
    this.heardAt = 0; // the battle clock when the thread last said how it is doing
  }

  // Starts the thread as the page starts loading the battle (main.js Game.start), so it loads the game data and the
  // fleets' art while the page loads its own; start() then sends it the battle the page has placed.
  prepare() {
    if (this.worker || this.stopped) return;
    const s = this.game.setup;
    // (the spare thread, unless it read the game data in another language)
    if (spare && spare.language === activeLanguage) this.worker = spare.worker;
    else dropSpareBattleThread();
    spare = null;
    this.worker ||= newThread();
    this.worker.onerror = e => this.failed(e.message);
    this.worker.onmessage = e => this.hear(e.data);
    this.worker.postMessage({
      k: 'prep',
      base: base(),
      language: activeLanguage,
      setup: { teamFactions: [...(s.teamFactions || [])], starfighterMode: s.starfighterMode }
    });
  }

  // Starts the thread (unless prepare did), and resolves once this page has its battle.
  async start() {
    if (this.stopped) throw new Error('stopped');
    const { game } = this,
      w = game.world,
      channel = new MessageChannel();
    // (rejects when the thread fails, or the battle is left, before this page has its battle)
    const gone = new Promise((_, rej) => (this.fail = rej));
    gone.catch(() => {});
    this.late = setTimeout(() => this.failed('it did not send the battle'), START_WAIT);
    this.prepare();
    const ready = new Promise(res => (this.onReady = res));
    // (a thread that failed while it loaded early)
    if (this.earlyFail) this.failed(this.earlyFail);
    this.worker.postMessage(
      {
        ...battleSnapshot(game, {}, new Map()),
        k: 'run',
        port: channel.port2,
        base: base(),
        pageroutes: new URLSearchParams(location.search).has('pageroutes'),
        noshotjobs: new URLSearchParams(location.search).has('noshotjobs'),
        // which shots the battle sends this page (sfport.js portLink)
        shots: (q => ({ all: q.has('noshotcut'), shipFar: +q.get('shipfar') || 0, noBolts: q.has('nofarbolts') }))(new URLSearchParams(location.search)),
        seed: Number.isFinite(game.setup.seed) ? game.setup.seed >>> 0 : (Math.random() * 4294967296) >>> 0,
        scenery: (w.sfScenery || []).map(({ type, x, y, z, hitRadius, sfInv, sfScale }) => ({ type: type.name, x, y, z, hitRadius, sfInv, sfScale }))
      },
      [channel.port2]
    );
    // the pilots the battle has seated, as it has them (SfNet's own news of them has no colours)
    for (const p of await Promise.race([ready, gone])) {
      const team = w.teams.find(t => t.id === p.team);
      if (team && !w.players.some(x => x.id === p.id)) w.addPlayer(new Player(p.id, team, { human: p.human, credits: 0, color: new THREE.Color(p.color), difficulty: p.difficulty, name: p.name }));
    }
    this.session = new PortSession(channel.port1, PAGE_PEER);
    this.net = new SfNet(game, { role: 'client', me: PAGE_PEER, session: this.session, link: PORT_LINK, now: () => this.clock.now() });
    if (wantsCopyWorker(this.net)) this.copy = new SfCopyLink(this.net);
    const shown = new Promise(res => (this.net.onReady = res));
    this.net.start();
    await Promise.race([shown, gone]).finally(() => clearTimeout(this.late));
    this.running = true;
    this.heardAt = this.clock.now();
  }

  hear(m) {
    if (m.k === 'ready') this.onReady?.(m.players);
    else if (m.k === 'report') {
      this.heardAt = this.clock.now();
      this.report = m.report;
      this.rate = m.rate > 0.97 ? 1 : m.rate;
    }
    else if (m.k === 'log') console[m.level === 'warn' ? 'warn' : 'error']('[battle thread] ' + m.text);
    else if (m.k === 'failed') this.failed(m.why);
    else if (m.k === 'vfs') answerFile(this.worker, m);
    else if (m.k === 'spawnRoute') {
      const wk = new Worker(new URL('./pathworker.js', import.meta.url), { type: 'module' });
      wk.onerror = e => console.error('route thread', e.message);
      wk.postMessage({ kind: 'port', port: m.port }, [m.port]);
      this.routeThreads.push(wk);
    } else if (m.k === 'spawnShots')
      for (let i = 0; i < m.n; i++) {
        const wk = new Worker(new URL('./sfshotworker.js', import.meta.url), { type: 'module' });
        wk.onerror = e => console.error('shot thread', e.message);
        wk.postMessage(m.sh);
        this.routeThreads.push(wk);
      }
  }

  // The thread has failed (an error, or no word from it): a battle that has not started runs on the page instead
  // (main.js), and one under way ends, back to the main menu.
  failed(why) {
    if (this.stopped || this.lost) return;
    // (before start: start fails with it)
    if (!this.fail) {
      this.earlyFail ||= why;
      return;
    }
    clearTimeout(this.late);
    console.error('[battle thread]', why);
    this.fail?.(new Error('The battle thread failed: ' + why));
    if (!this.running) return;
    this.lost = true;
    this.worker?.terminate();
    this.net.hostGone('The battle stopped because of an error.');
  }

  // Each frame the page draws.
  frame() {
    if (!this.running || this.stopped || this.lost) return;
    const g = this.game,
      run = !g.paused && !g.tacticalMovies?.pausesMode;
    this.clock.frame(run ? g.speed * this.rate : 0);
    if (this.clock.now() - this.heardAt > QUIET_MAX) return this.failed('it stopped answering');
    this.worker.postMessage({ k: 'pace', run, speed: g.speed });
  }

  skipOpening() {
    this.worker?.postMessage({ k: 'skipOpening' });
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.late);
    // (a battle still loading stops loading: main.js)
    this.fail?.(new Error('stopped'));
    this.net?.stop();
    this.copy?.stop();
    this.session?.close();
    this.worker?.terminate();
    this.worker = null;
    for (const wk of this.routeThreads.splice(0)) wk.terminate();
  }
}
