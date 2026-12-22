// Runs the Lua scripts of the game modes a battle was started with (setup.modes) and of the mods that are on
// (setup.modScripts), beside the unit and story scripts. To this file both are modes. A mode is one more script of the battle's ScriptHost: the same virtual machine and functions, saved the same way.
// It runs on every machine of a multiplayer battle, so the whole mode is part of the shared simulation: it is never cut
// short by a time budget, and what it puts on the screen is only a description the page draws (modehud.js).
import { controlObject } from './controlrules.js';
import { controlHudFunctions, deployObject, screensOf } from './controlscreens.js';
import { editorObjects } from './editorscript.js';
import { boardingObject, consolesFrom, hangarsObject, mixFrom } from './hangarscript.js';
import { frontName, frontsObject } from './frontscript.js';
import { gameModes, modScripts, settingsOf } from './gamemodes.js';
import { ordersObject } from './scriptorders.js';
import { ScreenBook } from './modescreendata.js';
import { beatTeam, forceRulesOf, reinforcementsObject } from './reinforcements.js';

const SLOWEST_SERVICE = 0.1;
const HUD_LIMIT = 200;
const SIZES = { FIGHTER: 'Fighter', CORVETTE: 'Corvette', FRIGATE: 'Frigate', CAPITAL: 'Capital', SUPER: 'Super_Capital' };
const asNumber = (value, fallback = 0) => (Number.isFinite(+value) ? +value : fallback);
const rounded = value => Math.round(value * 1000) / 1000;

export class ModeHost {
  static async create(scripts, setup) {
    const wanted = [...(setup?.modes || []), ...(setup?.modScripts || [])];
    if (!wanted.length) return null;
    const known = [...(await gameModes()), ...(await modScripts())],
      host = new ModeHost(scripts);
    for (const entry of wanted) {
      const mode = known.find(candidate => candidate.id === entry.id);
      if (!mode?.script) {
        scripts.errors.set('Mode ' + entry.id, 'no such script is installed');
        continue;
      }
      await scripts.readWithModules(mode.script);
      host.add(mode, entry.settings || {});
    }
    return host.running.length ? host : null;
  }

  constructor(scripts) {
    this.scripts = scripts;
    this.running = [];
    this.hudChanged = false;
    this.screensChanged = new Map();
    this.props = new WeakMap();
    this.ended = false;
    this.told = false;
    // who destroyed a console, while the scripts decide what that does
    this.saboteur = undefined;
    const before = scripts.world.onEvent;
    scripts.world.onEvent = (kind, data) => {
      before.call(scripts.world, kind, data);
      this.onEvent(kind, data);
    };
  }

  instance(mode, settings) {
    const defaults = Object.fromEntries(settingsOf(mode).map(setting => [setting.name, setting.initial]));
    return {
      mode,
      settings: { ...defaults, ...settings },
      hud: new Map(),
      screens: new ScreenBook(),
      global: true,
      e: null,
      name: (mode.always ? 'Mod script ' : 'Mode ') + mode.name,
      key: mode.script,
      state: 'new',
      next: 0,
      last: 0,
      prox: [],
      events: [],
      values: new Map(),
      exit: false,
      loaded: false
    };
  }

  add(mode, settings) {
    const inst = this.scripts.add(this.instance(mode, settings));
    // As in every script of the game, Definitions holds the starting values. A loaded battle brings its own values.
    inst.begin = () => {
      const started = this.scripts.vm.call(inst.env, 'Definitions');
      if (started.error) this.failed(inst, 'Definitions', started.error);
      const every = +this.scripts.vm.read(inst.env, 'ServiceRate');
      inst.rate = every > 0 ? every : SLOWEST_SERVICE;
      inst.last = this.scripts.world.time;
      return true;
    };
    this.running.push(inst);
    return inst;
  }

  call(inst, name, ...args) {
    if (inst.state !== 'run') return;
    const scripts = this.scripts,
      before = scripts.current;
    scripts.current = inst;
    try {
      const result = scripts.vm.call(inst.env, name, ...args);
      if (result.error) this.failed(inst, name, result.error);
      return result.value;
    } finally {
      scripts.current = before;
    }
  }

