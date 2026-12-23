// What Starfighter netcode sends and how it is read back (public/js/game/sfnetwire.js), the numbering of the host's
// news, who is seated, and the link's fast channel (public/js/net.js): all on stubs, with no game data.
import assert from 'node:assert/strict';
import fs from 'node:fs';

// (a host offers a direct link to a peer it lets in: this one's offer never comes back)
globalThis.RTCPeerConnection = class {
  createDataChannel(label) {
    return { label, readyState: 'connecting' };
  }
  async createOffer() {
    return { type: 'offer', sdp: '' };
  }
  async setLocalDescription(d) {
    this.localDescription = { toJSON: () => d };
  }
  close() {}
};
globalThis.addEventListener ||= () => {};
globalThis.removeEventListener ||= () => {};
const W = await import('../public/js/game/sfnetwire.js');
const { Player, World } = await import('../public/js/game/sim.js');
const { clientMethods, COPY_RUNS } = await import('../public/js/game/sfnetclient.js');
const { hostMethods } = await import('../public/js/game/sfnethost.js');
const { pilotRows, seatPilots } = await import('../public/js/game/sfnet.js');
const { NetSession } = await import('../public/js/net.js');
const { encodeRef, decodeRef, packSnap, unpackSnap, splitSnap, snapText, fromB64, modeFlat, unitFlags, writeUnit, ANG, REC, HYP, SNAP_HEAD } = W;

const wire = v => JSON.parse(JSON.stringify(v));
const warned = [];
console.warn = (...a) => warned.push(a.join(' '));

// --- references: ships, squadrons, players, sides and hardpoints go by id, and come back as this page's own
{
  const team = { id: 1, players: [], station: null, bit: 2 },
    player = Object.assign(Object.create(Player.prototype), { id: 3, team }),
    unit = { world: {}, type: {}, id: 5, hardpoints: [] },
    squad = { world: {}, type: {}, id: 9, isSquad: true, fighters: [] };
  unit.hardpoints.push({ unit, def: {}, alive: true }, { unit, def: {}, alive: false });
  const v = { a: 1.23456, list: [1, unit, null], m: new Map([[1, 'x']]), s: new Set([3]), unit, squad, player, team, hp: unit.hardpoints[1], f() {}, bad: NaN };
  const enc = wire(encodeRef(v));
  assert.deepEqual(enc, {
    a: 1.235, list: [1, { $u: 5 }, null], m: { $m: [[1, 'x']] }, s: { $s: [3] },
    unit: { $u: 5 }, squad: { $u: 9 }, player: { $p: 3 }, team: { $t: 1 }, hp: { $h: [5, 1] }, bad: null
  });
  const find = { entity: id => ({ 5: unit, 9: squad })[id] || null, player: id => (id === 3 ? player : null), team: id => (id === 1 ? team : null) };
  const back = decodeRef(enc, find);
  for (const k of ['unit', 'squad', 'player', 'team']) assert.equal(back[k], v[k], k);
  assert.equal(back.hp, unit.hardpoints[1]);
  assert.equal(back.list[1], unit);
  assert.deepEqual([...back.m], [[1, 'x']]);
  assert.deepEqual([...back.s], [3]);
  assert.equal(decodeRef({ $u: 404 }, find), null, 'a ship this page does not have');
  assert.equal(decodeRef({ $h: [404, 0] }, find), null);
  const loop = {};
  loop.loop = loop;
  assert.ok(JSON.stringify(encodeRef(loop)).length < 200, 'what holds itself ends');
}

