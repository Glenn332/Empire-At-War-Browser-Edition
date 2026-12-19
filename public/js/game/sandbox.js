// The sandbox battle tools: a rail of buttons on the left edge, each opening a panel. Units, structures and props of
// any faction are placed for any team with a click on the battlefield; teams can be played, given a computer
// commander, held from engaging on their own or made invulnerable; selected units can be healed, removed, copied or
// handed to another team; and the stat editor changes the game's values for this game and mod set.
//
// One Sandbox serves space and land: spaceSandboxWorld and landSandboxWorld below adapt each battle to the same calls.
import * as THREE from 'three';
import { db } from '../gamedata.js';
import { eraSelector } from './battleera.js';
import { iconUrl } from '../icons.js';
import { SkirmishAI } from './ai.js';
import { orderStop } from './orders.js';
import { PALETTE } from './slotrows.js';
import { CarrierPreview } from './carrierpreview.js';
import { isCompanyType, companySpaceUnits } from './sim.js';
import { sandboxCatalogue, catalogueFactions, labelOf, SANDBOX_UNIT_GROUPS, SANDBOX_OBJECT_GROUPS } from './sandboxroster.js';
import { SandboxStats, MAIN_FIELDS, fieldsOf, linksOf, looksNumeric, findObject } from './sandboxstats.js';

const SPEEDS = [0.25, 0.5, 1, 2, 4];
const TEAM_COLORS = PALETTE.slice(0, 12);
const COUNTS = [1, 3, 5, 10];
const LIST_LIMIT = 250;
const SWEEP_SECONDS = 0.5;

const ICONS = {
  units: '<circle cx="12" cy="12" r="8"/><path d="M12 8v8M8 12h8"/>',
  objects: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
  teams: '<path d="M5 21V4"/><path d="M5 4h12l-2.5 4L17 12H5"/>',
  selection: '<circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
  stats: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  battle: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/>'
};

const element = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const button = (className, text, onClick, title) => {
  const node = element('button', 'sb-btn ' + (className || ''), text);
  node.type = 'button';
  if (onClick) node.onclick = onClick;
  if (title) node.title = title;
  return node;
};
const toggle = (label, checked, onChange) => {
  const row = element('label', 'sb-toggle'),
    box = element('input');
  box.type = 'checkbox';
  box.checked = !!checked;
  box.onchange = () => onChange(box.checked);
  row.append(box, element('span', '', label));
  return row;
};
const factionLabel = name => db.t(db.faction(name)?.str('Text_ID')) || name;
const playSound = (game, name) => game.audio?.play?.(name);
const round = value => Math.round(value * 10) / 10;

export class Sandbox {
  constructor(game, world) {
    this.game = game;
    this.preview = new CarrierPreview();
    this.world = world;
    // The player that is you watching, owning nothing, while you play no team.
    this.observer = game.setup.sandbox.observer ?? -1;
    this.commanders = new Set();
    // The team slots in play; the battle holds more that the Teams panel can add.
    this.active = new Set([...Array(game.setup.sandbox.active ?? world.teamCount).keys()]);
    if (this.playing()) this.active.add(world.controlled());
    this.team = this.playing() ? world.controlled() : 0;
    this.fogWanted = game.setup.fog === true;
    // Teams are called by the order they came into the battle in, not by their slot.
    this.numbers = new Map(this.activeTeams().map((index, order) => [index, order + 1]));
    this.calm = new Set();
    this.shielded = new Set();
    // Every team starts with its units standing still: no computer commander and no engaging on their own.
    for (let index = 0; index < world.teamCount; index++) this.setCalm(index, true);
    this.hookScripts();
    this.applyFog();
    this.placed = [];
    // Map objects moved or taken away: a save keeps them, since the battle save knows map objects only as the map
    // placed them.
    this.movedMap = new Set();
    this.mapGone = new Set();
    this.view = {
      panel: '',
      unitEra: null,
      units: { group: 'all', faction: '', search: '', singles: false },
      objects: { group: 'all', faction: '', search: '' },
      stats: { search: '', object: null, trail: [], filter: '' },
      count: 1
    };
    this.armed = null;
    this.shiftHeld = false;
    this.swallowUp = false;
    // An object being moved: { ref, from: its pose before, turn }.
    this.moving = null;
    this.stats = new SandboxStats();
    this.statsReady = this.stats.load().catch(e => console.warn('sandbox stats', e));
    this.build();
    this.listen();
    this.sweep = setInterval(() => this.sweepTeams(), SWEEP_SECONDS * 1000);
    const saved = game.setup.restore?.battle?.sandbox;
    if (saved) this.restoreState(saved, game.loadedSave?.refs).catch(error => console.warn('sandbox restore', error));
  }

  // ---- saving -----------------------------------------------------------------------------------------------------

  // The setup a save starts the battle with again: a sandbox setup, with each team in the colour it has now. You are
  // the watching player in it; the team you played is taken over again from the sandbox state.
  setupForSave(players) {
    const sandbox = this.game.setup.sandbox;
    return {
      preBuilt: false,
      spaceWorker: false,
      sandbox: { teams: sandbox.teams, active: sandbox.active, observer: sandbox.observer },
      players: players.map((player, index) => ({
        ...player,
        ...(this.observer >= 0 ? { human: index === this.observer } : {}),
        ...(index < this.world.teamCount ? { color: this.world.teamInfo(index).color } : {}),
        auto: false
      }))
    };
  }

  // What the battle save does not hold: the teams in play and their switches, the team you play, fog, what was placed
  // from the panels (props and structures the battle save leaves out are placed again) and map objects moved or
  // removed. refOf names a unit the battle save holds (space).
  saveState(refOf) {
    const world = this.world;
    const placed = [];
    for (const { entity, row } of this.placed) {
      if ((row.group !== 'structure' && row.group !== 'prop') || !row.type || !world.objectAlive(entity)) continue;
      const kept = { type: row.type.name, group: row.group, label: row.label };
      const ref = world.mode === 'space' ? refOf?.(entity) : null;
      if (ref) {
        placed.push({ ...kept, ref });
        continue;
      }
      const pose = world.objectPose(entity);
      if (pose) placed.push({ ...kept, team: row.group === 'prop' ? -1 : world.teamOfEntity(entity), x: round(pose.x), y: round(pose.y), turn: +pose.turn.toFixed(4) });
    }
    const moved = [];
    for (const ref of this.movedMap) {
      const index = world.mapIndexOf(ref),
        pose = world.objectAlive(ref) ? world.objectPose(ref) : null;
      if (index >= 0 && pose) moved.push({ m: index, x: round(pose.x), y: round(pose.y), turn: +pose.turn.toFixed(4) });
    }
    return {
      active: this.activeTeams(),
      numbers: [...this.numbers],
      calm: [...this.calm],
      commanders: [...this.commanders],
      shielded: [...this.shielded],
      controlled: world.controlled(),
      team: this.team,
      fog: this.fogWanted,
      placed,
      moved,
      gone: [...this.mapGone]
    };
  }

  async restoreState(state, refs) {
    const world = this.world,
      teams = [...Array(world.teamCount).keys()];
    const known = list => (Array.isArray(list) ? list.filter(index => teams.includes(index)) : []);
    if (known(state.active).length) this.active = new Set(known(state.active));
    this.numbers = new Map((Array.isArray(state.numbers) ? state.numbers : []).filter(([index]) => this.active.has(index)));
    for (const index of this.active)
      if (!this.numbers.has(index)) {
        const taken = new Set(this.numbers.values());
        let number = 1;
        while (taken.has(number)) number++;
        this.numbers.set(index, number);
      }
    const calm = known(state.calm);
    for (const index of teams) this.setCalm(index, calm.includes(index));
    this.shielded = new Set(known(state.shielded).filter(index => this.active.has(index)));
    this.fogWanted = !!state.fog;
    if (state.controlled !== this.observer && this.active.has(state.controlled)) this.takeOver(state.controlled);
    else this.applyFog();
    if (this.active.has(state.team)) this.team = state.team;
    for (const index of known(state.commanders)) if (this.active.has(index)) this.setCommander(index, true);
    for (const index of Array.isArray(state.gone) ? state.gone : []) {
      const ref = world.mapObject(index);
      if (ref) world.removeObject(ref);
      this.mapGone.add(index);
    }
    for (const move of Array.isArray(state.moved) ? state.moved : []) {
      const ref = world.mapObject(move.m);
      if (!ref) continue;
      await world.dragObject(ref, move.x, move.y, move.turn || 0, true);
      this.movedMap.add(ref);
    }
    const placed = (Array.isArray(state.placed) ? state.placed : []).flatMap(kept => {
      const type = db.type(kept.type);
      return type ? [{ kept, row: { type, name: type.name, group: kept.group, label: kept.label || labelOf(type) } }] : [];
    });
    // what the battle save brought back is found at once; what it leaves out is placed again after
    for (const { kept, row } of placed) {
      const entity = kept.ref ? refs?.get(kept.ref) : null;
      if (entity && world.objectAlive(entity)) this.placed.push({ entity, row });
    }
    for (const { kept, row } of placed) {
      if (kept.ref) continue;
      try {
        const made = await world.spawn(row, kept.team ?? -1, kept.x, kept.y, kept.turn || 0);
        for (const entity of made) this.placed.push({ entity, row });
      } catch (error) {
        console.warn('sandbox restore place', kept.type, error);
      }
    }
    this.sweepTeams();
    this.showTeam();
    this.updatePlacingNote();
    this.render();
  }