  failed(inst, name, error) {
    this.scripts.errors.set(inst.name, `${name}: ${error}`);
    console.warn(`${inst.name}, ${name}: ${error}`);
  }

  // Calls a function the script handed over earlier: for a click on its screen, or when something it asked for is done.
  finish(inst, callback, ...values) {
    if (inst.state !== 'run') return undefined;
    const scripts = this.scripts,
      before = scripts.current;
    scripts.current = inst;
    try {
      const result = scripts.vm.callRef(callback, ...values);
      if (result.error) this.failed(inst, 'a function', result.error);
      return result.value;
    } finally {
      scripts.current = before;
      if (!before) this.flush();
    }
  }

  // The player used an element of a mode's screen. A number the script has since replaced means nothing any more.
  input(id, number, values) {
    const inst = this.running.find(candidate => candidate.mode.id === id),
      callback = inst?.screens.function(number);
    if (callback) this.finish(inst, callback, ...values);
  }

  // Asks the scripts about something outside a battle step; true when one says it took care of it.
  ask(name, ...args) {
    let taken = false;
    for (const inst of this.running) if (this.call(inst, name, ...args) === true) taken = true;
    this.flush();
    return taken;
  }

  // The editor has put back what it keeps of a loaded battle.
  editorLoaded() {
    for (const inst of this.running) if (inst.mode.edits) this.call(inst, 'On_Battle_Loaded');
    this.flush();
  }

  // An object of the battle as the scripts see it; a prop is no unit and has a small wrapper of its own.
  object(entity) {
    if (!entity.grp) return this.scripts.wrap(entity);
    if (!this.props.has(entity))
      this.props.set(entity, { __wrap: true, __prop: entity, __name: entity.type?.name || 'Prop', Is_Valid: () => !entity.removed, __missing: this.scripts.absent('Prop') });
    return this.props.get(entity);
  }

  launch(inst) {
    if (inst.state === 'new' && this.scripts.start(inst)) this.call(inst, 'On_Battle_Start');
  }

  // Starts the modes that rule a battle fought as one of the units, before anyone can choose a unit.
  open() {
    for (const inst of this.running) if (inst.mode.control) this.launch(inst);
  }

  // A soldier or vehicle fell in such a battle; kind is "Soldier" or "Vehicle".
  casualty(player, kind, type) {
    this.tell('On_Casualty', this.scripts.player(player), kind, this.scripts.type(type));
  }

  // Craft or a warship came in for a side; replaces says the side had filled its ranks before.
  reinforced(player, sizeClass, count, replaces) {
    this.tell('On_Reinforced', this.scripts.player(player), SIZES[sizeClass] || 'Corvette', count, !!replaces);
  }

  // Which of these units a side sends next, as a place in the list; -1 when no script says.
  chooseUnit(player, choices) {
    const chosen = this.answer('On_Choose_Unit', this.scripts.player(player), choices.map(choice => ({ ...choice, Type: this.scripts.type(choice.Type) })));
    return Number.isInteger(chosen) && chosen >= 1 && chosen <= choices.length ? chosen - 1 : -1;
  }

  // The role of a soldier among all the soldiers its side can send.
  chooseRole(choice, choices) {
    const described = choices.map(other => ({ ...other, Type: this.scripts.type(other.Type) }));
    return this.answer('On_Choose_Role', described[choices.indexOf(choice)], described);
  }

  // The craft a side's hangar gets ready, in the order its pads are filled; null when no script says.
  stockHangar(player, types) {
    const craft = types.map(type => ({ Type: this.scripts.type(type), Kind: type.bool('Is_Bomber') ? 'Bomber' : 'Fighter', Cost: type.num('Build_Cost_Credits', 0) }));
    return mixFrom(this.answer('On_Stock_Hangar', this.scripts.player(player), craft), types);
  }