// --- the mode's state: each listed field, by its path; one on no list is not sent, and the console says so once
{
  const mode = {
    world: {}, kind: 'flash_action', time: 1.23456, morale: 5, update() {}, lanes: [1], madeUp: 7,
    teamState: new Map([[0, { index: 0, score: 4, lanes: [1], madeUpSide: 1 }]]),
    playerState: new Map([[2, { bp: 10, madeUpPilot: 1 }]])
  };
  warned.length = 0;
  for (let i = 0; i < 2; i++)
    assert.deepEqual(Object.fromEntries(modeFlat(mode)), {
      kind: '"flash_action"', time: '1.235', morale: '5',
      teamState: '[0]', 'teamState|0|index': '0', 'teamState|0|score': '4',
      playerState: '[2]', 'playerState|2|bp': '10'
    });
  assert.equal(warned.length, 3, 'each field on no list is told of, once');
  for (const k of ['madeUp', 'madeUpSide', 'madeUpPilot']) assert.ok(warned.some(x => x.includes(k + ' ')), k);
  warned.length = 0;
  // (of a side's lanes, only which ships fly them: each page builds their models ahead, sfcraftstock.js)
  const laned = modeFlat({ teamState: new Map([[1, { lanes: [{ slots: [{ type: 'Star_Destroyer', hull: {} }] }, { slots: [{ type: 'Acclamator_Assault_Ship' }] }] }]]) });
  assert.equal(laned.get('teamState|1|laneTypes'), '["Star_Destroyer","Acclamator_Assault_Ship"]', 'lane ship types sent');
  assert.ok(![...laned.keys()].some(k => k.endsWith('|lanes')), 'the lanes themselves are not');
  assert.ok(!modeFlat({ phase: 'x'.repeat(W.BIG) }).has('phase'), 'one too big is not sent');
  assert.equal(warned.length, 1);

  warned.length = 0;
  assert.deepEqual(unitFlags({ id: 1, health: 5, sfRole: 'escort', scale: 2, sfHitBy: new Map(), sfMadeUp: 1 }), { sfRole: 'escort', scale: 2 });
  assert.equal(warned.length, 1);
  assert.ok(warned[0].includes('sfMadeUp'));
  // (the host's every-step look reads the listed marks by name: the same marks and values)
  const ship = { id: 1, health: 5, sfRole: 'escort', scale: 2, sfHitBy: new Map(), sfMadeUp: 1, sfStation: { x: 1.23456, y: 2, h: 0.5 } },
    flags = {};
  const text = W.sentFlags(ship, flags);
  assert.deepEqual(flags, unitFlags(ship));
  ship.sfStation.x = 3;
  assert.notEqual(W.sentFlags(ship, {}), text, 'its text changes with any mark');
  // (a field both sent and skipped would be sent or not by which is looked at first)
  for (const k of W.MODE_SKIP) assert.ok(!['mode', 'side', 'pilot'].some(l => W.SENT[l].has(k)), k + ' is sent and skipped');
  for (const k of W.FLAG_SKIP) assert.ok(!W.SENT.unit.has(k), k + ' is sent and skipped');
}

// --- every sf* field the game sets is declared: a ship's or a squadron's in sfmarks.js, any other here
{
  const { SHIP_MARKS } = await import('../public/js/game/sfmarks.js');
  const elsewhere = {
    hardpoint: ['sfObjective', 'sfObjectiveRank', 'sfBlocked', 'sfBlockedUntil', 'sfHullAim'],
    player: ['sfCommander'],
    world: ['sfCover', 'sfCoverAt', 'sfCoverGrid', 'sfFriendHitters', 'sfModeAside', 'sfScenery', 'sfFarBolts', 'sfLand', 'sfAhead'],
    page: [
      'sfCutscene', 'sfDeathCam', 'sfWatch', 'sfLateFor', 'sfEndCutscene', 'sfHyperExitUntil', 'sfMusic', 'sfNeedChaseEnter', 'sfNet',
      'sfNotices', 'sfWasHyper', 'sfSlipped', 'sfArrival', 'sfClockCalled', 'sfTailedAt', 'sfMix', 'sfThread', 'sfCopy', 'sfCockpitWarm',
      'sfFlownIn'
    ],
    setup: ['sfNetPlayers', 'sfOptions'],
    render: ['sfBackdropOf', 'sfBackdrop', 'sfBackdropArt', 'sfBackdropBlasts', 'sfBackdropBall', 'sfBackdropLink', 'sfBackdropAt', 'sfScarFires', 'sfFx', 'sfLandView', 'sfKick']
  };
  const known = new Set([...Object.keys(SHIP_MARKS), ...Object.values(elsewhere).flat()]),
    set = new Map(),
    root = new URL('../public/js/', import.meta.url);
  for (const f of fs.readdirSync(root, { recursive: true }).filter(f => f.endsWith('.js'))) {
    const src = fs.readFileSync(new URL(f.replaceAll(String.fromCharCode(92), '/'), root), 'utf8'),
      found = [
        ...src.matchAll(/\.(sf[A-Z]\w*)\s*(?:\+\+|--|(?:\?\?|\|\||&&|[-+*/|&])?=(?![=>]))/g),
        ...src.matchAll(/(?:\+\+|--)[\w$.]+\.(sf[A-Z]\w*)/g)
      ].map(m => m[1]);
    for (const m of src.matchAll(/Object\.assign\([\w$.]+, \{([^}]*)\}/g)) for (const k of m[1].matchAll(/\b(sf[A-Z]\w*)\s*(?=[:,]|$)/g)) found.push(k[1]);
    for (const k of found) if (!set.has(k)) set.set(k, f);
  }
  assert.ok(set.size > 60, 'the search finds them');
  assert.deepEqual([...set].filter(([k]) => !known.has(k)).map(([k, f]) => `${k} (${f})`), [], 'set, and not declared');
  assert.deepEqual([...known].filter(k => !set.has(k)), [], 'declared, and never set');
  assert.deepEqual(Object.values(elsewhere).flat().filter(k => SHIP_MARKS[k]), [], 'a field with one name on two things');
  assert.ok(W.SENT.unit.has('sfRole') && W.SENT.unit.has('scale') && W.FLAG_SKIP.has('sfLane') && !W.SENT.unit.has('sfLane'), 'the lists come from the table');
}