  // Whether the computer commander of the team holding this player (space) or side (land) is switched off.
  commanderIdle(who) {
    return !this.commanders.has(this.world.teamOf(who));
  }

  dispose() {
    this.preview.dispose();
    clearInterval(this.sweep);
    this.disarm();
    for (const [target, type, handler, capture] of this.handlers) target.removeEventListener(type, handler, capture);
    this.cancelMove();
    this.root.remove();
    this.placingNote.remove();
    this.menu.remove();
    this.stats.restoreGameValues();
  }

  // ---- layout ---------------------------------------------------------------------------------------------------

  build() {
    const root = (this.root = element('div'));
    root.id = 'sandboxHud';
    const rail = (this.rail = element('div', 'sb-rail'));
    this.railTeam = element('div', 'sb-rail-team');
    this.railTeam.title = 'The team new units are placed for';
    rail.appendChild(this.railTeam);
    const tools = [
      ['units', 'Place units'],
      ['objects', 'Structures & props'],
      ['teams', 'Teams'],
      ['selection', 'Selected units'],
      ['stats', 'Stat editor'],
      ['battle', 'Battle controls']
    ];
    this.toolButtons = new Map();
    tools.forEach(([key, tip], index) => {
      if (index === 4) rail.appendChild(element('hr'));
      const tool = element('button', 'sb-tool');
      tool.type = 'button';
      tool.dataset.tip = tip;
      tool.innerHTML = `<svg viewBox="0 0 24 24">${ICONS[key]}</svg>`;
      tool.onclick = () => this.open(this.view.panel === key ? '' : key);
      rail.appendChild(tool);
      this.toolButtons.set(key, tool);
    });
    this.pane = element('div', 'sb-pane');
    this.pane.hidden = true;
    root.append(rail, this.pane);
    this.placingNote = element('div');
    this.placingNote.id = 'sandboxPlacing';
    this.placingNote.hidden = true;
    this.menu = element('div');
    this.menu.id = 'sandboxMenu';
    this.menu.hidden = true;
    for (const type of ['keydown', 'keyup']) this.menu.addEventListener(type, event => event.stopPropagation());
    document.body.append(root, this.placingNote, this.menu);
    this.showTeam();
  }

  listen() {
    this.handlers = [];
    const on = (target, type, handler, capture = false) => {
      target.addEventListener(type, handler, capture);
      this.handlers.push([target, type, handler, capture]);
    };
    // Typing in a panel must not reach the battle's hot keys.
    for (const type of ['keydown', 'keyup']) on(this.root, type, event => event.stopPropagation());
    on(window, 'mousedown', event => this.moveClick(event) || this.objectMenu(event) || this.clickSelect(event), true);
    on(window, 'mousemove', event => this.moveDrag(event));
    on(
      window,
      'wheel',
      event => {
        if (!this.moving) return;
        event.preventDefault();
        event.stopPropagation();
        this.moving.turn += Math.sign(event.deltaY) * (Math.PI / 12);
        this.moveDrag(event);
      },
      { capture: true, passive: false }
    );
    on(
      window,
      'mouseup',
      event => {
        if (!this.swallowUp) return;
        this.swallowUp = false;
        event.stopPropagation();
      },
      true
    );
    // Shift held while clicking keeps placing, as when calling in reinforcements.
    for (const type of ['keydown', 'keyup']) on(window, type, event => (this.shiftHeld = event.shiftKey), true);
    on(
      window,
      'keydown',
      event => {
        if (event.code !== 'Escape') return;
        if (this.moving) this.cancelMove();
        else if (!this.menu.hidden) this.closeMenu();
        else if (this.armed) this.disarm();
        else if (this.view.panel) this.open('');
        else return;
        event.stopPropagation();
        event.preventDefault();
      },
      true
    );
  }

  open(panel) {
    this.view.panel = panel;
    for (const [key, tool] of this.toolButtons) tool.classList.toggle('sb-on', key === panel);
    this.root.classList.toggle('sb-open', !!panel);
    this.pane.hidden = !panel;
    this.pane.classList.toggle('sb-wide-pane', panel === 'stats');
    if (panel) playSound(this.game, 'GUI_Generic_Button_Select');
    this.render();
  }

  render() {
    this.preview.hide();
    const panel = this.view.panel;
    this.pane.textContent = '';
    if (!panel) return;
    const titles = {
      units: 'Place units',
      objects: 'Structures & props',
      teams: 'Teams',
      selection: 'Selected units',
      stats: 'Stat editor',
      battle: 'Battle controls'
    };
    const head = element('div', 'sb-pane-head');
    const close = element('button', 'sb-close', '×');
    close.type = 'button';
    close.title = 'Close (Esc)';
    close.onclick = () => this.open('');
    head.append(element('h2', 'sb-h2', titles[panel]), close);
    this.pane.appendChild(head);
    if (panel === 'units') this.renderCatalogue('units', SANDBOX_UNIT_GROUPS[this.world.mode]);
    else if (panel === 'objects') this.renderCatalogue('objects', SANDBOX_OBJECT_GROUPS[this.world.mode]);
    else if (panel === 'teams') this.renderTeams();
    else if (panel === 'selection') this.renderSelection();
    else if (panel === 'stats') this.renderStats();
    else if (panel === 'battle') this.renderBattle();
  }

  showTeam() {
    const team = this.teamInfo(this.team);
    this.railTeam.style.setProperty('--team', team.color);
    this.railTeam.title = `Placing for ${team.label}`;
  }

  activeTeams() {
    return [...this.active].sort((a, b) => (this.numbers?.get(a) ?? a) - (this.numbers?.get(b) ?? b));
  }

  teamInfo(index) {
    return { ...this.world.teamInfo(index), label: `Team ${this.numbers.get(index) ?? index + 1}` };
  }

  // The battle's AI scripts (the free store and AI plans) leave a team alone while its commander is off.
  hookScripts() {
    const host = this.game.scripts?.host || this.game.scripts;
    if (host && host.commanderIdle === undefined) host.commanderIdle = who => !!who && this.commanderIdle(who);
  }

  teamChips(onPick) {
    const chips = element('div', 'sb-chips');
    for (const index of this.activeTeams()) {
      const info = this.teamInfo(index);
      const chip = button(index === this.team ? 'sb-on' : '', info.label, () => {
        this.team = index;
        this.showTeam();
        onPick?.();
        this.render();
      });
      chip.style.borderLeft = `4px solid ${info.color}`;
      chips.appendChild(chip);
    }
    return chips;
  }

  // ---- the unit and object lists ----------------------------------------------------------------------------------

  renderCatalogue(kind, groups) {
    const filters = this.view[kind];
    const keys = new Set(groups.map(group => group.key));
    const rows = sandboxCatalogue(this.world.mode, { singles: kind === 'units' && filters.singles }).filter(row => keys.has(row.group));

    const searchRow = element('div', 'sb-row');
    const search = element('input', 'sb-input');
    search.placeholder = 'Search by name';
    search.value = filters.search;
    const faction = element('select', 'sb-select');
    const any = element('option', '', 'All factions');
    any.value = '';
    faction.appendChild(any);
    for (const entry of catalogueFactions(rows)) {
      const option = element('option', '', entry.label);
      option.value = entry.name;
      faction.appendChild(option);
    }
    faction.value = filters.faction;
    searchRow.append(search, faction);

    const groupChips = element('div', 'sb-chips');
    for (const group of [{ key: 'all', label: 'All' }, ...groups])
      groupChips.appendChild(
        button(filters.group === group.key ? 'sb-on' : '', group.label, () => {
          filters.group = group.key;
          this.render();
        })
      );

    const countRow = element('div', 'sb-row');
    countRow.style.justifyContent = 'space-between';
    const counts = element('div', 'sb-chips');
    counts.title = 'How many to place with each click (Shift + click places one)';
    for (const count of COUNTS)
      counts.appendChild(
        button(this.view.count === count ? 'sb-on' : '', '×' + count, () => {
          this.view.count = count;
          if (this.armed) this.arm(this.armed.row);
          this.render();
        })
      );
    countRow.append(this.teamChips(() => this.updatePlacingNote()), counts);
    if (kind === 'units' && this.world.mode === 'land')
      groupChips.appendChild(
        toggle('Single soldiers', filters.singles, on => {
          filters.singles = on;
          this.render();
        })
      );

    const list = element('div', 'sb-list sb-scroll');
    const fill = () => {
      this.preview.hide();
      list.textContent = '';
      const words = filters.search.toLowerCase();
      const shown = rows.filter(
        row =>
          (filters.group === 'all' || row.group === filters.group) &&
          (!filters.faction || row.factions.includes(filters.faction)) &&
          (!words || row.label.toLowerCase().includes(words) || row.name.toLowerCase().includes(words))
      );
      for (const row of shown.slice(0, LIST_LIMIT)) list.appendChild(this.catalogueItem(row));
      if (shown.length > LIST_LIMIT) list.appendChild(element('div', 'sb-empty', `${shown.length - LIST_LIMIT} more — narrow the search`));
      if (!shown.length) list.appendChild(element('div', 'sb-empty', 'Nothing matches.'));
    };
    search.oninput = () => {
      filters.search = search.value.trim();
      fill();
    };
    faction.onchange = () => {
      filters.faction = faction.value;
      fill();
    };
    fill();
    this.pane.append(countRow);
    if (kind === 'units')
      this.pane.appendChild(eraSelector('sb-select', this.view.unitEra, value => {
        this.view.unitEra = value;
        this.preview.refresh?.();
        this.updatePlacingNote();
      }, 'sandbox'));
    this.pane.append(searchRow, groupChips, list);
    if (kind === 'objects') this.renderPlacedObjects();
    if (kind === this.view.panel && document.activeElement === document.body) search.focus({ preventScroll: true });
  }

