// The battle editor: what a game mode with Edits_Battle can do to a running battle from its Lua script (see
// editorscript.js). It keeps which teams are in the battle and how they behave, places and moves objects with the
// pointer, reports clicks to the script, and saves what the battle save itself leaves out. The rules (who may do what,
// what a click means, what is on the screen) belong to the script.
import { db } from '../gamedata.js';
import { landEditorWorld, spaceEditorWorld } from './editorworlds.js';
import { objectCatalogue, labelOf } from './objectcatalogue.js';
import { ObjectValues } from './objectvalues.js';

const WATCH_SECONDS = 0.25;
const round = value => Math.round(value * 10) / 10;
const onBattlefield = event => event.target instanceof HTMLCanvasElement;
const isFixture = row => row.group === 'structure' || row.group === 'prop';

export const editsBattle = setup => !!setup?.emptyBattle || !!setup?.modes?.some(mode => mode.edits);

export class BattleEditor {
  constructor(game, scripts) {
    this.game = game;
    this.scripts = scripts;
    this.modes = scripts?.modes || null;
    const world = (this.world = game.landBattle ? landEditorWorld(game) : spaceEditorWorld(game)),
      empty = game.setup.emptyBattle;
    // the player that is you watching, owning nothing, while you play no team
    this.observer = empty?.observer ?? -1;
    const teams = this.teams();
    this.active = new Set(empty ? teams.slice(0, empty.active) : teams);
    if (this.playing()) this.active.add(world.controlled());
    // teams are called by a number of their own, not by their slot
    this.numbers = new Map([...this.active].map(index => [index, index + 1]));
    this.commanders = new Set(empty ? [] : teams.filter(index => index !== world.controlled()));
    this.calm = new Set();
    this.shielded = new Set();
    this.fogWanted = game.setup.fog === true;
    this.placed = [];
    // Map objects moved or taken away: a save keeps them, since the battle save knows map objects only as the map
    // placed them.
    this.movedMap = new Set();
    this.mapGone = new Set();
    this.placing = null;
    this.moving = null;
    this.shiftHeld = false;
    this.swallowUp = false;
    this.selected = [];
    this.work = Promise.resolve();
    if (scripts) scripts.commanderIdle = who => !!who && this.commanderIdle(who);
    this.applyFog();
    this.listen();
    this.watch = setInterval(() => this.look(), WATCH_SECONDS * 1000);
    this.values = new ObjectValues(game.setup.modes?.find(mode => mode.edits)?.id || 'editor');
  }

  // Starts the modes' scripts and, for a loaded battle, puts back what they had changed.
  async start() {
    const saved = this.game.setup.restore?.battle;
    this.modes?.update();
    this.modes?.flush();
    this.values
      .load()
      .then(() => this.tell('On_Values_Loaded'))
      .catch(error => console.warn('changed object values', error));
    const state = saved?.editor;
    if (state) await this.restoreState(state, this.game.loadedSave?.refs).catch(error => console.warn('battle editor restore', error));
    if (saved) this.modes?.editorLoaded();
  }

  // Calls a function of the modes' scripts; true when one of them took care of it.
  tell(name, ...args) {
    return !!this.modes?.ask(name, ...args);
  }

  teams() {
    return [...Array(this.world.teamCount).keys()];
  }

  // ---- teams ------------------------------------------------------------------------------------------------------

  playing() {
    return this.world.controlled() !== this.observer;
  }

  // Whether the computer commander of the team holding this player (space) or side (land) is switched off.
  commanderIdle(who) {
    return !this.commanders.has(this.world.teamOf(who));
  }

  play(index) {
    if (index === this.world.controlled() || !this.active.has(index)) return;
    this.setCommander(index, false);
    this.world.control(index);
    this.applyFog();
  }

  stopPlaying() {
    if (!this.playing() || this.observer < 0) return;
    this.world.control(this.observer);
    this.applyFog();
  }

