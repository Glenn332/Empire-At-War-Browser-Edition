import { panelOffer, closeOffer } from './panelside.js';
import { isGalaxyInput } from './netorders.js';
import { Lockstep } from './netgame.js';
import { CampaignAuthority, CampaignReplica } from './campaignreplica.js';
import { ticker } from '../net.js';
import { simRandomState } from './simrandom.js';
import { galaxyPart } from './desyncreport.js';
import { db } from '../gamedata.js';
import { snapshot, putSave } from './savegame.js';
import { embarkLayoutCompany, landLayoutCompany } from './baselayoutdata.js';
import { carriedCompany } from './invasion.js';
import { humanPath } from './fleets.js';
import { choicesOf, executeCorruption } from './galacticcorruption.js';
import { executeSlice } from './galacticslicer.js';
import { executeHack } from './galactichack.js';
import { sabotageStructure } from './galacticsabotage.js';
import { completePurchase } from './blackmarket.js';
import { locateRecord } from './galacticsell.js';
import { isRaidForce } from './raid.js';
import { chooseBattleModes, setPopCaps, setBattlefront } from './campaignsettings.js';
import { galacticCheat } from './cheats.js';
import { raiseTech } from './galacticproduction.js';
import { placeStartingForce } from './galaxy.js';
import { announceAutosave } from './galacticautosave.js';
import { shareOf } from './modshare.js';
import { ownText } from '../ownlabels.js';
import { setAdvisorHints } from './advisorhints.js';

export const GTICK = 1 / 30;
const key = x => String(x || '').toUpperCase();

// keep (a desync check turn): also a hash of each part on its own (the time and random numbers, each player, planet
// and fleet), so a desync report can name what differed; the whole hash stays the same either way
export function galaxyHash(game, keep = null) {
  const g = game.galaxy;
  let h = 0x811c9dc5 | 0,
    p = 0,
    part = null;
  const f64 = new Float64Array(1),
    u32 = new Uint32Array(f64.buffer);
  const mixInt = keep
    ? v => {
        h = Math.imul(h ^ (v | 0), 0x01000193);
        p = Math.imul(p ^ (v | 0), 0x01000193);
      }
    : v => {
        h = Math.imul(h ^ (v | 0), 0x01000193);
      };
  const mix = v => {
    f64[0] = v || 0;
    mixInt(u32[0]);
    mixInt(u32[1]);
  };
  const mixStr = s => {
    s = String(s || '');
    mixInt(s.length);
    for (let i = 0; i < s.length; i++) mixInt(s.charCodeAt(i));
  };
  const begin = label => {
    if (!keep) return;
    if (part !== null) {
      keep.ids.push(part);
      keep.hs.push(p >>> 0);
    }
    part = label;
    p = 0x811c9dc5 | 0;
  };
  begin('time');
  if (keep && g.recentAssignments) keep.assignments = g.recentAssignments.slice();
  mix(g.time);
  mix(g.nextId);
  mixInt(game.scriptPauses);
  mixInt(game.story?.choices?.size);
  if (game.story?.choices?.size) {
    for (const [id, choice] of game.story.choices) {
      mixInt(id);
      mixStr(choice.owner);
      for (const row of choice.rows) {
        mixStr(row.type.name);
        mixInt(row.valid);
      }
    }
  }
  for (const x of simRandomState()) mixInt(x);
  if (game.battles?.galacticRandom) mixInt(game.battles.galacticRandom.state);
  for (const pl of g.players) {
    begin(galaxyPart.player(pl));
    mixStr(pl.faction);
    mix(pl.credits);
    mixInt(pl.tech);
    mixStr(pl.ai);
  }
  for (const pl of g.planets) {
    begin(galaxyPart.planet(pl));
    mixStr(pl.owner);
    mixStr(pl.station?.name);
    mixInt(pl.spaceLevel);
    mixInt(pl.garrison.length);
    mixInt(pl.groundStructures.length);
    mixInt(pl.orbitalStructures.length);
    for (const records of [pl.garrison, pl.groundStructures, pl.orbitalStructures])
      for (const record of records) {
        mix(record.nid);
        mixStr(record.type?.name);
        mixStr(record.owner);
      }
    for (const k of ['space', 'ground'])
      for (const q of pl.production[k]) {
        mixStr(q.type?.name);
        mix(q.left);
      }
  }
  begin('fleet count');
  mixInt(g.fleets.length);
  g.fleets.forEach((f, i) => {
    begin(galaxyPart.fleet(f, i));
    mix(f.nid);
    mixStr(f.owner);
    mixInt(f.planet);
    mixInt(f.dest);
    mixInt(f.units.length);
    for (const unit of f.units) {
      mix(unit.nid);
      mixStr(unit.type?.name);
    }
    if (f.pos) {
      mix(f.pos[0]);
      mix(f.pos[1]);
    }
  });
  begin(null);
  return h >>> 0;
}