  // The systems of a ship that get a console boarders can destroy; null when no script says.
  chooseConsoles(ship, systems) {
    return consolesFrom(this.answer('On_Choose_Consoles', this.scripts.wrap(ship), systems));
  }

  // A boarder destroyed a console; true when a script has done to the ship what it wants.
  consoleDestroyed(ship, console, fighter) {
    const before = this.saboteur;
    this.saboteur = fighter;
    try {
      return this.ask('On_Console_Destroyed', this.scripts.wrap(ship), console, this.scripts.player(fighter.player));
    } finally {
      this.saboteur = before;
    }
  }

  boarded(ship, player) {
    this.tell('On_Ship_Boarded', this.scripts.wrap(ship), this.scripts.player(player));
  }

  // Describes a player's units nobody plays, for the script to give them orders (scriptorders.js).
  command(name, player, ...description) {
    for (const inst of this.running) if (inst.mode.control) this.call(inst, name, this.scripts.player(player), ...description);
  }

  // The first answer of a mode that rules a battle fought as one of the units.
  answer(name, ...args) {
    for (const inst of this.running) {
      if (!inst.mode.control) continue;
      const value = this.call(inst, name, ...args);
      if (value !== undefined) return value;
    }
    return undefined;
  }

  // One front of a battle on land and in space has a winner, a player index of the land battle (fronts.js).
  frontDecided(front, side) {
    const winner = this.scripts.world.w.sidePlayers[side];
    for (const inst of this.running) {
      if (!inst.mode.fronts) continue;
      this.launch(inst);
      this.call(inst, 'On_Front_Decided', frontName(front), winner && this.scripts.player(winner));
    }
    this.flush();
  }

  update() {
    const time = this.scripts.world.time;
    for (const inst of this.running) {
      // a land battle takes its first steps before its editor is there
      if (inst.mode.edits && !this.scripts.game.editor) continue;
      this.launch(inst);
      // a save does not keep the screens: the script shows them again (an editing mode once its editor is back too)
      if (inst.loaded) {
        inst.loaded = false;
        this.call(inst, 'On_Battle_Loaded');
      }
      if (inst.state !== 'run' || time < inst.next) continue;
      inst.next = time + inst.rate;
      if (inst.mode.control) Object.assign(inst.settings, forceRulesOf(this.scripts)?.refresh());
      if (inst.threads.length) this.scripts.service(inst);
      this.call(inst, 'On_Update', time - inst.last);
      inst.last = time;
    }
    this.flush();
  }

  onEvent(kind, data) {
    if (kind === 'killed') {
      const unit = data.unit,
        squad = unit.squad;
      // a squadron counts as lost with its last fighter, as for the battle's own score
      if (squad?.fighters?.some(fighter => fighter !== unit && !fighter.dead)) return;
      const scripts = this.scripts,
        before = scripts.dying;
      scripts.dying = squad || unit;
      try {
        this.tell('On_Unit_Killed', scripts.wrap(squad || unit), data.killer ? scripts.player(data.killer) : undefined);
      } finally {
        scripts.dying = before;
      }
    } else if (kind === 'built') this.tell('On_Unit_Built', this.scripts.wrap(data.entity), this.scripts.player(data.player));
    else if (kind === 'gameover') this.over();
  }

  over() {
    if (this.told) return;
    this.told = true;
    this.tell('On_Battle_End');
  }

  tell(name, ...args) {
    for (const inst of this.running) this.call(inst, name, ...args);
  }

  // Sends the page what changed on the screen.
  flush() {
    const { game } = this.scripts;
    if (this.hudChanged) {
      this.hudChanged = false;
      const elements = this.running.flatMap(inst => [...inst.hud.values()]),
        screens = screensOf(this.scripts);
      if (screens) screens.hud = elements;
      game.modeHud?.(elements);
    }
    if (!this.screensChanged.size) return;
    const changed = [...this.screensChanged.values()];
    this.screensChanged.clear();
    for (const { mode, id, data } of changed) game.modeScreen?.(mode, id, data);
  }