// --- a ship's record, as the page reads it (and as a snapshot: cut short, it gives only whole records)
const page = () => {
  const P = Object.create(clientMethods);
  return Object.assign(P, {
    ready: true, battleId: 0, hostT: 0, delay: 0.15, arrivals: [], byId: new Map(), track: new Map(), homers: new Map(),
    now: () => 0, jump() {}, shot() {}, sent: [], session: { send: (to, m) => P.sent.push(m) }, resyncAsked: -Infinity
  });
};
const ships = [
  { id: 70000, x: 1234.5, y: -8000.25, z: 310, heading: 3, pitch: -0.5, roll: 7, speed: 312.5, health: 30, maxHealth: 60, shield: 10, maxShield: 40 },
  { id: 8, x: 1, y: 2, heading: -3, speed: 1e6, health: 0.01, maxHealth: 100, shield: 0, maxShield: 0, world: { time: 5 }, hyper: { f: 12.5, tx: 4000, ty: -50, h: 1, out: true, holdUntil: 9 } },
  { id: 9, x: 5, y: 6, z: 7, health: 1, maxHealth: 1 }
];
const buf = new ArrayBuffer(ships.length * (REC + HYP));
let len = 0;
for (const u of ships) len += writeUnit(new DataView(buf), len, u);
assert.equal(len, 3 * REC + HYP, 'only a ship in a jump has the jump');
const records = new Uint8Array(buf, 0, len);
{
  const check = P => {
    for (const u of ships) {
      const s = P.track.get(u.id).last;
      for (const k of ['x', 'y']) assert.ok(Math.abs(s[k] - u[k]) < 0.01, k);
      assert.ok(Math.abs(s.z - (u.z || 0)) < 0.01);
      assert.ok(Math.abs(Math.sin(s.h) - Math.sin(u.heading || 0)) < 2 / ANG);
      assert.ok(Math.abs(Math.sin(s.r) - Math.sin(u.roll || 0)) < 2 / ANG);
      assert.ok(Math.abs(s.hp - u.health / u.maxHealth) < 0.005 && s.hp > 0, 'a ship that lives never reads as dead');
    }
    assert.equal(P.track.get(70000).last.v, 312.5);
    const j = P.track.get(8).last;
    assert.deepEqual([j.fl, j.hf, j.tx, j.ty], [1 | 2 | 4, 12.5, 4000, -50]);
  };
  const knows = P => (ships.forEach(u => P.byId.set(u.id, u)), P);
  const a = knows(page()),
    b = knows(page()),
    snap = { k: 'sf-s', t: 20, u: records };
  // (as bytes that start partway into a buffer, and as a message: both read the same)
  a.clientBytes(packSnap(snap).buffer);
  check(a);
  b.clientMessage(wire(snapText(snap)));
  check(b);
  const late = { ...snap, t: 19 };
  a.clientBytes(packSnap(late).buffer);
  assert.equal(a.track.get(9).s.length, 1, 'one that comes late is not used');
  const none = page();
  none.clientBytes(packSnap(snap).buffer);
  assert.equal(none.track.size, 0, 'a ship this page does not have gets no track');
  const early = knows(page());
  early.ready = false;
  early.clientBytes(packSnap(snap).buffer);
  assert.equal(early.track.size, 0, 'nothing is read before the battle is here');
  for (let n = 0; n < len; n++) {
    const P = knows(page());
    P.clientBytes(packSnap({ ...snap, u: records.slice(0, n) }).buffer);
    assert.equal(P.track.size, n < REC ? 0 : n < 2 * REC + HYP ? 1 : 2, `records cut to ${n} bytes`);
  }
}

