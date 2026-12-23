// A ship's hyperspace jump as another pilot sees and hears it (public/js/game/sfhyperfx.js, hyperSound in sfworld.js),
// on stub ships from a fighter to an Executor, with no game data: one rule by length, drawn where the ship is once it
// has stopped, a bounded number of lines, nothing left over, and the same on a joined page, one that joins mid-jump too.
import assert from 'node:assert/strict';

globalThis.location ||= { search: '', href: 'http://localhost/' };
globalThis.addEventListener ||= () => {};
globalThis.removeEventListener ||= () => {};
const { World, HYPER } = await import('../public/js/game/sim.js');
const F = await import('../public/js/game/sfhyperfx.js');
const { hyperVoice } = await import('../public/js/game/sfvoice.js');
const { clientMethods, COPY_RUNS } = await import('../public/js/game/sfnetclient.js');

const DT = 1 / 30,
  LENGTHS = [22, 60, 250, 1180, 2688, 9000, 31920],
  MOST = 200;

// --- the rule: the longer the ship, the further it comes, the longer it brakes, but the fewer of its own lengths
{
  const J = LENGTHS.map(F.jumpOf);
  for (let i = 1; i < J.length; i++) {
    const [a, b] = [J[i - 1], J[i]];
    assert.ok(b.way > a.way && b.brake > a.brake && b.life > a.life, `${b.len} against ${a.len}`);
    assert.ok(b.way / b.len < a.way / a.len, `${b.len}: fewer lengths than ${a.len}`);
  }
  for (const j of J) {
    assert.ok(j.way >= j.len * 4, `${j.len}: seen to come from well away`);
    assert.ok(j.brake <= 32, `${j.len}: stopped within about a second (${j.brake.toFixed(1)} frames)`);
    // arriving: always nearer, never past its place, all but there by the hard stop, and there at the end
    let last = Infinity;
    for (let t = -5; t <= j.brake + 1; t += 0.25) {
      const { off, speed } = F.drawnAt(j, t);
      assert.ok(off >= 0 && off <= last + 1e-6 && speed >= 0, `${j.len}: at ${t}`);
      last = off;
    }
    assert.ok(F.drawnAt(j, j.brake * 0.42).off <= j.len * 0.6, `${j.len}: it has stopped by then`);
    assert.equal(F.drawnAt(j, j.brake).off, 0);
    // departing: from where it is, faster and faster
    assert.equal(F.drawnAt(j, j.brake, true).off, 0);
    last = -1;
    for (let t = j.brake; t >= 0; t -= 0.25) {
      const { off } = F.drawnAt(j, t, true);
      assert.ok(off >= last, `${j.len}: leaving, at ${t}`);
      last = off;
    }
  }
}

// --- ships flown through a jump by the simulation, and drawn as render.js draws them
const heard = [];
const makeWorld = (heard = []) =>
  Object.assign(Object.create(World.prototype), {
    starfighterMode: {}, time: 0, units: [], audible: () => true, possessedEntityId: 0, audio: { playAt: (p, name, x, y, from, how) => heard.push({ name, how, x }) },
    leaveMap(u) {
      u.dead = true;
      u.hyper = null;
    }
  });
