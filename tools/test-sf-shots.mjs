// The Fleet Battle cutscenes' shots (sfshots.js), without the game: the planner keeps the camera out of every hull and its
// subject in the picture, each side's opening and ending are its own, and the beats fill the time. Runs on CI.
import assert from 'node:assert/strict';
import { endingBeats, FAMILIES, FLEET_ENDING, moveAt, openingBeats, outside, boxOf, placeIn, planShot, view, worthWatching } from '../public/js/game/sfshots.js';

let seed = 7;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const T = [{ id: 0 }, { id: 1 }];
let id = 0;
const ship = (team, x, y, z = 0, extra = {}) => ({ id: ++id, x, y, z, heading: rand() * 6.28, hitA: 300 + rand() * 900, hitB: 200, speed: 15, dead: false, sfSetPiece: true, player: { team: T[team] }, ...extra });
const coming = (u, hold) => Object.assign(u, { hyper: { f: 0, tx: u.x, ty: u.y, h: u.heading, holdUntil: hold, shown: false } });
const mode = { kind: 'bf2_fleet_battle', time: 0, teamState: new Map([[0, { team: T[0], index: 0 }], [1, { team: T[1], index: 1 }]]) };
const fleets = arriving => {
  const units = [];
  for (let i = 0; i < 40; i++) {
    const u = ship(i % 2, (rand() - 0.5) * 24000, (rand() - 0.5) * 24000, (rand() - 0.5) * 2200);
    units.push(arriving ? coming(u, 0.4 + i * 0.25) : u);
  }
  return { units, time: 0, starfighterMode: mode, min: { x: -15000, y: -15000 }, max: { x: 15000, y: 15000 } };
};

// every shot the planner gives is clear of every hull for all of its time, whether its subject is there or on its way
for (let n = 0; n < 12; n++) {
  const w = fleets(n % 2);
  for (const f of FAMILIES) {
    const u = w.units[Math.floor(rand() * 20)];
    const shot = planShot(w, u, [f], { to: w.units[20 + Math.floor(rand() * 20)], dur: 4, aspect: 1.78, rand });
    if (!shot) continue;
    for (let t = 0; t <= 4; t += 0.25) {
      const p = placeIn(u, t, 0),
        c = moveAt(shot, t, p, shot.to && placeIn(shot.to, t, 0));
      assert([...c.eye, ...c.look, c.fov].every(Number.isFinite), `${f}: a place and a lens`);
      assert(c.fov > 10 && c.fov < 75, `${f}: a lens of ${c.fov}`);
      for (const o of w.units) assert(outside(...c.eye, placeIn(o, t, 0), boxOf(o)) > 8, `${f}: out of every hull at ${t} s`);
    }
  }
}

// a subject alone in space is in the picture
{
  const u = ship(0, 0, 0),
    w = { units: [u], time: 0, starfighterMode: mode };
  for (const f of FAMILIES.filter(q => q !== 'shoulder' && q !== 'wing')) {
    const shot = planShot(w, u, [f], { dur: 4, aspect: 1.78, rand });
    assert(shot, `${f}: a shot of a lone ship`);
    const c = moveAt(shot, 2, placeIn(u, 2, 0)),
      v = view(c.eye, c.look, c.fov, 1.78)(u.x, u.y, u.z);
    assert(v.d > 0 && Math.abs(v.x) < 1.6 && Math.abs(v.y) < 1.6, `${f}: looks at it (${v.x.toFixed(2)}, ${v.y.toFixed(2)})`);
  }
}

// it is seen from its lit side
{
  const u = ship(0, 0, 0, 0, { heading: 0 }),
    w = { units: [u], time: 0, starfighterMode: mode };
  for (const side of [1, -1])
    for (let n = 0; n < 5; n++) {
      const shot = planShot(w, u, ['bow', 'flank', 'rise'], { dur: 4, aspect: 1.78, rand, sun: [0, side, 0] });
      assert(moveAt(shot, 2, placeIn(u, 2, 0)).eye[1] * side > 0, 'on the side the light comes from');
    }
}

