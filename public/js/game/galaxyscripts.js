// Runs the scripts mods have for the galaxy map (<Galaxy_Script> in Data/XML/ModScripts) in a conquest,
// beside the campaign's story scripts: the same Lua and the same functions, with the objects Galaxy, HUD and Screen
// added. In multiplayer they run on the host's machine and every player sees what is meant for them (modshare.js). What a script keeps is saved apart from the story, so a mod that is gone or broken never stops the campaign.
import { galaxyScripts, modeSetup, settingsOf } from './gamemodes.js';
import { adjustCredits, cycleNumber, planetIncome, playerIncome } from './galacticeconomy.js';
import { ScriptDisplay } from './scriptdisplay.js';
import { fillInstance, writeInstance } from './galacticstorysave.js';
import { db } from '../gamedata.js';
import { queueRefit, refitBlock } from './galacticproduction.js';
import { pauseGalactic } from './galacticpause.js';
import { stampIds } from './galaxy.js';
import { orderedPath } from './fleets.js';
import { typesObject } from './typescripts.js';
import { battlePrepared, deploymentObject } from './deployment.js';
import { addExperience, hullOf, isShip, lostHardpoints, rankAt, repair } from './shiprecords.js';

const USUAL_SERVICE = 1;
const LONGEST_NAME = 40;
const SETTINGS_REFRESH_MS = 500;
const key = name => String(name || '').toUpperCase();

export class GalaxyScripts {
  // The scripts of the mods that are on, those of a save with what they kept. They hear of nothing before begin().
  static async create(host, saved, modes) {
    // the other players' maps have no story host of their own
    if (host.game.setup?.net && host.game.setup.net.me !== 0) return null;
    modes ||= await galaxyScripts();
    if (!modes.length) return null;
    // the save looks its scripts up here
    const scripts = (host.mods = new GalaxyScripts(host));
    for (const mode of modes) await scripts.add(mode, saved?.find(entry => entry.id === mode.id));
    return scripts;
  }

  constructor(host) {
    this.host = host;
    this.running = [];
    this.queue = [];
    this.begun = false;
    this.cycle = 0;
    this.display = new ScriptDisplay({
      at: where => this.place(where),
      playerId: player => (player?.__faction ? key(player.__faction) : undefined),
      absent: kind => host.absent(kind),
      user: () => this.user,
      person: () => this.person
    });
    this.types = typesObject(host);
    this.holding = new Set();
    // the battle about to begin, while scripts can decide about it (deployment.js)
    this.preparing = null;
    // the player whose click a script answers
    this.user = undefined;
    this.person = undefined;
  }

  async add(mode, saved) {
    const { host } = this,
      inst = { ...host.newInstance(mode.galaxy), mode, elapsed: 0, loaded: false, settingsAt: -Infinity, ...ScriptDisplay.fields() };
    inst.extraValues = { Galaxy: this.galaxy(inst), Types: this.types, Deployment: deploymentObject(this, inst), ...this.display.objects(inst) };
    this.running.push(inst);
    host.source(inst.key);
    while (host.pending.size) await Promise.all([...host.pending.values()]);
    if (saved?.lua && this.restore(inst, saved)) return;
    await host.warmInstance(inst);
    if (inst.state !== 'run') return;
    this.call(inst, 'Definitions');
    const every = +host.vm.read(inst.env, 'ServiceRate');
    inst.rate = every > 0 ? every : USUAL_SERVICE;
  }

  restore(inst, saved) {
    const { host } = this;
    try {
      inst.state = saved.inst.state;
      inst.rate = saved.inst.rate;
      inst.elapsed = saved.elapsed;
      if (saved.inst.env !== null) inst.env = host.environment(inst);
      fillInstance(host.persist, host.persist.restore(saved.lua), saved.inst, inst);
      inst.initialized = true;
      inst.loaded = true;
      this.display.restore(inst, saved.hud);
      return true;
    } catch (error) {
      this.failed(inst, 'its save', error.message);
      host.drop(inst);
      Object.assign(inst, host.newInstance(inst.mode.galaxy));
      return false;
    }
  }