  // What was placed from this panel, to find, move or remove again. Map props and structures are reached with a right
  // click on them.
  renderPlacedObjects() {
    const placed = this.placed.filter(({ entity, row }) => (row.group === 'structure' || row.group === 'prop') && this.world.objectAlive(entity));
    this.pane.appendChild(element('div', 'sb-section', `Placed (${placed.length})`));
    const list = element('div', 'sb-list sb-scroll');
    list.style.cssText = 'min-height:0;max-height:160px;flex:none';
    if (!placed.length) list.appendChild(element('div', 'sb-hint', 'Nothing placed yet. Right click any prop or structure on the battlefield to move or remove it.'));
    for (const { entity, row } of placed) {
      const line = element('div', 'sb-placed');
      const small = (label, run, className = '') => button(className, label, run);
      line.append(
        element('span', '', row.label),
        small('Find', () => {
          const pose = this.world.objectPose(entity);
          if (pose) this.world.focus(pose.x, pose.y);
        }),
        small('Move', () => this.startMove(entity)),
        small('Remove', () => this.removeObject(entity), 'sb-danger')
      );
      list.appendChild(line);
    }
    this.pane.appendChild(list);
  }

  catalogueItem(row) {
    const item = element('button', 'sb-item' + (this.armed?.row === row ? ' sb-on' : ''));
    item.type = 'button';
    const icon = element('div', 'sb-icon');
    const url = row.icon ? iconUrl(row.icon) : '';
    if (url) icon.style.backgroundImage = `url(${url})`;
    else icon.textContent = row.label.slice(0, 2).toUpperCase();
    const text = element('div', 'sb-item-text');
    const factions = row.factions.map(factionLabel).join(', ');
    text.append(element('b', '', row.label), element('small', '', factions ? `${row.name} · ${factions}` : row.name));
    item.append(icon, text);
    item.title = row.name;
    if (this.world.mode === 'space' && this.view.panel === 'units') {
      this.preview.bind(item, () => ({
        label: row.label,
        ships: isCompanyType(row.type) ? companySpaceUnits(row.type) : [row.type],
        player: this.game.world.players.find(player => player.id === this.team) ?? this.game.world.neutral,
        era: this.view.unitEra ?? this.game.world.battleEra,
        enabled: this.game.world.carrierFighters
      }));
    }
    item.onclick = () => {
      if (this.armed?.row === row) this.disarm();
      else this.arm(row);
      this.render();
    };
    return item;
  }

  // ---- placing ----------------------------------------------------------------------------------------------------

  // Placing goes through the battle's own reinforcement placement: ghosts on the ground, a formation for several,
  // the wheel to turn them and a press-and-drag to stretch them into a line. Each click places; it stays on until
  // a right click or Esc.
  arm(row) {
    this.armed = { row };
    const types = Array.from({ length: this.view.count }, () => row.type);
    this.world.startPlacing(types, (spots, facing) => {
      this.placeSpots(row, spots, facing);
      if (!this.shiftHeld) queueMicrotask(() => this.disarm());
      return this.shiftHeld;
    });
    this.updatePlacingNote();
    playSound(this.game, 'GUI_Generic_Button_Select');
  }

  disarm() {
    if (!this.armed) return;
    this.armed = null;
    this.world.stopPlacing();
    this.placingNote.hidden = true;
    if (this.view.panel === 'units' || this.view.panel === 'objects') this.render();
  }

  updatePlacingNote() {
    if (!this.armed) return;
    const { row } = this.armed,
      prop = row.group === 'prop';
    this.placingNote.innerHTML = '';
    this.placingNote.append(
      'Click to place ',
      Object.assign(element('b'), { textContent: (this.view.count > 1 ? this.view.count + ' × ' : '') + row.label }),
      !prop && this.view.panel === 'units' && this.view.unitEra !== null ? ' · Era ' + this.view.unitEra : '',
      prop ? '' : ' for ',
      prop ? '' : Object.assign(element('b'), { textContent: this.teamInfo(this.team).label }),
      ' · drag for a line, wheel to turn · hold Shift to place more · right click or Esc to cancel'
    );
    this.placingNote.hidden = false;
  }

  async placeSpots(row, spots, facing) {
    const team = row.group === 'prop' ? -1 : this.team;
    const unitEra = this.view.panel === 'units' ? this.view.unitEra : null;
    for (const spot of spots) {
      try {
        const made = await this.world.spawn(row, team, spot.x, spot.y, facing, unitEra);
        for (const entity of made) this.placed.push({ entity, row });
      } catch (error) {
        console.warn('sandbox place', row.name, error);
        this.game.message?.(`${row.label} could not be placed`, 'bad');
        return;
      }
    }
    this.sweepTeams();
  }

  async place(row, at, count, unitEra) {
    const team = row.group === 'prop' ? -1 : this.team,
      center = this.world.center(),
      heading = Math.atan2(center.y - at.y, center.x - at.x);
    const spacing = this.world.mode === 'space' ? (row.group === 'fighter' ? 90 : 260) : row.group === 'infantry' ? 70 : 110;
    const columns = Math.ceil(Math.sqrt(count));
    for (let i = 0; i < count; i++) {
      const across = (i % columns) - (columns - 1) / 2,
        back = Math.floor(i / columns),
        x = at.x + Math.cos(heading + Math.PI / 2) * across * spacing - Math.cos(heading) * back * spacing,
        y = at.y + Math.sin(heading + Math.PI / 2) * across * spacing - Math.sin(heading) * back * spacing;
      try {
        const made = await this.world.spawn(row, team, x, y, heading, unitEra);
        for (const entity of made) this.placed.push({ entity, row });
      } catch (error) {
        console.warn('sandbox place', row.name, error);
        this.game.message?.(`${row.label} could not be placed`, 'bad');
        return;
      }
    }
    this.sweepTeams();
    playSound(this.game, 'GUI_Generic_Button_Select');
  }

  // ---- teams ------------------------------------------------------------------------------------------------------

  renderTeams() {
    const controlled = this.world.controlled();
    this.pane.appendChild(
      element(
        'div',
        'sb-hint',
        this.playing()
          ? `You play ${this.teamInfo(controlled).label}. Units of other teams can still be clicked to look at them.`
          : 'You are watching. Click any unit to look at it; Play as a team to give it orders.'
      )
    );
    for (const index of this.activeTeams()) {
      const info = this.teamInfo(index);
      const card = element('div', 'sb-team-card' + (index === this.team ? ' sb-on' : ''));
      card.style.setProperty('--team', info.color);
      const name = element('div', 'sb-team-name');
      const label = element('span');
      const swatch = element('span', 'sb-swatch');
      swatch.style.cssText = `display:inline-block;vertical-align:middle;margin-right:8px;background:${info.color}`;
      label.append(swatch, info.label);
      const right = element('span', 'sb-row');
      right.append(element('small', '', `${factionLabel(info.faction)} · ${this.world.count(index)} units`), this.removeTeamButton(index));
      name.append(label, right);
      const actions = element('div', 'sb-row');
      actions.append(
        button(index === this.team ? 'sb-on' : '', 'Place for', () => {
          this.team = index;
          this.showTeam();
          this.updatePlacingNote();
          this.render();
        }),
        index === controlled ? button('sb-on', 'Stop playing', () => this.release(), 'Watch again; the team keeps its units') : button('', 'Play as', () => this.takeOver(index)),
        button('sb-danger', 'Clear', () => {
          this.world.clearTeam(index);
          this.render();
        })
      );
      const options = element('div', 'sb-grid2');
      options.append(
        toggle('AI commander', this.commanders.has(index), on => {
          this.setCommander(index, on);
          this.render();
        }),
        toggle('Engages on its own', !this.calm.has(index), on => {
          this.setCalm(index, !on);
        }),
        toggle('Invulnerable', this.shielded.has(index), on => {
          if (on) this.shielded.add(index);
          else this.shielded.delete(index);
          this.world.setInvulnerable(index, on);
        })
      );
      card.append(name, actions, options);
      this.pane.appendChild(card);
    }
    this.renderAddTeam();
    this.pane.appendChild(
      element(
        'div',
        'sb-hint',
        'The computer commander gives the team orders and builds as in a skirmish; it is never on for the team you play. A team that does not engage on its own only fires at what it is ordered to attack.'
      )
    );
  }

  playing() {
    return this.world.controlled() !== this.observer;
  }

  // Plays the team from now on: its commander goes off and new units are placed for it.
  takeOver(index) {
    if (index === this.world.controlled() || !this.active.has(index)) return;
    this.commanders.delete(index);
    this.world.control(index);
    this.team = index;
    this.afterControl();
  }

  // Back to watching: the team keeps its units and its settings, and nobody plays it.
  release() {
    if (!this.playing() || this.observer < 0) return;
    this.world.control(this.observer);
    this.afterControl();
  }

  afterControl() {
    this.applyFog();
    this.showTeam();
    this.updatePlacingNote();
    this.render();
  }

  // Fog of war is seen through the team you play; while you only watch, the whole battlefield shows.
  applyFog() {
    this.world.setFog(this.fogWanted && this.playing());
  }

