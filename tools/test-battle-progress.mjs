import assert from 'node:assert/strict';
import { battleProgress } from '../public/js/game/loadscreen.js';

function dialog(controls) {
  const values = new Map();
  const hidden = new Set();
  return {
    values, hidden,
    ctl: name => controls.includes(name) ? { style: {} } : null,
    show(name, visible) {
      if (visible) hidden.delete(name);
      else hidden.add(name);
    },
    setText() {},
    progress(name, value) {
      assert.ok(controls.includes(name) && !hidden.has(name));
      values.set(name, value);
    }
  };
}

const numbered = ['IDC_PROGRESS0', 'IDC_PROGRESS1', 'IDC_PLAYER_NAME_0', 'IDC_PLAYER_NAME_1'];
const solo = 'IDC_PROGRESS_SOLO';
for (const controls of [numbered, [solo], [...numbered, solo]]) {
  const screen = dialog(controls);
  battleProgress(screen, {}).mine(0.6);
  assert.equal(screen.values.get(controls.includes(solo) ? solo : numbered[0]), 0.6);
}

const listeners = new Map();
function open(me) {
  const session = {
    on(event, receive) {
      assert.equal(event, 'message');
      listeners.set(me, receive);
      return () => listeners.delete(me);
    },
    send(peer, message) {
      listeners.get(peer)?.(me, message);
    },
    broadcast(message, except) {
      for (const peer of listeners.keys()) if (peer !== me && peer !== except) this.send(peer, message);
    }
  };
  const screen = dialog(numbered);
  const players = [{ human: true, peer: 0 }, { human: false }, { human: true, peers: [1, 2] }];
  const progress = battleProgress(screen, { players, net: { session, me } });
  return { ...progress, bars: () => numbered.slice(0, 2).map(name => screen.values.get(name)) };
}

const first = open(1);
first.mine(1);
const host = open(0);
host.mine(0.8);
assert.deepEqual(host.bars(), [0.8, 0]);
const last = open(2);
assert.deepEqual(last.bars(), [0.8, 0]);
last.mine(0.5);
host.mine(0.3);
for (const screen of [host, first, last]) assert.deepEqual(screen.bars(), [0.8, 0.5]);
last.mine(1);
host.mine(1);
for (const screen of [host, first, last]) {
  assert.deepEqual(screen.bars(), [1, 1]);
  screen.close();
}
assert.equal(listeners.size, 0);
