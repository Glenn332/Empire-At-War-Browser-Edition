import { matchesSnapshot } from './matchdata.js';
import { battleCheatRecord, spaceOwners } from './cheats.js';
import { db } from '../gamedata.js';
import { buildListFor, spaceHealthMultiplier, spacePop } from './sim.js';
import { flightsOf, joinFlights, standsForSquadron } from './singleunits.js';
import { useAbility, refreshMods } from './abilities.js';
import { BUILD } from '../build.js';
import { expansion } from '../edition.js';
import { contentNow } from '../content.js';
import { snapshotGalaxy } from './galaxy.js';
import { trySaveBattleScripts, scriptFlags, applyScriptFlags } from './tacticalsave.js';
import { SpecialWeapon } from './superweapon.js';
import { isPlainObject } from './plainobject.js';
import { restoreWrecks, savedWrecks } from './wrecks.js';
import { restoreCaptured } from './shipcontrol.js';
import { keptField, setRank } from './shiprecords.js';
import { unitNameField } from './unitnames.js';
import { ownText } from '../ownlabels.js';
import { saveAdvisorState } from './advisorhints.js';

export const SAVE_VERSION = 2;
export const MODES = ['space', 'land', 'galactic'];
const EXT = '.swrsave';

const r1 = v => Math.round(v * 10) / 10;

export async function snapshotNow(game, name = '') {
  if (game.lock?.tacticalStream && !game.lock.host)
    return withMultiplayer(game, await game.lock.tacticalStream.requestSave(name));
  if (game.galactic && game.net?.lock?.campaignStream?.requestSave)
    return game.net.lock.campaignStream.requestSave(name);
  if (game.tacticalCinematics?.on) game.tacticalCinematics.endMode();
  if (game.mirror) return withMultiplayer(game, withContent(withBattleHints(game, await game.mirror.save(name))));
  return snapshot(game, name);
}

// the battle thread that wrote the save does not know what the player chose in the droid log
function withBattleHints(game, save) {
  saveAdvisorState(game.setup.campaign?.galaxy?.players, save?.campaign?.setup?.campaign?.galaxy?.players, game.human?.factionName);
  return save;
}

function withContent(save) {
  const content = contentNow();
  if (save && content) save.content = content;
  return save;
}

export function snapshot(game, name = '') {
  const s = game.galactic
    ? game.galacticSnapshot(name, { version: SAVE_VERSION, build: BUILD })
    : game.landBattle
      ? game.landSnapshot(name, { version: SAVE_VERSION, build: BUILD })
      : spaceSnapshot(game, name);
  return withMultiplayer(game, withContent(s));
}

export function withMultiplayer(game, s) {
  const setup = game.setup,
    net = setup.net;
  if (s.setup) delete s.setup.net;
  if (!net || (setup.campaign && !game.galactic)) return s;
  const players = setup.players || [];
  const mine = p => p.human && (p.peer === net.me || p.peers?.includes(net.me));
  const saver = game.galactic ? players.findIndex(mine) : game.landBattle ? game.me : game.human ? game.human.id : -1;
  s.multiplayer = {
    type: setup.type || (s.mode === 'galactic' ? 'campaign' : s.mode),
    saver,
    slots: players.map(p => ({
      human: !!p.human,
      name: p.human ? String(p.name || '') : '',
      difficulty: p.difficulty,
      team: p.team,
      faction: p.faction,
      color: p.color
    }))
  };
  (s.setup?.players || []).forEach((p, i) => {
    if (players[i]?.human) p.name = players[i].name;
  });
  return s;
}

export function campaignSetup(game) {
  const plain = (k, v) =>
    v && typeof v === 'object' && !Array.isArray(v) && !isPlainObject(v) && typeof v.name === 'string' ? v.name : v;
  const { restore, net, ...setup } = game.setup;
  const out = JSON.parse(JSON.stringify(setup, plain));
  const tc = game.tacticalCampaign;
  if (tc && tc.galaxy) {
    const view = setup.campaign.galaxy?.view;
    out.campaign.galaxy = snapshotGalaxy(tc.galaxy);
    if (view) out.campaign.galaxy.view = { ...view };
  }
  return out;
}

// The setup a saved conquest battle starts again with. The battle turns the names of its units into types, so it gets
// lists of its own: the save still goes to the battle thread as it was written.
export function campaignRestart(save) {
  const { setup } = save.campaign,
    { campaign } = setup;
  if (!campaign?.attacker || !campaign.defender) return { ...setup, restore: save };
  const own = side => ({ ...side, units: side.units?.map(unit => ({ ...unit })) });
  return { ...setup, campaign: { ...campaign, attacker: own(campaign.attacker), defender: own(campaign.defender) }, restore: save };
}

// Conquest battles saved a second time once had whole types in place of the names of their units.
function nameUnits(campaign) {
  for (const side of [campaign?.attacker, campaign?.defender])
    for (const unit of side?.units || []) if (typeof unit.type?.name === 'string') unit.type = unit.type.name;
}

function spaceCampaign(game, ref) {
  const book = game.campaignBook,
    gone = e => ({ dead: true, retreated: !!e.retreated || !!e.split?.some(flight => flight.retreated) }),
    // a squadron whose fighters take orders alone is kept by the first of them that still flies
    kept = e => (e.single ? ref(flightsOf(e)[0]) : !e.dead && ref(e)) || gone(e);
  return {
    setup: campaignSetup(game),
    destroyedBy: game.tacticalCampaign?.destroyedBy || null,
    book: {
      entity: [...book.entity].map(([gid, e]) => [gid, kept(e)]),
      waiting: book.waiting.map(u => ({
        gid: u.gid,
        type: u.type.name,
        team: u.team,
        ...(u.companyType ? { companyType: u.companyType.name || u.companyType } : {}),
        ...keptField(u),
        ...(game.world.battleRules?.chooseReinforcements ? unitNameField(u) : {}),
        ...(u.arrived ? { arrived: u.arrived } : {})
      })),
      absent: book.absent.slice(),
      station: book.station ? (!book.station.dead && ref(book.station)) || gone(book.station) : null,
      orbital: [...(book.orbital || [])].map(([gid, e]) => [gid, e && ((!e.dead && ref(e)) || gone(e))]),
      called: [...(book.called || new Map())].map(([team, list]) => [team, list.map(kept)])
    }
  };
}