  // A right click on a prop, structure or unit, the map's own included, opens a menu for it. While units of the team
  // you play are selected, a right click stays their order.
  objectMenu(event) {
    if (!this.menu.hidden && !this.menu.contains(event.target)) this.closeMenu();
    if (event.button !== 2 || this.armed || !(event.target instanceof HTMLCanvasElement)) return false;
    const mine = this.playing() && this.world.selection().some(entity => this.world.teamOfEntity(entity) === this.world.controlled());
    if (mine) return false;
    let ref = this.world.objectAt(event.clientX, event.clientY),
      unit = false;
    if (!ref) {
      const entity = this.world.entityAt(event.clientX, event.clientY);
      if (entity && this.active.has(this.world.teamOfEntity(entity))) {
        ref = entity;
        unit = true;
      }
    }
    if (!ref) return false;
    event.stopPropagation();
    event.preventDefault();
    this.swallowUp = true;
    this.showMenu(ref, event.clientX, event.clientY, unit);
    return true;
  }

  showMenu(ref, x, y, unit = false) {
    const menu = this.menu,
      type = this.world.objectType(ref);
    menu.textContent = '';
    const title = element('div', 'sb-menu-title', type ? labelOf(type) : 'Object');
    const act = (label, run, className = '') => {
      const item = element('button', 'sb-menu-item ' + className, label);
      item.type = 'button';
      item.onclick = () => {
        this.closeMenu();
        run();
      };
      return item;
    };
    if (unit) {
      const team = this.world.teamOfEntity(ref);
      title.textContent += ` · ${this.teamInfo(team).label}`;
      menu.append(
        title,
        act('Move', () => this.startMove(ref)),
        act('Heal', () => this.heal([ref])),
        act('Copy', () => this.copy([ref])),
        act('Edit stats', () => type && this.editStats(type))
      );
      for (const other of this.activeTeams())
        if (other !== team) {
          const item = act(`Give to ${this.teamInfo(other).label}`, () => this.give([ref], other));
          item.style.borderLeft = `3px solid ${this.teamInfo(other).color}`;
          menu.appendChild(item);
        }
      menu.append(act('Destroy', () => this.world.destroy(ref), 'sb-menu-danger'), act('Remove', () => this.removeObject(ref), 'sb-menu-danger'));
    } else
      menu.append(
        title,
        act('Move', () => this.startMove(ref)),
        act('Turn', () => this.turnObject(ref, Math.PI / 4)),
        act('Remove', () => this.removeObject(ref), 'sb-menu-danger')
      );
    menu.hidden = false;
    const box = menu.getBoundingClientRect();
    menu.style.left = Math.min(x, innerWidth - box.width - 8) + 'px';
    menu.style.top = Math.min(y, innerHeight - box.height - 8) + 'px';
  }

  closeMenu() {
    this.menu.hidden = true;
  }

  removeObject(ref) {
    const index = this.world.mapIndexOf(ref);
    if (index >= 0) this.mapGone.add(index);
    this.movedMap.delete(ref);
    this.world.removeObject(ref);
    this.placed = this.placed.filter(entry => entry.entity !== ref);
    if (this.view.panel === 'objects') this.render();
  }

  async turnObject(ref, by) {
    const pose = this.world.objectPose(ref);
    if (!pose) return;
    if (this.world.mapIndexOf(ref) >= 0) this.movedMap.add(ref);
    await this.world.dragObject(ref, pose.x, pose.y, pose.turn + by, true);
  }

  startMove(ref) {
    this.disarm();
    const from = this.world.objectPose(ref);
    if (!from) return;
    this.moving = { ref, from, turn: from.turn };
    const type = this.world.objectType(ref);
    this.placingNote.innerHTML = '';
    this.placingNote.append(
      'Moving ',
      Object.assign(element('b'), { textContent: type ? labelOf(type) : 'object' }),
      ' · click to put it down, wheel to turn · right click or Esc to cancel'
    );
    this.placingNote.hidden = false;
  }

  moveDrag(event) {
    if (!this.moving) return;
    const at = this.world.groundAt(event.clientX, event.clientY);
    if (at) {
      this.moving.at = at;
      this.world.dragObject(this.moving.ref, at.x, at.y, this.moving.turn, false);
    }
  }

  // While moving, a left click on the battlefield puts the object down and a right click puts it back.
  moveClick(event) {
    if (!this.moving || !(event.target instanceof HTMLCanvasElement)) return false;
    event.stopPropagation();
    event.preventDefault();
    this.swallowUp = true;
    if (event.button === 0) this.endMove();
    else if (event.button === 2) this.cancelMove();
    return true;
  }

  endMove() {
    const move = this.moving;
    if (!move) return;
    this.moving = null;
    this.placingNote.hidden = true;
    const at = move.at || move.from;
    if (this.world.mapIndexOf(move.ref) >= 0) this.movedMap.add(move.ref);
    this.world.dragObject(move.ref, at.x, at.y, move.turn, true);
    if (this.view.panel === 'objects') this.render();
  }

  cancelMove() {
    const move = this.moving;
    if (!move) return;
    this.moving = null;
    this.placingNote.hidden = true;
    this.world.dragObject(move.ref, move.from.x, move.from.y, move.from.turn, true);
  }

  // A left click on a unit of a team you do not play selects it for the Selected units panel (heal, give, stats...).
  // Orders go only to the team you play, so to command it take it over in the Teams panel.
  clickSelect(event) {
    if (event.button !== 0 || this.armed || !(event.target instanceof HTMLCanvasElement)) return;
    const entity = this.world.entityAt(event.clientX, event.clientY),
      team = entity ? this.world.teamOfEntity(entity) : -1;
    if (team < 0 || team === this.world.controlled() || !this.active.has(team)) return;
    event.stopPropagation();
    event.preventDefault();
    this.swallowUp = true;
    this.game.ui.select([entity], event.shiftKey);
    if (this.view.panel === 'selection') this.render();
  }

  removeTeamButton(index) {
    const remove = element('button', 'sb-close', '×');
    remove.type = 'button';
    remove.title = 'Remove the team and all its units from the battle';
    remove.onclick = () => this.removeTeam(index);
    remove.disabled = this.active.size <= 1;
    return remove;
  }

  // Adding a team switches on a free slot, with the faction and colour picked here.
  renderAddTeam() {
    const free = [...Array(this.world.teamCount).keys()].filter(index => !this.active.has(index));
    const box = element('div', 'sb-team-card sb-add-team');
    box.appendChild(element('div', 'sb-label', 'Add a team'));
    if (!free.length) {
      box.appendChild(element('div', 'sb-hint', `All ${this.world.teamCount} teams are in the battle.`));
      this.pane.appendChild(box);
      return;
    }
    const pick = (this.addTeamPick ||= { slot: free[0], color: null });
    if (!free.includes(pick.slot)) pick.slot = free[0];
    const faction = element('select', 'sb-select');
    const seen = new Set();
    for (const index of free) {
      const name = this.teamInfo(index).faction;
      if (seen.has(name)) continue;
      seen.add(name);
      const option = element('option', '', factionLabel(name));
      option.value = String(index);
      faction.appendChild(option);
    }
    const pickedFaction = this.teamInfo(pick.slot).faction;
    faction.value = String(free.find(index => this.teamInfo(index).faction === pickedFaction));
    faction.onchange = () => {
      pick.slot = +faction.value;
    };
    const taken = new Set(this.activeTeams().map(index => this.teamInfo(index).color.toLowerCase()));
    const colors = TEAM_COLORS.filter(color => !taken.has(color.toLowerCase()));
    if (!colors.includes(pick.color)) pick.color = colors[0] || this.teamInfo(pick.slot).color;
    const swatches = element('div', 'sb-swatches');
    for (const color of colors) {
      const swatch = element('button', 'sb-swatch' + (color === pick.color ? ' sb-on' : ''));
      swatch.type = 'button';
      swatch.style.background = color;
      swatch.title = 'Team colour';
      swatch.onclick = () => {
        pick.color = color;
        this.render();
      };
      swatches.appendChild(swatch);
    }
    const row = element('div', 'sb-row');
    row.append(
      faction,
      button('', 'Add team', () => {
        this.addTeam(pick.slot, pick.color);
        this.addTeamPick = null;
      })
    );
    box.append(row, swatches);
    this.pane.appendChild(box);
  }

  addTeam(index, color) {
    if (color) this.world.setColor(index, color);
    const taken = new Set(this.numbers.values());
    let number = 1;
    while (taken.has(number)) number++;
    this.numbers.set(index, number);
    this.active.add(index);
    this.team = index;
    this.showTeam();
    this.render();
  }

  removeTeam(index) {
    if (this.active.size <= 1 || !this.active.has(index)) return;
    this.world.clearTeam(index);
    this.setCommander(index, false);
    this.setCalm(index, false);
    this.shielded.delete(index);
    this.active.delete(index);
    this.numbers.delete(index);
    if (this.world.controlled() === index) {
      if (this.observer >= 0) this.world.control(this.observer);
      else this.world.control(this.activeTeams()[0]);
      this.applyFog();
    }
    if (this.team === index) this.team = this.playing() ? this.world.controlled() : this.activeTeams()[0];
    this.showTeam();
    this.updatePlacingNote();
    this.render();
  }

  setCommander(index, on) {
    if (on && index === this.world.controlled()) {
      this.game.message?.('The team you play has no computer commander', 'bad');
      return;
    }
    if (on) {
      this.commanders.add(index);
      this.world.ensureCommander(index);
    } else if (this.commanders.delete(index)) this.world.stopTeam(index);
  }

  setCalm(index, on) {
    if (on) this.calm.add(index);
    else this.calm.delete(index);
    this.world.setCalm(index, on);
    if (on) this.world.dropTargets(index);
  }