let nextId = 1;
function ship(world, length, more = {}) {
  const u = {
    id: nextId++, x: 0, y: 0, z: 40, heading: 0.6, scale: 1.5, hitA: length / 2, hitB: length / 5, hitC: length / 12, isFighter: length < 100, world, dead: false,
    obj: { scale: { x: 1.5, y: 1.5, z: 1.5, set(x, y, z) { Object.assign(this, { x, y, z }); }, setScalar(k) { this.set(k, k, k); } }, position: { x: 0, y: 0, z: 0, set(x, y, z) { Object.assign(this, { x, y, z }); } }, updateMatrix() {} },
    syncObj() { this.obj.position.set(this.x, this.y, this.z); },
    ...more
  };
  if (u.isFighter) u.squad = { fighters: [u] };
  world.units.push(u);
  return u;
}
const arrive = (u, f = 0) => (u.hyper = { f, tx: 0, ty: 0, h: u.heading, shown: f >= HYPER.show });
const shine = { n: 0, big: 0, add(x, y, z, size) { this.n++; this.big = Math.max(this.big, size); assert.ok([x, y, z, size].every(Number.isFinite), 'a light at a number'); } };
const draw = (world, cam) => {
  shine.n = shine.big = 0;
  F.beginHyperFx(world, DT);
  for (const u of world.units) if (!u.dead && u.hyper) F.drawHyper(u, shine, shine, null, cam);
  F.endHyperFx(shine, shine, null, cam);
};
const off = u => Math.hypot(u.obj.position.x - u.x, u.obj.position.y - u.y);
const eye = u => ({ x: u.x + u.hitA * 3, y: u.y - u.hitA * 4, z: u.z + u.hitA });

for (const length of LENGTHS) {
  const w = makeWorld(heard),
    u = ship(w, length),
    cam = eye(u),
    J = F.jumpOf(length);
  heard.length = 0;
  arrive(u);
  let most = 0;
  while (u.hyper) {
    w.updateHyper(u, DT);
    if (u.hyper && u.hyper.f >= HYPER.show + J.brake) assert.equal(off(u), 0, `${length}: drawn where it is once it has stopped`);
    draw(w, cam);
    most = Math.max(most, F.hyperLineCount());
  }
  assert.ok(most > 0 && most <= MOST, `${length}: ${most} lines`);
  assert.equal(u.obj.scale.y, u.scale, 'left at its own length');
  assert.equal(off(u), 0);
  assert.equal(heard.length, 1, 'heard once');
  assert.deepEqual([heard[0].name, heard[0].how.pitch], ['Unit_Ship_Hyperspace_Enter', hyperVoice(u).pitch]);
  for (let k = 0; k < 150; k++) draw(w, cam);
  assert.equal(F.hyperFxCount(), 0, `${length}: nothing of an arrival is left`);

  // leaving: silent until the leap, then a light where it went, then nothing
  heard.length = 0;
  w.startHyperOut(u);
  assert.equal(heard.length, 0, 'not heard as it starts to go');
  let frames = 0;
  while (!u.dead) {
    w.updateHyper(u, DT);
    draw(w, cam);
    if (heard.length && !frames) frames = u.hyper.f - HYPER.show;
    most = Math.max(most, F.hyperLineCount());
  }
  assert.ok(frames > 6 && frames <= 12, `heard as it leaps (${frames} frames before it is gone)`);
  assert.deepEqual([heard.length, heard[0].name], [1, 'Unit_Ship_Hyperspace_Exit']);
  assert.ok(most <= MOST, `${length}: ${most} lines`);
  draw(w, cam);
  assert.ok(F.hyperFxCount() >= 2, 'its threads, and its light');
  for (let k = 0; k < 150; k++) draw(w, cam);
  assert.equal(F.hyperFxCount(), 0, `${length}: nothing of a departure is left`);
}

// --- how it sounds: a fighter's as the game has it, a longer ship's deeper and further, within bounds
{
  const V = LENGTHS.map(l => hyperVoice({ hitA: l / 2 }));
  assert.deepEqual(V[0], { pitch: 1, reach: 1 });
  for (let i = 1; i < V.length; i++) assert.ok(V[i].pitch < V[i - 1].pitch && V[i].reach > V[i - 1].reach);
  assert.ok(V.at(-1).pitch > 0.6 && V.at(-1).reach <= 6.2);
  // a squadron is heard once, by its first craft alive; the pilot's own arrival is the tunnel's to play
  const w = makeWorld(heard),
    a = ship(w, 22, { dead: true }),
    b = ship(w, 22),
    c = ship(w, 22);
  a.squad = b.squad = c.squad = { fighters: [a, b, c] };
  heard.length = 0;
  for (const u of [b, c]) arrive(u), w.hyperSound(u);
  assert.equal(heard.length, 1);
  w.possessedEntityId = b.id;
  w.hyperSound(b);
  assert.equal(heard.length, 1);
}