// by stable id where the simulation stamped one (multiplayer), else by position
export function recordRef(g, u) {
  if (!u) return null;
  if (Number.isInteger(u.nid)) return ['n', u.nid];
  for (let fi = 0; fi < g.fleets.length; fi++) {
    const ui = g.fleets[fi].units.indexOf(u);
    if (ui >= 0) return ['f', fi, ui];
  }
  for (const p of g.planets)
    for (const [w, list] of [
      ['g', p.garrison],
      ['s', p.groundStructures],
      ['o', p.orbitalStructures]
    ]) {
      const i = list.indexOf(u);
      if (i >= 0) return [w, p.index, i];
    }
  return null;
}
export function fromRecordRef(g, r) {
  if (!Array.isArray(r)) return null;
  const [w, a, b] = r;
  if (w === 'n') return Number.isInteger(a) ? recordById(g, a) : null;
  if (!Number.isInteger(a) || !Number.isInteger(b)) return null;
  if (w === 'f') return g.fleets[a]?.units[b] || null;
  const p = g.planets[a];
  return (p && { g: p.garrison, s: p.groundStructures, o: p.orbitalStructures }[w]?.[b]) || null;
}
function recordById(g, id) {
  for (const f of g.fleets) for (const u of f.units) if (u.nid === id) return u;
  for (const p of g.planets)
    for (const l of [p.garrison, p.groundStructures, p.orbitalStructures]) for (const u of l) if (u.nid === id) return u;
  return null;
}
// fleet units carry no owner of their own: ask where the record sits, so another faction's hero can't be borrowed
const ownsRecord = (g, rec, faction, planet = null) => {
  const at = !rec?.dead && locateRecord(g, rec);
  return !!at && key(at.owner) === key(faction) && (!planet || at.planet === planet.index);
};
export const fleetRef = (g, f) => (!f ? -1 : Number.isInteger(f.nid) ? ['n', f.nid] : g.fleets.indexOf(f));
const fleetOf = (g, r) =>
  Array.isArray(r)
    ? (r[0] === 'n' && Number.isInteger(r[1]) && g.fleets.find(f => f.nid === r[1])) || null
    : Number.isInteger(r) && r >= 0
      ? g.fleets[r] || null
      : null;
// a fleet the order named that is gone by now: the order is dropped rather than run on whatever took its place
const lostFleet = (g, r) => r != null && r !== -1 && !fleetOf(g, r);
const refs = (g, list) => (list ? list.map(u => recordRef(g, u)) : null);
const records = (g, list) => (Array.isArray(list) ? list.map(r => fromRecordRef(g, r)).filter(Boolean) : null);
const lostRecords = (g, list) => Array.isArray(list) && records(g, list).length !== list.length;

function sideRef(g, s) {
  return s && { kind: s.kind, planet: s.planet, fleet: fleetRef(g, s.fleet), recs: refs(g, s.records), slot: s.slot, pf: !!s.pf };
}
const SIDE_KINDS = new Set(['fleet', 'ground']);
const index = v => v == null || Number.isInteger(v);
const fleetIndex = v => index(v) || (Array.isArray(v) && v[0] === 'n' && Number.isInteger(v[1]));
function sideOf(g, s) {
  if (!s || typeof s !== 'object' || !SIDE_KINDS.has(s.kind) || !Number.isInteger(s.planet) || !fleetIndex(s.fleet) || !index(s.slot))
    return null;
  if (lostFleet(g, s.fleet) || lostRecords(g, s.recs)) return null;
  return { kind: s.kind, planet: s.planet, fleet: fleetOf(g, s.fleet), records: records(g, s.recs), slot: s.slot, pf: !!s.pf };
}