  // New units of an invulnerable team are made invulnerable too.
  sweepTeams() {
    this.hookScripts();
    this.world.tintSelection(owner => {
      const team = this.world.teamOf(owner);
      return this.active.has(team) ? this.world.teamColor(team) : null;
    });
    if (this.armed && !this.world.placingActive()) this.disarm();
    for (const index of this.shielded) this.world.setInvulnerable(index, true);
    if (this.view.panel === 'selection') this.refreshSelectionCount();
  }

  // ---- selection --------------------------------------------------------------------------------------------------

  refreshSelectionCount() {
    const now = this.world.selection().length;
    if (now !== this.selectionShown) this.render();
  }

  renderSelection() {
    const selection = this.world.selection();
    this.selectionShown = selection.length;
    if (!selection.length) {
      this.pane.appendChild(element('div', 'sb-empty', 'Select units on the battlefield to act on them here.'));
      return;
    }
    const kinds = new Map();
    for (const entity of selection) {
      const type = this.world.typeOf(entity);
      if (type) kinds.set(type, (kinds.get(type) || 0) + 1);
    }
    const list = element('div', 'sb-list sb-scroll');
    list.style.cssText = 'min-height:0;max-height:180px;flex:none';
    for (const [type, count] of kinds) {
      const item = element('button', 'sb-item');
      item.type = 'button';
      const icon = element('div', 'sb-icon');
      const url = iconUrl(type.str('Icon_Name'));
      if (url) icon.style.backgroundImage = `url(${url})`;
      else icon.textContent = String(count);
      const text = element('div', 'sb-item-text');
      text.append(element('b', '', `${count} × ${labelOf(type)}`), element('small', '', `${type.name} · edit stats`));
      item.append(icon, text);
      item.onclick = () => this.editStats(type);
      list.appendChild(item);
    }
    const act = (label, run, className = '') =>
      button(className, label, () => {
        run(this.world.selection());
        this.render();
      });
    const actions = element('div', 'sb-chips');
    actions.append(
      act('Heal', list => this.heal(list)),
      act('Copy', list => this.copy(list)),
      act('Destroy', list => list.forEach(entity => this.world.destroy(entity)), 'sb-danger'),
      act('Remove', list => list.forEach(entity => this.world.remove(entity)), 'sb-danger')
    );
    const give = element('div', 'sb-row');
    const to = element('select', 'sb-select');
    for (const index of this.activeTeams()) {
      const option = element('option', '', this.teamInfo(index).label);
      option.value = String(index);
      to.appendChild(option);
    }
    to.value = String(this.team);
    give.append(
      element('span', 'sb-label', 'Give to'),
      to,
      button('', 'Give', () => this.give(this.world.selection(), +to.value))
    );
    this.pane.append(element('div', 'sb-label', `${selection.length} selected`), list, actions, give);
    this.pane.appendChild(element('div', 'sb-hint', 'Remove takes units away without a death; Destroy kills them. Copy places the same units for the team you place for.'));
  }

  // The units are made again for the new team where they stand, with the health they had, so they wear its colours.
  async give(list, team) {
    const given = [];
    for (const entity of list) {
      const made = await this.world.giveTo(entity, team);
      if (!made) continue;
      given.push(made);
      for (const entry of this.placed) if (entry.entity === entity) entry.entity = made;
    }
    if (given.length) this.game.ui.select(given);
    this.sweepTeams();
    this.render();
  }

  // Heals to full; a unit made again for it takes the old one's place in the selection and the placed list.
  async heal(list) {
    const selected = new Set(this.world.selection());
    const now = [];
    for (const entity of list) {
      const healed = await this.world.heal(entity);
      if (healed !== entity) for (const entry of this.placed) if (entry.entity === entity) entry.entity = healed;
      if (selected.has(entity)) now.push(healed);
    }
    if (now.length) this.game.ui.select(now);
  }

  async copy(list) {
    for (const entity of list) {
      const type = this.world.typeOf(entity),
        at = this.world.positionOf(entity);
      if (!type || !at) continue;
      const row = sandboxCatalogue(this.world.mode, { singles: true }).find(candidate => candidate.type === type) || {
        type,
        name: type.name,
        label: labelOf(type),
        group: 'unit'
      };
      await this.place(row, { x: at.x + 120, y: at.y + 120 }, 1, entity.unitEra);
    }
  }

  // ---- stat editor ------------------------------------------------------------------------------------------------

  editStats(object) {
    this.view.stats.object = object;
    this.view.stats.trail = [object];
    this.view.stats.filter = '';
    this.open('stats');
  }

  renderStats() {
    const state = this.view.stats;
    const label = element('div', 'sb-hint');
    const describe = () => {
      label.textContent = `Saved for ${this.stats.contentLabel || 'this game'} · used only in the sandbox`;
    };
    describe();
    this.statsReady.then(describe);
    this.pane.appendChild(label);
    if (!state.object) this.renderStatPicker();
    else this.renderStatObject(state.object);
    this.renderStatFooter();
  }

  renderStatPicker() {
    const state = this.view.stats;
    const row = element('div', 'sb-row');
    const search = element('input', 'sb-input');
    search.placeholder = 'Find a unit, structure, projectile or hard point';
    search.value = state.search;
    row.appendChild(search);
    const selected = this.world.selection().map(entity => this.world.typeOf(entity)).filter(Boolean);
    if (selected.length) row.appendChild(button('', 'Selected', () => this.editStats(selected[0])));
    const list = element('div', 'sb-list sb-scroll');
    const fill = () => {
      list.textContent = '';
      const words = state.search.toLowerCase();
      if (words.length < 2) {
        const changed = this.stats.changedObjects();
        if (!changed.length) list.appendChild(element('div', 'sb-empty', 'Type at least two letters, or select a unit and press Selected.'));
        for (const object of changed) list.appendChild(this.statItem(object, 'changed'));
        return;
      }
      const matches = [];
      for (const group of [db.types, db.hardpoints])
        for (const object of group.values()) {
          if (matches.length >= LIST_LIMIT) break;
          const text = labelOf(object).toLowerCase();
          if (object.name.toLowerCase().includes(words) || text.includes(words)) matches.push(object);
        }
      for (const object of matches) list.appendChild(this.statItem(object));
      if (!matches.length) list.appendChild(element('div', 'sb-empty', 'Nothing matches.'));
    };
    search.oninput = () => {
      state.search = search.value.trim();
      fill();
    };
    fill();
    this.pane.append(row, list);
  }

  statItem(object, note = '') {
    const item = element('button', 'sb-item');
    item.type = 'button';
    const icon = element('div', 'sb-icon');
    const url = iconUrl(object.str('Icon_Name'));
    if (url) icon.style.backgroundImage = `url(${url})`;
    else icon.textContent = object.tag.slice(0, 2).toUpperCase();
    const text = element('div', 'sb-item-text');
    text.append(element('b', '', labelOf(object)), element('small', '', `${object.name} · ${object.tag}${note ? ' · ' + note : ''}`));
    item.append(icon, text);
    item.onclick = () => this.editStats(object);
    return item;
  }

  renderStatObject(object) {
    const state = this.view.stats;
    const crumbs = element('div', 'sb-crumbs');
    const all = element('button', '', 'All');
    all.type = 'button';
    all.onclick = () => {
      state.object = null;
      state.trail = [];
      this.render();
    };
    crumbs.appendChild(all);
    state.trail.forEach((step, index) => {
      crumbs.append(' › ');
      const link = element('button', '', labelOf(step));
      link.type = 'button';
      link.onclick = () => {
        state.trail = state.trail.slice(0, index + 1);
        state.object = step;
        this.render();
      };
      crumbs.appendChild(link);
    });
    const title = element('div', 'sb-item-text');
    title.append(element('b', '', labelOf(object)), element('small', '', `${object.name} · ${object.tag}`));

    const fields = fieldsOf(object);
    const scroll = element('div');
    const main = new Set(MAIN_FIELDS.map(field => field.toLowerCase()));
    const mainRows = fields.filter(([field]) => main.has(field.toLowerCase()));
    mainRows.sort((a, b) => MAIN_FIELDS.findIndex(f => f.toLowerCase() === a[0].toLowerCase()) - MAIN_FIELDS.findIndex(f => f.toLowerCase() === b[0].toLowerCase()));
    if (mainRows.length) {
      scroll.appendChild(element('div', 'sb-section', 'Main values'));
      for (const [field, text] of mainRows) scroll.appendChild(this.statRow(object, field, text));
    }
    const links = linksOf(object);
    if (links.length) {
      scroll.appendChild(element('div', 'sb-section', 'Weapons and parts'));
      const box = element('div', 'sb-links');
      for (const target of links)
        box.appendChild(
          button('', labelOf(target) === target.name.replace(/_/g, ' ') ? target.name : `${labelOf(target)} (${target.name})`, () => {
            state.trail.push(target);
            state.object = target;
            state.filter = '';
            this.render();
          })
        );
      scroll.appendChild(box);
    }
    scroll.appendChild(element('div', 'sb-section', 'All values'));
    const filter = element('input', 'sb-input');
    filter.placeholder = 'Filter values';
    filter.value = state.filter;
    filter.style.margin = '4px 0';
    scroll.appendChild(filter);
    const rest = element('div');
    const fillRest = () => {
      rest.textContent = '';
      const words = state.filter.toLowerCase();
      for (const [field, text] of fields) {
        if (main.has(field.toLowerCase()) || (words && !field.toLowerCase().includes(words))) continue;
        if (String(text).length > 60) continue;
        rest.appendChild(this.statRow(object, field, text));
      }
    };
    filter.oninput = () => {
      state.filter = filter.value.trim();
      fillRest();
    };
    fillRest();
    scroll.appendChild(rest);

    const existing = this.world.unitsOfType(object);
    const actions = element('div', 'sb-chips');
    actions.append(
      button('', existing.length ? `Respawn ${existing.length} on the field` : 'None on the field', () => this.respawn(object), 'Replace the units of this type with new ones that use the changed values'),
      button('sb-danger', 'Reset this', () => {
        this.stats.resetObject(object);
        this.render();
      })
    );
    actions.firstChild.disabled = !existing.length;
    this.pane.append(crumbs, title, scroll, actions);
  }