export function restoreSpaceCampaign(game, save, refs) {
  const c = save.campaign,
    book = game.campaignBook;
  if (!c || !book) return;
  const get = r => (typeof r === 'string' ? refs.get(r) || { dead: true } : { dead: true, retreated: !!(r && r.retreated) });
  book.entity = new Map(c.book.entity.map(([gid, r]) => [gid, get(r)]));
  book.waiting = c.book.waiting
    .map(u => ({ ...u, type: db.type(u.type), ...(u.companyType ? { companyType: db.type(u.companyType) } : {}) }))
    .filter(u => u.type);
  book.absent = c.book.absent.slice();
  book.station = c.book.station ? get(c.book.station) : null;
  book.orbital = new Map((c.book.orbital || []).map(([gid, r]) => [gid, r && get(r)]));
  book.called = new Map(c.book.called.map(([team, list]) => [+team, list.map(get)]));
  if (game.tacticalCampaign && c.destroyedBy) game.tacticalCampaign.destroyedBy = c.destroyedBy;
}

function spaceSnapshot(game, name) {
  const w = game.world,
    R = game.renderer;
  if (game.settle) game.settle();
  const { ents, refs } = saveRefs(w);
  const ref = e => (e ? (refs.get(e.squad || e) ?? null) : null);
  const order = o => {
    const out = { kind: o.kind };
    if (o.x !== undefined) {
      out.x = r1(o.x);
      out.y = r1(o.y);
    }
    if (o.pace !== undefined && o.pace < 1) out.pace = +o.pace.toFixed(3);
    if (o.guard) {
      const g = ref(o.guard);
      if (g) out.guard = g;
    }
    if (o.target) {
      const t = ref(o.target);
      if (t) out.target = t;
      else if (o.kind === 'attack' || o.kind === 'guard') out.kind = 'idle';
    }
    if (o.auto) {
      out.auto = 1;
      if (o.resume) out.resume = order(o.resume);
      if (o.wasAlone) out.wasAlone = 1;
    }
    return out;
  };
  const abilities = u =>
    u.abilities
      .map(a => ({
        kind: a.def.kind,
        active: !!a.active,
        cooldown: r1(Math.max(0, a.cooldown || 0)),
        ...(a.def.autofire ? { auto: !!a.auto } : {})
      }))
      .filter(a => a.active || a.cooldown > 0 || a.auto !== undefined);
  const queues = u =>
    [...u.buildQueues]
      .map(([key, q]) => [key, q.map(it => ({ type: it.type.name, total: it.total, left: r1(it.left), player: it.player.id }))])
      .filter(([, q]) => q.length);
  const body = u => {
    const x = u.hyper ? u.hyper.tx : u.x,
      y = u.hyper ? u.hyper.ty : u.y;
    const o = { x: r1(x), y: r1(y), z: r1(u.z), h: +u.heading.toFixed(3), hu: r1(u.health), sh: r1(u.shield) };
    if (u.hardpoints.length) o.hps = u.hardpoints.map(h => (h.alive ? r1(h.health) : -1));
    if (u.earned !== null) o.rank = [u.shipRank, u.earned];
    if (u.shieldSides) o.shs = u.shieldSides.left.map(r1);
    if (u.energy) o.en = [r1(u.energy.value), +u.energy.tick.toFixed(3)];
    const fl = scriptFlags(u);
    if (fl) o.fl = fl;
    return o;
  };
  const unit = u => {
    const o = { type: u.type.name, p: u.player.id, ...body(u), order: order(u.order) };
    if (u.unitEra != null) o.unitEra = u.unitEra;
    if (u.queue && u.queue.length) o.way = u.queue.map(order);
    if (u.target) {
      const t = ref(u.target);
      if (t) o.target = t;
    }
    const ab = abilities(u);
    if (ab.length) o.ab = ab;
    const q = queues(u);
    if (q.length) o.q = q;
    if (u.construction)
      o.con = {
        left: r1(u.construction.left),
        total: u.construction.total,
        result: u.construction.result ? u.construction.result.name : ''
      };
    if (u.padOf) o.padOf = ref(u.padOf);
    if (u.player.team.station === u) o.station = true;
    if (u.player.team.firstStation === u) o.first = true;
    if (u.garrison.length) {
      o.gar = u.garrison.map(g => ({ spawned: g.spawned || 0, remaining: g.remaining }));
      o.gt = r1(u.spawnTimer || 0);
      if (u.fighterStartsPending) o.fighterStartsPending = true;
    }
    if (u.income) o.inc = r1(u.income.timer);
    if (u.swarm) o.sw = u.swarm;
    if (u.everSeenBy) o.seen = u.everSeenBy;
    if (u.limbo) o.limbo = 1;
    if (u.noOpportunity) o.nof = 1;
    if (u.flagship) o.flag = 1;
    const riders = w.flagshipRiders?.get(u);
    if (riders?.length) o.riders = riders.map(t => t.name);
    const carry = w.carriedBy ? w.carriedBy(u) : [];
    if (carry.length) o.carry = carry;
    return o;
  };
  const squad = s => {
    const o = {
      squad: true,
      type: s.type.name,
      p: s.player.id,
      x: r1(s.x),
      y: r1(s.y),
      h: +s.heading.toFixed(3),
      order: order(s.order),
      f: s.fighters.map(body)
    };
    if (s.mapIndex !== undefined) o.m = s.mapIndex;
    if (s.flightHeight !== undefined) o.flightHeight = s.flightHeight;
    if (s.alone) o.alone = 1;
    const fl = scriptFlags(s);
    if (fl) o.fl = fl;
    if (s.queue && s.queue.length) o.way = s.queue.map(order);
    if (s.target) {
      const t = ref(s.target);
      if (t) o.target = t;
    }
    if (s.carrier) {
      const c = ref(s.carrier);
      if (c) o.carrier = c;
    }
    if (s.single) {
      const flights = flightsOf(s);
      o.single = s.fighters[0].member;
      if (flights[0] === s) o.flights = flights.slice(1).map(ref);
    }
    const ab = s.fighters[0] ? abilities(s.fighters[0]) : [];
    if (ab.length) o.ab = ab;
    const carry = w.carriedBy && standsForSquadron(s) ? w.carriedBy(s.partOf || s) : [];
    if (carry.length) o.carry = carry;
    return o;
  };
  const map = {};
  for (const u of w.units) {
    if (u.mapIndex === undefined) continue;
    const o = {};
    if (u.dead) o.dead = true;
    else {
      if (u.player.id >= 0) o.p = u.player.id;
      if (u.isMobile) {
        Object.assign(o, body(u));
        o.order = order(u.order);
        if (u.queue?.length) o.way = u.queue.map(order);
      } else {
        if (u.health < u.maxHealth - 0.5 || u.hardpoints.some(h => h.health < h.maxHealth - 0.5)) {
          o.hu = r1(u.health);
          if (u.hardpoints.length) o.hps = u.hardpoints.map(h => (h.alive ? r1(h.health) : -1));
        }
        if (u.energy && u.energy.value < u.energy.cap) o.en = [r1(u.energy.value), +u.energy.tick.toFixed(3)];
        const flags = scriptFlags(u);
        if (flags) o.fl = flags;
      }
      if (u.noOpportunity) o.nof = 1;
      if (u.limbo) o.limbo = 1;
      if (u.padOwner) o.owner = u.padOwner.id;
      else if (u.padOwner === null && u.player?.id >= 0) o.owner = -1;
      if (u.capture && (u.capture.progress > 0 || u.capture.by))
        o.cap = { progress: r1(u.capture.progress), by: u.capture.by ? u.capture.by.id : -1 };
      const q = queues(u);
      if (q.length) o.q = q;
      if (u.everSeenBy) o.seen = u.everSeenBy;
    }
    if (Object.keys(o).length) map[u.mapIndex] = o;
  }
  for (const idx of w.mapGone || []) map[idx] = { dead: true };
  const setup = game.setup;
  const campaign = setup.campaign && game.campaignBook ? spaceCampaign(game, ref) : undefined;
  const thingRef = u => (u.squad ? (r => (r ? r + '.' + u.squad.fighters.indexOf(u) : null))(ref(u.squad)) : ref(u));
  const { scripts, lost } = trySaveBattleScripts(game, thingRef);
  const players = setup.players.map(p => ({ human: !!p.human, team: p.team, color: p.color, difficulty: p.difficulty, ...(p.faction ? { faction: p.faction } : {}) }));
  return {
    format: 'sw-revival-save',
    version: SAVE_VERSION,
    build: BUILD,
    saved: new Date().toISOString(),
    ...(campaign ? { campaign } : {}),
    ...(lost ? { scriptsLost: lost } : {}),
    name:
      name ||
      `${game.map.planet || db.t(game.map.textId) || ownText('Skirmish')} — ${Math.floor(w.time / 60)}:${String(Math.floor(w.time % 60)).padStart(2, '0')}`,
    setup: {
      mapFile: setup.mapFile,
      credits: setup.credits,
      popCap: setup.popCap,
      fog: setup.fog,
      battleEra: setup.battleEra,
      carrierFighters: game.editor ? w.carrierFighters : setup.carrierFighters,
      ...(setup.spectate ? { spectate: true } : {}),
      teamFactions: setup.teamFactions.slice(),
      players,
      ...(setup.modes ? { modes: setup.modes } : {}),
      ...(setup.singleUnits ? { singleUnits: true } : {}),
      ...(game.editor ? game.editor.setupForSave(players) : {})
    },
    mode: 'space',
    summary: {
      mode: 'space',
      planet: game.map.planet || '',
      factions: setup.teamFactions.slice(),
      time: Math.round(w.time),
      units: ents.filter(e => e.player === game.human).length
    },
    battle: {
      kind: 'space',
      time: r1(w.time),
      wrecks: savedWrecks(w),
      environment: game.map.activeEnvironment,
      ...(w.sharedStarts ? { sharedStarts: true } : {}),
      speed: game.speed,
      camera: { x: r1(R.rig.x), y: r1(R.rig.y), dist: r1(R.rig.dist), yaw: +R.rig.yaw.toFixed(3), pitch: +R.rig.pitch.toFixed(3) },
      cheats: battleCheatRecord(w, spaceOwners(w), ref),
      teams: w.teams.map(t => ({ upgrades: [...t.upgrades], defeated: !!t.defeated })),
      players: w.players.map(p => ({
        credits: Math.round(p.credits),
        stats: { ...p.stats },
        reinforcements: p.reinforcements.map(t => t.name),
        ...(p.manualSpan ? { manual: [p.manualStart, p.manualSpan] } : {})
      })),
      entities: ents.map(e => (e.isSquad ? squad(e) : unit(e))),
      ...(game.editor ? { editor: game.editor.saveState(ref) } : {}),
      ...(w.carried && w.carried.length
        ? { carried: w.carried.map(c => ({ p: c.owner.id, type: c.type.name, company: c.company.name })) }
        : {}),
      map,
      ...(w.respawns && w.respawns.length
        ? {
            respawns: w.respawns.map(r => ({
              at: r1(r.at),
              type: r.type.name,
              x: r1(r.x),
              y: r1(r.y),
              z: r1(r.z || 0),
              h: +(r.heading || 0).toFixed(3),
              m: r.mapIndex,
              p: r.owner ? r.owner.id : -1
            }))
          }
        : {}),
      groups: [...game.ui.groups].map(([n, list]) => [n, list.map(ref).filter(Boolean)]).filter(([, l]) => l.length),
      selection: game.ui.selection.map(ref).filter(Boolean),
      storyBlips: [...(w.storyBlips || new Map())].map(([n, b]) => (b.obj ? [n, ref(b.obj)] : [n, null, r1(b.x), r1(b.y)])),
      superweapons: w.tacticalSuperweapons
        ? {
            depth: w.tacticalSuperweapons.disableDepth,
            destroyed: !!w.tacticalSuperweapons.destroyed,
            frame: w.tacticalSuperweapons.frame,
            records: w.tacticalSuperweapons.units.flatMap(u => {
              const r = w.tacticalSuperweapons.record(u),
                id = ref(u);
              if (!r || !id) return [];
              return [
                {
                  unit: id,
                  state: r.state,
                  initialized: r.initialized,
                  target: r.target ? ref(r.target) : null,
                  at: r.target ? [r.target.x, r.target.y, r.target.z] : null,
                  targetType: r.targetType?.name || null,
                  speed: r.speed,
                  acceleration: r.acceleration,
                  left: r.left,
                  previousDistance: r.previousDistance,
                  transform: r.transform ? { ...r.transform, rotation: r.transform.rotation.slice() } : null
                }
              ];
            })
          }
        : null,
      specialWeapons: (w.specialWeapons || []).map(sw => ({
        type: sw.type.name,
        player: w.players.indexOf(sw.player),
        at: [sw.x, sw.y, sw.z],
        firedAt: sw.firedAt,
        readyAt: sw.readyAt,
        left: sw.left,
        nextAt: sw.nextAt,
        delay: sw.delay || 0,
        proj: sw.proj?.name || null,
        target: sw.left > 0 ? ref(sw.target) : null
      })),
      ...(game.retreat ? { retreat: game.retreat.snapshot(thingRef) } : {}),
      ...(scripts ? { scripts } : {})
    }
  };
}

