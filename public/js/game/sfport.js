// The link between a page and a Starfighter battle run on a thread of its own (sfbattlelink.js, sfbattleworker.js):
// the part of a NetSession (net.js) that SfNet uses, over a MessagePort. Nothing is lost on it or comes out of order.

import { FAR, SHIP_SHOTS_FAR } from './sfnetwire.js';

// The peer ids of its two ends. (A hosted battle's pilots have the host's page at 0 and their own ids from the relay:
// the page that holds the thread is neither.)
export const THREAD_PEER = 0;
export const PAGE_PEER = 1;

// What this link does differently from one to another computer (SfNet `link`, sfnetwire.js LINK): every step's news
// goes out, with every ship in it, each step's snapshot whole, and the copy is drawn little more than a step behind
// the battle. Its shots are those a joined pilot's page is sent: none further than FAR from the pilot, and no ship's
// shot further than SHIP_SHOTS_FAR unless it is at the pilot's craft (sfnethost.js snapshotFor); but every ship's
// shot past that is sent too, only to be seen (sffarbolts.js).
export const PORT_LINK = { every: 0, wait: 1 / 30 + 0.01, delay: 0.05, farEvery: 1, far: FAR, shipShots: SHIP_SHOTS_FAR, bolts: Infinity, mode: 0.1, flags: 0.1, part: Infinity };
// The page's choice (sfbattlelink.js): ?noshotcut every shot of the battle whole; ?shipfar=N ships' shots whole out
// to N rather than SHIP_SHOTS_FAR; ?nofarbolts none past that.
export function portLink({ all = false, shipFar = 0, noBolts = false } = {}) {
  if (all) return { ...PORT_LINK, far: Infinity, shipShots: Infinity, bolts: 0 };
  return { ...PORT_LINK, shipShots: shipFar > 0 ? shipFar : PORT_LINK.shipShots, bolts: noBolts ? 0 : PORT_LINK.bolts };
}

export class PortSession {
  constructor(port, id) {
    this.port = port;
    this.id = id;
    this.peer = id === THREAD_PEER ? PAGE_PEER : THREAD_PEER;
    this.heard = { message: new Set(), bytes: new Set(), join: new Set(), leave: new Set(), closed: new Set() };
    port.onmessage = e => {
      const m = e.data;
      if (m instanceof ArrayBuffer) this.tell('bytes', this.peer, m);
      else this.tell('message', this.peer, m);
    };
  }

  on(kind, f) {
    this.heard[kind].add(f);
    return () => this.heard[kind].delete(f);
  }

  tell(kind, ...a) {
    for (const f of [...this.heard[kind]]) f(...a);
  }

  send(to, msg) {
    if (to === this.peer) this.port.postMessage(msg);
  }

  sendFast(to, msg) {
    this.send(to, msg);
  }

  // (the bytes are handed over, not copied: the sender is done with them)
  sendBytes(to, bytes) {
    if (to !== this.peer) return;
    const whole = bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer;
    this.port.postMessage(whole, [whole]);
  }

  broadcast(msg) {
    this.send(this.peer, msg);
  }

  linkMode() {
    return 'direct';
  }

  close() {
    this.port.onmessage = null;
    this.port.close();
  }
}