  // Fog of war is seen through the team you play; while you only watch, the whole battlefield shows.
  applyFog() {
    this.world.setFog(this.fogWanted && this.playing());
  }
  setFog(on) {
    this.fogWanted = on;
    this.applyFog();
  }

  setCommander(index, on) {
    if (on && index !== this.world.controlled()) {
      this.commanders.add(index);
      this.world.ensureCommander(index);
    } else if (!on && this.commanders.delete(index)) this.world.stopTeam(index);
  }

  setCalm(index, on) {
    if (on) this.calm.add(index);
    else this.calm.delete(index);
    this.world.setCalm(index, on);
    if (on) this.world.dropTargets(index);
  }

  setInvulnerable(index, on) {
    if (on) this.shielded.add(index);
    else this.shielded.delete(index);
    this.world.setInvulnerable(index, on);
  }

  setInBattle(index, on) {
    if (on) this.active.add(index);
    else if (this.active.size > 1) {
      this.active.delete(index);
      this.numbers.delete(index);
    }
  }

  // ---- watching ---------------------------------------------------------------------------------------------------

  // What changes without the script's doing: the selection, a placement that ended, and new units of teams with a
  // switch on.
  look() {
    this.world.tintSelection(owner => {
      const team = this.world.teamOf(owner);
      return this.active.has(team) ? this.world.teamColor(team) : null;
    });
    for (const index of this.shielded) this.world.setInvulnerable(index, true);
    if (this.placing && !this.world.placingActive()) this.stopPlacing();
    const now = this.world.selection();
    if (now.length !== this.selected.length || now.some((entity, i) => entity !== this.selected[i])) {
      this.selected = now.slice();
      this.tell('On_Selection_Changed');
    }
  }

  listen() {
    this.handlers = [];
    const on = (type, handler, options = true) => {
      window.addEventListener(type, handler, options);
      this.handlers.push([type, handler, options]);
    };
    on('mousedown', event => this.press(event));
    on('mousemove', event => this.drag(event), false);
    on('wheel', event => this.turnMoved(event), { capture: true, passive: false });
    on('mouseup', event => {
      if (!this.swallowUp) return;
      this.swallowUp = false;
      event.stopPropagation();
    });
    // Shift held while clicking keeps placing, as when calling in reinforcements.
    for (const type of ['keydown', 'keyup']) on(type, event => (this.shiftHeld = event.shiftKey));
    on('keydown', event => {
      if (event.code !== 'Escape') return;
      if (this.moving) this.endMove(false);
      else if (!this.tell('On_Escape')) return;
      event.stopPropagation();
      event.preventDefault();
    });
  }

  press(event) {
    if (!onBattlefield(event)) return;
    if (this.moving) {
      if (event.button === 0 || event.button === 2) this.endMove(event.button === 0);
    } else if (this.placing || !this.report(event)) return;
    this.swallowUp = true;
    event.stopPropagation();
    event.preventDefault();
  }

  // Tells the script what was clicked; what it does not take care of goes on to the battle as always.
  report(event) {
    const { world } = this,
      unit = () => {
        const entity = world.entityAt(event.clientX, event.clientY);
        return entity && this.active.has(world.teamOfEntity(entity)) ? entity : null;
      };
    if (event.button === 0) {
      const entity = unit();
      return !!entity && this.tell('On_Object_Clicked', this.modes?.object(entity), event.shiftKey);
    }
    if (event.button !== 2) return false;
    const fixture = world.objectAt(event.clientX, event.clientY),
      entity = fixture || unit();
    return !!entity && this.tell('On_Object_Right_Clicked', this.modes?.object(entity), !fixture);
  }

  // ---- placing and moving -------------------------------------------------------------------------------------------

  // Placing goes through the battle's own reinforcement placement: ghosts on the ground, a formation for several, the
  // wheel to turn them and a press-and-drag to stretch them into a line. placed gets the spots of each click and says
  // whether to stay on for another.
  startPlacing(type, count, placed) {
    this.placing = null;
    this.placing = { type };
    this.world.startPlacing(Array.from({ length: count }, () => type), (spots, facing) => {
      const more = !!placed(spots, facing, this.shiftHeld);
      if (!more) queueMicrotask(() => this.stopPlacing());
      return more;
    });
  }