function* mapMarkers(world) {
  for (const [index, objects] of world.mapObjects || [])
    for (const object of objects)
      if (object?.mapMarker && !object.dead) yield ['m' + index, object];
}

export function saveRefs(w) {
  const ents = [];
  const refs = new Map();
  for (const [reference, marker] of mapMarkers(w)) refs.set(marker, reference);
  for (const u of w.units) {
    if (u.dead || u.squad) continue;
    if (u.mapIndex !== undefined) refs.set(u, 'm' + u.mapIndex);
    else if (u.player.id >= 0) {
      refs.set(u, 'e' + ents.length);
      ents.push(u);
    }
  }
  for (const s of w.squads)
    if (!s.dead && s.fighters.length) {
      refs.set(s, 'e' + ents.length);
      ents.push(s);
    }
  return { ents, refs };
}

export function upgrade(s) {
  if (!s || s.format !== 'sw-revival-save' || !(s.version >= 1)) return s;
  if (s.version < 2) {
    s.mode = 'space';
    s.battle = { kind: 'space' };
    for (const k of ['time', 'speed', 'camera', 'teams', 'players', 'entities', 'map', 'groups', 'selection']) {
      if (k in s) {
        s.battle[k] = s[k];
        delete s[k];
      }
    }
    s.summary = { mode: 'space', ...(s.summary || {}) };
    s.version = 2;
  }
  nameUnits(s.campaign?.setup?.campaign);
  return s;
}