// --- a snapshot as bytes: what goes in comes out, every field of every shot exactly, and what is not a whole one is
// nothing
{
  const u = Uint8Array.from({ length: 60 }, (_, i) => i * 4),
    copy = b => b.slice().buffer;
  // shots as the host writes them (shotOut): every field, then none of those that are often nothing, then the most
  // and least each can be
  const H = Object.create(hostMethods);
  Object.assign(H, { defIds: new Map(), events: [], shots: [] });
  const def = name => ({ name }),
    ship = { id: 4000000000, hardpoints: [{}, {}, {}] },
    from = { id: 77 };
  H.shotOut({ def: def('A'), from, owner: { id: 3 }, target: ship, targetHp: ship.hardpoints[2], x: -12345.67, y: 8765.43, z: -0.05, vx: 1234.5, vy: -0.04, vz: 3.333, ox: 1.26, oy: -2.24, oz: 0.35, aim: { x: 10.01, y: -20.02, z: 30.03 }, reach: 4999.6, width: 1.2345, length: 77.7777, vfx: 2.5, homing: true, missile: true, cover: true, shields: true, hull: true, cat: 1, damage: 199.5, ion: 0.0125, id: 123456, guide: 2 });
  H.shotOut({ def: def('B'), from: null, target: { id: 9, free: true, x: -50.04, y: 60.06, z: 0 }, x: 1, y: 2, z: 3, vx: 0, vy: 0, vz: 0, cat: -1 });
  H.shotOut({ def: def('C'), from, target: ship, x: 199999.9, y: -199999.9, z: 20000, vx: -9999.9, vy: 9999.9, vz: 0.1, reach: 2 ** 31 - 1, width: 1e6, length: 0.001, vfx: 0, cat: 9, damage: -5, ion: 3.999, owner: { id: 0 }, guide: 1 });
  const rows = H.shots.map(x => x.r),
    homing = [[5, -1.1, 2.2, -3.3, 400.4, -500.5, 0.6, 1], [4294967295, 0, 0, 0, 0, 0, 0, 0]];
  assert.equal(rows.length, 3);
  assert.ok(rows.every(r => r.length === 30));
  const full = packSnap({ k: 'sf-s', t: 12.345678, u, s: rows, h: homing }),
    bare = packSnap({ k: 'sf-s', t: 0, u });
  const back = unpackSnap(copy(full));
  // (as they came when they went as JSON, which writes -0 as 0)
  assert.deepEqual({ ...back, u: [...back.u] }, { k: 'sf-s', t: 12.345678, u: [...u], s: wire(rows), h: wire(homing) }, 'every field comes back as it went');
  for (const r of back.s) for (const v of r) assert.ok(!Object.is(v, -0), 'and no -0 where JSON gave 0');
  assert.ok(full.length - SNAP_HEAD - u.length < JSON.stringify({ s: rows, h: homing }).length * 0.75, 'in fewer bytes than the JSON');
  assert.deepEqual(Object.keys(unpackSnap(copy(bare))), ['k', 't', 'u'], 'no shots, none said');
  assert.deepEqual(Object.keys(unpackSnap(copy(packSnap({ k: 'sf-s', t: 0, u, s: rows })))), ['k', 't', 'u', 's'], 'shots and no homing shots');
  const text = wire(snapText({ k: 'sf-s', t: 1, u, s: rows, h: homing, p: 2 })),
    read = unpackSnap(fromB64(text.B).buffer);
  assert.deepEqual({ ...read, u: [...read.u] }, { k: 'sf-s', t: 1, p: 2, u: [...u], s: wire(rows), h: wire(homing) }, 'the message has the same bytes');
  for (let n = 0; n < full.length; n++) {
    const m = unpackSnap(copy(full.subarray(0, n)));
    assert.ok(m === null || (n === SNAP_HEAD + u.length && m.u.length === u.length), `cut to ${n} bytes`);
  }
  const bad = (at, v) => {
    const b = full.slice();
    b[at] = v;
    return unpackSnap(b.buffer);
  };
  assert.equal(bad(0, 9), null, 'another kind of thing');
  assert.equal(bad(9, 255), null, 'more records than there are bytes');
  assert.equal(bad(SNAP_HEAD + u.length + 1, 200), null, 'more shots than there are bytes');
  const more = new Uint8Array(full.length + 1);
  more.set(full);
  assert.equal(unpackSnap(more.buffer), null, 'bytes after the homing shots');
  for (const x of [null, undefined, 'text', new ArrayBuffer(0), u]) assert.equal(unpackSnap(x), null);
  const nan = full.slice();
  new DataView(nan.buffer).setFloat64(1, NaN);
  assert.equal(unpackSnap(nan.buffer), null, 'no time');
}