  stopPlacing() {
    if (!this.placing) return;
    this.placing = null;
    this.world.stopPlacing();
    this.tell('On_Placing_Ended');
  }

  startMove(ref, ended) {
    this.stopPlacing();
    const from = this.world.objectPose(ref);
    if (from) this.moving = { ref, from, at: from, turn: from.turn, ended };
  }

  drag(event) {
    if (!this.moving) return;
    const at = this.world.groundAt(event.clientX, event.clientY);
    if (!at) return;
    this.moving.at = at;
    this.world.dragObject(this.moving.ref, at.x, at.y, this.moving.turn, false);
  }

  turnMoved(event) {
    if (!this.moving) return;
    event.preventDefault();
    event.stopPropagation();
    this.moving.turn += Math.sign(event.deltaY) * (Math.PI / 12);
    this.drag(event);
  }

  endMove(keep) {
    const move = this.moving;
    if (!move) return;
    this.moving = null;
    if (keep) this.noteMoved(move.ref);
    const { x, y, turn } = keep ? { ...move.at, turn: move.turn } : move.from;
    this.world.dragObject(move.ref, x, y, turn, true);
    move.ended?.(keep);
  }

  noteMoved(ref) {
    if (this.world.mapIndexOf(ref) >= 0) this.movedMap.add(ref);
  }

  async turn(ref, by) {
    const pose = this.world.objectPose(ref);
    if (!pose) return;
    this.noteMoved(ref);
    await this.world.dragObject(ref, pose.x, pose.y, pose.turn + by, true);
  }

  // ---- units ------------------------------------------------------------------------------------------------------

  // Changes that load models run one after another, in the order they were asked for.
  queue(job, done) {
    this.work = this.work
      .then(job)
      .catch(error => {
        console.warn('battle editor', error);
        return null;
      })
      .then(result => (this.disposed ? null : done?.(result)));
    return this.work;
  }

  rowOf(type) {
    return objectCatalogue(this.world.mode, { singles: true }).find(row => row.type === type) || { type, name: type.name, label: labelOf(type), group: 'unit' };
  }

  async spawn(type, team, x, y, facing, era) {
    const row = this.rowOf(type),
      made = await this.world.spawn(row, row.group === 'prop' ? -1 : team, x, y, facing, era);
    for (const entity of made) this.placed.push({ entity, row });
    this.look();
    return made[0] || null;
  }

  // A unit made again (healed, given to another team) takes the old one's place in the selection and in the list of
  // what was placed.
  async replace(entity, remake) {
    const selection = this.world.selection(),
      made = await remake();
    if (!made || made === entity) return made;
    for (const entry of this.placed) if (entry.entity === entity) entry.entity = made;
    if (selection.includes(entity)) this.game.ui.select(this.world.selection().filter(other => other !== entity).concat(made));
    this.look();
    return made;
  }

  remove(ref) {
    const index = this.world.mapIndexOf(ref);
    if (index >= 0) this.mapGone.add(index);
    this.movedMap.delete(ref);
    this.world.removeObject(ref);
    this.placed = this.placed.filter(entry => entry.entity !== ref);
  }

  // The structures and props placed in this battle that still stand.
  fixtures() {
    return this.placed.filter(({ entity, row }) => isFixture(row) && this.world.objectAlive(entity));
  }

  // ---- saving -----------------------------------------------------------------------------------------------------

  // What the setup of a saved battle needs besides the battle's own: every team in the colour it has now, and you as
  // the watching player; the team you played is taken over again from the editor's state.
  setupForSave(players) {
    const { emptyBattle } = this.game.setup;
    return {
      spaceWorker: false,
      ...(emptyBattle ? { emptyBattle, preBuilt: false } : {}),
      players: players.map((player, index) => ({
        ...player,
        ...(this.observer >= 0 ? { human: index === this.observer } : {}),
        ...(index < this.world.teamCount ? { color: this.world.teamInfo(index).color } : {}),
        auto: false
      }))
    };
  }