// Saves of Sandbox battles from before it was a mod: the same battle, with the mode and the editor's state under their
// names of today.
export function withEditorState(save) {
  const teams = save?.setup?.sandbox;
  if (!teams || save.setup.emptyBattle) return save;
  const { sandbox: _, ...setup } = save.setup,
    { sandbox: editor, ...battle } = save.battle || {};
  return { ...save, setup: { ...setup, emptyBattle: teams, modes: [{ id: 'SANDBOX', settings: {}, edits: true }] }, battle: { ...battle, editor } };
}

export function validate(s) {
  if (!s || s.format !== 'sw-revival-save') return ownText('This is not a save file of this game.');
  if (s.version > SAVE_VERSION) return ownText('This save was made by a newer version of the game.');
  upgrade(s);
  if (!MODES.includes(s.mode)) return ownText('This save is from a part of the game this version cannot play yet.');
  const b = s.battle;
  if (s.mode === 'galactic')
    return s.setup && s.setup.campaign && s.galaxy && Array.isArray(s.galaxy.planets) ? null : ownText('The save file is incomplete.');
  if (s.mode === 'land') {
    if (!s.setup || !b || !Array.isArray(b.squads) || !Array.isArray(b.sites)) return ownText('The save file is incomplete.');
  } else if (!s.setup || !b || !Array.isArray(b.entities) || !Array.isArray(b.players) || !Array.isArray(b.teams))
    return ownText('The save file is incomplete.');
  if (!s.setup.mapFile || !Array.isArray(s.setup.players) || !Array.isArray(s.setup.teamFactions))
    return ownText('The save file has no match settings.');
  return null;
}