// --- a snapshot too big for one fast message goes in parts: each no bigger than asked, each a snapshot of its own
// with the step's time, every record, shot and homing shot in one of them, whole; only the first counts for the delay
{
  const many = [];
  for (let i = 0; i < 400; i++) many.push({ ...ships[i % 3], id: 100 + i });
  const b = new ArrayBuffer(many.length * (REC + HYP));
  let n = 0;
  for (const u of many) n += writeUnit(new DataView(b), n, u);
  const u = new Uint8Array(b, 0, n),
    s = Array.from({ length: 90 }, (_, i) => Object.assign(Array(30).fill(0), { 0: i % 50, 1: i + 1, 2: 7, 3: -1, 4: i * 1.5, 20: i % 64, 24: -1, 25: i % 3 ? 0 : 500 + i })),
    h = Array.from({ length: 30 }, (_, i) => [1000 + i, 1, 2, 3, 4.5, -5.5, 6, i % 2]),
    snap = { k: 'sf-s', t: 33.5, u, s, h },
    parts = splitSnap(snap, 4000);
  assert.ok(parts.length > 1, `in parts (${parts.length})`);
  const back = parts.map(m => unpackSnap(packSnap(m).buffer));
  for (const [i, m] of back.entries()) {
    assert.ok(packSnap(parts[i]).length <= 4000, `part ${i} fits (${packSnap(parts[i]).length})`);
    assert.equal(m.t, 33.5);
    assert.equal(m.p, i || undefined, 'which part it is');
  }
  const sizes = parts.map(m => packSnap(m).length);
  assert.ok(Math.max(...sizes) - Math.min(...sizes) < 1500, `of about even size (${sizes})`);
  assert.deepEqual([...back.flatMap(m => [...m.u])], [...u], 'every record, whole and in order');
  assert.deepEqual(back.flatMap(m => m.s || []), s, 'every shot');
  assert.deepEqual(back.flatMap(m => m.h || []), h, 'every homing shot');
  assert.deepEqual(splitSnap(snap, 1e9), [snap], 'one that fits goes whole');
  // a page reads the parts as they come, whichever are lost
  const P = page();
  many.forEach(x => P.byId.set(x.id, x));
  let adapted = 0;
  P.adaptDelay = () => adapted++;
  P.clientBytes(packSnap(parts[1]).buffer);
  const first = P.track.size;
  assert.ok(first > 0 && first < many.length, 'a later part alone gives its own ships');
  P.clientBytes(packSnap(parts[0]).buffer);
  for (const m of parts.slice(2)) P.clientBytes(packSnap(m).buffer);
  assert.equal(P.track.size, many.length, 'and all of them give every ship');
  assert.equal(adapted, 1, 'the display delay counts the step once');
}

// --- the host's news is numbered: told twice it counts once, and with some missing the page asks for the battle again
{
  const P = page(),
    got = [];
  let t = 10000;
  Object.assign(P, {
    seq: 4, now: () => t, reliable: m => got.push(m.q),
    resync(m) {
      this.seq = m.q;
      this.resyncing = false;
    }
  });
  const asked = () => P.sent.filter(m => m.k === 'sf-resync').length,
    news = q => P.clientMessage({ k: 'sf-e', q });
  news(5);
  news(5);
  news(3);
  P.clientMessage({ k: 'sf-b', b: [{ k: 'sf-e', q: 6 }, { k: 'sf-b', b: [{ k: 'sf-e', q: 7 }] }] });
  assert.deepEqual(got, [5, 6], 'each once, and no bundle inside a bundle');
  news(8);
  assert.equal(asked(), 1, 'one missing: it asks');
  news(9);
  t += 1000;
  news(10);
  assert.equal(asked(), 1, 'but not over and over');
  t += 1500;
  news(11);
  assert.equal(asked(), 2, 'until it has waited a while');
  assert.deepEqual(got, [5, 6], 'and uses none of the news meanwhile');
  P.clientMessage({ k: 'sf-all', re: 1, q: 11 });
  news(11);
  news(12);
  assert.deepEqual(got, [5, 6, 12], 'then goes on from where the battle was sent');
  for (const m of [null, undefined, 5, 'x', {}, { k: 7 }, { k: 'sf-b' }, { k: 'sf-b', b: [null, 5] }]) P.clientMessage(m);
}

