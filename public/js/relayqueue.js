// Pace split transfers below the lobby allowance. Keep reliable messages in order for that peer
// while other peers and connection signalling can continue. Direct data channels skip the queue.
const megabyte = 1024 * 1024;
const encoder = new TextEncoder();

export class RelayQueue {
  constructor(session) {
    this.session = session;
    this.queues = new Map();
    this.updated = null;
    this.timer = null;
    this.held = 0;
  }

  has(peer) {
    return this.queues.has(peer);
  }

  send(peer, text) {
    const message = { t: 'to', to: peer, d: { m: text } };
    const transfer = text.startsWith('{"_part":');
    if (!transfer && !this.has(peer)) return this.session.out(message);
    const frame = JSON.stringify(message);
    const size = encoder.encode(frame).byteLength;
    // Never discard an individual save fragment and leave the receiver waiting for it.
    if (this.held + size > (this.session.host ? 768 : 96) * megabyte) {
      this.session.close();
      this.session.emit('closed', 'Too much queued multiplayer data');
      return;
    }
    let queue = this.queues.get(peer);
    if (!queue) this.queues.set(peer, (queue = { frames: [], head: 0, bytes: 0 }));
    queue.frames.push({ frame, size, transfer });
    queue.bytes += size;
    this.held += size;
    if (!this.timer) this.flush();
  }

  flush() {
    const socket = this.session.ws;
    if (!this.queues.size || socket?.readyState !== 1 || this.session.connected === false || this.session.closing) return;
    const now = performance.now();
    const host = this.session.host;
    const burst = (host ? 32 : 4) * megabyte;
    const rate = (host ? 12 : 0.375) * megabyte;
    const seconds = this.updated === null ? 0 : (now - this.updated) / 1000;
    this.bytes = Math.min(burst, (this.bytes ?? burst) + seconds * rate);
    this.frames = Math.min(1000, (this.frames ?? 1000) + seconds * (host ? 600 : 150));
    this.updated = now;
    while (this.queues.size && !(socket.bufferedAmount > 4 * megabyte)) {
      let advanced = false;
      for (const [peer, queue] of this.queues) {
        const { frame, size, transfer } = queue.frames[queue.head];
        if (transfer) {
          if (this.bytes < size || this.frames < 1) continue;
          this.bytes -= size;
          this.frames--;
        }
        socket.send(frame);
        queue.frames[queue.head++] = null;
        this.held -= size;
        queue.bytes -= size;
        if (!queue.bytes) this.queues.delete(peer);
        advanced = true;
      }
      if (!advanced) break;
    }
    if (this.queues.size && !this.timer) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.flush();
      }, 20);
    }
  }

  remove(peer) {
    this.held -= this.queues.get(peer)?.bytes || 0;
    this.queues.delete(peer);
  }

  clear() {
    clearTimeout(this.timer);
    this.timer = null;
    this.queues.clear();
    this.held = 0;
  }
}