export function restore(game, save) {
  const snap = upgrade(save).battle;
  const w = game.world;
  // a squadron the map puts down for the neutral side (AotR Zhar's Tydirium shuttle) is saved with its owner -1: it
  // has to come back, or the battle thread starts without it
  const P = id =>
    w.players.find(p => p.id === id) || (id === w.neutral?.id ? w.neutral : (w.bystanders || []).find(p => p.id === id)) || null;
  const missing = [];

  const upgradeStation = w.upgradeStation;
  w.upgradeStation = () => {};
  snap.teams.forEach((ts, i) => {
    const t = w.teams[i];
    if (!t) return;
    const p = t.players[0];
    for (const n of ts.upgrades || []) {
      const ty = db.type(n);
      if (ty && p) w.applyUpgrade(p, ty);
      else if (!ty) missing.push(n);
    }
    t.defeated = !!ts.defeated;
  });
  w.upgradeStation = upgradeStation;

  for (const u of w.units) if (u.mapIndex === undefined && u.player.id >= 0 && !u.dead) w.removeUnit(u);
  for (const s of w.squads) s.dead = true;
  w.units = w.units.filter(u => !u.dead);
  w.unitGridN = Infinity;
  w.squads = [];
  // a station that stands on the map itself is still there; the others come with the save
  for (const t of w.teams) if (t.station?.mapIndex === undefined) t.station = null;

  const refs = new Map();
  const byMap = new Map();
  for (const u of w.units)
    if (u.mapIndex !== undefined) {
      byMap.set(u.mapIndex, u);
      refs.set('m' + u.mapIndex, u);
    }

  const damage = (u, o) => {
    const legacy = o.hu === undefined && o.hp !== undefined,
      k = legacy ? spaceHealthMultiplier() : 1;
    if (o.hps && o.hps.length === u.hardpoints.length) {
      u.hardpoints.forEach((h, i) => {
        if (o.hps[i] < 0) {
          h.alive = false;
          h.health = 0;
          h.smoke = true;
          u.smokingPoints++;
          if (h.part) h.part.visible = false;
          if (h.decal) h.decal.visible = true;
        } else h.health = Math.min(h.maxHealth, o.hps[i] * k);
      });
    }
    if (o.hu !== undefined) u.health = Math.max(1, Math.min(u.maxHealth, o.hu));
    else if (legacy) u.health = Math.max(1, Math.min(u.maxHealth, u.hpDriven ? u.maxHealth * u.hardpointShare() : o.hp * k));
    if (o.sh !== undefined) u.shield = Math.max(0, Math.min(u.maxShield, o.sh));
    if (o.rank && u.world.battleRules?.ranks?.levels[o.rank[0]]) {
      u.earned = o.rank[1];
      if (o.rank[0] > 0) setRank(u.world, u, o.rank[0]);
    }
    if (o.shs?.length === 4 && u.shieldSides) u.shieldSides.left = o.shs.map((left, side) => Math.max(0, Math.min(u.shieldSides.most[side], left)));
    if (o.en && u.energy) {
      u.energy.value = Math.max(0, Math.min(u.energy.cap, o.en[0]));
      u.energy.tick = o.en[1] || 0;
    }
  };
  const place = (u, o) => {
    u.x = o.x;
    u.y = o.y;
    if (o.z !== undefined) u.z = o.z;
    u.heading = o.h;
    u.syncObj();
  };

  for (const [idx, o] of Object.entries(snap.map || {})) {
    const u = byMap.get(+idx);
    if (!u) continue;
    if (o.dead) {
      w.removeUnit(u);
      w.mapGone?.add(+idx);
      for (const t of w.teams) if (t.station === u) t.station = w.nextStation(t, u);
      continue;
    }
    if (o.p !== undefined && P(o.p) && u.player !== P(o.p)) {
      u.placedFor ??= u.player;
      u.player = P(o.p);
      u.buildList = buildListFor(u.type, u.player.factionName);
    }
    if (o.owner !== undefined) u.padOwner = o.owner < 0 ? null : P(o.owner);
    if (o.cap && u.capture) {
      u.capture.progress = o.cap.progress;
      u.capture.by = P(o.cap.by);
    }
    if (o.x !== undefined) place(u, o);
    damage(u, o);
    if (o.seen) u.everSeenBy = o.seen;
    if (o.limbo) u.limbo = true;
    if (o.nof) u.noOpportunity = true;
    applyScriptFlags(u, o.fl);
  }
  w.units = w.units.filter(u => !u.dead);
  w.unitGridN = Infinity;
  w.respawns = (snap.respawns || [])
    .map(r => ({ at: r.at, type: db.type(r.type), x: r.x, y: r.y, z: r.z, heading: r.h, mapIndex: r.m, owner: P(r.p) || w.neutral }))
    .filter(r => r.type);

  const made = [];
  snap.entities.forEach((o, i) => {
    const type = db.type(o.type),
      p = P(o.p);
    if (!type || !p) {
      if (!type) missing.push(o.type);
      made.push(null);
      return;
    }
    const first = o.squad ? o.f[0] : o;
    const e = w.spawn(type, p, o.x, o.y, o.h, { unitEra: o.unitEra, ...(o.single === undefined ? {} : { firstMember: o.single, flightSize: 1 }) });
    if (!e) {
      made.push(null);
      return;
    }
    if (o.carry) w.carry?.(o.carry, p, e);
    if (o.flag) e.flagship = true;
    if (o.riders?.length) (w.flagshipRiders ||= new Map()).set(e, o.riders.map(n => db.type(n)).filter(Boolean));
    if (e.isSquad && o.m !== undefined) {
      // a squadron the map placed keeps its place, so the mission's Find_Hint still finds it
      e.mapIndex = o.m;
      e.flightHeight = o.flightHeight;
      w.mapObjects?.set(o.m, [e]);
    }
    if (e.isSquad) {
      while (e.fighters.length > o.f.length) {
        const f = e.fighters.pop();
        w.removeUnit(f);
      }
      e.fighters.forEach((f, k) => {
        place(f, o.f[k]);
        damage(f, o.f[k]);
        if (o.f[k].limbo) f.limbo = true;
        if (o.f[k].nof) f.noOpportunity = true;
        applyScriptFlags(f, o.f[k].fl);
      });
      applyScriptFlags(e, o.fl);
      if (e.scriptSelectable === false) for (const f of e.fighters) f.selectable = false;
      e.x = o.x;
      e.y = o.y;
      e.heading = o.h;
    } else {
      place(e, o);
      damage(e, o);
      if (o.station) p.team.station = e;
      // older saves of campaign battles have it on the planet's station too, where it does not belong
      if (o.first && !w.campaign) p.team.firstStation = e;
      if (o.con) e.construction = { left: o.con.left, total: o.con.total, result: db.type(o.con.result) || null };
      if (o.gar) e.startingPlaced = true;
      if (o.fighterStartsPending) e.fighterStartsPending = true;
      if (o.gar)
        o.gar.forEach((g, k) => {
          const x = e.garrison[k];
          if (!x) return;
          x.spawned = g.spawned;
          x.remaining = g.remaining ?? (x.remaining < 0 ? -1 : (g.reserve || 0) + Math.max(0, x.want - (g.spawned || 0)));
        });
      if (o.gt !== undefined) e.spawnTimer = o.gt;
      if (o.inc !== undefined && e.income) e.income.timer = o.inc;
      if (o.sw) e.swarm = { ...o.sw };
      if (o.seen) e.everSeenBy = o.seen;
      // a script's Hide_Object / Prevent_Opportunity_Fire survives the reload
      if (o.limbo) e.limbo = true;
      if (o.nof) e.noOpportunity = true;
      applyScriptFlags(e, o.fl);
    }
    made.push(e);
    refs.set('e' + i, e);
  });
  if (w.carryOnArrival) {
    w.carried = [];
    for (const c of snap.carried || []) {
      const p = P(c.p),
        type = db.type(c.type),
        company = db.type(c.company);
      if (p && type && company) w.carryOnArrival(p, type, company);
    }
  }
  w.units = w.units.filter(u => !u.dead);
  w.unitGridN = Infinity;

  snap.entities.forEach((o, i) => {
    if (o.single === undefined || !made[i]) return;
    made[i].single = true;
    made[i].pop = spacePop(made[i].type);
    if (o.flights) made[i].replenish = made[i].findReplenish();
    for (const flight of o.flights || []) if (refs.get(flight)) joinFlights(made[i], refs.get(flight));
  });

  for (const [reference, marker] of mapMarkers(w)) refs.set(reference, marker);
  const get = r => (r ? refs.get(r) || null : null);
  const order = o => {
    if (!o) return { kind: 'idle' };
    const out = { kind: o.kind };
    if (o.x !== undefined) {
      out.x = o.x;
      out.y = o.y;
    }
    if (o.pace !== undefined) out.pace = o.pace;
    if (o.guard) out.guard = get(o.guard) || undefined;
    if (o.target) {
      out.target = get(o.target);
      if (!out.target && (o.kind === 'attack' || o.kind === 'guard')) return { kind: 'idle' };
    }
    if (o.auto) {
      out.auto = true;
      if (o.resume) out.resume = order(o.resume);
      if (o.wasAlone) out.wasAlone = true;
    }
    return out;
  };
  const queues = (u, list) => {
    for (const [key, items] of list || []) {
      const q = items
        .map(it => ({ type: db.type(it.type), total: it.total, left: it.left, player: P(it.player) }))
        .filter(it => it.type && it.player);
      if (q.length) {
        u.buildQueues.set(key, q);
        w.holdQueues(u);
      }
    }
  };
  for (const [idx, o] of Object.entries(snap.map || {})) {
    const u = byMap.get(+idx);
    if (!u || u.dead) continue;
    queues(u, o.q);
    if (o.order) u.setOrder(order(o.order));
    if (o.way) u.queue = o.way.map(order);
  }
  snap.entities.forEach((o, i) => {
    const e = made[i];
    if (!e) return;
    e.setOrder(order(o.order));
    e.alone = !!o.alone;
    if (o.way) e.queue = o.way.map(order);
    const t = get(o.target);
    if (t) e.target = e.isSquad ? t : t.isSquad ? t.fighters[0] || null : t;
    if (e.isSquad) {
      const c = get(o.carrier);
      if (c && !c.isSquad) {
        e.carrier = c;
        const g = c.garrison.find(x => x.type === e.type) || c.garrison[0];
        if (g && standsForSquadron(e)) g.live.push(e);
      }
    } else {
      queues(e, o.q);
      const pad = get(o.padOf);
      if (pad) {
        e.padOf = pad;
        pad.padChild = e;
        pad.obj.visible = !pad.type.bool('Hides_When_Built_On', true);
      }
    }
    const lead = e.isSquad ? e.fighters[0] : e;
    for (const a of o.ab || []) {
      const st = lead && lead.abilities.find(s => s.def.kind === a.kind);
      if (!st) continue;
      if (a.auto !== undefined)
        for (const f of e.isSquad ? e.fighters : [e]) {
          const s = f.abilities.find(x => x.def.kind === a.kind);
          if (s) s.auto = a.auto;
        }
      if (a.active && st.def.toggle && st.def.target === 'none') useAbility(w, e, a.kind, true);
      else
        for (const f of e.isSquad ? e.fighters : [e]) {
          const s = f.abilities.find(x => x.def.kind === a.kind);
          if (s) s.cooldown = a.cooldown;
        }
    }
    (e.isSquad ? e.fighters : [e]).forEach((f, k) => {
      refreshMods(f);
      const en = (e.isSquad ? o.f[k] : o)?.en;
      if (en && f.energy) {
        f.energy.value = Math.max(0, Math.min(f.energy.cap, en[0]));
        f.energy.tick = en[1] || 0;
      }
    });
  });

  snap.players.forEach((ps, i) => {
    const p = w.players[i];
    if (!p) return;
    p.credits = ps.credits;
    Object.assign(p.stats, ps.stats || {});
    p.reinforcements = (ps.reinforcements || []).map(n => db.type(n)).filter(Boolean);
    if (Array.isArray(ps.manual)) [p.manualStart, p.manualSpan] = ps.manual;
    if (!p.human) p.aiPool = p.reinforcements.map(type => ({ type, owner: null }));
  });
  if (Array.isArray(snap.storyBlips)) {
    w.storyBlips = new Map();
    for (const [n, r, x, y] of snap.storyBlips) {
      const obj = r ? get(r) : null;
      if (obj) w.storyBlips.set(n, { obj });
      else if (!r) w.storyBlips.set(n, { x, y });
    }
  }
  restoreTacticalSuperweapons(w, snap.superweapons, get);
  if (Array.isArray(snap.specialWeapons))
    w.specialWeapons = snap.specialWeapons.flatMap(o => {
      const t = db.type(o.type),
        p = w.players[o.player];
      if (!t || !p) return [];
      const sw = new SpecialWeapon(w, t, p, o.at[0], o.at[1], o.at[2]);
      sw.firedAt = o.firedAt || 0;
      sw.readyAt = o.readyAt || 0;
      sw.left = o.left || 0;
      sw.nextAt = o.nextAt || 0;
      sw.delay = o.delay || 0;
      sw.proj = o.proj ? db.type(o.proj) : null;
      sw.target = get(o.target);
      if (sw.left > 0 && (!sw.proj || !sw.target)) sw.left = 0;
      return [sw];
    });
  w.time = snap.time || 0;
  restoreWrecks(w, snap.wrecks);
  restoreCaptured(w);
  w.recountPop();
  w.updateVisibility();
  return { refs, missing: [...new Set(missing)] };
}