  showScreen(inst, id, table) {
    const data = table ? inst.screens.read(id, table) : null;
    if (!table) inst.screens.drop(id);
    this.screensChanged.set(inst.mode.id + ':' + id, { mode: inst.mode.id, id, data });
  }

  // Two scripts may use the same id, so each element carries the script it belongs to.
  put(inst, described) {
    const element = { ...described, owner: inst.mode.id };
    const key = element.kind + ':' + element.id,
      before = inst.hud.get(key);
    if (!before && inst.hud.size >= HUD_LIMIT) return;
    if (before && Object.keys(element).every(field => before[field] === element[field]) && Object.keys(before).length === Object.keys(element).length) return;
    inst.hud.set(key, element);
    this.hudChanged = true;
  }

  // The values every mode script finds next to the battle's own Lua functions.
  values(inst) {
    const scripts = this.scripts;
    const playerOf = wrapped => wrapped?.__player;
    const look = options => {
      const extra = {};
      if (options && typeof options === 'object') {
        if (typeof options.Color === 'string' && /^#[0-9a-f]{6}$/i.test(options.Color)) extra.color = options.Color;
        if (options.Size !== undefined) extra.size = Math.min(8, Math.max(0.5, asNumber(options.Size, 1)));
        if (options.Width !== undefined) extra.width = Math.min(1, Math.max(0.01, asNumber(options.Width, 0.2)));
        if (/^(left|center|right)$/i.test(options.Align || '')) extra.align = options.Align.toLowerCase();
        if (playerOf(options.Player)) extra.player = playerOf(options.Player).id;
      }
      return extra;
    };
    const Battle = {
      __wrap: true,
      __name: 'Battle',
      Get_Name: () => inst.mode.name,
      Get_Setting: name => inst.settings[String(name)],
      Is_Land: () => !!scripts.land,
      Is_Conquest: () => !!scripts.game.setup?.campaign,
      Is_Defeated: player => this.isDefeated(playerOf(player)),
      Defeat: player => this.defeat(playerOf(player)),
      Get_Time: () => scripts.world.time,
      Get_Players: () => this.players().map(player => scripts.player(player)),
      Get_Map_Center: () => {
        const map = scripts.game.map;
        return map?.playMin ? scripts.pos((map.playMin[0] + map.playMax[0]) / 2, (map.playMin[1] + map.playMax[1]) / 2) : undefined;
      },
      Count_Units: (player, where, radius) => this.count(playerOf(player), scripts.at(where), asNumber(radius)),
      // the command posts and landing zones a player's team holds, or all of them
      Count_Points: player => this.countPoints(playerOf(player)),
      // for every player, or only for one; the last value makes it good or bad news
      Message: (text, player, good) => {
        const { game } = scripts,
          reader = playerOf(player),
          line = String(text ?? '');
        if (game.fronts) game.fronts.tell(reader ? reader.id : null, line, typeof good === 'boolean' ? good : null);
        else if (!reader || reader === game.human) (game.modeMessage || game.message)?.call(game, line);
      },
      End_Battle: player => this.endBattle(playerOf(player)),
      __missing: scripts.absent('Battle')
    };
    const HUD = {
      __wrap: true,
      __name: 'HUD',
      Text: (id, text, x, y, options) =>
        this.put(inst, { kind: 'text', id: String(id), text: String(text ?? ''), x: rounded(asNumber(x)), y: rounded(asNumber(y)), ...look(options) }),
      Bar: (id, fraction, x, y, options) =>
        this.put(inst, { kind: 'bar', id: String(id), value: rounded(Math.min(1, Math.max(0, asNumber(fraction)))), x: rounded(asNumber(x)), y: rounded(asNumber(y)), ...look(options) }),
      Marker: (id, text, where, options) => {
        const at = scripts.at(where);
        if (at) this.put(inst, { kind: 'marker', id: String(id), text: String(text ?? ''), x: rounded(at.x), y: rounded(at.y), z: rounded(at.z || 0), ...look(options) });
      },
      Remove: id => {
        for (const kind of ['text', 'bar', 'marker']) if (inst.hud.delete(kind + ':' + id)) this.hudChanged = true;
      },
      Clear: () => {
        if (inst.hud.size) this.hudChanged = true;
        inst.hud.clear();
      },
      ...(inst.mode.control ? controlHudFunctions(scripts) : {}),
      __missing: scripts.absent('HUD')
    };
    const Screen = {
      __wrap: true,
      __name: 'Screen',
      Show: (id, table) => {
        if (!table || typeof table !== 'object') throw new Error('Screen.Show needs a name and a table');
        this.showScreen(inst, String(id), table);
      },
      Hide: id => this.showScreen(inst, String(id), null),
      __missing: scripts.absent('Screen')
    };
    return { Battle, HUD, Screen, ...(inst.mode.fronts ? { Fronts: frontsObject(scripts) } : {}), ...(inst.mode.control ? { Reinforcements: reinforcementsObject(scripts), Orders: ordersObject(scripts), Control: controlObject(scripts), Hangars: hangarsObject(scripts), Boarding: boardingObject(scripts), Deploy: deployObject(scripts) } : {}), ...(inst.mode.edits ? editorObjects(scripts, inst, (...call) => this.finish(...call)) : {}) };
  }

  players() {
    const world = this.scripts.world,
      all = this.scripts.land ? world.w.sidePlayers : world.players;
    const watching = this.scripts.game.setup?.emptyBattle?.observer;
    return all.filter(player => player && player.id >= 0 && player.id !== watching && player.team?.id >= 0 && !player.team.mapSide);
  }

  // Ships or squadrons in space, companies on land, inside a circle on the map.
  count(player, center, radius) {
    if (!center) return 0;
    let found = 0;
    const within = unit => !unit.dead && Math.hypot(unit.x - center.x, unit.y - center.y) <= radius;
    const counted = new Set();
    for (const entity of this.scripts.world.units) {
      const group = entity.squad || entity;
      if (counted.has(group) || (player && this.scripts.owner(entity) !== player)) continue;
      if (entity.members ? !entity.members.some(within) : !within(entity)) continue;
      counted.add(group);
      found++;
    }
    return found;
  }

  countPoints(player) {
    if (!this.scripts.land) return 0;
    const { w } = this.scripts.world;
    return w.points.filter(point => !point.locked && (!player || (point.side >= 0 && w.team[point.side] === w.team[player.id]))).length;
  }

  isDefeated(player) {
    if (!player?.team) return false;
    return this.scripts.land ? this.scripts.world.w.beaten.has(player.team.id) : !!player.team.defeated;
  }

  // A player's team is out of the battle; the last team left wins it.
  defeat(player) {
    if (!player?.team || this.isDefeated(player)) return;
    const { world } = this.scripts;
    if (this.scripts.land) beatTeam(world.w, player.team.id);
    else if (!world.winner) world.checkVictory(player.team);
  }

  endBattle(player) {
    if (!player?.team || this.ended) return;
    if (this.scripts.game.fronts) return this.scripts.game.fronts.end(player.id);
    this.ended = true;
    this.over();
    const world = this.scripts.world;
    if (this.scripts.land) world.game.modeVictory(player.team);
    else {
      world.winner = world.teams.find(team => team.id === player.team.id);
      world.onEvent('gameover', { winner: world.winner });
    }
  }

  save(inst) {
    return { id: inst.mode.id, last: inst.last, hud: [...inst.hud.values()] };
  }

  restored(saved) {
    const inst = this.running.find(candidate => candidate.mode.id === saved.id);
    // The mod is off or gone since the save. What its script kept has to load into something, which is then let go.
    if (!inst) return { ...this.instance({ id: saved.id, name: saved.id, always: true }, {}), standIn: true };
    inst.last = saved.last;
    inst.hud = new Map(saved.hud.map(element => [element.kind + ':' + element.id, element]));
    this.hudChanged = true;
    inst.loaded = !inst.mode.edits;
    return inst;
  }
}
