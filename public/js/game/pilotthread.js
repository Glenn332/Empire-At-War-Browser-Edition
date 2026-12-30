// A pilot's battle in space whose steps run on the battle thread (spacebattleworker.js), as those of a strategy battle do.
// There the battle has nobody's page: the player who started it is a pilot like one who joined (spacenet.js), only that
// their messages go straight to the thread. This is the page's end of that line; pilotbattle.js is the other one.
import { cleanName, NetSession } from '../net.js';
import { ownText } from '../ownlabels.js';
import { sceneryBoxes } from './fleetscript.js';
import { keepHosting } from './hiddenhost.js';
import { battlefrontBinding, connectDropIn, HotJoin } from './hotjoin.js';
import { chosenModes, ownValues } from './settingsview.js';
import { SpaceNet } from './spacenet.js';
import { spaceCfg } from './spaceshooter.js';

// The switch in the address that keeps every battle on the page.
const SWITCH = 'nopilotthread';
const LOOK_EVERY = 1000; // between looks at the settings of the game, in ms
const LEAVE_AFTER = 5000; // from the word that the battle has stopped to its end, in ms
const TICK = 1 / 30;

// What of them the battle itself goes by: how well enemies fly, and how fast everything does.
const flightSettings = ({ skill, speed }) => ({ skill, speed });

// Whether this battle runs there: every mode in it that has a script asks for it (Battle_Thread). Battles with a save, a
// campaign or a planet below stay on the page.
export async function wantsPilotThread(setup) {
  if (new URLSearchParams(location.search).has(SWITCH) || setup.pilotThread === false) return false;
  if (
    setup.shooterNet?.role === 'client' ||
    setup.campaign ||
    setup.restore ||
    setup.replay ||
    setup.orbitalSpace ||
    setup.benchmark ||
    setup.spectate
  )
    return false;
  const modes = (await chosenModes(setup)).filter(mode => mode.script);
  return modes.length > 0 && modes.every(mode => mode.battleThread);
}

// What the thread has to know about the player before the first script runs.
export const pilotStart = async ({ setup, human, world, scenery }) => ({
  name: setup.shooterNet?.name || human.name,
  seed: setup.seed,
  settings: await ownValues(setup),
  flight: flightSettings(spaceCfg),
  boxes: sceneryBoxes(world, scenery)
});

// Stands in for the network (NetSession): what the page sends goes to the thread, and nobody else is there.
class ThreadLine {
  constructor(mirror) {
    this.id = 0;
    this.mirror = mirror;
    this.handlers = new Map();
  }

  on(event, handler) {
    const list = this.handlers.get(event) || [];
    this.handlers.set(event, [...list, handler]);
    return () =>
      this.handlers.set(
        event,
        this.handlers.get(event).filter(other => other !== handler)
      );
  }

  hear(message) {
    for (const handler of this.handlers.get('message') || []) handler(0, message);
  }

  // A shot says which moment of the battle the picture showed.
  send(peer, message) {
    if (message.k === 'ss-l') message.seen = this.mirror.clock;
    this.mirror.worker.postMessage({ k: 'pilot', m: message });
  }
}

// The other players of a battle this page started. Their connections stay with the page, which hands on what they send
// to the thread and what the thread has for them.
class Guests {
  role = 'host';

  constructor(net, cfg) {
    this.net = net;
    this.cfg = cfg;
    this.game = net.game;
    this.peers = new Set();
    this.names = new Map(cfg.names || []);
    this.offs = [];
  }

  async open() {
    const { cfg, offs } = this,
      session = (this.session = cfg.session || new NetSession());
    if (cfg.room) session.seatDropIn = peer => this.net.seatDropIn(peer);
    if (!cfg.session) await connectDropIn(session, cfg.room, cfg.name || 'Host', peer => session.seatDropIn(peer));
    // the player left while the room was being opened
    if (this.net.isDisposed) return session.close();
    offs.push(
      session.on('message', (peer, message) => this.hear(peer, message)),
      session.on('join', (peer, name) => this.names.set(peer, cleanName(name, 'Player ' + peer))),
      session.on('leave', peer => this.leave(peer))
    );
    if (cfg.hot) this.hot = HotJoin.for(this.game, session, cfg.hot, battlefrontBinding(this));
  }

  setupFor() {
    return this.net.setupFor();
  }