export function restoreView(game, save, refs) {
  const snap = save.battle;
  if (game.setup.net) {
    if (game.setup.restoreSlot !== game.human?.id) return;
  } else game.setSpeed(snap.speed || 1);
  const rig = game.renderer.rig,
    c = snap.camera;
  if (c) {
    rig.x = c.x;
    rig.y = c.y;
    rig.dist = c.dist;
    rig.yaw = c.yaw;
    if (c.pitch) rig.pitch = c.pitch;
    rig.clamp();
  }
  const alive = list => (list || []).map(r => refs.get(r)).filter(e => e && !e.dead);
  for (const [n, list] of snap.groups || []) {
    const g = alive(list);
    if (g.length) game.ui.groups.set(n, g);
  }
  const sel = alive(snap.selection);
  if (sel.length) game.ui.select(sel, false);
}

const OWN = expansion() ? '' : '-eaw';
const LS = 'swr-save' + OWN + ':';
let root = null,
  syncWorks = null;
async function dir() {
  try {
    if (!navigator.storage || !navigator.storage.getDirectory) return null;
    root = await navigator.storage.getDirectory();
    const d = await root.getDirectoryHandle('saves' + OWN, { create: true });
    return (await canWrite(d)) ? d : null;
  } catch {
    return null;
  }
}