export const orders = {
  move: (g, f, to, slot = null, extra = {}) => ({
    c: 'move',
    f: fleetRef(g, f),
    to,
    slot,
    raid: !!extra.raid,
    ability: extra.ability ? recordRef(g, extra.ability) : null,
    path: humanPath(g, f, to)
  }),
  transfer: (g, f, slot, recs, tf) => ({ c: 'transfer', f: fleetRef(g, f), slot, recs: refs(g, recs), tf: fleetRef(g, tf) }),
  embark: (g, p, { records: recs = null, fleet = null, slot, fresh = false, to = -1 } = {}) => ({
    c: 'embark',
    p,
    recs: refs(g, recs),
    tf: fleetRef(g, fleet),
    slot,
    fresh: !!fresh,
    to,
    path:
      fresh && g.planets[to]
        ? humanPath(g, { owner: g.planets[p]?.garrison.find(u => u.owner)?.owner, units: recs || g.planets[p]?.garrison || [] }, to, p)
        : null
  }),
  land: (g, f, p, recs = null, raid = false) => ({ c: 'land', f: fleetRef(g, f), p, recs: refs(g, recs), raid: !!raid }),
  drop: (g, s, t) => ({ c: 'drop', s: sideRef(g, s), t: sideRef(g, t) }),
  build: (g, p, type) => ({ c: 'build', p, type: type.name }),
  cancel: (g, p, item) => {
    const pl = g.planets[p];
    for (const q of ['space', 'ground']) {
      const i = pl?.production[q].indexOf(item) ?? -1;
      if (i >= 0) return { c: 'cancel', p, q, i, type: item.type.name };
    }
    return null;
  },
  slot: (g, rec, p) => ({ c: 'slot', rec: recordRef(g, rec), p }),
  sell: (g, rec) => ({ c: 'sell', rec: recordRef(g, rec) })
};

// planet, slot and list indices must be plain integers (fleets may also be named by id): a string "3" still finds planet 3 but then
// never matches it again in the battle and blockade checks
const INDEX_FIELDS = ['p', 'to', 'slot', 'i'],
  FLEET_FIELDS = ['f', 'tf'],
  COUNTED_IDS = new Set(['marker', 'layoutLand', 'choice', 'battle', 'result']);
const validCommand = cmd =>
  !!cmd &&
  typeof cmd === 'object' &&
  INDEX_FIELDS.every(k => index(cmd[k])) &&
  FLEET_FIELDS.every(k => fleetIndex(cmd[k])) &&
  (!COUNTED_IDS.has(cmd.c) || Number.isInteger(cmd.id)) &&
  (cmd.c !== 'choice' || Number.isInteger(cmd.index));

