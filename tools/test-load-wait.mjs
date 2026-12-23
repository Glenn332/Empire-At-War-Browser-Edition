// A multiplayer battle waiting for a player who has not finished loading: the loading screen says who and what they
// last said, the host can go on without them after a while (at once when their battle failed to start), a player
// lost before the battle listened does not hold it, and a player gone on without stays out.
import assert from 'node:assert/strict';
globalThis.window ||= globalThis;
globalThis.addEventListener ||= () => {};
globalThis.removeEventListener ||= () => {};
const { Lockstep, waitText, loadBeacon, LOAD_SKIP_MS } = await import('../public/js/game/netgame.js');

// Two pages on one fake connection. Messages arrive on the next microtask.
function pair() {
  const sides = [0, 1].map(me => {
    const on = new Map();
    return {
      me,
      on: new Map(),
      links: new Map([[1 - me, {}]]),
      host: me === 0,
      emit(ev, ...a) {
        for (const f of on.get(ev) || []) f(...a);
      },
      session: null,
      api: {
        id: me,
        on(ev, f) {
          if (!on.has(ev)) on.set(ev, new Set());
          on.get(ev).add(f);
          return () => on.get(ev).delete(f);
        },
        send: (to, m) => deliver(me, to, m),
        broadcast: m => deliver(me, 1 - me, m)
      }
    };
  });
  const cut = new Set();
  const deliver = (from, to, m) => {
    if (cut.has(to)) return;
    const copy = JSON.parse(JSON.stringify(m));
    queueMicrotask(() => sides[to].emit('message', from, copy));
  };
  for (const s of sides) s.api.raw = s;
  return { host: sides[0], joiner: sides[1], cut };
}
const settle = () => new Promise(r => setTimeout(r, 0));

function gameFor(side, extra = {}) {
  const players = [
    { name: 'Host', human: true },
    { name: 'Bauer', human: true }
  ];
  const g = {
    setup: {
      campaign: extra.campaign || null,
      players: [
        { human: true, peer: 0 },
        { human: true, peer: 1 }
      ]
    },
    world: { players, units: [], projectiles: [], time: 0 },
    shown: [],
    messages: [],
    took: [],
    loadWait(info, skip) {
      this.shown.push({ text: waitText(info), skip, info });
    },
    takeOver(p) {
      this.took.push(p.name);
      return true;
    },
    message(t) {
      this.messages.push(t);
    },
    ...extra
  };
  g.lastWait = () => g.shown.at(-1);
  return g;
}

const realNow = performance.now.bind(performance);
let clock = realNow();
performance.now = () => clock;

// the host waits: it says who for and what they last said, and offers to go on only after LOAD_SKIP_MS
{
  const { host, joiner } = pair();
  const hg = gameFor(host),
    lock = new Lockstep(hg, { session: host.api, me: 0 });
  let begun = false;
  lock.ready().then(() => (begun = true));
  assert.match(hg.lastWait().text, /^Waiting for Bauer/, 'the host says who it waits for: ' + hg.lastWait().text);
  assert.equal(hg.lastWait().skip, null, 'no way on yet');

  const stopBeacon = loadBeacon({ session: joiner.api, me: 1 }, () => ({ stage: 'Preparing the battle' }));
  await settle();
  lock.showWait();
  assert.equal(hg.lastWait().text, 'Waiting for Bauer (preparing the battle)', 'it shows the stage the joiner is on');

  clock += 25000;
  lock.showWait();
  assert.match(hg.lastWait().text, /Bauer \(no word for 25 s\)/, 'a joiner that went quiet is called out: ' + hg.lastWait().text);
  assert.match(hg.lastWait().text, /go on without them in 35 s/, 'and the host is told when it can go on');
  assert.equal(hg.lastWait().skip, null);

  clock += LOAD_SKIP_MS;
  lock.showWait();
  const skip = hg.lastWait().skip;
  assert.equal(typeof skip, 'function', 'after a minute the host may go on without them');
  stopBeacon();

  // the joiner, still loading, finds out when it is done
  const jg = gameFor(joiner),
    jlock = new Lockstep(jg, { session: joiner.api, me: 1 });
  skip();
  await settle();
  assert.ok(begun, 'the host battle begins without the joiner');
  assert.deepEqual(lock.collected.at(-1), [1, { c: 'left' }], 'the first turn hands their side to the computer');
  for (let i = 0; i < 9; i++) if (lock.step()) lock.stepped();
  assert.deepEqual(hg.took, ['Bauer'], 'and running it does');

  let jbegun = false;
  jlock.ready().then(() => (jbegun = true));
  await settle();
  await settle();
  assert.ok(!jbegun, 'the joiner left out does not start a battle that is long under way');
  assert.ok(jlock.leftOut, 'it knows it was left out');
  assert.match(jg.lastWait().text, /^The host went on without you\./, jg.lastWait().text);
  lock.close();
  jlock.close();
}

// a joiner whose battle could not start: the host may go on at once
{
  const { host, joiner } = pair();
  const hg = gameFor(host),
    lock = new Lockstep(hg, { session: host.api, me: 0 });
  lock.ready();
  const stop = loadBeacon({ session: joiner.api, me: 1 }, () => ({ stage: 'Preparing the battle', failed: true }));
  await settle();
  lock.showWait();
  assert.match(hg.lastWait().text, /Bauer \(the battle could not start on their machine\)/, hg.lastWait().text);
  assert.equal(typeof hg.lastWait().skip, 'function', 'a failed joiner can be left at once');
  stop();
  lock.close();
}

// a joiner the host lost while the battle was loading does not hold it
{
  const { host } = pair();
  host.links.delete(1);
  const hg = gameFor(host),
    lock = new Lockstep(hg, { session: host.api, me: 0 });
  let begun = false;
  lock.ready().then(() => (begun = true));
  await settle();
  assert.ok(begun, 'a battle whose only joiner is already gone begins at once');
  lock.close();
}

// a joiner that has lost the host says so instead of waiting
{
  const { joiner } = pair();
  joiner.links.delete(0);
  const jg = gameFor(joiner, { campaign: {} }),
    lock = new Lockstep(jg, { session: joiner.api, me: 1 });
  lock.ready();
  lock.showWait();
  assert.equal(jg.lastWait().text, 'The connection to the host was lost.');
  lock.close();
}

// both load normally: the line goes away when the battle begins
{
  const { host, joiner } = pair();
  const hg = gameFor(host),
    jg = gameFor(joiner);
  const lock = new Lockstep(hg, { session: host.api, me: 0 }),
    jlock = new Lockstep(jg, { session: joiner.api, me: 1 });
  let n = 0;
  lock.ready().then(() => n++);
  jlock.ready().then(() => n++);
  await settle();
  await settle();
  await settle();
  assert.equal(n, 2, 'both begin');
  assert.equal(hg.lastWait().info, null, 'the host line is cleared');
  assert.equal(jg.lastWait().info, null, 'the joiner line is cleared');
  lock.close();
  jlock.close();
}

performance.now = realNow;
console.log('load wait ok');
process.exit(0);