  // What the battle save does not hold: the teams in play and their switches, the team you play, fog, what was placed
  // (props and structures the battle save leaves out are placed again) and map objects moved or removed. refOf names a
  // unit the battle save holds (space).
  saveState(refOf) {
    const world = this.world;
    const placed = this.fixtures().flatMap(({ entity, row }) => {
      const kept = { type: row.type.name, group: row.group, label: row.label },
        ref = world.mode === 'space' ? refOf?.(entity) : null;
      if (ref) return [{ ...kept, ref }];
      const pose = world.objectPose(entity);
      return pose ? [{ ...kept, team: row.group === 'prop' ? -1 : world.teamOfEntity(entity), ...this.savedPose(pose) }] : [];
    });
    const moved = [];
    for (const ref of this.movedMap) {
      const index = world.mapIndexOf(ref),
        pose = world.objectAlive(ref) ? world.objectPose(ref) : null;
      if (index >= 0 && pose) moved.push({ m: index, ...this.savedPose(pose) });
    }
    return {
      active: [...this.active],
      numbers: [...this.numbers],
      calm: [...this.calm],
      commanders: [...this.commanders],
      shielded: [...this.shielded],
      controlled: world.controlled(),
      fog: this.fogWanted,
      placed,
      moved,
      gone: [...this.mapGone]
    };
  }
  savedPose(pose) {
    return { x: round(pose.x), y: round(pose.y), turn: +pose.turn.toFixed(4) };
  }

  async restoreState(state, refs) {
    const world = this.world,
      list = value => (Array.isArray(value) ? value : []),
      known = value => list(value).filter(index => index >= 0 && index < world.teamCount);
    if (known(state.active).length) this.active = new Set(known(state.active));
    this.numbers = new Map(list(state.numbers).filter(([index]) => this.active.has(index)));
    for (const index of this.active) if (!this.numbers.has(index)) this.numbers.set(index, index + 1);
    const calm = known(state.calm);
    for (const index of this.teams()) this.setCalm(index, calm.includes(index));
    this.shielded = new Set(known(state.shielded).filter(index => this.active.has(index)));
    this.fogWanted = !!state.fog;
    if (state.controlled !== this.observer) this.play(state.controlled);
    this.applyFog();
    const commanded = known(state.commanders);
    for (const index of this.teams()) this.setCommander(index, commanded.includes(index) && this.active.has(index));
    for (const index of list(state.gone)) {
      const ref = world.mapObject(index);
      if (ref) world.removeObject(ref);
      this.mapGone.add(index);
    }
    for (const move of list(state.moved)) {
      const ref = world.mapObject(move.m);
      if (!ref) continue;
      await world.dragObject(ref, move.x, move.y, move.turn || 0, true);
      this.movedMap.add(ref);
    }
    for (const kept of list(state.placed)) await this.restorePlaced(kept, refs);
    this.look();
  }

  // What the battle save brought back is found at once; what it leaves out is placed again.
  async restorePlaced(kept, refs) {
    const type = db.type(kept.type);
    if (!type) return;
    const row = { type, name: type.name, group: kept.group, label: kept.label || labelOf(type) };
    if (kept.ref) {
      const entity = refs?.get(kept.ref);
      if (entity && this.world.objectAlive(entity)) this.placed.push({ entity, row });
      return;
    }
    const made = await this.world.spawn(row, kept.team ?? -1, kept.x, kept.y, kept.turn || 0);
    for (const entity of made) this.placed.push({ entity, row });
  }

  dispose() {
    this.disposed = true;
    clearInterval(this.watch);
    this.placing = this.moving = null;
    for (const [type, handler, options] of this.handlers) window.removeEventListener(type, handler, options);
    this.values.restoreGameValues();
  }
}
