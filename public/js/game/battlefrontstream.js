import { TacticalStream } from './tacticalstream.js';
import { monitorConnection } from './connectionquality.js';

// The two Planetary fronts each have a scoped session and their own clock.
// Seat, deployment and fire requests stay on the reliable command channel.
export class BattlefrontStream {
  constructor(network, view) {
    this.game = network.game;
    this.session = network.session;
    this.host = network.role === 'host';
    this.network = network;
    this.started = true;
    this.tick = 0;
    this.revision = 0;
    this.corrections = new Map();
    this.gone = new Set();
    this.stream = new TacticalStream(this, view);
    if (!this.host && !network.isNear && typeof document !== 'undefined') this.connection = monitorConnection(this);
    this.unsubscribe = [
      this.session.on('closed', () => this.close()),
      this.session.on('leave', peer => this.forget(peer))
    ];
  }

  forget(peer) {
    this.stream.publisher?.connections.delete(peer);
    this.corrections.delete(peer);
  }

  get peers() {
    return [...this.network.peers].filter(peer => peer !== this.network.starter);
  }

  // starter: the number of a page that hears of the battle in another way (pilotbattle.js)
  connect(peer) {
    if (peer === this.network.starter) return;
    const publisher = this.stream.publisher;
    publisher.connect(peer);
    // The initial roster replaces any effects predating the join.
    publisher.connections.get(peer).delivered = this.stream.sequence;
  }

  tx(peer, message) {
    this.session.send(peer, message);
  }

  receive(peer, message) {
    if (this.closed || !message || typeof message.k !== 'string') return true;
    if (this.host) {
      if (!this.network.peers.has(peer)) return false;
      if (message.k === 'sh-me' || message.k === 'ss-pose')
        return message.revision !== (this.corrections.get(peer) || 0);
      if (message.k === 'ping' && message.probe && Number.isFinite(message.t)) {
        const reply = { k: 'pong', probe: true, t: message.t };
        if (this.session.sendFast) this.session.sendFast(peer, reply);
        else this.tx(peer, reply);
        return true;
      }
      if (message.k !== 'battleAck' && message.k !== 'battleRefresh') return false;
    } else {
      if (peer !== 0) return true;
      const now = performance.now();
      this.connection?.heard(now);
      if (message.k === 'battleCorrection') {
        if (message.revision !== this.revision + 1 || !Array.isArray(message.offset) ||
            message.offset.length !== 3 || !message.offset.every(Number.isFinite)) return true;
        this.revision = message.revision;
        this.network.correctPosition(message.id, message.offset);
        return true;
      }
      if (message.k === 'pong' && message.probe) {
        this.connection?.echo(message.t, now);
        return true;
      }
      if (message.k !== 'battleState') return false;
    }
    this.stream.receive(peer, message);
    return true;
  }

  // The host held the battle or let it go on (tacticalstream.js). A menu open here keeps this page's own hold until it closes.
  applyPause(isPaused) {
    const { game, network } = this;
    game.userPaused = isPaused;
    if (game.menus?.pauseHeld) game.menus.wasPaused = isPaused;
    else game.paused = isPaused;
    network.paceChanged?.();
  }

  // A correction refers to one predicted pose. Preserve movement made since
  // then and ignore older poses still in flight until the guest has applied it.
  correct(peer, id, offset) {
    const revision = (this.corrections.get(peer) || 0) + 1;
    this.corrections.set(peer, revision);
    this.tx(peer, { k: 'battleCorrection', id, revision, offset });
  }

  publish(events) {
    this.tick++;
    this.stream.record(events);
    this.stream.publish();
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    for (const unsubscribe of this.unsubscribe) unsubscribe?.();
    this.connection?.close();
    this.stream.close();
  }
}