export function runCommand(game, faction, cmd) {
  const g = game.galaxy,
    own = f => f && key(f.owner) === key(faction);
  if (!validCommand(cmd)) return {};
  switch (cmd.c) {
    case 'autosaved': {
      // view only: the host's autosave went through; nothing in the galaxy changes
      const host = (game.setup?.players || []).find(p => p.human && p.peer === 0);
      if (!host || key(host.faction) === key(faction)) {
        announceAutosave(game, faction);
        game.campaignEvents?.add('autosave', []);
      }
      return {};
    }
    case 'cheat':
      return galacticCheat(game, faction, cmd, { raiseTech, placeStartingForce });
    case 'move': {
      const f = fleetOf(g, cmd.f);
      // The order carries the route the player saw through their own fog of war.
      if (!own(f) || !g.planets[cmd.to] || !Array.isArray(cmd.path)) return {};
      const hero = cmd.ability ? fromRecordRef(g, cmd.ability) : null;
      if (game.moveFleet(f, cmd.to, Number.isInteger(cmd.slot) ? cmd.slot : null, Array.isArray(cmd.path) ? cmd.path : null)) {
        if (cmd.raid) f.raid = cmd.to;
        if (hero && f.units.includes(hero)) {
          hero.pendingAbility = cmd.to;
          hero.pendingAbilityBy = game.actingPid;
        }
      }
      return {};
    }
    case 'transfer': {
      const f = fleetOf(g, cmd.f),
        tf = fleetOf(g, cmd.tf);
      if (!own(f) || (tf && !own(tf)) || lostFleet(g, cmd.tf) || lostRecords(g, cmd.recs)) return {};
      if (game.transferUnits(f, cmd.slot, records(g, cmd.recs), tf)) game.galacticBattleChanged();
      return {};
    }
    case 'embark': {
      const tf = fleetOf(g, cmd.tf);
      if ((tf && !own(tf)) || lostFleet(g, cmd.tf) || lostRecords(g, cmd.recs)) return {};
      if (cmd.fresh) {
        if (g.planets[cmd.to] && !Array.isArray(cmd.path)) return {};
        const f = game.embarkFresh(cmd.p, cmd.slot);
        if (f && g.planets[cmd.to] && game.moveFleet(f, cmd.to, cmd.slot, Array.isArray(cmd.path) ? cmd.path : null) && cmd.landOn) f.landOn = cmd.to;
      } else game.embark(cmd.p, { records: records(g, cmd.recs), fleet: tf, slot: cmd.slot });
      return {};
    }
    case 'land': {
      const f = fleetOf(g, cmd.f);
      if (own(f) && !lostRecords(g, cmd.recs)) game.land(f, cmd.p, { records: records(g, cmd.recs), raid: !!cmd.raid && isRaidForce(f) });
      return {};
    }
    case 'drop': {
      const s = sideOf(g, cmd.s),
        t = sideOf(g, cmd.t);
      if (s && t && (s.kind !== 'fleet' || s.fleet) && game.dropUnits(s, t)) game.galacticBattleChanged();
      return {};
    }
    case 'build': {
      const type = db.type(cmd.type);
      if (!type) return {};
      const why = game.queueBuild(cmd.p, type);
      return why ? { why } : { ok: true, type };
    }
    case 'cancel': {
      const item = (cmd.q === 'space' || cmd.q === 'ground') && g.planets[cmd.p]?.production[cmd.q]?.[cmd.i];
      if (item && item.type.name === cmd.type && game.cancelBuild(cmd.p, item)) return { ok: true, type: item.type };
      return {};
    }
    case 'slot': {
      const rec = fromRecordRef(g, cmd.rec),
        p = g.planets[cmd.p];
      if (rec && p && ownsRecord(g, rec, faction) && game.activateHeroSlot(rec, p, faction)) game.galacticBattleChanged();
      return {};
    }
    case 'marker': {
      const rec = fromRecordRef(g, cmd.rec),
        p = g.planets[cmd.p];
      if (!rec || !p || key(p.owner) !== key(faction) || !ownsRecord(g, rec, faction, p) || !Number.isInteger(cmd.id)) return {};
      rec.markerId = cmd.id;
      return { ok: true };
    }
    case 'layoutEmbark': {
      const p = g.planets[cmd.p];
      return p && embarkLayoutCompany(g, p, faction, fromRecordRef(g, cmd.rec)) ? { ok: true, layout: true } : {};
    }
    case 'layoutLand': {
      const p = g.planets[cmd.p],
        fleet = fleetOf(g, cmd.f),
        unit = fromRecordRef(g, cmd.unit),
        type = unit && carriedCompany(unit),
        marker = { id: cmd.id, type: { name: String(cmd.marker || '') } };
      if (!p || !fleet || !unit || !type) return {};
      // A company displayed on a default marker may have no saved placement yet.
      const placed = p.garrison.find(company => company.markerId === cmd.id) || null;
      const record = cmd.occupant === undefined ? placed : fromRecordRef(g, cmd.occupant);
      if (cmd.occupant && !record) return {};
      if (placed && placed !== record) return {};
      if (record && (!p.garrison.includes(record) || record.owner !== p.owner || (record.markerId >= 0 && record.markerId !== cmd.id))) return {};
      const target = { marker, record };
      return landLayoutCompany(g, p, faction, { fleet, unit, type }, target) ? { ok: true, layout: true } : {};
    }
    case 'panel': {
      const rec = fromRecordRef(g, cmd.rec),
        planet = g.planets[cmd.p];
      if (!rec || !planet || !ownsRecord(g, rec, faction)) return {};
      // only a row the game offered this hero here, at the price it rolled
      const offer = panelOffer(game, rec, cmd.kind, planet);
      if (!offer || key(offer.owner) !== key(faction)) return {};
      const actor = game.story?.object?.(rec, planet, faction)?.__object || { owner: faction, record: rec, type: rec.carries || rec.type };
      const credits = g.players.find(p => key(p.faction) === key(faction))?.credits ?? 0;
      let done = false,
        spent = false;
      if (cmd.kind === 'corruption') {
        const choice = choicesOf(planet.type).find(c => c.slot === cmd.slot);
        done = !!choice && executeCorruption(game, actor, planet, choice);
        if (choice) game.story?.generic?.('choose_corruption_option');
      } else if (cmd.kind === 'slice') {
        const row = offer.rows.find(r => key(r.type.name) === key(cmd.type));
        if (row) game.story?.generic?.('slice');
        spent = !!row && row.cost <= credits;
        done = !!row && executeSlice(game, actor, planet, row, offer.only, offer.respawn);
      } else if (cmd.kind === 'hack') done = executeHack(game, actor, planet);
      else if (cmd.kind === 'sabotage') {
        const structure = fromRecordRef(g, cmd.s),
          row = structure && offer.rows.find(r => r.structure === structure);
        done = !!row && sabotageStructure(game, actor, planet, structure, row.price);
      } else if (cmd.kind === 'market') {
        const row = offer.rows.find(r => key(r.item.name) === key(cmd.item));
        if (row) {
          game.story?.signal?.('STORY_BUY_BLACK_MARKET', row.item.name);
          done = completePurchase(game, actor, planet, row, offer.respawn);
        }
      }
      if (done || spent) closeOffer(game, rec);
      if (done) game.galacticBattleChanged?.();
      return done ? { ok: true } : {};
    }
    case 'save': {
      // Finish the current planning decisions before capturing the host save.
      game.ai?.goals?.finishSelections();
      const mine = game.actingPid === game.localPid,
        name = String(cmd.name || '').slice(0, 64);
      // another player's saves are written here at most every 30 seconds: each one serializes the whole galaxy
      const last = (game.netSavedAt ||= new Map()),
        now = typeof performance !== 'undefined' ? performance.now() : 0;
      if (!mine && now - (last.get(key(faction)) ?? -Infinity) < 30000) return {};
      if (!mine) last.set(key(faction), now);
      try {
        // another player's save lands in one slot per player here, so a flood of saves can't fill this disk
        const slot = mine ? (cmd.slot != null ? String(cmd.slot) : null) : 'net-' + key(faction).replace(/[^A-Z0-9_]/g, '');
        putSave(snapshot(game, name), slot)
          .then(() => game.message?.(`${db.t('TEXT_SAVE_GAME_TITLE') || ownText('Save Game')}: ${name}`, 'good'))
          .catch(error => console.error(error));
      } catch (error) {
        console.error(error);
      }
      return {};
    }
    case 'sell': {
      const rec = fromRecordRef(g, cmd.rec);
      return rec && game.sellRecord(rec, faction) ? { ok: true } : {};
    }
    case 'battle':
      game.pendingBattle?.answer?.(faction, cmd.id, cmd.choice);
      return {};
    case 'tutorialInput':
      if (isGalaxyInput(cmd.name)) game.asStorySide(game.actingPid, () => game.story?.generic(cmd.name));
      else if (cmd.name === 'corruption_info' && g.planets[cmd.p])
        game.asStorySide(game.actingPid, () => game.story?.signal('STORY_OPEN_CORRUPTION', g.planets[cmd.p].type.name));
      return {};
    case 'select':
      game.storySelect?.(game.actingPid, cmd.p | 0);
      return {};
    case 'advisorHints': {
      // players who share a faction share its saved setting, so there each keeps the choice to themselves
      const sharing = (game.setup.players || []).filter(other => other.human && !other.left && key(other.faction) === key(faction));
      const player = g.players.find(other => key(other.faction) === key(faction));
      if (player && sharing.length === 1) setAdvisorHints(player, !!cmd.on);
      return {};
    }
    case 'zoom':
      game.storyZoom?.(game.actingPid, cmd.p | 0, !!cmd.out);
      return {};
    case 'ui':
      game.scriptClick?.(game.actingPid, String(cmd.name || ''), !!cmd.native);
      return {};
    case 'dialog':
      game.dialogDone?.(game.actingPid, cmd.id);
      return {};
    case 'choice':
      game.story?.neutralizeAnswer?.(faction, cmd.id, cmd.index, typeof cmd.gui === 'string' ? cmd.gui : null);
      return {};
    case 'result':
      game.mpBattles?.result(faction, cmd.id, cmd.r, game.actingPid);
      return {};
    case 'left':
      return {};
    case 'battleModes': {
      if (game.net && game.actingPid !== game.net.lock?.hostPlayer) return {};
      g.battleModes = chooseBattleModes(game.setup, cmd.modes || {}, cmd.craftScale);
      return { ok: true };
    }
    case 'popcaps': {
      // the GC Settings menu: in multiplayer only the host's change counts, so every peer fights with the same caps
      if (game.net && game.actingPid !== game.net.lock?.hostPlayer) return {};
      setPopCaps(g, { landPopCap: cmd.land, spacePopCap: cmd.space });
      return { ok: true };
    }
    case 'battlefront': {
      // the host's Battlefront switches (Options, Tweaks) for the campaign's next battles; the running one keeps its own
      if (game.net && game.actingPid !== game.net.lock?.hostPlayer) return {};
      setBattlefront(game.setup, cmd);
      g.battleModes = { ...g.battleModes, land: !!game.setup.shooter, space: !!game.setup.spaceShooter };
      return { ok: true };
    }
  }
  return {};
}