// WebKit without createWritable (the Linux desktop app's WebKitGTK, older Safari) can still write from a
// worker through a sync access handle; without either, saves go to localStorage, which holds only a few MB.
async function canWrite(d) {
  if ('createWritable' in FileSystemFileHandle.prototype) return true;
  if (typeof Worker === 'undefined' || !root?.resolve) return false;
  syncWorks ??= syncWrite(d, '.probe', new Uint8Array(1)).then(
    () => d.removeEntry('.probe').then(() => true, () => true),
    e => {
      console.warn('saves: no worker file writes, using localStorage:', e?.message || e);
      return false;
    }
  );
  return syncWorks;
}

async function syncWrite(d, name, data) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const open = await root.resolve(d);
  if (!open) throw new Error('The saves folder is not in the browser storage');
  const w = new Worker(new URL('../opfswriter.js', import.meta.url), { type: 'module' }),
    waiting = new Map();
  let next = 0;
  const fail = e => {
    for (const p of waiting.values()) p.rej(e);
    waiting.clear();
  };
  w.onmessage = ({ data: m }) => {
    const p = waiting.get(m.id);
    waiting.delete(m.id);
    if (!p) return;
    if (!m.error) p.res();
    else
      p.rej(
        Object.assign(
          new Error(m.error.replace(/^QuotaExceededError: /, '')),
          /^QuotaExceededError/.test(m.error) ? { name: 'QuotaExceededError' } : {}
        )
      );
  };
  w.onerror = e => {
    e.preventDefault();
    fail(new Error(e.message || 'The writer stopped'));
  };
  const ask = (msg, transfer = []) =>
    new Promise((res, rej) => {
      const id = ++next;
      waiting.set(id, { res, rej });
      w.postMessage({ ...msg, id }, transfer);
    });
  try {
    await ask({ open, name });
    const chunk = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    await ask({ at: 0, chunk }, [chunk]);
  } finally {
    await ask({ close: true }).catch(() => {});
    w.terminate();
  }
}

// saves kept in localStorage before the folder could be written stay listed until they are saved over or deleted
const lsGet = id => {
  try {
    return localStorage.getItem(LS + id);
  } catch {
    return null;
  }
};
const lsDrop = id => {
  try {
    localStorage.removeItem(LS + id);
  } catch {}
};
function lsList(skip = new Set()) {
  const out = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k.startsWith(LS) && !skip.has(k.slice(LS.length))) {
        try {
          out.push(meta(k.slice(LS.length), JSON.parse(localStorage.getItem(k))));
        } catch {}
      }
    }
  } catch {}
  return out;
}
const meta = (id, s) => ({
  id,
  name: s.name,
  saved: s.saved,
  summary: s.summary || {},
  build: s.build,
  ...(s.multiplayer ? { mp: s.multiplayer } : {})
});

const canPack = () => typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';
const pack = async text =>
  new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
const unpack = async blob => new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text();
// a save from another player: a few hundred KB of gzip can stand for gigabytes, so stop reading past a limit
const PEER_SAVE_MAX = 128 * 1024 * 1024;
const TOO_LARGE = 'The saved game is too large.';
async function unpackCapped(blob, limit) {
  const reader = blob.stream().pipeThrough(new DecompressionStream('gzip')).getReader(),
    text = new TextDecoder('utf-8', { fatal: true }),
    parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((size += value.length) > limit) {
      reader.cancel().catch(() => {});
      throw new Error(TOO_LARGE);
    }
    parts.push(text.decode(value, { stream: true }));
  }
  parts.push(text.decode());
  return parts.join('');
}

// One write at a time per slot (across tabs where the browser has Web Locks): two overlapping
// saves could otherwise each delete the payload the other one just wrote.
// A page in a frame (the multiplayer galaxy) queues here instead: Chromium kept every multiplayer battle frame closed
// before such a lock alive for good, about 1 GB each on big mods. Its autosaves use slots of their own (see
// galacticautosave.js), so no other tab writes them.
const slotQueue = new Map();
const topPage = () => {
  try {
    return window.top === window;
  } catch {
    return false;
  }
};
function inSlot(id, fn) {
  if (typeof navigator !== 'undefined' && navigator.locks?.request && (typeof window === 'undefined' || topPage()))
    return navigator.locks.request('swr-save' + OWN + ':' + id, fn);
  const run = (slotQueue.get(id) || Promise.resolve()).then(fn, fn);
  const tail = run.catch(() => {});
  slotQueue.set(id, tail);
  tail.then(() => slotQueue.get(id) === tail && slotQueue.delete(id));
  return run;
}

// the newer of id.swz / id.json: a write cut off before the old one was removed leaves both
async function payload(d, id) {
  const files = [];
  for (const ext of ['.swz', '.json']) {
    const h = await d.getFileHandle(id + ext).catch(() => null);
    if (h) files.push({ packed: ext === '.swz', file: await h.getFile() });
  }
  files.sort((a, b) => b.file.lastModified - a.file.lastModified);
  return files[0] || null;
}
const readPayload = async p => (p.packed ? unpack(p.file) : p.file.text());

export async function listSaves() {
  const out = [];
  const d = await dir();
  if (d) {
    const listed = new Set(),
      ids = new Set();
    for await (const [fname, h] of d.entries()) {
      if (h.kind !== 'file') continue;
      if (fname.endsWith('.json') || fname.endsWith('.swz')) ids.add(fname.replace(/\.(json|swz)$/, ''));
      if (!fname.endsWith('.meta')) continue;
      try {
        out.push(JSON.parse(await (await h.getFile()).text()));
        listed.add(fname.slice(0, -5));
      } catch {}
    }
    // a save whose .meta was never written is listed from its data
    for (const id of ids) {
      if (listed.has(id)) continue;
      try {
        const p = await payload(d, id);
        if (p && p.file.size && (!p.packed || canPack())) out.push(meta(id, JSON.parse(await readPayload(p))));
      } catch {}
    }
    out.push(...lsList(new Set(out.map(m => m.id))));
  } else out.push(...lsList());
  return out.sort((a, b) => (a.saved < b.saved ? 1 : -1));
}