  // What the scripts keep, one piece for each.
  save() {
    const { persist } = this.host;
    return this.running.map(inst => {
      try {
        const session = persist.begin(),
          written = writeInstance(session, persist, inst);
        return { id: inst.mode.id, elapsed: inst.elapsed, hud: [...inst.hud.values()], inst: written, lua: session.end() };
      } catch (error) {
        this.failed(inst, 'saving', error.message);
        return { id: inst.mode.id };
      }
    });
  }

  // The galaxy is ready for play.
  begin() {
    this.begun = true;
    this.cycle = cycleNumber(this.host.game.galaxy);
    for (const inst of this.running) this.call(inst, inst.loaded ? 'On_Galaxy_Loaded' : 'On_Galaxy_Start');
    this.flush();
  }

  call(inst, name, ...args) {
    return this.enter(inst, name, vm => vm.call(inst.env, name, ...args));
  }

  enter(inst, name, run) {
    if (inst.state !== 'run') return;
    const { host } = this,
      before = host.current;
    this.refreshSettings(inst);
    host.current = inst;
    try {
      const result = run(host.vm);
      if (result.error) this.failed(inst, name, result.error);
      else return result.value;
    } finally {
      host.current = before;
    }
  }

  // The player can change a setting at any time in a conquest.
  refreshSettings(inst) {
    const now = performance.now();
    if (now - inst.settingsAt < SETTINGS_REFRESH_MS) return;
    inst.settingsAt = now;
    const defaults = Object.fromEntries(settingsOf(inst.mode).map(setting => [setting.name, setting.initial]));
    inst.settings = { ...defaults, ...modeSetup(inst.mode).settings };
  }

  failed(inst, name, error) {
    this.host.errors.set('Mod script ' + inst.mode.name, `${name}: ${error}`);
    console.warn(`Mod script ${inst.mode.name}, ${name}: ${error}`);
  }

  // Whether a space battle can start: scripts may prepare it first.
  battleReady(battle, roster, mapFile) {
    return !this.begun || battlePrepared(this, battle, roster, mapFile);
  }

  // Something happened on the map. The scripts hear of it once the step it happened in is over, so what they do in
  // answer never changes fleets or planets the step still works on.
  tell(name, ...args) {
    if (this.begun) this.queue.push([name, args]);
  }

  battleDecided(planet, winner, loser, space, ships) {
    if (!this.begun) return;
    const { host } = this,
      report = ships?.map(ship => ({ Type: host.type(ship.type), Owner: host.player(ship.owner), Lost: ship.lost }));
    this.tell('On_Battle_Decided', host.planet(planet), host.player(winner), host.player(loser), space ? 'Space' : 'Land', report);
  }

  // What a computer player builds in place of a type its plans ask for: the answer of the first script that has one.
  // Asked at once, in the middle of the plans' step.
  ordered(planet, owner, type) {
    if (!this.begun) return type;
    const { host } = this;
    for (const inst of this.running) {
      const other = this.call(inst, 'On_Computer_Order', host.player(owner), host.type(type), host.planet(planet))?.__type;
      if (other) return other;
    }
    return type;
  }

  deliver() {
    if (!this.queue.length) return;
    for (const [name, args] of this.queue.splice(0)) for (const inst of this.running) this.call(inst, name, ...args);
    this.flush();
  }

  update(seconds) {
    if (!this.begun) return;
    this.deliver();
    if (!(seconds > 0)) return;
    const cycle = cycleNumber(this.host.game.galaxy);
    if (cycle !== this.cycle) {
      this.cycle = cycle;
      this.tell('On_New_Cycle', cycle);
      this.deliver();
    }
    for (const inst of this.running) {
      if (inst.state !== 'run') continue;
      inst.elapsed += seconds;
      if (inst.elapsed + 1e-6 < inst.rate) continue;
      const elapsed = inst.elapsed;
      inst.elapsed = 0;
      if (inst.thread || inst.threads.length) this.host.service(inst);
      this.call(inst, 'On_Update', elapsed);
    }
    this.flush();
  }

  // A player used an element of a script's screen. A number the script has since replaced means nothing any more.
  input(id, number, values, faction, person) {
    const inst = this.running.find(candidate => candidate.mode.id === id),
      callback = inst?.screens.function(number);
    if (!callback) return;
    this.user = faction ? this.host.player(faction) : undefined;
    this.person = person;
    try {
      this.enter(inst, 'a function', vm => vm.callRef(callback, ...values));
    } finally {
      this.user = this.person = undefined;
    }
    this.flush();
  }