export class GalacticNet {
  constructor(game, net) {
    this.game = game;
    this.net = net;
    this.lock = new Lockstep(game, net);
    this.lock.shareMods(shareOf(game));
    this.lock.campaignStream = this.host ? new CampaignAuthority(game, this.lock) : new CampaignReplica(game, this.lock);
    this.owed = 0;
    this.last = 0;
    this.stalled = 0;
    this.slowSteps = [];
    game.galaxy.recentAssignments = [];
  }

  get host() {
    return this.lock.host;
  }

  async ready() {
    await this.lock.ready();
    if (!this.host) return this.lock.campaignStream.ready;
    this.lock.campaignStream.publish(performance.now());
    this.last = performance.now();
    this.ticker = ticker(GTICK * 1000, () => this.pump());
  }

  stop() {
    this.ticker?.stop();
    this.ticker = null;
    this.lock.connection?.close();
    clearInterval(this.lock.pinger);
  }

  loading() {
    const g = this.game;
    if (g.ai?.syncing) return 'a computer player coming online';
    if (g.story?.pending?.size) return 'story scripts loading';
    return null;
  }

  pump() {
    const g = this.game,
      L = this.lock;
    if (g.over) {
      this.stop();
      return;
    }
    const now = performance.now(),
      real = Math.max(0, Math.min(0.25, (now - this.last) / 1000));
    this.last = now;
    if (!this.host) {
      L.frame(0, 1, null, 0);
      return;
    }
    if (g.battle && !g.battle.gone) g.advanceBattle(real);
    this.owed = g.paused ? 0 : Math.min(this.owed + real, 4 * GTICK);
    const t0 = performance.now();
    let held = null,
      ran = 0;
    while (this.owed >= GTICK) {
      held = this.loading();
      const stepStart = performance.now();
      if (held || !L.step()) break;
      if (g.paused) {
        this.owed = 0;
        break;
      }
      const ordersDone = performance.now();
      g.netStep(GTICK * g.speed);
      L.stepped();
      const stepEnd = performance.now();
      if (stepEnd - stepStart >= 40) {
        this.slowSteps.push({
          tick: L.tick,
          second: Math.floor(stepStart / 1000),
          totalMs: Math.round(stepEnd - stepStart),
          ordersAndHashMs: Math.round(ordersDone - stepStart),
          storyMs: Math.round(g.storyStepMs),
          simulationMs: Math.round(g.simulationStepMs),
          battleAndSyncMs: Math.round(stepEnd - ordersDone - g.storyStepMs - g.simulationStepMs),
          fleets: g.galaxy.fleets.length,
          objectScripts: g.story?.objectScripts?.size,
          plans: g.ai?.plans?.live?.length
        });
        if (this.slowSteps.length > 60) this.slowSteps.shift();
      }
      ran++;
      this.owed -= GTICK;
      if (stepEnd - t0 > 60) break;
    }
    L.frame(this.owed / GTICK, 1, held, performance.now() - t0);
    L.campaignStream.publish(now);
    // between ticks, so the host's snapshot is of a whole tick; the others only hear of it by the 'autosaved' command
    if (ran && this.host && !g.paused) g.autosave?.step(ran * GTICK);
    if (L.started && !g.paused && this.owed >= 2 * GTICK) {
      if ((this.stalled += real) > 2 && !this.stallSaid) {
        this.stallSaid = true;
        const who = held ? [] : L.waitingFor();
        g.message(who.length ? ownText('Waiting for {who}...', { who: who.join(', ') }) : ownText('Waiting...'));
      }
    } else {
      this.stalled = 0;
      this.stallSaid = false;
    }
  }
}