// --- the copy's step runs only what is listed; the host's news, the page's screens and its events run anything
{
  for (const k of COPY_RUNS) assert.equal(typeof World.prototype[k], 'function', k + ' is listed, and the simulation has no such method');
  for (const k of ['spawn', 'kill', 'destroyHardpoint', 'damage', 'scan', 'updateWeapons', 'updateGarrison', 'placeStartingSpawns', 'updateCapture', 'addCredits', 'completeBuild', 'respawnDue', 'startHyperOut'])
    assert.ok(typeof World.prototype[k] === 'function' && !COPY_RUNS.has(k), k + ' is for the host');
  // What one of them calls is listed too, unless it has a place-holder (hookClient) or is the host's: each such call is
  // here with why it may do nothing. A new one fails until it is listed on either side.
  const OFF = {
    spawn: 'a place-holder', kill: 'a place-holder', destroyHardpoint: 'a place-holder', damage: 'a place-holder',
    ionStun: 'a place-holder', pilotNote: 'a place-holder', respawnDue: 'a place-holder', tickRepairs: 'a place-holder',
    losingTeamBonus: 'a place-holder', checkOverrun: 'a place-holder', checkVictory: 'a place-holder',
    updateSquad: 'a place-holder', arrivalFire: 'a place-holder', updateUnit: 'a place-holder',
    fireAlt: "the host fires a pilot's", aiAltFire: "the host flies the AI's craft", checkPending: "the host's orders",
    fireHardpoint: "only a craft no pilot flies fires its hardpoints this way (sfFighterHardpoints)",
    dogfight: 'not with the flight AI on, as in every Starfighter battle',
    fireFighterWeapons: 'only in a plain RTS battle, never a Starfighter one',
    pilotHandoverDue: "the host's: its list is filled by kill, which the copy never runs",
    trackStep: "the host's: a tracking missile is sent as a homing shot, and the copy's have no `track`"
  };
  // updateUnit and damage run for the pilot's craft too, from their place-holders
  const UNIT = ['addCredits', 'completeBuild', 'finishConstruction', 'pullPools', 'scan', 'updateCapture', 'updateGarrison', 'updateSelfHeal', 'updateShip', 'updateSwarm', 'updateTurret', 'updateWeapons'];
  for (const k of UNIT) OFF[k] = 'for ships, stations and squadrons, or what the host works out and sends';
  const off = new Map();
  for (const k of [...COPY_RUNS, 'updateUnit', 'damage', 'ionStun'])
    for (const [, n] of String(World.prototype[k]).matchAll(/this\.(\w+)\(/g))
      if (typeof World.prototype[n] === 'function' && !COPY_RUNS.has(n) && !OFF[n]) off.set(n, [...(off.get(n) || []), k]);
  assert.deepEqual([...off], [], 'what the copy runs calls nothing that is off');
  const ran = [];
  class Sim {
    updateBegin() {
      ran.push('begin');
      this.brandNew();
      this.hooked();
    }
    updateSome() {
      this.cullOf();
      this.onEvent('x');
      this.brandNew();
    }
    updateEnd() {
      P.apply(() => this.brandNew());
      throw new Error('part way');
    }
    brandNew() {
      ran.push('new');
      return 7;
    }
    hooked() {}
    cullOf() {
      ran.push('cullOf');
    }
  }
  const P = Object.create(clientMethods),
    w = new Sim();
  w.hooked = () => ran.push('hooked');
  Object.assign(P, { world: w, applying: 0 });
  P.limitCopy();
  w.onEvent = () => ran.push('event', w.brandNew());
  warned.length = 0;
  w.updateBegin();
  w.updateSome();
  assert.throws(() => w.updateEnd(), /part way/);
  assert.deepEqual(ran, ['begin', 'hooked', 'cullOf', 'new', 'event', 7, 'new']);
  assert.equal(warned.length, 1, 'what is off is told of, once');
  assert.ok(warned[0].includes('brandNew'));
  assert.equal(w.brandNew(), 7, 'outside the step (even one that failed) it runs');
}

// --- what a page is sent depends on how far its camera is
{
  const H = Object.create(hostMethods),
    w = { time: 3 },
    at = (id, x, isFighter) => ({ id, x, y: 0, z: 0, isFighter, speed: 5, health: 1, maxHealth: 1, world: w });
  Object.assign(H, { world: w, link: W.LINK, known: new Map([at(1, 100, true), at(2, W.FAR + 500, true), at(3, 100, false)].map(u => [u.id, u])) });
  const ids = snap => {
    const out = [];
    for (let o = 0; o < snap.u.length; o += REC) out.push(new DataView(snap.u.buffer, snap.u.byteOffset).getUint32(o));
    return out;
  };
  const row = x => Object.assign(Array(26).fill(0), { 4: x, 5: 0, 6: 0 }),
    shots = [{ x: 100, y: 0, r: row(100) }, { x: W.FAR + 500, y: 0, r: row(W.FAR + 500) }];
  const P = { n: 0, focus: { x: 0, y: 0, z: 0 } },
    seen = [0, 1, 2, 3].map(() => ids(H.snapshotFor(P, [])));
  // (each in its own one of those snapshots, by its id, so that each snapshot carries a share)
  assert.deepEqual(seen, [[1, 3], [1, 2], [1], [1, 3]], 'far fighters and big ships come every FAR_EVERY');
  assert.equal(H.snapshotFor(P, shots).s.length, 1, 'shots far from it do not');
  assert.equal(H.snapshotFor({ n: 1 }, shots).s.length, 2, 'with no camera yet, everything is near');
  // a pilot's own shots: their guns they have fired themselves; their alternate fire and torpedoes are the host's
  const flown = at(9, 0, true),
    own = { from: flown, x: 0, y: 0, r: row(0) };
  const sent = s => H.snapshotFor({ n: 1, flown }, [s]).s?.length || 0;
  assert.deepEqual([sent(own), sent({ ...own, alt: true }), sent({ ...own, missile: true })], [0, 1, 1], "a pilot's alternate fire comes to their page");
  // and its marks go out with it
  const R = Object.assign(Object.create(hostMethods), { defIds: new Map([['Bolt', 0]]), events: [], shots: [] });
  R.shotOut({ def: { name: 'Bolt' }, target: { id: 4 }, from: flown, alt: 'linked' });
  R.shotOut({ def: { name: 'Bolt' }, target: { id: 4 }, from: flown, alt: null });
  assert.deepEqual(R.shots.map(x => x.alt), [true, false], 'the host knows which shots those are');
}

// --- who flies in the next battle: everyone here now, within its seats
{
  const color = { getHexString: () => 'ffffff' },
    T = [{ id: 0 }, { id: 1 }];
  const rows = pilotRows({
    setup: { players: [{ human: true, peer: 0, team: 0, name: 'Host' }, { human: true, peer: 1, team: 1, name: 'Gone' }, { human: false, team: 1, difficulty: 'hard' }] },
    world: {
      players: [
        { id: 0, human: true, peer: 0, name: 'Host', team: T[0], color },
        { id: 1, human: false, name: 'Gone', team: T[1], color },
        { id: 2, human: false, name: 'Bot', team: T[1], color },
        { id: 7, human: true, peer: 4, name: 'Late', team: T[1], color }
      ]
    }
  });
  assert.deepEqual(rows.filter(r => r.human).map(r => [r.peer, r.team]), [[0, 0], [4, 1]], 'a late pilot is in it and one who left is not');
  assert.equal(rows.filter(r => !r.human && r.team === 1).length, 2, 'an AI pilot has the empty seat');
  const many = [...Array(7)].map((_, i) => ({ human: true, peer: 6 - i, team: 0 })),
    seated = seatPilots(many, 5);
  assert.equal(seated.filter(r => r.team === 0).length, 5, 'a side has no more than its seats');
  assert.equal(seated.filter(r => r.team === 1).length, 2, 'the rest fly for the other side');
  assert.equal(seated.find(r => r.peer === 0).team, 0, 'the host keeps theirs');
  assert.equal(seatPilots([...many, ...many.map(r => ({ ...r, peer: r.peer + 10 }))], 5).length, 10, 'and nobody is seated when both are full');
  assert.ok(seatPilots([{ human: true, peer: 0, team: 1 }], 5).some(r => r.team === 0 && !r.human), 'an empty side has an AI pilot');
}

// --- the link's fast channel: bytes on it when it can take them, else the message they stand for, and only from
// peers let in
{
  const s = new NetSession(),
    out = [];
  s.host = true;
  s.gated = true;
  s.out = m => out.push(m);
  s.control({ t: 'join', id: 1, name: 'P1' });
  const link = s.links.get(1),
    fast = { readyState: 'open', bufferedAmount: 0, sent: [], send: b => fast.sent.push(b) },
    main = { readyState: 'open', sent: [], send: t => main.sent.push(JSON.parse(t)) };
  let made = 0;
  const text = () => (made++, { k: 'sf-s', b: 'x' }),
    bytes = packSnap({ k: 'sf-s', t: 1, u: records });
  link.attachFast(fast);
  link.dc = main;
  link.mode = 'direct';
  assert.equal(fast.binaryType, 'arraybuffer');
  s.sendBytes(1, bytes, text);
  assert.deepEqual([fast.sent.length, main.sent.length, made], [1, 0, 0], 'bytes, and no message is made');
  assert.equal(fast.sent[0], bytes);
  fast.bufferedAmount = 1e9;
  s.sendBytes(1, bytes, text);
  assert.deepEqual([fast.sent.length, main.sent.length, made], [1, 0, 0], 'a backed-up channel: neither');
  fast.bufferedAmount = 0;
  s.sendBytes(1, new Uint8Array(15001), text);
  assert.deepEqual([fast.sent.length, main.sent.length, made], [1, 1, 1], 'too many: the message');
  fast.readyState = 'closed';
  s.sendBytes(1, bytes, text);
  assert.deepEqual([fast.sent.length, main.sent.length, made], [1, 2, 2], 'no channel: the message');
  fast.readyState = 'open';
  link.mode = 'relay';
  const was = out.length;
  s.sendBytes(1, bytes, text);
  assert.deepEqual([fast.sent.length, main.sent.length, made], [1, 2, 3], 'on the relay: the message, through the lobby');
  assert.equal(out.length, was + 1);
  s.sendBytes(99, bytes, text);

  const heard = [];
  s.on('bytes', (from, b) => heard.push([from, b.byteLength]));
  s.on('message', (from, m) => heard.push([from, m.k]));
  fast.onmessage({ data: bytes.slice().buffer });
  assert.deepEqual(heard, [], 'nothing from a peer not let in');
  s.admit(1);
  fast.onmessage({ data: bytes.slice().buffer });
  fast.onmessage({ data: new ArrayBuffer(15001) });
  fast.onmessage({ data: '{"k":"sf-in"}' });
  assert.deepEqual(heard, [[1, bytes.length], [1, 'sf-in']], 'bytes and messages, each as what they are, and not too many bytes');
  s.close();
}

// --- a page whose lobby room is gone plays on until its host has said nothing for a while: longer while a battle loads
{
  const real = [globalThis.setInterval, performance.now],
    ticks = [];
  let now = 1000;
  globalThis.setInterval = fn => (ticks.push(fn), ticks.length);
  performance.now = () => now;
  const after = (quietFor, ms) => {
    const s = new NetSession();
    let gone = false;
    s.on('closed', () => (gone = true));
    Object.assign(s, { watchHost: true, host: false, quietFor });
    s.links.set(0, { direct: () => true });
    s.receive(0, { k: 'x' });
    s.roomGone();
    now += ms;
    ticks.at(-1)();
    return gone;
  };
  assert.deepEqual([after(0, 5000), after(0, 9000)], [false, true], 'in a battle, 8 seconds');
  assert.deepEqual([after(W.GIVE_UP, 60000), after(W.GIVE_UP, W.GIVE_UP + 1000)], [false, true], 'while one loads, as long as the page waits for it');
  [globalThis.setInterval, performance.now] = real;
}
// --- far ships' bolts (sffarbolts.js): packed in parts that fit, and flown back where they were sent from
{
  const { BOLTS_BYTES, FarBolts, packFarBolts } = await import('../public/js/game/sffarbolts.js');
  const rows = Array.from({ length: 700 }, (_, i) => [1000 + i, -2000.5, 300, 0, 1500, 0, 3000, i % 2, 3.5, 40, 1.2]);
  const parts = packFarBolts(12.5, rows, 10000);
  assert.ok(parts.length === 3 && parts.every(p => p.length <= 10000 && p[0] === BOLTS_BYTES), `far bolts in parts that fit (${parts.map(p => p.length)})`);
  assert.equal(packFarBolts(12.5, rows).length, 1, 'and in one where any size goes');
  const net = { defs: new Map([[0, { name: 'a' }], [1, { name: 'b' }]]), clock: 12.5 };
  const F = new FarBolts(net);
  for (const p of parts) F.add(p.slice().buffer);
  const seen = [];
  F.each(13, v => seen.push([v.def.name, v.x, v.y, v.z, Math.round(v.vy), v.width, v.length, v.vfx]));
  assert.equal(seen.length, 700, 'every bolt flies');
  assert.deepEqual(seen[1], ['b', 1001, -2000.5 + 750, 300, 1500, 3.5, 40, 1.2], 'half a second on from where it was fired, as fast and as big');
  F.each(15, null);
  assert.equal(F.n, 0, 'and is gone where it stops');
}
console.log('sf net wire ok');
process.exit(0);
