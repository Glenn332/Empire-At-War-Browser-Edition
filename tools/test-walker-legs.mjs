// Walkers on a joined player's screen step as on the host: the starting step, the walk, and the step they halt with.
//
// One walker is steered on a host world and followed on a second world from the same rows the host sends, with the
// real walk clips of the game. Updates arrive 15 times a second, at every offset against the end of the starting step.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { openGame } from './megfs.mjs';

const archive = openGame(fileURLToPath(new URL('../../Star Wars Empire at War', import.meta.url)));
globalThis.fetch = async input => {
  const path = String(input);
  if (path.startsWith('api/find?q=')) {
    const pattern = new RegExp(decodeURIComponent(path.slice(11)), 'i');
    return new Response(JSON.stringify([...archive.index.keys()].filter(name => pattern.test(name))));
  }
  const key = archive.resolve(decodeURIComponent(path.replace(/^asset\//, '').split('?')[0])),
    bytes = key && archive.read(key);
  return new Response(bytes ? new Uint8Array(bytes) : null, { status: bytes ? 200 : 404 });
};
const { db, loadGameData } = await import('../public/js/gamedata.js');
await loadGameData();
const { LandWorld, animReady, animClip } = await import('../public/js/game/land.js');
const { ShooterNet } = await import('../public/js/game/shooternet.js');

const TICK = 1 / 30;
const WALK_TICK = 15;
const WALKERS = ['AT_AT_Walker', 'AT_ST_Walker', 'AT_AA_Walker', 'SPMAT_Walker'];
const CLIPS = ['MOVE', 'MOVESTART', 'MOVE_ENDONE', 'MOVE_ENDTWO'];

async function clipsLoaded(type) {
  for (let attempt = 0; attempt < 500; attempt++) {
    if (CLIPS.map(kind => animReady(type, kind)).every(Boolean)) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error(`the walk clips of ${type.name} did not load`);
}

function makeWorld() {
  return Object.assign(Object.create(LandWorld.prototype), {
    time: 0,
    units: [],
    show(unit, seconds) {
      unit.anim?.advance(seconds);
    }
  });
}

function makeWalker(type) {
  return {
    type, x: 0, y: 0, z: 0, v: 0, heading: 0, speed: 30, health: 100, maxHealth: 100,
    walkTrans: true, anims: { idle: null, move: animClip(type, 'MOVE') }, askedIdle: true, animKind: '', inst: { bones: [], boneByName: new Map() }
  };
}

const clipKind = unit => unit.anim?.anim.name.match(/(MOVESTART|MOVE_END[A-Z]+|MOVE)_\d+$/)?.[1];
const sentKind = unit => (unit.animKind === '~' ? `~${unit.onceKind || ''}|${unit.once || ''}` : unit.animKind);

// Walks a walker on the host at a part of its full speed and halts it; gives what the follower showed on every tick.
function followWalk(type, { offset = 0, pace = 1 }) {
  const host = makeWorld(),
    screen = makeWorld(),
    walker = makeWalker(type),
    follower = makeWalker(type);
  const net = Object.assign(Object.create(ShooterNet.prototype), {
    world: screen, game: {}, ids: new WeakMap([[follower, 1]]), track: new Map(), clock: 0, hostT: 0
  });
  const track = { s: [] };
  net.track.set(1, track);
  const frames = [];
  let haltAt = Infinity,
    halted = null;
  for (let tick = 0; tick < 600; tick++) {
    host.time += TICK;
    if (tick === WALK_TICK) host.startWalk(walker);
    if (tick < WALK_TICK) host.setAnim(walker, 'idle');
    else if (host.time < haltAt) {
      walker.v = walker.speed * pace;
      walker.x += walker.v * TICK;
      host.setAnim(walker, 'move');
      host.moveRate(walker);
      if (walker.animKind === 'move' && haltAt === Infinity) haltAt = host.time + walker.anim.anim.duration * 0.6 + 1;
    } else if (!halted) {
      walker.v = 0;
      host.walkEnd(walker);
      halted = { kind: clipKind(walker), tick };
    }
    walker.anim?.advance(TICK);
    if ((tick + offset) % 2 === 0)
      track.s.push({ t: host.time, x: walker.x, y: 0, z: 0, h: 0, hp: 100, kind: sentKind(walker) });
    if (track.s.length > 12) track.s.shift();
    if (!track.s.length) continue;
    net.hostT = track.s.at(-1).t;
    // the screen plays behind the host, and less so again after a late update: the walk may then be due before the
    // starting step has ended here
    const catchingUp = Math.min(0.1, Math.max(0, 0.1 - (host.time - WALK_TICK * TICK) * 0.1));
    net.clock = host.time - 0.15 - catchingUp + offset * 0.007;
    // as in a battle: the screen keeps the time of the last update
    screen.time = net.hostT + TICK;
    net.puppet(follower, TICK);
    frames.push({ tick, host: clipKind(walker), shown: clipKind(follower), ended: !!follower.anim?.done, rate: follower.anim?.speed, hostRate: walker.anim?.speed, moving: follower.v > 1 });
    if (halted && tick > halted.tick + 15) break;
  }
  return { frames, halted, walker, follower };
}

for (const name of WALKERS) {
  const type = db.type(name);
  await clipsLoaded(type);
  for (let offset = 0; offset < 8; offset++) {
    const { frames, halted } = followWalk(type, { offset });
    assert.ok(halted, `${name} walked and came to a halt`);
    let frozen = 0;
    for (const frame of frames) {
      frozen = frame.moving && frame.ended ? frozen + 1 : 0;
      assert.ok(frozen <= 6, `${name}, offset ${offset}: legs stand still while it walks on`);
    }
    assert.equal(frames.at(-1).shown, halted.kind, `${name}, offset ${offset}: halts with the step of the host`);
  }
  const slow = followWalk(type, { pace: 0.5 });
  const walking = slow.frames.filter(frame => frame.shown === 'MOVE' && frame.host === 'MOVE' && frame.moving);
  const mean = key => walking.reduce((sum, frame) => sum + frame[key], 0) / walking.length;
  assert.ok(walking.length > 10, `${name} walks slowly`);
  assert.ok(Math.abs(mean('rate') / mean('hostRate') - 1) < 0.05, `${name} at half speed steps ${mean('rate') / mean('hostRate')} times as fast as on the host`);
}
console.log('walker legs on a joined player\'s screen: ok');
process.exit(0);