  statRow(object, field, text) {
    const row = element('div', 'sb-stat' + (this.stats.changed(object, field) ? ' sb-changed' : ''));
    const name = element('span', '', field.replace(/_/g, ' '));
    name.title = field + (this.stats.changed(object, field) ? `\nGame value: ${this.stats.original(object, field)}` : '');
    const input = element('input', 'sb-input');
    input.value = text;
    if (!looksNumeric(text)) input.style.textAlign = 'left';
    const commit = () => {
      const value = input.value.trim();
      if (value === String(text).trim()) return;
      this.stats.set(object, field, value);
      this.applyLive(object, field, text, value);
      this.render();
    };
    input.onchange = commit;
    input.onkeydown = event => {
      if (event.key === 'Enter') input.blur();
      if (looksNumeric(input.value) && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        input.value = String(+(+input.value + (event.key === 'ArrowUp' ? step : -step)).toFixed(4));
      }
    };
    const reset = element('button', 'sb-reset', '↺');
    reset.type = 'button';
    reset.title = 'Back to the game value';
    reset.onclick = () => {
      const original = this.stats.original(object, field);
      this.stats.reset(object, field);
      this.applyLive(object, field, text, original);
      this.render();
    };
    row.append(name, input, reset);
    return row;
  }

  // A change of health or shield points scales the units already on the field at once (the game's own multipliers
  // stay on top); everything else takes effect from the next spawn, which Respawn brings about.
  applyLive(object, field, from, to) {
    const ratio = +to / +from,
      key = field.toLowerCase();
    if (!(ratio > 0) || !Number.isFinite(ratio) || (key !== 'tactical_health' && key !== 'shield_points')) return;
    for (const entity of this.world.unitsOfType(object)) this.world.scaleVitals(entity, object, key === 'shield_points' ? 'shield' : 'health', ratio);
  }

  async respawn(object) {
    const list = this.world.unitsOfType(object);
    for (const entity of list) {
      const at = this.world.positionOf(entity),
        team = this.world.teamOfEntity(entity),
        type = this.world.typeOf(entity);
      if (!at || team < 0 || !type) continue;
      this.world.remove(entity);
      await this.world.spawn({ type, name: type.name, label: labelOf(type), group: 'unit' }, team, at.x, at.y, at.heading || 0, entity.unitEra);
    }
    this.render();
  }

  renderStatFooter() {
    const changed = this.stats.changedObjects().length;
    const foot = element('div', 'sb-chips');
    foot.style.borderTop = '1px solid var(--soft-line)';
    foot.style.paddingTop = '8px';
    const exportButton = button('', 'Export XML', () => this.exportStats());
    exportButton.disabled = !changed;
    const resetAll = button('sb-danger', 'Reset all', () => {
      this.stats.resetAll();
      this.render();
    });
    resetAll.disabled = !changed;
    foot.append(element('span', 'sb-label', changed ? `${changed} changed` : 'No changes'), exportButton, resetAll);
    this.pane.appendChild(foot);
  }