const fills = (beats, dur) => {
  assert.equal(beats[0].at, 0, 'starts at once');
  for (let i = 1; i < beats.length; i++) assert(Math.abs(beats[i - 1].at + beats[i - 1].dur - beats[i].at) < 1e-6, 'one beat after another');
  const l = beats[beats.length - 1];
  assert(Math.abs(l.at + l.dur - dur) < 1e-6, 'to the end');
  for (const b of beats) assert(b.dur > 0.85, `${b.name} is long enough to see (${b.dur.toFixed(2)} s)`);
};

// the opening: each side's own ship first, the enemy named as such, and both command ships when they come
for (const side of [0, 1])
  for (const led of [false, true]) {
    const w = fleets(true),
      cmd = led ? [0, 1].map(k => coming(ship(k, k ? 6000 : -6000, 13000, -900, { hitA: 2500 }), 11.2 + k * 2.6)) : [];
    w.units.push(...cmd);
    const dur = led ? 19.8 : 15.4,
      beats = openingBeats(w, mode, T[side], dur, cmd.map(u => u.id));
    fills(beats, dur);
    const first = beats[0].plan({ dur: beats[0].dur, aspect: 1.78, rand });
    assert.equal(first.unit.player.team, T[side], 'its own side first');
    assert.equal(beats.find(b => b.name === 'enemy').whose, 'theirs');
    assert.deepEqual(beats.filter(b => b.name === 'command').map(b => b.ship.player.team.id), led ? [0, 1] : [], 'the command ships');
    assert.equal(beats.filter(b => b.name === 'command' && b.whose === 'ours').length, led ? 1 : 0);
  }
assert.equal(openingBeats({ units: [], time: 0 }, mode, T[0], 15), null, 'no fleet, no opening of its own');

// a joined player's page: the opening stays black until the host has said where their ships are, then plans its shots
{
  const { FleetScene } = await import('../public/js/game/sfscene.js');
  const w = fleets(true),
    cam = { aspect: 1.78, fov: 42, position: { x: 0, y: 0, z: 0 } },
    jumps = w.units.map(u => u.hyper);
  for (const u of w.units) Object.assign(u, { hyper: null, netUnseen: true });
  const scene = FleetScene.opening(w, cam, T[0], 15.4, []);
  scene.tick(0.1);
  assert(!scene.shot && scene.over(0.1).black === 1, 'black while it waits');
  w.units.forEach((u, i) => Object.assign(u, { hyper: jumps[i], netUnseen: false }));
  scene.tick(0.5);
  assert(scene.shot && !scene.waits && scene.beats[0].at === 0.5, 'then the first shot');
  assert(scene.over(1.4).black === 0 && Math.abs(scene.beats.at(-1).at + scene.beats.at(-1).dur - 15.4) < 1e-6, 'and it ends on time');
  for (const u of w.units) u.netUnseen = true;
  const late = FleetScene.opening(w, cam, T[0], 15.4, []);
  late.tick(2);
  assert(late.shot, 'it does not wait for ever');
}
// the ending: the same events, told differently to each side; and it copes with nothing happening at all
{
  const w = fleets(false),
    lost = w.units.filter(u => u.player.team === T[1]);
  const acts = [
    { unit: lost[0], at: 5.4, kind: 'lost' },
    { unit: lost[1], at: 9.2, kind: 'runner' },
    { unit: lost[2], at: 12, kind: 'last' },
    { unit: lost[3], at: 15.8, kind: 'final' }
  ];
  const names = won => endingBeats(w, { won, team: T[won ? 0 : 1], acts }).map(b => b.name).join();
  assert.notEqual(names(true), names(false), 'winners and losers see different endings');
  for (const won of [true, false])
    for (const a of [acts, []]) {
      const beats = endingBeats(w, { won, team: T[won ? 0 : 1], acts: a });
      fills(beats, FLEET_ENDING);
      for (const b of beats) b.plan({ dur: b.dur, aspect: 1.78, rand });
    }
  const breaking = endingBeats(w, { won: true, team: T[0], acts }).find(b => b.name === 'breaking').plan({ dur: 4, aspect: 1.78, rand });
  assert.equal(breaking.unit, lost[0], 'the ship breaking up is the one watched');
}

