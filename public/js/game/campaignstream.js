// Ordered, reliable transport. The simulation owns the clock. Each connection has
// its own baseline so a slow reader can skip updates without delaying other seats.
const PART = 12000;
const MAX_PARTS = 4096;
const WINDOW = 5;
const REFRESH = 60000;

// Immutable JSON trees. A replacement has one element, a deletion none, and
// branches contain only the changed children. Unchanged subtrees retain identity.
export function changes(before, after) {
  if (before === after) return null;
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object' || Array.isArray(before) !== Array.isArray(after))
    return [after];
  if (Array.isArray(after) && before.length !== after.length) return [after];
  let patch = null;
  for (const key of Object.keys(after)) {
    const change = changes(Object.hasOwn(before, key) ? before[key] : undefined, after[key]);
    if (change) (patch ||= Object.create(null))[key] = change;
  }
  if (!Array.isArray(after))
    for (const key of Object.keys(before)) if (!Object.hasOwn(after, key)) (patch ||= Object.create(null))[key] = [];
  return patch;
}

export function patched(before, patch) {
  if (!patch) return before;
  if (Array.isArray(patch)) return patch[0];
  const result = Array.isArray(before) ? before.slice() : { ...before };
  for (const [key, change] of Object.entries(patch)) {
    if (key === '__proto__') throw new Error('Invalid campaign field');
    if (Array.isArray(change) && !change.length) delete result[key];
    else result[key] = patched(before[key], change);
  }
  return result;
}

async function encode(frame) {
  const text = JSON.stringify(frame);
  if (text.length < 1500) return text;
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += PART)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + PART));
  return '!' + btoa(binary);
}

async function decode(text) {
  if (text[0] !== '!') return JSON.parse(text);
  const bytes = Uint8Array.from(atob(text.slice(1)), character => character.charCodeAt(0));
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
}

export class CampaignPublisher {
  constructor(send) {
    this.send = send;
    this.connections = new Map();
  }

  connect(peer) {
    this.connections.set(peer, { sequence: 0, acknowledged: 0, refreshed: -Infinity, lastAck: 0, baseline: null, sentAt: new Map(), roundTrip: 0 });
  }

  receive(peer, message, now) {
    const connection = this.connections.get(peer);
    if (!connection) return;
    if (message.k === 'campaignRefresh' && now - connection.refreshed >= 1000) connection.refresh = true;
    if (message.k !== 'campaignAck' || !Number.isSafeInteger(message.sequence)) return;
    if (message.sequence <= connection.acknowledged || message.sequence > connection.sequence) return;
    connection.acknowledged = message.sequence;
    // The shortest way there and back is the connection's own: a longer one waited behind earlier updates.
    const roundTrip = now - connection.sentAt.get(message.sequence);
    if (roundTrip >= 0) connection.roundTrip = Math.min(connection.roundTrip || Infinity, Math.max(1, roundTrip));
    for (const sequence of connection.sentAt.keys()) if (sequence <= message.sequence) connection.sentAt.delete(sequence);
    if (Number.isSafeInteger(message.through) && message.through <= connection.through)
      connection.delivered = Math.max(connection.delivered || 0, message.through);
    connection.lastAck = now;
  }

  ready(peer, now) {
    const connection = this.connections.get(peer);
    return connection && !connection.sending &&
      (connection.sequence - connection.acknowledged < WINDOW || now - connection.lastAck >= 5000);
  }

  async publish(peer, state, now, difference = changes) {
    const connection = this.connections.get(peer);
    if (!this.ready(peer, now)) return false;
    const full = connection.refresh || now - connection.refreshed >= REFRESH ||
      connection.sequence - connection.acknowledged >= WINDOW;
    const patch = full ? [state] : difference(connection.baseline, state);
    if (!patch) return false;
    connection.sending = true;
    connection.refresh = false;
    try {
      const sequence = connection.sequence + 1;
      const text = await encode({ base: full ? 0 : connection.sequence, patch });
      if (this.connections.get(peer) !== connection) return false;
      const count = Math.ceil(text.length / PART);
      if (count > MAX_PARTS) throw new Error('Campaign update exceeds transfer limit');
      connection.sequence = sequence;
      connection.sentAt.set(sequence, now);
      connection.through = state.through;
      if (full) connection.refreshed = connection.lastAck = now;
      for (let index = 0; index < count; index++)
        this.send(peer, { k: 'campaignState', sequence, index, count, text: text.slice(index * PART, (index + 1) * PART) });
      connection.baseline = state;
      return true;
    } catch (error) {
      connection.refresh = true;
      throw error;
    } finally {
      connection.sending = false;
    }
  }
}

export class CampaignSubscriber {
  constructor(send, apply, restore = patched) {
    this.restore = restore;
    this.send = send;
    this.apply = apply;
    this.sequence = 0;
    this.queue = Promise.resolve();
  }

  receive(message) {
    const { sequence, index, count, text } = message;
    if (!Number.isSafeInteger(sequence) || sequence <= this.sequence || !Number.isInteger(count) || count < 1 ||
        count > MAX_PARTS || typeof text !== 'string' || text.length > PART) return;
    if (index === 0) this.incoming = { sequence, count, parts: [] };
    const incoming = this.incoming;
    if (!incoming || incoming.sequence !== sequence || incoming.count !== count || incoming.parts.length !== index) return;
    incoming.parts.push(text);
    if (incoming.parts.length < count) return;
    this.incoming = null;
    this.queue = this.queue.then(async () => {
      if (sequence <= this.sequence) return;
      const { base, patch } = await decode(incoming.parts.join(''));
      if (base && base !== this.sequence) {
        this.send({ k: 'campaignRefresh' });
        return;
      }
      const state = this.restore(this.state, patch);
      await this.apply(state, this.state);
      this.appliedAt = performance.now();
      this.state = state;
      this.sequence = sequence;
      this.send({ k: 'campaignAck', sequence, through: state.through });
    }).catch(error => {
      console.error('Campaign update failed', error);
      this.send({ k: 'campaignRefresh' });
    });
  }
}
