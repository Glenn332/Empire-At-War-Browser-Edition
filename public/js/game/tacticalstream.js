// Transport boundary for a tactical simulation. Peers own separate baselines.
// A delayed peer skips intermediate poses but keeps the intervening effects.
import { tacticalChanges, tacticalPatched } from './spacepatch.js';
import { CampaignPublisher, CampaignSubscriber } from './campaignstream.js';

const outgoing = { campaignState: 'battleState', campaignRefresh: 'battleRefresh', campaignAck: 'battleAck' };
const incoming = Object.fromEntries(Object.entries(outgoing).map(([name, wire]) => [wire, name]));

// 15 updates a second. The battle steps 30 times a second, so an update falls due just as a step ends: one that ends
// a little early still sends it instead of leaving it to the step after.
const INTERVAL = 1000 / 15,
  EARLY = 12;

// How many updates may be on their way to a player: those the connection takes that long to answer, and one more, so a
// player far away gets as many a second as one nearby. Never more than that, or movement would queue up behind a slow link.
const MOST_UNDERWAY = 5;
const underway = connection => Math.min(MOST_UNDERWAY, Math.max(2, Math.ceil((connection.roundTrip + EARLY) / INTERVAL) + 1));

export class TacticalStream {
  constructor(lock, view) {
    this.lock = lock;
    this.view = view;
    this.events = [];
    this.sequence = 0;
    this.next = 0;
    const send = (peer, message) => {
      if (!lock.closed && !lock.gone.has(peer)) lock.tx(peer, { ...message, k: outgoing[message.k] });
    };
    if (lock.host) {
      this.publisher = new CampaignPublisher(send);
      // A paused or finished simulation may never produce another step.
      this.retry = setInterval(() => {
        if (lock.game.paused || lock.game.over) this.publish();
      }, 250);
      for (const peer of lock.peers) this.publisher.connect(peer);
    } else {
      this.subscriber = new CampaignSubscriber(message => send(0, message), state => this.apply(state), tacticalPatched);
    }
    lock.tacticalStream = this;
  }

  receive(peer, message) {
    if (!this.publisher && peer === 0 && message.k === 'battleFeedback') {
      if (typeof message.reason === 'string' && typeof message.command === 'string')
        this.lock.game.commandResult({ c: message.command }, { why: message.reason, soft: !!message.soft });
      return;
    }
    if (this.publisher && message.k === 'battleSaveRequest') return this.sendSave(peer, message);
    if (!this.publisher && peer === 0 && message.k === 'battleSave') {
      if (!this.pending || message.id !== this.pending.id) return;
      if (message.error) this.pending.reject(new Error(message.error));
      else if (message.part) this.pending.reader.receive(message.part);
      return;
    }
    if (!Object.hasOwn(incoming, message.k)) return;
    if (this.publisher) this.publisher.receive(peer, { ...message, k: incoming[message.k] }, performance.now());
    else if (peer === 0 && message.k === 'battleState') this.subscriber.receive(message);
  }

  feedback(player, command, result) {
    if (!result?.why) return;
    for (const [peer, seat] of this.lock.playerOf) {
      if (player !== seat || this.lock.gone.has(peer)) continue;
      if (peer === 0) this.lock.game.commandResult(command, result);
      else this.lock.tx(peer, { k: 'battleFeedback', command: command.order?.c || command.c, reason: result.why, soft: !!result.soft });
    }
  }

  async sendSave(peer, message) {
    const connection = this.publisher.connections.get(peer);
    if (!connection || !Number.isSafeInteger(message.id)) return;
    const { game } = this.lock;
    const reply = response => {
      if (!this.lock.closed) this.lock.tx(peer, { k: 'battleSave', id: message.id, ...response });
    };
    const now = performance.now();
    if (game.setup.campaign || game.noSave || this.lock.resyncing || now - (connection.savedAt ?? -Infinity) < 30000)
      return reply({ error: 'The battle cannot be saved right now. Try again shortly.' });
    connection.savedAt = now;
    try {
      const { snapshotNow } = await import('./savegame.js');
      const save = await snapshotNow(game, String(message.name || '').slice(0, 100));
      const transfer = new CampaignPublisher((recipient, part) => reply({ part }));
      transfer.connect(peer);
      await transfer.publish(peer, save, now);
    } catch (error) {
      reply({ error: String(error.message || error) });
    }
  }