async function writeFile(d, name, data) {
  const existed = !!(await d.getFileHandle(name).catch(() => null));
  let w = null;
  try {
    const h = await d.getFileHandle(name, { create: true });
    if (!('createWritable' in h)) return await syncWrite(d, name, data);
    w = await h.createWritable();
    await w.write(data);
    await w.close();
  } catch (error) {
    // the old contents stay until close(); a file made for this write goes again
    await w?.abort().catch(() => {});
    if (!existed) await d.removeEntry(name).catch(() => {});
    throw error;
  }
}

export async function putSave(snap, id = null) {
  id ||= 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const text = JSON.stringify(snap);
  const d = await dir();
  if (d) {
    const packed = text.length > 262144 && canPack();
    try {
      await inSlot(id, async () => {
        const data = packed ? await pack(text) : text;
        // without a .meta the list reads the data itself, so a cut-off write never shows the old name
        await d.removeEntry(id + '.meta').catch(() => {});
        await writeFile(d, id + (packed ? '.swz' : '.json'), data);
        await d.removeEntry(id + (packed ? '.json' : '.swz')).catch(() => {});
        await writeFile(d, id + '.meta', JSON.stringify(meta(id, snap))).catch(() => {});
      });
      lsDrop(id);
    } catch (error) {
      if (error?.name === 'QuotaExceededError')
        throw new Error(
          'This browser has no room to keep a game of this size (' + Math.round(text.length / 1048576) + ' MB): download it instead.'
        );
      throw error;
    }
  } else {
    try {
      localStorage.setItem(LS + id, text);
    } catch (error) {
      throw new Error(
        'This browser has no room to keep a game of this size (' + Math.round(text.length / 1048576) + ' MB): download it instead.'
      );
    }
  }
  return id;
}

export async function getSave(id) {
  try {
    const d = await dir();
    let text;
    if (d) {
      const p = await inSlot(id, () => payload(d, id));
      text = p ? await readPayload(p) : lsGet(id);
    } else text = lsGet(id);
    return text ? upgrade(JSON.parse(text)) : null;
  } catch {
    return null;
  }
}

export async function deleteSave(id) {
  const d = await dir();
  if (d)
    await inSlot(id, async () => {
      for (const ext of ['.json', '.swz', '.meta']) await d.removeEntry(id + ext).catch(() => {});
    });
  lsDrop(id);
}

export function downloadSave(snap) {
  const safe =
    (snap.name || 'save')
      .replace(/[^\w\- ]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60) || 'save';
  const url = URL.createObjectURL(new Blob([JSON.stringify(snap)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = safe + EXT;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function packSave(snap) {
  const text = JSON.stringify(snap);
  if (!canPack()) return { json: text };
  const bytes = await pack(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
  return { gz: btoa(bin) };
}

export async function unpackSave(p, limit = PEER_SAVE_MAX) {
  if (!p || typeof p !== 'object' || Array.isArray(p) || (p.json !== undefined && p.gz !== undefined))
    throw new Error('The saved game could not be read.');
  if (typeof p.json === 'string' && p.json) {
    if (p.json.length > limit) throw new Error(TOO_LARGE);
    return upgrade(JSON.parse(p.json));
  }
  if (typeof p.gz !== 'string') throw new Error('The saved game could not be read.');
  if (p.gz.length > Math.ceil(limit / 3) * 4) throw new Error(TOO_LARGE);
  const bin = atob(p.gz),
    bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return upgrade(JSON.parse(await unpackCapped(new Blob([bytes]), limit)));
}

// Diagnostic reports share the compression format but are never restored as games.
export async function unpackMatchSave(packed, setup) {
  const snapshot = await unpackSave(packed);
  if (!Number.isInteger(snapshot?.version) || snapshot.version < 1) throw new Error('Invalid multiplayer save version.');
  const reason = validate(snapshot);
  if (reason) throw new Error(reason);
  if (!matchesSnapshot(snapshot, setup)) throw new Error('The saved game does not match this multiplayer game.');
  return snapshot;
}

export async function importSaveFile(file) {
  if (file.size > 20 * 1024 * 1024) throw new Error('That file is too large to be a save.');
  let snap;
  try {
    snap = JSON.parse(await file.text());
  } catch {
    throw new Error('That file could not be read as a save.');
  }
  const why = validate(snap);
  if (why) throw new Error(why);
  return { id: await putSave(snap), snap };
}

// Puts a battle's tactical superweapons back: depth, frame and each weapon's record. `get` maps a save reference to
// its entity.
export function restoreTacticalSuperweapons(w, o, get) {
  if (!o || !w.tacticalSuperweapons) return;
  const t = w.tacticalSuperweapons;
  t.disableDepth = o.depth || 0;
  t.destroyed = !!o.destroyed;
  t.frame = o.frame || 0;
  for (const saved of o.records || []) {
    const unit = get(saved.unit);
    if (!unit) continue;
    t.add(unit);
    const r = t.record(unit);
    if (!r) continue;
    const type = saved.targetType ? db.type(saved.targetType) : null;
    let target = saved.target ? get(saved.target) : null;
    if (!target && saved.at && type)
      target =
        t.targets
          .filter(x => x.type === type || x.type?.name === type.name)
          .sort((a, b) => Math.hypot(a.x - saved.at[0], a.y - saved.at[1]) - Math.hypot(b.x - saved.at[0], b.y - saved.at[1]))[0] || null;
    Object.assign(r, {
      state: saved.state,
      initialized: !!saved.initialized,
      target,
      targetType: type,
      speed: saved.speed || 0,
      acceleration: saved.acceleration || 0,
      left: saved.left || 0,
      previousDistance: saved.previousDistance || 0,
      transform: saved.transform || null
    });
  }
}