  flush() {
    this.display.flush(this.host.game, this.running);
  }

  place(where) {
    const planet = where?.__planet || where?.__object?.planet;
    if (planet) return { x: planet.pos[0], y: planet.pos[1], z: planet.pos[2] };
    return where?.__pos ? where : null;
  }

  units(planet, player) {
    const owner = player?.__faction && key(player.__faction);
    return this.host
      .objects()
      .filter(object => (!planet || object.planet === planet) && (!owner || key(object.owner) === owner))
      .map(object => this.host.object(object));
  }

  // A ship rose in rank. Its number counts from 1 for the first rank.
  promoted(record, rank) {
    const { game } = this.host,
      fleet = game.galaxy.fleets.find(candidate => candidate.units.includes(record));
    if (!fleet) return;
    const unit = this.host.object(record, game.galaxy.planets[fleet.planet], record.owner || fleet.owner);
    this.tell('On_Ship_Promoted', unit, game.shipRules.ranks.levels[rank].name, rank + 1);
  }

  // What a script can do with one ship of a fleet: its damage and experience (shiprecords.js), its name, and where it goes.
  ships() {
    const { game } = this.host,
      recordOf = unit => unit?.__object?.record || unit?.__object,
      fleetOf = unit => game.galaxy.fleets.find(fleet => fleet.units.includes(recordOf(unit))),
      ship = unit => (fleetOf(unit) ? recordOf(unit) : undefined),
      levels = () => game.shipRules?.ranks?.levels;
    return {
      Is_Ship: unit => isShip(ship(unit)),
      Is_Travelling: unit => !!fleetOf(unit)?.leg,
      // where a fleet on its way ends its journey, nil for one that is at a planet
      Get_Destination: unit => {
        const fleet = fleetOf(unit);
        if (!fleet?.leg) return undefined;
        const index = fleet.dest >= 0 ? fleet.dest : (fleet.path?.at(-1) ?? fleet.leg.b);
        return this.host.planet(game.galaxy.planets[index]);
      },
      // how many planets further it is on the way Send_Fleet would take, nil when no route leads there
      Get_Jumps: (unit, planet) => {
        const fleet = fleetOf(unit),
          to = planet?.__planet?.index;
        if (!fleet || to === undefined || fleet.leg) return undefined;
        return fleet.planet === to ? 0 : orderedPath(game.galaxy, fleet, to, fleet.owner === game.me)?.length;
      },
      Get_Ship_Hull: unit => hullOf(ship(unit)),
      Get_Lost_Hardpoints: unit => lostHardpoints(ship(unit)),
      Repair_Ship: (unit, amount, rebuild) => {
        const record = ship(unit);
        if (record) repair(record, +amount, !!rebuild);
      },
      Get_Ship_Experience: unit => ship(unit)?.kept?.experience || 0,
      Add_Ship_Experience: (unit, points) => {
        const record = ship(unit),
          rank = record && addExperience(record, Math.round(+points), game.shipRules);
        if (rank) this.promoted(record, rank);
      },
      Get_Ship_Rank: unit => (levels() && ship(unit) ? levels()[rankAt(levels(), ship(unit).kept?.experience)].name : undefined),
      Get_Unit_Name: unit => recordOf(unit)?.unitName || undefined,
      Set_Unit_Name: (unit, name) => {
        const record = recordOf(unit);
        if (record) record.unitName = String(name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, LONGEST_NAME) || null;
      },
      Get_Type_Name: unit => {
        const type = unit?.__object?.type;
        return type ? db.t(type.str('Text_ID')) || type.name : undefined;
      },
      // the level of the space station a player has at a planet, 0 without one
      Get_Station_Level: (planet, player) => {
        const at = planet?.__planet,
          owner = at && key(at.stationOwner || at.owner);
        return at?.station && (!player?.__faction || owner === key(player.__faction)) ? Math.max(1, at.spaceLevel || 1) : 0;
      },
      // sends the fleet a ship is in, as an order of its owner would; whether it left
      Send_Fleet: (unit, planet) => {
        const fleet = fleetOf(unit);
        return !!fleet && !!planet?.__planet && !fleet.leg && !!game.moveFleet(fleet, planet.__planet.index);
      }
    };
  }