// behind the Hangar: a ship breaking up before one that is only there, and never the same one twice running
{
  const w = fleets(false);
  w.units[5].sfDoom = { at: 6 };
  assert.equal(worthWatching(w, T[0]).unit, w.units[5]);
  assert.notEqual(worthWatching(w, T[0], w.units[5]).unit, w.units[5]);
}

// ships that come and go through a portal (sfslip.js): the camera stays on the battle's side of it all the time
{
  const { db } = await import('../public/js/gamedata.js');
  const { SF_SOURCES } = await import('../public/js/game/sffactions.js');
  const { travelOf } = await import('../public/js/game/sfarrival.js');
  const source = Object.values(SF_SOURCES).find(s => s.slipspace);
  source.aces = null;
  db.type = name => (name === source.marker ? {} : null);
  const clear = (shot, S, b, what) => {
    for (let t = 0; t <= shot.dur; t += 0.25) {
      const { eye } = moveAt(shot, t, placeIn(shot.unit, t, 0), shot.to && placeIn(shot.to, t, 0));
      assert((eye[0] - S.x) * S.nx + (eye[1] - S.y) * S.ny > 0, `${what}, ${shot.family}: in front of the portal at ${t} s`);
    }
  };
  for (let n = 0; n < 10; n++) {
    const w = fleets(true);
    for (const u of w.units) u.world = w;
    const u = w.units[n],
      way = travelOf(u);
    assert(way.slow && !way.flash && way.done > way.shown + 1, 'a slow arrival');
    assert(Math.hypot(way.place(u, 30).x - u.hyper.tx, way.place(u, 30).y - u.hyper.ty) < 1, 'it ends at its place');
    for (const f of FAMILIES.filter(q => q !== 'wing' && q !== 'shoulder')) {
      const shot = planShot(w, u, [f], { dur: 6, aspect: 1.78, rand });
      if (shot) clear(shot, way.gate, boxOf(u), 'coming in');
    }
    const beats = openingBeats(w, mode, T[0], 20);
    fills(beats, 20);
    const first = beats[0].plan({ dur: beats[0].dur, aspect: 1.78, rand });
    assert(first, 'a first shot of it');
    // (a slow ship moves a long way in its shot: the camera must not whip round as it goes by)
    let was = null;
    for (let t = 0; t <= first.dur; t += 0.25) {
      const { eye, look } = moveAt(first, t, placeIn(first.unit, t, 0)),
        d = look.map((q, k) => q - eye[k]),
        l = Math.hypot(...d),
        dir = d.map(q => q / l);
      if (was) assert(Math.acos(Math.min(1, dir[0] * was[0] + dir[1] * was[1] + dir[2] * was[2])) / 0.25 < 0.9, `${first.family}: a steady view at ${t} s`);
      was = dir;
    }
    // leaving: the portal is where it would be if the ship left now
    const v = Object.assign(ship(0, 0, 0), { world: w }),
      alone = { ...w, units: [v] },
      out = travelOf(v);
    assert(out.leaves > 3 && !v.hyper, 'a slow departure, asked for before it starts');
    const shot = planShot(alone, v, ['left', 'headon', 'tele'], { dur: 5, aspect: 1.78, rand, leaves: true });
    assert(shot, 'a shot of it leaving');
    clear(shot, out.gate, boxOf(v), 'leaving');
  }
}
console.log('sf shots: ok');