  exportStats() {
    const blob = new Blob([this.stats.exportXml()], { type: 'text/xml' });
    const link = element('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'sandbox-stat-changes.xml';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  // ---- battle controls --------------------------------------------------------------------------------------------

  renderBattle() {
    const game = this.game;
    const time = element('div', 'sb-chips');
    time.appendChild(
      button(game.paused ? 'sb-on' : '', game.paused ? 'Resume' : 'Pause', () => {
        game.togglePause();
        this.render();
      })
    );
    for (const speed of SPEEDS)
      time.appendChild(
        button(game.speed === speed ? 'sb-on' : '', speed + '×', () => {
          game.setSpeed(speed);
          this.render();
        })
      );
    const everyone = [...Array(this.world.teamCount).keys()];
    const switches = element('div');
    switches.append(
      toggle('Ceasefire: nobody engages on their own', everyone.every(index => this.calm.has(index)), on => {
        for (const index of everyone) this.setCalm(index, on);
      }),
      toggle('Fog of war (for the team you play)', this.fogWanted, on => {
        this.fogWanted = on;
        this.applyFog();
      })
    );
    if (this.world.mode === 'space')
      switches.appendChild(
        toggle('Carriers launch fighters and bombers', game.world.carrierFighters, enabled => {
          game.world.carrierFighters = enabled;
        })
      );
    const field = element('div', 'sb-chips');
    field.append(
      button('', 'Heal everything', () => this.heal(this.world.everything().filter(entity => this.world.teamOfEntity(entity) >= 0))),
      button('sb-danger', 'Clear all units', () => {
        for (const index of everyone) this.world.clearTeam(index);
      }),
      button('sb-danger', 'Clear placed props', () => {
        for (const { entity, row } of this.placed) if (row.group === 'prop') this.world.remove(entity);
        this.placed = this.placed.filter(({ row }) => row.group !== 'prop');
      })
    );
    this.pane.append(
      element('div', 'sb-label', 'Time'),
      time,
      element('div', 'sb-label', 'Rules'),
      switches,
      element('div', 'sb-label', 'Battlefield'),
      field,
      element('div', 'sb-hint', 'Leave the sandbox from the game menu (Esc with no panel open).')
    );
  }
}

// Health and shield carried over from a unit to the one made in its place, as shares of the new maximums.
function copyVitals(from, to, world = null) {
  to.health = to.maxHealth * Math.max(0, Math.min(1, from.health / Math.max(1, from.maxHealth)));
  if (to.maxShield) to.shield = to.maxShield * Math.max(0, Math.min(1, (from.shield || 0) / Math.max(1, from.maxShield || 1)));
  (from.hardpoints || []).forEach((hardpoint, i) => {
    const twin = to.hardpoints?.[i];
    if (!twin || twin.def !== hardpoint.def) return;
    twin.health = hardpoint.health;
    if (!hardpoint.alive && twin.alive) world?.destroyHardpoint?.(to, twin, null);
  });
}

// How far from its middle a land prop can be picked: half its widest side on the ground, measured once.
function propReach(entry) {
  if (!entry.pickReach) {
    const size = new THREE.Box3().setFromObject(entry.grp).getSize(new THREE.Vector3());
    entry.pickReach = Math.max(8, Math.max(size.x, size.y) / 2) || 8;
  }
  return entry.pickReach;
}

function scaleUnit(unit, kind, ratio) {
  if (kind === 'shield') {
    unit.maxShield *= ratio;
    unit.shield *= ratio;
    return;
  }
  if (unit.baseHealth) unit.baseHealth *= ratio;
  unit.maxHealth *= ratio;
  unit.health *= ratio;
}

// ---- space ----------------------------------------------------------------------------------------------------------

export function spaceSandboxWorld(game) {
  const world = game.world;
  const player = index => world.players.find(candidate => candidate.id === index);
  const members = entity => (entity.isSquad ? entity.fighters.slice() : [entity]);
  const alive = () => [...world.units.filter(unit => !unit.dead && !unit.squad), ...(world.squads || []).filter(squad => !squad.dead && squad.fighters?.length)];
  // The unit made again for an owner where it stands; keep carries its health, shields, lost hard points and lost
  // fighters over, otherwise it comes back whole.
  const rebuild = (entity, owner, keep) => {
    const lead = entity.isSquad ? entity.fighters.find(fighter => !fighter.dead && fighter.health > 0) : entity;
    if (!owner || !lead || entity.dead) return null;
    const made = world.spawn(entity.type, owner, lead.x, lead.y, lead.heading || 0, { unitEra: entity.unitEra });
    if (!made) return null;
    if (made.isSquad && keep) {
      const kept = entity.fighters.filter(fighter => !fighter.dead && fighter.health > 0);
      made.fighters.forEach((fighter, i) => {
        if (i >= kept.length) world.removeUnit(fighter);
        else copyVitals(kept[i], fighter, world);
      });
      made.fighters = made.fighters.filter(fighter => !fighter.dead);
    } else if (!made.isSquad) {
      if (keep) copyVitals(entity, made, world);
      made.z = entity.z;
      made.syncObj?.();
    }
    remove(entity);
    return made;
  };
  const remove = entity => {
    for (const unit of members(entity)) world.removeUnit(unit);
    if (entity.isSquad) {
      entity.fighters.length = 0;
      entity.dead = true;
    } else world.handOverStation?.(entity);
    world.recountPop();
  };
  return {
    mode: 'space',
    teamCount: game.setup.sandbox.teams,
    teamOf: who => (typeof who === 'number' ? who : who?.id ?? -1),
    teamOfEntity: entity => entity.player?.id ?? -1,
    teamInfo(index) {
      const owner = player(index);
      return { label: `Team ${index + 1}`, color: owner?.color?.getHexString ? '#' + owner.color.getHexString() : '#c3ab02', faction: owner?.factionName || '' };
    },
    controlled: () => game.human?.id ?? 0,
    setColor(index, color) {
      player(index)?.color?.set?.(color);
    },
    control(index) {
      const next = player(index),
        old = game.human;
      if (!next || next === old) return;
      old.human = false;
      old.difficulty ||= 'medium';
      next.human = true;
      game.ais = (game.ais || []).filter(ai => ai.player !== next);
      if (old.id !== game.setup.sandbox.observer && !game.ais.some(ai => ai.player === old)) game.ais.push(new SkirmishAI(world, old, old.difficulty));
      game.human = next;
      game.audio.human = next;
      world.viewer = next;
      // the battle interface and its command bar keep the player they act for
      if (game.ui) game.ui.player = next;
      if (game.ui?.bar) game.ui.bar.player = next;
      game.ui?.select?.([]);
      game.ui?.refresh?.();
    },
    ensureCommander(index) {
      const owner = player(index);
      if (owner && !owner.human && !game.ais.some(ai => ai.player === owner)) game.ais.push(new SkirmishAI(world, owner, owner.difficulty || 'medium'));
    },
    groundAt: (x, y) => game.renderer.pickGround(x, y),
    startPlacing(types, onPlace) {
      game.ui.startCustomPlacing(types, onPlace);
    },
    stopPlacing() {
      if (game.ui.placing?.onPlace) game.ui.cancelPlacing();
    },
    placingActive: () => !!game.ui.placing?.onPlace,
    entityAt: (x, y) => game.ui.pick(x, y),
    // A structure or prop under the cursor: anything the battle holds that does not move by itself.
    objectAt(x, y) {
      const picked = game.ui.pick(x, y);
      if (picked) return picked.isSquad || picked.isMobile ? null : picked;
      const ground = game.renderer.pickGround(x, y);
      if (!ground) return null;
      let best = null,
        bestShare = 1;
      for (const unit of world.units) {
        if (unit.dead || unit.squad || unit.isMobile || !unit.obj) continue;
        const reach = Math.max(40, unit.radius || unit.visualRadius || 0),
          share = Math.hypot(unit.x - ground.x, unit.y - ground.y) / reach;
        if (share < bestShare) {
          bestShare = share;
          best = unit;
        }
      }
      return best;
    },
    objectType: ref => ref.type || null,
    objectAlive: ref => !ref.dead,
    mapIndexOf: ref => (!ref.isSquad && ref.mapIndex !== undefined ? ref.mapIndex : -1),
    mapObject: index => world.units.find(unit => unit.mapIndex === index && !unit.dead) || null,
    objectPose(ref) {
      const lead = ref.isSquad ? ref.fighters.find(fighter => !fighter.dead) : ref;
      return lead ? { x: lead.x, y: lead.y, turn: lead.heading || 0 } : null;
    },
    // Puts a structure, ship or squadron at a new spot (a squadron keeps its formation); a unit that moves by itself
    // stops there once it is put down.
    dragObject(ref, x, y, turn, final) {
      const lead = ref.isSquad ? ref.fighters.find(fighter => !fighter.dead) : ref;
      if (!lead) return;
      const dx = x - lead.x,
        dy = y - lead.y;
      for (const unit of members(ref)) {
        unit.x += dx;
        unit.y += dy;
        if (!ref.isSquad) unit.heading = turn;
        unit.syncObj?.();
      }
      if (final && (ref.isSquad || ref.isMobile)) orderStop([ref]);
    },
    removeObject: ref => remove(ref),
    focus(x, y) {
      const rig = game.renderer.rig;
      if (!rig) return;
      rig.x = x;
      rig.y = y;
    },
    tintSelection(tintFor) {
      if (game.renderer.rings) game.renderer.rings.tintFor = tintFor;
    },
    teamColor: index => player(index)?.color || null,
    center: () => ({ x: (world.min.x + world.max.x) / 2, y: (world.min.y + world.max.y) / 2 }),
    async spawn(row, index, x, y, heading, unitEra) {
      const art = game.artFor(row.type);
      if (art) await art;
      const owner = index >= 0 ? player(index) : world.neutral;
      const made = world.spawn(row.type, owner, x, y, heading, { unitEra });
      world.recountPop();
      return made ? [made] : [];
    },
    selection: () => (game.ui?.selection || []).filter(entity => !entity.dead),
    typeOf: entity => entity.type || null,
    positionOf: entity => {
      const lead = entity.isSquad ? entity.fighters[0] : entity;
      return lead ? { x: lead.x, y: lead.y, heading: lead.heading } : null;
    },
    count: index => alive().filter(entity => entity.player?.id === index).length,
    everything: alive,
    unitsOfType: type => alive().filter(entity => entity.type === type || (entity.isSquad ? entity.fighters.some(f => f.type === type) : false)),
    // A ship or squadron is made again at full strength where it is: destroyed hard points (and the shield and hull
    // they carry) and lost fighters come back, which topping up values cannot do.
    heal(entity) {
      const lost = entity.isSquad
        ? entity.fighters.filter(fighter => !fighter.dead).length < entity.type.list('Squadron_Units').length
        : (entity.hardpoints || []).some(hardpoint => !hardpoint.alive);
      if (lost) return rebuild(entity, entity.player, false) || entity;
      for (const unit of members(entity)) {
        unit.health = unit.maxHealth;
        if (unit.maxShield) unit.shield = unit.maxShield;
        unit.shieldDownTimer = 0;
        for (const hardpoint of unit.hardpoints || []) hardpoint.health = hardpoint.maxHealth;
      }
      return entity;
    },
    scaleVitals(entity, type, kind, ratio) {
      for (const unit of members(entity)) if (unit.type === type) scaleUnit(unit, kind, ratio);
    },
    destroy(entity) {
      for (const unit of members(entity)) {
        unit.cannotDie = undefined;
        unit.invulnerable = undefined;
        world.kill(unit, null);
      }
    },
    remove,
    giveTo(entity, index) {
      const owner = player(index);
      return owner && entity.player !== owner ? rebuild(entity, owner, true) : null;
    },
    clearTeam(index) {
      for (const entity of alive()) if (entity.player?.id === index) remove(entity);
    },
    // Units that picked a target on their own let go of it; an attack the player ordered goes on.
    dropTargets(index) {
      for (const entity of alive()) {
        if (entity.player?.id !== index || entity.order?.kind === 'attack') continue;
        if (entity.order?.fs) orderStop([entity]);
        if (entity.isSquad) {
          entity.target = entity.fireTarget = null;
          continue;
        }
        entity.target = null;
        if (entity.enemies) entity.enemies.length = 0;
        for (const hardpoint of entity.hardpoints || []) if (!hardpoint.manual) hardpoint.target = null;
      }
    },
    stopTeam(index) {
      orderStop(alive().filter(entity => entity.player?.id === index && entity.order?.kind !== 'idle'));
    },
    setCalm(index, on) {
      const owner = player(index);
      if (!owner) return;
      world.calmTeams ||= new Set();
      if (on) world.calmTeams.add(owner.team);
      else world.calmTeams.delete(owner.team);
    },
    setInvulnerable(index, on) {
      for (const entity of alive()) if (entity.player?.id === index) for (const unit of members(entity)) unit.invulnerable = on || undefined;
    },
    fog: () => !!world.fog,
    setFog(on) {
      world.fog = on;
    }
  };
}

// ---- land -----------------------------------------------------------------------------------------------------------

export function landSandboxWorld(game) {
  const world = game.world;
  const DEGREES = 180 / Math.PI;
  const squads = () => world.squads.filter(squad => !squad.dead && squad.members?.length && !squad.arriving && !squad.craft);
  const props = new Set();
  const lifted = new Set();
  const moveSquad = (squad, x, y, turn, final) => {
    const living = (squad.members || []).filter(unit => !unit.dead),
      lead = living[0];
    if (!lead) return;
    const dx = x - lead.x,
      dy = y - lead.y;
    for (const unit of living) {
      unit.x += dx;
      unit.y += dy;
      unit.z = world.groundZ(unit.x, unit.y);
      unit.path = [];
      unit.heading = turn;
    }
    // infantry hold their places in a formation box that walks for them: it comes along
    const box = world.teamOf?.(squad);
    if (box) {
      box.x += dx;
      box.y += dy;
      box.heading = turn;
      box.speed = 0;
      if (box.path) box.path.length = 0;
    }
    if (final) world.stop(squad);
  };
  const removeSquad = squad => {
    if (squad.grp) {
      game.removeProp(squad);
      props.delete(squad);
      return;
    }
    squad.scriptDespawned = true;
    squad.forming = false;
    for (const unit of squad.members || []) {
      unit.dead = unit.gone = true;
      unit.health = 0;
      unit.target = null;
      world.unstamp(unit);
      if (unit.holder) game.scene.remove(unit.holder);
    }
    if (squad.members) squad.members.length = 0;
  };
  const open = (x, y) => (world.isOpen(x, y) ? { x, y } : world.nearestOpen(x, y) || { x, y });
  return {
    mode: 'land',
    teamCount: game.setup.sandbox.teams,
    teamOf: who => (typeof who === 'number' ? who : who?.id ?? who?.side ?? -1),
    teamOfEntity: squad => squad.side ?? -1,
    teamInfo(index) {
      return { label: `Team ${index + 1}`, color: game.players[index]?.color || '#c3ab02', faction: game.factions[index] || '' };
    },
    controlled: () => game.me,
    setColor(index, color) {
      if (game.players[index]) game.players[index].color = color;
      if (world.colors?.[index]) world.colors[index].set(color);
    },
    control(index) {
      const from = game.me;
      if (index === from || !game.players[index]) return;
      game.players[from].human = false;
      game.players[from].difficulty ||= 'medium';
      game.players[index].human = true;
      game.me = index;
      world.viewer = index;
      game.ui?.select?.([]);
      game.ui?.refresh?.();
    },
    ensureCommander() {},
    groundAt: (x, y) => game.groundAt(x, y),
    startPlacing(types, onPlace) {
      const ui = game.ui;
      ui.placing = types[0];
      ui.placeList = types;
      ui.placeCustom = { onPlace };
      game.hudTimer = 0;
    },
    stopPlacing() {
      const ui = game.ui;
      if (!ui.placeCustom) return;
      if (ui.placeList?.length && ui.placing === ui.placeList[0]) ui.placing = null;
      ui.placeList = null;
      ui.placeCustom = null;
    },
    placingActive: () => !!game.ui.placeCustom && !!game.ui.placing,
    entityAt: (x, y) => game.unitAt(x, y)?.squad || null,
    // A structure or map prop under the cursor (a prop is found by the ground under the cursor and its size).
    objectAt(x, y) {
      const unit = game.unitAt(x, y);
      if (unit) return unit.squad?.structure ? unit.squad : null;
      const ground = game.groundAt(x, y);
      if (!ground) return null;
      let best = null,
        bestShare = 1;
      for (const entry of game.props || []) {
        if (entry.removed || entry.scriptHidden) continue;
        const share = Math.hypot(entry.x - ground.x, entry.y - ground.y) / propReach(entry);
        if (share < bestShare) {
          bestShare = share;
          best = entry;
        }
      }
      return best;
    },
    objectType: ref => ref.type || null,
    objectAlive: ref => (ref.grp ? !ref.removed : !!ref.members?.some(unit => !unit.dead)),
    // map props are known by their place in the map (sandbox props have none)
    mapIndexOf: ref => (ref.grp && ref.source?.mapIndex >= 0 ? ref.source.mapIndex : -1),
    mapObject: index => (game.props || []).find(entry => entry.source?.mapIndex === index && !entry.removed) || null,
    objectPose(ref) {
      if (ref.grp) return { x: ref.x, y: ref.y, turn: ((ref.rot?.[2] ?? 0) * Math.PI) / 180 };
      const unit = ref.members?.[0];
      return unit ? { x: unit.x, y: unit.y, turn: unit.heading || 0 } : null;
    },
    async dragObject(ref, x, y, turn, final) {
      if (ref.grp) return game.moveProp(ref, x, y, turn * DEGREES, final);
      if (!ref.structure) return moveSquad(ref, x, y, turn, final);
      const unit = ref.members?.[0];
      if (!unit) return;
      if (!lifted.has(unit)) {
        world.unstamp(unit);
        lifted.add(unit);
      }
      const spin = turn - (unit.heading || 0);
      unit.x = x;
      unit.y = y;
      unit.z = world.groundZ(x, y);
      unit.heading = turn;
      if (unit.holder) {
        unit.holder.position.set(x, y, unit.z);
        unit.holder.rotation.z += spin;
        const fixed = unit.holder.matrixWorldAutoUpdate;
        unit.holder.matrixWorldAutoUpdate = true;
        unit.holder.updateMatrixWorld(true);
        unit.holder.matrixWorldAutoUpdate = fixed;
      }
      if (unit.site) {
        unit.site.x = x;
        unit.site.y = y;
      }
      if (final) {
        world.stamp(unit);
        lifted.delete(unit);
      }
    },
    removeObject: ref => removeSquad(ref),
    focus(x, y) {
      game.view.x = x;
      game.view.y = y;
    },
    tintSelection(tintFor) {
      if (game.selRings) game.selRings.tintFor = tintFor;
    },
    teamColor: index => world.colors?.[index] || null,
    center: () => ({ x: ((world.n - 1) * 20) / 2, y: ((world.n - 1) * 20) / 2 }),
    async spawn(row, index, x, y, heading, unitEra) {
      const spot = open(x, y),
        side = index >= 0 ? index : world.wild;
      if (row.group === 'prop') {
        const entry = await game.addProp({ type: row.type, pos: [x, y, world.groundZ(x, y)], rot: [0, 0, heading * DEGREES], scale: 1 });
        if (entry) props.add(entry);
        return entry ? [entry] : [];
      }
      if (row.group === 'structure') {
        const site = { base: false, side, point: { side: -1, type: row.type }, x: spot.x, y: spot.y, z: world.groundZ(spot.x, spot.y), rot: [0, 0, heading * DEGREES], scale: 1, options: [], structure: null, building: null };
        const unit = await world.finishSite(site, row.type, side);
        return unit?.squad ? [unit.squad] : [];
      }
      const squad = await world.spawn(row.type.name, spot.x, spot.y, heading, side, null, null, null, unitEra);
      return squad ? squad.mates || [squad] : [];
    },
    selection: () => (game.ui?.selection || []).filter(squad => !squad.dead && squad.members?.length),
    typeOf: squad => squad.type || null,
    positionOf: squad => (squad.members?.[0] ? { x: squad.members[0].x, y: squad.members[0].y, heading: squad.members[0].heading } : squad.x !== undefined ? { x: squad.x, y: squad.y } : null),
    count: index => squads().filter(squad => squad.side === index && !squad.structure).length,
    everything: squads,
    unitsOfType: type => squads().filter(squad => squad.type === type || squad.members.some(unit => unit.type === type)),
    // A squad that lost soldiers is made again where it stands with everyone it was made with; otherwise the living
    // are topped up and keep their orders.
    async heal(squad) {
      const living = (squad.members || []).filter(unit => !unit.dead && unit.health > 0),
        lead = living[0],
        roster = squad.roster;
      if (lead && !squad.structure && !props.has(squad) && roster?.length > living.length) {
        // each soldier goes back to its place in the formation, measured from where the first living one stands
        const heading = lead.heading || 0,
          c = Math.cos(heading),
          s = Math.sin(heading),
          from = lead.off || { x: 0, y: 0 };
        const members = roster.map(member => {
          const [ox, oy] = member.o || [from.x, from.y],
            dx = ox - from.x,
            dy = oy - from.y;
          return { ...member, x: lead.x + c * dx - s * dy, y: lead.y + s * dx + c * dy, h: heading, sh: Infinity };
        });
        const made = await world.spawn(squad.type.name, lead.x, lead.y, heading, squad.side, members, null, null, squad.unitEra);
        if (made) {
          removeSquad(squad);
          return made;
        }
      }
      for (const unit of living) {
        unit.health = unit.maxHealth;
        if (unit.maxShield) unit.shield = unit.maxShield;
      }
      return squad;
    },
    scaleVitals(squad, type, kind, ratio) {
      for (const unit of squad.members || []) if (unit.type === type || squad.type === type) scaleUnit(unit, kind, ratio);
    },
    destroy(squad) {
      if (props.has(squad)) return removeSquad(squad);
      for (const unit of [...(squad.members || [])]) {
        unit.invulnUntil = 0;
        if (!unit.dead) world.hurt(unit, unit.health + (unit.shield || 0) + 1e9, null, 'fixed');
      }
    },
    remove: removeSquad,
    async giveTo(squad, index) {
      const living = (squad.members || []).filter(unit => !unit.dead && unit.health > 0),
        lead = living[0];
      if (props.has(squad) || !lead || squad.side === index) return null;
      let made;
      if (squad.structure) {
        const [built] = await this.spawn({ type: squad.type, group: 'structure' }, index, lead.x, lead.y, lead.heading || 0);
        made = built || null;
      } else {
        const members = living.map(unit => ({
          type: unit.type.name,
          ...(unit.rider ? { rider: unit.rider.name } : {}),
          ...(unit.off ? { o: [unit.off.x, unit.off.y] } : {}),
          x: unit.x,
          y: unit.y,
          h: unit.heading || 0,
          sh: Infinity,
        }));
        made = await world.spawn(squad.type.name, lead.x, lead.y, lead.heading || 0, index, members, null, null, squad.unitEra);
      }
      if (!made) return null;
      made.members.forEach((unit, i) => living[i] && copyVitals(living[i], unit));
      if (squad.roster) made.roster = squad.roster;
      removeSquad(squad);
      return made;
    },
    clearTeam(index) {
      for (const squad of squads()) if (squad.side === index) removeSquad(squad);
    },
    // Soldiers that picked a target on their own let go of it. A squad that turned on an attacker carries a leash
    // back to where it stood and is stopped; an attack the player ordered (a foe without a leash) goes on.
    dropTargets(index) {
      for (const squad of squads()) {
        if (squad.side !== index || squad.structure) continue;
        if (squad.foe && squad.leash) world.stop(squad);
        if (!squad.foe) for (const unit of squad.members) unit.target = null;
      }
    },
    stopTeam(index) {
      for (const squad of squads()) if (squad.side === index && !squad.structure) world.stop(squad);
    },
    setCalm(index, on) {
      world.calmSides ||= new Set();
      if (on) world.calmSides.add(index);
      else world.calmSides.delete(index);
    },
    setInvulnerable(index, on) {
      for (const squad of squads()) if (squad.side === index) for (const unit of squad.members) unit.invulnUntil = on ? Infinity : 0;
    },
    fog: () => !game.reveal && game.setup.fog !== false,
    setFog(on) {
      game.setup.fog = on;
      world.fowOn = on;
      game.reveal = !on;
    }
  };
}