  // A refit turns a ship in orbit, or a planet's station, into another type made of the same base. The script sets the
  // price and the time; it is built like anything else in the planet's queue.
  refits() {
    const { game } = this.host;
    const work = unit => {
      const record = unit?.__object?.record || unit?.__object,
        fleet = record && game.galaxy.fleets.find(candidate => candidate.units.includes(record));
      if (!fleet) return null;
      if (!record.nid) stampIds(game.galaxy);
      return { planet: fleet.planet, owner: fleet.owner, refit: { nid: record.nid } };
    };
    const stationWork = planet => (planet?.__planet ? { planet: planet.__planet.index, owner: planet.__planet.owner, refit: { station: true } } : null);
    const reason = why => (why ? db.t(why) : undefined);
    const start = (job, type, cost, seconds) => {
      if (!job || !type?.__type) return 'There is nothing to refit';
      const why = queueRefit(game.galaxy, job.planet, job.owner, job.refit, type.__type, Math.max(0, Math.round(+cost || 0)), Math.max(1, +seconds || 1));
      if (!why) game.ui?.refresh?.();
      return reason(why);
    };
    const block = (job, type) => (job && type?.__type ? reason(refitBlock(game.galaxy, job.planet, job.owner, job.refit, type.__type)) : 'There is nothing to refit');
    return {
      Refit: (unit, type, cost, seconds) => start(work(unit), type, cost, seconds),
      Refit_Station: (planet, type, cost, seconds) => start(stationWork(planet), type, cost, seconds),
      // why it cannot be done, or nil
      Get_Refit_Problem: (unit, type) => block(work(unit), type),
      Get_Station_Refit_Problem: (planet, type) => block(stationWork(planet), type),
      Get_Station_Type: planet => (planet?.__planet?.station ? this.host.type(planet.__planet.station) : undefined)
    };
  }

  // Stops the map while a script's window is open. A multiplayer conquest goes on.
  hold(inst, on) {
    const { game } = this.host;
    if (game.setup?.net || on === this.holding.has(inst)) return;
    if (on) this.holding.add(inst);
    else this.holding.delete(inst);
    pauseGalactic(game, on);
  }

  income(of) {
    const { galaxy } = this.host.game;
    if (of?.__planet) return Math.round(planetIncome(galaxy, of.__planet));
    const player = of?.__faction && galaxy.players.find(candidate => key(candidate.faction) === key(of.__faction));
    return player ? Math.round(playerIncome(galaxy, player.faction)) : 0;
  }

  galaxy(inst) {
    const { host } = this,
      { game } = host;
    const planets = () => game.galaxy.planets.filter(planet => !planet.background);
    return {
      __wrap: true,
      __name: 'Galaxy',
      Get_Name: () => inst.mode.name,
      Get_Setting: name => inst.settings[String(name)],
      Get_Time: () => game.galaxy.time || 0,
      Get_Cycle: () => cycleNumber(game.galaxy),
      Get_Players: () => game.galaxy.players.map(player => host.player(player.faction)),
      Get_Planets: player => planets().filter(planet => !player || key(planet.owner) === key(player.__faction)).map(planet => host.planet(planet)),
      Get_Planet_Name: planet => (planet?.__planet ? db.t(planet.__planet.type.str('Text_ID')) || planet.__planet.name : undefined),
      Get_Units: (planet, player) => (planet && !planet.__planet ? [] : this.units(planet?.__planet, player)),
      Get_Income: of => this.income(of),
      ...this.ships(),
      ...this.refits(),
      // pays back what was paid, without the share a player's income is raised by
      Refund: (player, amount) => {
        const own = player?.__faction && game.galaxy.players.find(candidate => key(candidate.faction) === key(player.__faction));
        if (own && +amount > 0) adjustCredits(game.galaxy, own.faction, +amount / (own.creditMultiplier || 1), true);
      },
      Hold_Time: on => this.hold(inst, on !== false),
      // for everyone, or only for one player; the last value makes it good or bad news
      Message: (text, player, good) =>
        game.modeMessage?.(String(text ?? ''), player?.__faction && key(player.__faction), typeof good === 'boolean' ? good : undefined),
      __missing: host.absent('Galaxy')
    };
  }

  dispose() {
    for (const inst of this.running) this.host.drop(inst);
    this.running.length = 0;
  }
}