  requestSave(name) {
    if (this.pending) return this.pending.promise;
    const id = this.saveId = (this.saveId || 0) + 1;
    const pending = this.pending = { id };
    pending.promise = new Promise((resolve, reject) => {
      pending.reject = reject;
      pending.reader = new CampaignSubscriber(() => {}, resolve);
      pending.timer = setTimeout(() => reject(new Error('Timed out waiting for the host save.')), 180000);
      this.lock.tx(0, { k: 'battleSaveRequest', id, name });
    }).finally(() => {
      clearTimeout(pending.timer);
      this.pending = null;
    });
    return pending.promise;
  }

  record(events) {
    for (const event of events) this.events.push([++this.sequence, event]);
    // Expire old cosmetic effects if a connection stops acknowledging.
    if (this.events.length > 2048) this.events.splice(0, this.events.length - 2048);
  }

  publish(now = performance.now()) {
    const { lock, publisher } = this;
    if (!publisher || !lock.started || lock.closed || lock.resyncing || !this.view.available()) return;
    const { paused, speed, over } = lock.game;
    const stopped = !!(paused || over);
    if (now < this.next - EARLY && this.stopped === stopped) return;
    const onTime = !stopped && this.stopped === false && Math.abs(now - this.next) < INTERVAL;
    this.stopped = stopped;
    this.next = onTime ? this.next + INTERVAL : now + (stopped ? 250 : INTERVAL);
    const peers = lock.peers.filter(peer => !lock.gone.has(peer));
    const ready = peers.filter(peer => {
      const connection = publisher.connections.get(peer);
      if (stopped && connection && connection.sequence > connection.acknowledged && now - connection.lastAck > 2000)
        connection.refresh = true;
      // Capture the newest pose when a slot opens instead of queuing stale movement.
      if (!connection || !publisher.ready(peer, now)) return false;
      if (connection.sequence - connection.acknowledged < underway(connection)) return true;
      if (now - connection.lastAck >= 5000) connection.refresh = true;
      return connection.refresh;
    });
    if (!ready.length) return;
    const snapshot = this.view.capture();
    const common = { tick: this.view.tick ?? lock.tick, paused: !!paused, speed, snapshot, report: lock.game.reportView?.outcome?.() || null };
    const differences = new Map();
    const difference = (before, after) => {
      if (!differences.has(before.common)) differences.set(before.common, tacticalChanges(before.common, after.common));
      const patch = differences.get(before.common);
      if (!patch && before.through === after.through) return null;
      const result = patch ? { common: patch } : {};
      if (before.through !== after.through) {
        // A delta requires its exact predecessor, so it only needs new effects.
        result.events = [after.events.filter(([id]) => id > before.through)];
        result.through = [after.through];
      }
      return result;
    };
    let delivered = this.sequence;
    for (const peer of peers) delivered = Math.min(delivered, publisher.connections.get(peer).delivered || 0);
    this.events = this.events.filter(([id]) => id > delivered);
    for (const peer of ready) {
      const acknowledged = publisher.connections.get(peer).delivered || 0;
      const events = this.events.filter(([id]) => id > acknowledged);
      const personal = this.view.forPeer?.(peer, snapshot);
      const shared = personal ? { ...common, snapshot: personal } : common;
      publisher.publish(peer, { common: shared, events, through: this.sequence }, now, difference).catch(console.error);
    }
  }

  async apply({ common, events, through }) {
    const { lock } = this;
    if (lock.closed || common.tick < lock.tick) return;
    const fresh = events.filter(([id]) => id > this.sequence).map(([, event]) => event);
    await this.view.apply(common.snapshot, fresh);
    if (lock.closed) return;
    if (common.report) lock.game.reportView?.receiveOutcome?.(common.report);
    this.sequence = through;
    lock.tick = common.tick;
    if (!lock.applyPause) return;
    if (lock.game.speed !== common.speed) {
      lock.game.speed = common.speed;
      lock.network?.paceChanged?.();
    }
    if (!!lock.game.userPaused !== common.paused) lock.applyPause(common.paused);
  }

  close() {
    this.pending?.reject(new Error('Battle closed before the save was received.'));
    clearInterval(this.retry);
    this.publisher?.connections.clear();
    this.events.length = 0;
  }
}