  tell(message) {
    this.net.mirror.worker.postMessage({ k: 'pilot', ...message });
  }

  hear(peer, message) {
    // (the votes for the next battle are counted here, where it starts)
    if (message?.k === 'ss-vote') return this.net.seatOf(peer) && this.next?.countVote(peer, message.i);
    this.tellSeats();
    if (message?.k === 'ss-ready') this.peers.add(peer);
    this.tell({ from: peer, m: message });
  }

  // Who plays what changes as players come and go.
  tellSeats() {
    const seats = { seats: this.game.setup.players, names: [...this.names] },
      now = JSON.stringify(seats);
    if (now === this.seatsTold) return;
    this.seatsTold = now;
    this.tell(JSON.parse(now));
  }

  leave(peer) {
    this.peers.delete(peer);
    this.next?.forget(peer);
    this.tell({ from: peer, left: true });
  }

  get next() {
    return this.game.spaceShooter?.scoreScreen?.next;
  }

  send(peer, message, fast) {
    if (fast) this.session.sendFast(peer, message);
    else this.session.send(peer, message);
  }

  close() {
    for (const off of this.offs) off();
  }
}

export class ThreadNet extends SpaceNet {
  isNear = true; // there is no connection that could be slow

  // cfg: how the others are connected, in a battle that is not fought alone
  constructor(game, mirror, cfg = null) {
    super(game, { role: 'client', session: new ThreadLine(mirror), name: cfg?.name || game.human.name });
    this.guests = cfg && new Guests(this, cfg);
    this.mirror = mirror;
    if (!cfg) this.chat = null; // nobody to talk to
    mirror.hearPilot = ({ to, m: message, fast }) => (to ? this.guests?.send(to, message, fast) : this.session.hear(message));
    mirror.onStopped = () => this.leaveStopped();
    // every picture, as the way to the thread costs nothing
    this.poseEvery = 0;
  }

  async start() {
    await this.guests?.open();
    if (this.isDisposed) return;
    await super.start();
    if (this.guests) this.hiddenClock = keepHosting(this.game, TICK);
    this.settingsClock = setInterval(() => this.tellFlight(), LOOK_EVERY);
  }

  // The thread has stopped, and with it the battle of everyone in it. It ends here without a winner, and for the others
  // as when the host leaves, unless a step comes after all.
  leaveStopped() {
    const { game, mirror, guests } = this;
    clearTimeout(this.leaveClock); // (it stops twice when the battle is paused in between)
    game.spaceShooter?.announce(ownText('The battle stopped responding. Please save a battle report and send it to us.'), 'bad');
    this.leaveClock = setTimeout(() => {
      if (!mirror.silent || game.over) return;
      guests?.session.close();
      // what it is stuck in would go on behind the scores
      mirror.stop();
      game.gameOver(null);
    }, LEAVE_AFTER);
  }

  // The settings of the game and the rows of the Tweaks that can be moved during the battle.
  tellFlight() {
    const settings = flightSettings(spaceCfg),
      moved = this.world.forceRules.refresh(),
      now = JSON.stringify([settings, moved]);
    if (now === this.flightTold) return;
    this.flightTold = now;
    this.session.send(0, { k: 'ss-flight', settings, moved });
  }

  // Alone, the next battle is nobody else's business.
  get party() {
    return this.guests;
  }

  // The mirror of the battle thread is there already, with every ship in its place.
  makeMirror() {
    return this.mirror;
  }

  begin({ time }) {
    this.started = true;
    this.world.time = time;
  }

  // Poses are made in steps, so the time of one is that of the steps before it.
  poseTime() {
    return this.flown * 1000;
  }

  // The player's own craft stands still with the battle and flies at its speed.
  clientFrame(real) {
    const { paused, speed, tacticalMovies } = this.game;
    for (const record of this.mirror.queue) this.learnLooks(record.fresh);
    super.clientFrame(paused || tacticalMovies?.pausesMode ? 0 : real * speed);
  }

  afterMirror(real) {
    const { paused, speed, tacticalMovies } = this.game;
    super.afterMirror(paused || tacticalMovies?.pausesMode ? 0 : real * speed);
  }

  dispose() {
    this.isDisposed = true;
    clearInterval(this.settingsClock);
    clearTimeout(this.leaveClock);
    this.hiddenClock?.stop();
    this.guests?.close();
    super.dispose();
  }
}