// --- a ship shot down as it goes leaves no light of one that got away; a new battle starts with nothing
{
  const w = makeWorld(),
    u = ship(w, 2688),
    cam = eye(u);
  w.startHyperOut(u);
  for (let k = 0; k < 105; k++) w.updateHyper(u, DT), draw(w, cam);
  const had = F.hyperFxCount();
  assert.ok(had > 0);
  u.dead = true;
  draw(w, cam);
  assert.ok(F.hyperFxCount() <= had, 'no light added');
  draw(makeWorld(), cam);
  assert.equal(F.hyperFxCount(), 0);
}

// --- a ship small on screen is a few lines, and a whole fleet at once stays within the batch
{
  const w = makeWorld(),
    far = ship(w, 1180),
    cam = { x: 0, y: -60000, z: 0 };
  arrive(far, 30);
  let most = 0;
  while (far.hyper) w.updateHyper(far, DT), draw(w, cam), (most = Math.max(most, F.hyperLineCount()));
  assert.ok(most > 0 && most < 60, `${most} lines far off`);
  const fleet = makeWorld();
  for (let k = 0; k < 30; k++) arrive(ship(fleet, 1180 + k * 100), 30);
  for (let k = 0; k < 64; k++) arrive(ship(fleet, 22), 30);
  most = 0;
  for (let k = 0; k < 40; k++) {
    for (const u of fleet.units) if (u.hyper) fleet.updateHyper(u, DT);
    draw(fleet, { x: 0, y: -4000, z: 500 });
    most = Math.max(most, F.hyperLineCount());
  }
  assert.ok(most < 6000, `${most} lines for a fleet`);
  console.log(`a fleet of 30 ships and 64 craft arriving at once: ${most} lines in one draw`);
}

// --- a joined page: the host's jump, told of at any point of it, is drawn and heard the same
for (const k of ['updateHyper', 'hyperSound', 'leaveMap', 'audible']) assert.ok(COPY_RUNS.has(k), `${k} runs on a joined page`);
for (const out of [false, true])
  for (const joined of [0, 20, 36, 42, 60, 100]) {
    const H = makeWorld(),
      C = makeWorld(heard),
      a = ship(H, 2688),
      b = ship(C, 2688, { heading: 0 }),
      net = { ...clientMethods, byId: new Map([[a.id, b]]), world: C, delay: 0.1 },
      cam = eye(a);
    if (out) H.startHyperOut(a);
    else arrive(a);
    for (let k = 0; k < joined; k++) H.updateHyper(a, DT);
    heard.length = 0;
    let shown = 0;
    for (let k = 0; k < 200; k++) {
      if (a.hyper) {
        const h = a.hyper;
        net.jump(a.id, { fl: 1 | (out ? 2 : 0), hf: h.f, tx: h.tx, ty: h.ty, th: h.h, z: a.z, hl: 0 });
        H.updateHyper(a, DT);
      }
      if (b.hyper) C.updateHyper(b, DT);
      if (!b.dead && b.hyper?.shown) shown++;
      draw(C, cam);
      assert.ok(F.hyperLineCount() <= MOST);
    }
    const what = `${out ? 'leaving' : 'arriving'}, joined ${joined} frames in`;
    assert.ok(shown > 0, `${what}: shown`);
    assert.ok(out ? b.dead : !b.hyper && off(b) === 0 && b.obj.scale.y === b.scale, `${what}: ends as the host's`);
    // (one that had already come out when the page joined is not heard again)
    assert.equal(heard.length, !out && joined > HYPER.show + 3 ? 0 : 1, `${what}: heard`);
    assert.equal(F.hyperFxCount(), 0, `${what}: nothing left over`);
  }

console.log('sf hyperspace: ok');
