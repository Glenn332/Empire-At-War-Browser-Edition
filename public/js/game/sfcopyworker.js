// The flying shots of a Starfighter battle's copy (sfnet.js), on a thread of their own (sfcopylink.js starts it). It
// holds a second copy of the battle, fed the same news from the host in the same order as the page's copy, and told
// where the page's copy starts and ends each of its steps (its clock, and where its pilot's craft is). It steps
// that copy as the page does, flying every shot of the host's, and hands back after each step where each shot is and
// what each one struck or how it ended. The page plays those ends itself (sfcopylink.js), so what is seen and heard
// of them comes from its own copy.
import './workeroverlay.js';
import * as THREE from '../../vendor/three/build/three.module.js';
import { db, loadGameData } from '../gamedata.js';
import { useEdition } from '../edition.js';
import { keepPositionsOnly } from '../alo.js';
import { loadMap } from '../ted.js';
import { getModelData } from '../model.js';
import { Player, Team, World, modelsForType } from './sim.js';
import { loadArt } from './sfbattlehost.js';
import { StarfighterMode, fleetForFaction } from './sfmode.js';
import { sfModeKey } from './sfmodes.js';
import { wantsLand } from './sfland.js';
import { layRaid, tendBase } from './sflandraid.js';
import { fleetTypes } from './sffactions.js';
import { SfNet } from './sfnet.js';
import { warmSolids } from './collmesh.js';
import { COPY, END } from './sfcopywire.js';

keepPositionsOnly();

const TICK = 1 / 30;
const nothing = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : nothing), apply: () => undefined });

const logText = v => (v instanceof Error ? v.stack || String(v) : String(v));
for (const level of ['error', 'warn']) {
  const own = console[level].bind(console);
  let told = 0;
  console[level] = (...a) => {
    own(...a);
    if (told++ < 100) postMessage({ k: 'log', level, text: a.map(logText).join(' ') });
  };
}

// The copy as the page makes its own before the host's news comes: the map's own objects and decorations, the teams
// and the pilots (as sfbattlehost.js buildBattle, without the mode's start, the scripts or the fleets).
async function buildCopy(m, map) {
  const command = sfModeKey(m.setup.starfighterMode) === 'bf2_fleet_battle',
    fleets = (m.setup.teamFactions || []).flatMap(f => [...fleetTypes(fleetForFaction(f), { command })]);
  await loadArt([...m.mapObjects.map(x => x.type), ...(m.scenery || []).map(x => x.type), ...fleets].map(n => db.type(n)));
  const w = new World({ scene: new THREE.Scene(), fx: nothing, audio: nothing, map });
  w.modelOpts = { headless: true };
  w.artReady = () => true;
  w.fog = !!m.fog;
  w.fotgAI = !!m.setup.spaceBattlefront;
  w.autofire = !!m.autofire;
  w.skirmish = !!m.skirmish;
  const teams = m.teams.map((t, i) => {
    const team = w.addTeam(new Team(i, t.faction));
    team.mapSide = !!t.mapSide;
    return team;
  });
  for (const p of m.players)
    w.addPlayer(new Player(p.id, teams[p.team], { human: p.human, credits: 0, color: new THREE.Color(p.color), difficulty: p.difficulty, name: p.name }));
  w.viewer = w.players.find(p => p.id === m.viewer) || null;
  for (const f of m.fields) w.fields.push(f);
  for (const x of m.mapObjects) {
    const type = db.type(x.type),
      owner = x.player < 0 ? w.neutral : w.players.find(p => p.id === x.player);
    const u = type && owner && w.spawn(type, owner, x.x, x.y, x.heading);
    if (!u || u.isSquad) continue;
    u.z = x.z || 0;
    u.roll = x.roll;
    u.pitch = x.pitch;
    u.mapIndex = x.mapIndex;
    u.syncObj?.();
  }
  if (m.scenery?.length)
    w.sfScenery = m.scenery.flatMap(({ type, ...o }) => {
      const t = db.type(type),
        rawModel = t && getModelData(t.str('Space_Model_Name'));
      return rawModel ? [{ ...o, type: t, rawModel, isScenery: true, dead: false }] : [];
    });
  const game = { world: w, land: false, map, setup: m.setup, human: w.viewer, ais: [], message() {}, setEnvironmentIndex() {} };
  const loads = new Map();
  w.lateArt = unit => {
    const type = unit.type;
    if (!loads.has(type)) {
      const here = [...modelsForType(type, null, new Set(), new Set())].every(n => !n || getModelData(n));
      const load = here ? null : loadArt([type]).catch(() => null);
      loads.set(type, load);
      load?.then(() => loads.set(type, null));
    }
    return loads.get(type)?.then(() => unit.takeLateModel());
  };
  w.starfighterMode = new StarfighterMode(w, m.setup.starfighterMode, m.setup.sfOptions);
  w.radarAlways = true;
  warmSolids([
    ...fleets.map(n => getModelData(db.type(n)?.str('Space_Model_Name'))),
    ...w.units.map(u => u.rawModel),
    ...(w.sfScenery || []).map(o => o.rawModel)
  ]);
  return game;
}

