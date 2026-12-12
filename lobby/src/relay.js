// Short-lived counters only. No timer to keep a sleeping room awake, no identifiers or message contents.
let totals = {};
let nextReport = 0;
export function countLobbyEvent(event, amount = 1) {
  totals[event] = (totals[event] || 0) + amount;
  const now = Date.now();
  if (!nextReport) nextReport = now + 60000;
  if (now < nextReport) return;
  console.log({ event: 'lobbyTotals', ...totals });
  totals = {};
  nextReport = now + 60000;
}

const megabyte = 1024 * 1024;
const encoder = new TextEncoder();
const scratch = new Uint8Array(3 * 65536);
function bytes(text) {
  const size = encoder.encodeInto(text, scratch).written;
  scratch.fill(0, 0, size);
  return size;
}

class Allowance {
  constructor(messages, perSecond, capacity, bytesPerSecond) {
    this.messages = this.maximumMessages = messages;
    this.bytes = this.capacity = capacity;
    this.perSecond = perSecond;
    this.bytesPerSecond = bytesPerSecond;
    this.updated = Date.now();
  }

  take(messages, size) {
    const now = Date.now();
    const seconds = Math.max(0, now - this.updated) / 1000;
    this.updated = now;
    this.messages = Math.min(this.maximumMessages, this.messages + seconds * this.perSecond);
    this.bytes = Math.min(this.capacity, this.bytes + seconds * this.bytesPerSecond);
    if (messages > this.messages || size > this.bytes) return false;
    this.messages -= messages;
    this.bytes -= size;
    return true;
  }
}

function greeting(data) {
  if (typeof data?.m !== 'string' || Object.keys(data).length !== 1) return false;
  try {
    const message = JSON.parse(data.m);
    return message?.k === 'hello' && message._part === undefined && message.password === undefined;
  } catch {
    return false;
  }
}

function channel(player, data) {
  if (player.pending) return 'waiting';
  return typeof data?.m === 'string' && data.m.startsWith('{"_part":') ? 'transfer' : 'play';
}

export class RelayBudget {
  constructor(enforce) {
    this.enforce = enforce;
    this.senders = new WeakMap();
    // Count each copy forwarded. Keep greetings and save transfers out of the allowance for gameplay.
    this.waiting = new Allowance(128, 24, 1024 * 1024, 128 * 1024);
    this.play = new Allowance(16000, 2400, 64 * megabyte, 16 * megabyte);
    this.transfer = new Allowance(16000, 1600, 320 * megabyte, 24 * megabyte);
    // Leave room for host updates even when several guests are sending reports together.
    this.guests = {
      play: new Allowance(8000, 1400, 32 * megabyte, 8 * megabyte),
      transfer: new Allowance(8000, 800, 64 * megabyte, 8 * megabyte)
    };
  }

  accept(socket, player, data, raw) {
    // Keep the original combined per-socket ceiling across both traffic classes.
    const kind = player.pending ? 'waiting' : 'admitted';
    let sender = this.senders.get(socket);
    if (!sender) this.senders.set(socket, (sender = {}));
    if (!sender[kind]) {
      // A greeting followed by up to five complete password exchanges, even on a fast connection.
      if (player.pending) sender[kind] = new Allowance(12, 1, 64 * 1024, 8 * 1024);
      else if (player.role === 'host') sender[kind] = new Allowance(8000, 800, 256 * megabyte, 16 * megabyte);
      else sender[kind] = new Allowance(2000, 200, 8 * megabyte, 512 * 1024);
    }
    const size = bytes(raw);
    if (!sender[kind].take(1, size)) {
      countLobbyEvent('senderLimit');
      if (channel(player, data) === 'transfer') socket.close(4012, 'transfer capacity exceeded');
      return false;
    }
    if (player.pending && (size > 16 * 1024 || !greeting(data))) {
      countLobbyEvent('pendingRejected');
      return false;
    }
    return true;
  }

  forward(player, data, frame, copies) {
    const kind = channel(player, data);
    const size = bytes(frame) * copies;
    const guest = player.role === 'join' && this.guests[kind];
    if ((guest && !guest.take(copies, size)) || !this[kind].take(copies, size)) {
      countLobbyEvent(kind + 'Limit');
      if (this.enforce) return false;
    }
    countLobbyEvent(kind + 'Bytes', size);
    countLobbyEvent('deliveries', copies);
    return true;
  }
}
