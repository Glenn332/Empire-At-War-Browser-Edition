// What the pilot sees close to (sfflightfx.js, sfreticle.js): near bolts keep their front where the shot is and never
// reach behind the gun, the flash is gone in time, only badly hit craft near the view smoke, and the hull bars and hit
// sound come up when they should.
import assert from 'node:assert/strict';
import { HurtCraft, drawDust, gunFlash, nearBolt } from '../public/js/game/sfflightfx.js';
import { HitSound, drawHealthTicks } from '../public/js/game/sfreticle.js';
import { SF_PREFS } from '../public/js/game/sfprefs.js';

const b = {};
for (const [age, flown] of [[0, 0], [0.01, 8], [0.05, 40], [0.12, 96], [0.2, 160], [0.5, 400], [2, 1600]]) {
  nearBolt(6, 1, age, flown, b);
  assert.ok(b.length >= 6 && b.length <= 24, `length ${b.length} at ${age}`);
  assert.ok(Math.abs(-b.back + b.length / 2 - 3) < 1e-9, 'the front stays at the shot');
  assert.ok(b.back + b.length / 2 <= flown + 3 + 1e-9, 'it does not reach behind the gun');
}
assert.deepEqual([nearBolt(6, 1, 2, 1600, b).length, b.width], [12, 1], 'far off: twice as long, no wider');

const batch = () => {
  const list = [];
  return { list, add: (...a) => list.push(a) };
};
const craft = { id: 3, x: 0, y: 0, z: 0, heading: 0, pitch: 0, speed: 100, maxHealth: 100, health: 100, visualRadius: 12, inIon: false, maxShield: 50, shield: 50 };
const shot = age => ({ age, flown: 800 * age, x: 10 + 800 * age, y: 4, z: 0, vx: 800, vy: 0, vz: 0 });
let s = batch(),
  l = batch();
gunFlash(shot(0.02), craft, 1 / 800, [1, 0, 0], s, l);
assert.equal(s.list.length, 2);
assert.ok(Math.abs(s.list[0][0] - 12) < 1e-6, 'the flash is at the gun, gone along with the craft');
assert.equal(l.list.length, 1);
gunFlash(shot(0.06), craft, 1 / 800, [1, 0, 0], s, l);
assert.deepEqual([s.list.length, l.list.length], [2, 2], 'after the flash only its light');
gunFlash(shot(0.1), craft, 1 / 800, [1, 0, 0], s, l);
assert.equal(l.list.length, 2, 'then neither');

const smoke = (health, d, n = 1) => {
  const h = new HurtCraft(),
    sp = batch();
  let puffs = 0;
  for (let f = 0; f < 60; f++) {
    h.begin();
    for (let i = 0; i < n; i++) h.see({ ...craft, id: i, health }, d * d);
    h.end(f / 60, 1 / 60, sp, () => puffs++);
  }
  return { puffs, fire: sp.list.length };
};
assert.deepEqual(smoke(60, 100), { puffs: 0, fire: 0 }, 'a craft over half its hull is clean');
assert.equal(smoke(40, 1600).puffs, 0, 'nor is one far off');
const grey = smoke(40, 100);
assert.ok(grey.puffs >= 24 && grey.puffs <= 27 && !grey.fire, `smoke at 40%: ${grey.puffs}`);
assert.ok(smoke(20, 100).fire > 0, 'fire at 20%');
assert.ok(smoke(40, 100, 40).puffs <= 27 * 16, 'at most 16 craft smoke');

// Dust stands still in the world while the view moves through it.
const dustAt = cam => {
  const d = batch();
  drawDust(d, cam, { ...craft, speed: 0 }, 1);
  return new Set(d.list.map(q => q.slice(0, 3).map(v => v.toFixed(1)).join()));
};
const a0 = dustAt({ x: 1000, y: 2000, z: 50 }),
  a1 = dustAt({ x: 1010, y: 2000, z: 50 });
assert.ok(a0.size > 80 && a0.size <= 300, `motes: ${a0.size}`);
assert.ok([...a1].filter(q => a0.has(q)).length > a0.size * 0.8, 'the same motes a moment later');

const ctx = () => new Proxy({ n: 0 }, { get: (t, k) => (k === 'n' ? t.n : k === 'fillRect' ? () => t.n++ : typeof t[k] === 'undefined' ? () => {} : t[k]), set: (t, k, v) => ((t[k] = v), true) });
const at = now => ({ cx: 0, cy: 0, scale: 1, now }),
  memo = {},
  shown = (u, now) => {
    const c = ctx();
    drawHealthTicks(c, memo, u, at(now));
    return c.n > 0;
  };
assert.equal(shown(craft, 0), false, 'a whole craft shows no bars');
assert.equal(shown({ ...craft, shield: 30 }, 100), true, 'a hit brings them up');
assert.equal(shown({ ...craft, shield: 30 }, 5000), false, 'and they go');
assert.equal(shown({ ...craft, shield: 30, health: 40 }, 90000), true, 'they stay up on a hurt hull');

// The pilot's own hits by ear.
const made = [];
const param = { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
  source = wave => ({ connect() {}, set type(w) {
    this.wave = w;
  }, wave, start(t) {
    made.push([this.wave, t]);
  }, stop() {}, frequency: param }),
  loud = [],
  into = [],
  master = {};
const ac = {
  state: 'running',
  currentTime: 0,
  sampleRate: 8000,
  destination: {},
  createOscillator: () => source('sine'),
  createBufferSource: () => source('noise'),
  createBiquadFilter: () => ({ Q: {}, frequency: param, connect() {} }),
  createBuffer: (c, n) => ({ getChannelData: () => new Float32Array(n) }),
  createGain: () => ({ gain: { ...param, linearRampToValueAtTime: v => loud.push(v) }, connect: to => into.push(to) })
};
SF_PREFS.hitSound = 0.5;
const hits = new HitSound({ sfxVolume: 1, master, ctx: ac }),
  cue = (kind, now) => {
    made.length = loud.length = 0;
    return hits.play(kind, now) ? made.map(m => m[0]).join() + '|' + Math.max(...loud).toFixed(3) : '';
  };
const kinds = ['shield', 'hull', 'torpedo', 'kill'].map((k, i) => cue(k, 1000 + i * 1000));
assert(kinds.every(Boolean) && new Set(kinds).size === 4, `shield, hull, torpedo and kill each sound their own: ${kinds}`);
assert(cue('hull', 6000) && !cue('hull', 6050), 'at most eight ticks a second');
assert(cue('kill', 6060) && cue('torpedo', 6070), 'a kill and a torpedo are always heard');
const level = c => +c.split('|')[1],
  first = level(cue('hull', 9000));
let low = first;
for (let i = 1; i < 30; i++) low = level(cue('hull', 9000 + i * 130));
assert(low < first * 0.7 && low > first * 0.5, `a long run of hits gets softer, never silent: ${first} to ${low}`);
assert.equal(level(cue('hull', 20000)), first, 'and is back at full after a rest');
assert(into.every(to => to === master), 'it goes through the game\'s own volume, not straight to the speakers');
SF_PREFS.hitSound = 0;
assert.equal(cue('kill', 30000), '', 'off is silent');
console.log('ok');