// A session that hears what the page passes on and says nothing back: the page's copy talks to the host.
class QuietSession {
  constructor() {
    this.heard = { message: new Set(), bytes: new Set(), join: new Set(), leave: new Set(), closed: new Set() };
  }
  on(kind, f) {
    this.heard[kind].add(f);
    return () => this.heard[kind].delete(f);
  }
  send() {}
  sendFast() {}
  sendBytes() {}
  broadcast() {}
  linkMode() {
    return 'direct';
  }
  close() {}
}

let copy = null;
const waiting = [];

async function run(m) {
  globalThis.SWR_NOJOBS = true;
  await loadGameData(() => {}, { language: m.language });
  const map = m.map
    ? { ...m.map, objects: m.map.objects.map(o => ({ ...o, type: db.type(o.type) })).filter(o => o.type) }
    : await loadMap(m.mapFile);
  // (a raid on a ground base: the same ground, for its shots to stop at)
  if (wantsLand(m.setup)) await layRaid(map, m.setup);
  const game = await buildCopy(m, map),
    w = game.world;
  let clock = null,
    pageNow = 0;
  const net = new SfNet(game, { role: 'client', me: m.me, session: new QuietSession(), link: m.link, now: () => pageNow, inWorker: true });
  net.start();
  clearInterval(net.readyTimer);
  // (the page's copy works out its clock and sends its controls; this one takes the page's clock)
  net.clientTick = function () {
    if (clock === null) return;
    this.clock = clock;
    this.pose();
    tendBase(w);
  };
  // (the pilot's craft is flown on the page: it is put where the page has it)
  w.updateUnit = () => {};
  const ctl = new Int32Array(m.ctl),
    allRows = new Float64Array(m.rows),
    allOuts = new Float64Array(m.outs);
  let nOut = 0,
    over = false,
    rows = null,
    outs = null;
  const out = (kind, p, hit, along, part, x0, y0, z0) => {
    if (nOut >= COPY.OUT_CAP) return void (over = true);
    const o = nOut++ * COPY.OUT;
    outs[o] = kind;
    outs[o + 1] = p.id;
    outs[o + 2] = hit ? hit.id : 0;
    outs[o + 3] = along;
    outs[o + 4] = part;
    outs[o + 5] = x0;
    outs[o + 6] = y0;
    outs[o + 7] = z0;
    outs[o + 8] = p.x;
    outs[o + 9] = p.y;
    outs[o + 10] = p.z;
    outs[o + 11] = p.vx;
    outs[o + 12] = p.vy;
    outs[o + 13] = p.vz;
    outs[o + 14] = p.age;
    outs[o + 15] = p.flown;
  };
  // What each shot struck, and how each ended, in the order they happen.
  const struck = w.shotStruck,
    fliesOn = w.shotFliesOn,
    ended = w.shotEnded;
  w.shotStruck = function (p, k, x0, y0, z0) {
    const hit = this._hitters[k],
      part = this.strikePart;
    out(END.STRIKE, p, hit, this.strikeAlong, part && hit.hardpoints ? hit.hardpoints.indexOf(part) : -1, x0, y0, z0);
    p.copyStruck = true;
    return struck.call(this, p, k, x0, y0, z0);
  };
  w.shotFliesOn = function (p, keep) {
    const on = fliesOn.call(this, p, keep);
    if (!on) p.copyOff = true;
    return on;
  };
  w.shotEnded = function (p) {
    const kind = p.copyOff || p.copyStruck ? END.OFF : p.hitDone ? END.ROCK : p.point ? END.POINT : END.OFF;
    out(kind, p, null, 0, -1, 0, 0, 0);
    return ended.call(this, p);
  };
  const pilot = a => {
    w.possessedEntityId = a[0];
    const u = a[0] ? net.byId.get(a[0]) : null;
    if (!u || u.dead) return;
    u.x = a[1];
    u.y = a[2];
    u.z = a[3];
    u.heading = a[4];
    u.pitch = a[5];
    u.roll = a[6];
    u.speed = a[7];
  };
  const publish = (seq, slot) => {
    let n = 0;
    for (const p of w.projectiles) {
      if (!(p.id < 0) || p.dead) continue;
      if (n >= COPY.ROW_CAP) {
        over = true;
        break;
      }
      const o = n++ * COPY.ROW;
      rows[o] = p.id;
      rows[o + 1] = p.x;
      rows[o + 2] = p.y;
      rows[o + 3] = p.z;
      rows[o + 4] = p.vx;
      rows[o + 5] = p.vy;
      rows[o + 6] = p.vz;
      rows[o + 7] = p.age;
      rows[o + 8] = p.flown;
    }
    const c = slot * COPY.CTL;
    ctl[c + 1] = n;
    ctl[c + 2] = nOut;
    ctl[c + 3] = over ? 1 : 0;
    Atomics.store(ctl, c, seq);
    Atomics.store(ctl, COPY.LATEST, seq);
  };
  copy = c => {
    // (the page's clock as it heard each piece of news: the copy's delay and its jumps are worked out from it)
    if (c.k === 'm') {
      pageNow = c.now;
      net.clientMessage(c.m);
    } else if (c.k === 'b') {
      pageNow = c.now;
      net.clientBytes(c.b);
    }
    else if (c.k === 'tb') {
      pageNow = c.now;
      clock = c.c;
      pilot(c.p);
      w.updateBegin(TICK);
    } else if (c.k === 'ts') {
      pageNow = c.now;
      pilot(c.p);
      w.updateSome(c.n);
    } else if (c.k === 'te') {
      pageNow = c.now;
      pilot(c.p);
      const slot = c.seq % COPY.SLOTS;
      rows = allRows.subarray(slot * COPY.ROW_CAP * COPY.ROW, (slot + 1) * COPY.ROW_CAP * COPY.ROW);
      outs = allOuts.subarray(slot * COPY.OUT_CAP * COPY.OUT, (slot + 1) * COPY.OUT_CAP * COPY.OUT);
      nOut = 0;
      over = false;
      w.updateEnd();
      publish(c.seq, slot);
    }
  };
  for (const c of waiting.splice(0)) copy(c);
  postMessage({ k: 'ready' });
}

onmessage = e => {
  const m = e.data;
  if (m?.k === 'run') {
    globalThis.SWR_BASE = m.base;
    useEdition(m.edition);
    run(m).catch(err => postMessage({ k: 'failed', why: String(err?.stack || err) }));
  } else if (m && m.k !== 'vfsr') {
    if (copy) copy(m);
    else waiting.push(m);
  }
};
