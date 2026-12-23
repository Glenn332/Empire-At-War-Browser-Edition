// What a mode's script says about the HUD and the deploy screen of a battle fought as one of the units: its labels and
// tips, the sections of the deploy screen, what each kind of card is called and which parts of the HUD are shown. The
// battle draws it all and only reads this, so a frame costs no Lua (the Lua objects Deploy and HUD). Only the host of a
// multiplayer battle runs the script; the other pages get the same rows over the network.

import { NO_CONTROL } from './controlrules.js';

// Every label and what it says when no script sets it. A value in braces is filled in by the battle.
export const DEPLOY_LABELS = {
  Title: 'Deploy',
  Cards: 'Units',
  Map_Hint: 'Click where you want to start',
  Killed: 'You were killed',
  Killed_By: 'Killed by {name}',
  Amount: '{amount} reinforcements',
  No_Reinforcements: 'No reinforcements left',
  Hero_Cost: '{points} points',
  Hero_Locked: 'Hero unlocks at {points} points - you have {score}',
  Free: 'Free',
  Ready: 'Press Enter or Deploy',
  Empty: 'None of your units is ready.'
};
export const HUD_LABELS = {
  Mode_Name: '',
  Objective: '',
  Objective_Station: '',
  Reinforcements: 'Reinforcements',
  Score: 'Kills {kills}     Deaths {deaths}     Score {score}',
  Flight_Score: 'Kills {kills}    Assists {assists}    Deaths {deaths}    Score {score}',
  Hero_Unlocked: '',
  Boarding_Enter: 'Enter ship',
  Boarding_Leave: 'Return to hangar',
  Boarding_Attack: 'Destroy consoles',
  Boarding_Defend: 'Defend consoles',
  Boarding_Done: 'Systems offline \u00b7 Return to the hangar',
  Console_Destroyed: '{name} disabled'
};
export const PARTS = ['Reinforcements', 'Status', 'Weapon', 'Abilities', 'Radar', 'Compass', 'Kill_Feed', 'Target', 'Controls', 'Announcements'];
export const SECTIONS = ['Soldier', 'Vehicle', 'Hangar', 'Hero', 'Fighter', 'Bomber', 'Transport', 'Corvette', 'Frigate', 'Capital', 'Super', 'Gunner'];
const TONES = { good: 'good', bad: 'bad', ace: 'ace' };
const LONGEST = 200;
const MOST = 64;

const textOf = value => String(value ?? '').slice(0, LONGEST);
const nameIn = (names, name, what) => {
  const found = names.find(known => known.toLowerCase() === String(name).toLowerCase());
  if (!found) throw new Error(`${name} is no ${what} (${names.join(', ')})`);
  return found;
};
const listOf = table => (Array.isArray(table) ? table : table && typeof table === 'object' ? Object.values(table) : []);
export const toneOf = tone => TONES[String(tone ?? '').toLowerCase()] || 'info';

export class ControlScreens {
  constructor() {
    this.labels = {};
    this.tips = [];
    this.sections = null;
    this.kinds = {};
    this.hidden = new Set();
    // the texts, bars and marks of the script (modehud.js), for a player who joins later
    this.hud = [];
    // grows with every change, for the pages that draw this or send it on
    this.version = 0;
  }

  set(field, value) {
    this[field] = value;
    this.version++;
  }

  label(name, values) {
    const text = this.labels[name] ?? DEPLOY_LABELS[name] ?? HUD_LABELS[name] ?? '';
    return values ? text.replace(/\{(\w+)\}/g, (whole, key) => values[key] ?? whole) : text;
  }

  setLabel(names, name, text) {
    const known = nameIn(Object.keys(names), name, 'label');
    if (this.labels[known] !== textOf(text)) this.set('labels', { ...this.labels, [known]: textOf(text) });
  }

  // What a card is for, by its role or kind; the first of the given kinds the script has words for.
  describe(...kinds) {
    for (const kind of kinds) {
      const text = this.kinds[kind.toLowerCase()];
      if (text !== undefined) return text;
    }
    return '';
  }

  // The tips that make sense now: one that names the points of a hero needs heroes that cost any.
  tip(index, points) {
    const fitting = points ? this.tips : this.tips.filter(tip => !tip.includes('{points}'));
    return fitting.length ? 'Tip: ' + fitting[index % fitting.length].replace('{points}', points) : '';
  }

  // The sections of the deploy screen in order, as [key, heading]; one that is left out is not offered.
  sectionsOf(all) {
    const known = all.map(section => section.toUpperCase());
    if (!this.sections) return all.map(section => [section.toUpperCase(), section]);
    return this.sections.map(([section, heading]) => [section.toUpperCase(), heading]).filter(([section]) => known.includes(section));
  }

  offers(section) {
    return !this.sections || this.sections.some(([known]) => known.toUpperCase() === section);
  }

  shows(part) {
    return !this.hidden.has(part);
  }

  show(part, on) {
    const known = nameIn(PARTS, part, 'part of the HUD');
    if (this.shows(known) === on) return;
    const hidden = new Set(this.hidden);
    if (on) hidden.delete(known);
    else hidden.add(known);
    this.set('hidden', hidden);
  }

  netRows() {
    return { L: this.labels, T: this.tips, S: this.sections, K: this.kinds, H: [...this.hidden] };
  }

  takeNet(rows) {
    if (!rows || typeof rows !== 'object') return;
    const words = table => Object.fromEntries(Object.entries(table && typeof table === 'object' ? table : {}).slice(0, MOST).map(([key, text]) => [key, textOf(text)]));
    this.labels = words(rows.L);
    this.kinds = words(rows.K);
    this.tips = listOf(rows.T).slice(0, MOST).map(textOf);
    this.sections = Array.isArray(rows.S) ? rows.S.filter(Array.isArray).slice(0, MOST).map(([section, heading]) => [textOf(section), textOf(heading)]) : null;
    this.hidden = new Set(listOf(rows.H).filter(part => PARTS.includes(part)));
    this.version++;
  }
}

export const NO_SCREENS = new ControlScreens();

export const screensOf = scripts => (scripts.land ? scripts.world.w : scripts.world).controlScreens;

// The Lua object Deploy, for a mode with <Direct_Control>.
export function deployObject(scripts) {
  const screens = () => {
    const found = screensOf(scripts);
    if (!found) throw new Error('Deploy needs a battle with Direct_Control');
    return found;
  };
  return {
    __wrap: true,
    __name: 'Deploy',
    Set_Label: (name, text) => screens().setLabel(DEPLOY_LABELS, name, text),
    Set_Tips: tips => screens().set('tips', listOf(tips).slice(0, MOST).map(textOf)),
    // a list of { section, heading }, in the order of the screen; a section that is left out is not offered
    Set_Sections: sections =>
      screens().set('sections', listOf(sections).map(row => {
        const [section, heading] = listOf(row);
        return [nameIn(SECTIONS, section, 'section'), textOf(heading)];
      })),
    // the craft a player's team can buy with points and fly in, as rows with Type, Name, Role, Text, Section, Price, and
    // for the ones it may only have a few of, Most, Group and Wait (craftoffers.js)
    Set_Craft: (player, rows) => {
      const { spaceShooter } = scripts.game;
      if (!spaceShooter) throw new Error('Deploy.Set_Craft needs a battle in space with Direct_Control');
      if (!player?.__player) throw new Error('Deploy.Set_Craft needs a player of this battle');
      spaceShooter.offers.set(player.__player.team, listOf(rows).slice(0, MOST));
    },
    // what the screen says about a card, by the role of a soldier or by its kind
    Describe: (kind, text) => screens().set('kinds', { ...screens().kinds, [String(kind).toLowerCase()]: textOf(text) }),
    __missing: scripts.absent('Deploy')
  };
}

// A scene as the pages take it: at is a unit's number or a place.
export function sceneOf({ title, detail, length, at }) {
  const place = at && Number.isInteger(at.unit) ? { unit: at.unit } : at && [at.x, at.y].every(Number.isFinite) ? { x: at.x, y: at.y, z: Number.isFinite(at.z) ? at.z : 0 } : null;
  return { title: textOf(title), detail: textOf(detail), length: Number.isFinite(length) ? length : 6, at: place };
}

// What the Lua object HUD can do besides its own texts and bars in such a battle.
export function controlHudFunctions(scripts) {
  const screens = () => {
    const found = screensOf(scripts);
    if (!found) throw new Error('This function of HUD needs a battle with Direct_Control');
    return found;
  };
  return {
    Set_Label: (name, text) => screens().setLabel(HUD_LABELS, name, text),
    Show_Part: (part, on) => screens().show(part, on !== false),
    // A line in the middle of the screen for everyone, or for a player's team. Tone is "Good", "Bad" or "Ace".
    Announce: (text, options) => {
      const { shooter, spaceShooter } = scripts.game,
        page = scripts.land ? shooter : spaceShooter,
        player = options?.Player?.__player;
      page?.announceTo(player ? player.id : null, textOf(text), toneOf(options?.Tone), textOf(options?.Detail));
    },
    // A short scene in a battle in space: the camera goes to a unit or place while the pilots' craft fly on unharmed.
    Show_Scene: (title, options) => {
      const { spaceShooter } = scripts.game,
        player = options?.Player?.__player,
        at = options?.At,
        unit = at?.__entity?.id,
        place = at && scripts.at?.(at);
      if (!spaceShooter || scripts.land) throw new Error('HUD.Show_Scene needs a battle in space with Direct_Control');
      spaceShooter.showSceneTo(player ? player.id : null, sceneOf({ title, detail: options?.Detail, length: options?.Length, at: Number.isInteger(unit) ? { unit } : place }));
    }
  };
}

// Sends what a script put on the screen from the host's page to the other players: everything to one who joins, then
// only what changes. The announcements of a battle go out one by one.
export class ScreenSender {
  // rules: what the script says about playing the units (controlrules.js), sent the same way
  constructor(screens, send, rules = NO_CONTROL) {
    this.screens = screens;
    this.rules = rules;
    this.send = send;
    this.version = screens.version;
    this.rulesVersion = rules.version;
  }

  join(peer) {
    this.send(peer, { k: 'mode-ui', ui: this.screens.netRows(), play: this.rules.netRows() });
  }

  step(peers) {
    if (this.rulesVersion !== this.rules.version) {
      this.rulesVersion = this.rules.version;
      for (const peer of peers) this.send(peer, { k: 'mode-ui', play: this.rules.netRows() });
    }
    if (this.version === this.screens.version) return;
    this.version = this.screens.version;
    for (const peer of peers) this.send(peer, { k: 'mode-ui', ui: this.screens.netRows() });
  }

  scene(peers, player, scene) {
    for (const peer of peers) this.send(peer, { k: 'mode-scene', p: player, s: scene });
  }

  announce(peers, player, text, tone, detail) {
    for (const peer of peers) this.send(peer, { k: 'mode-say', p: player, t: text, c: tone, d: detail });
  }
}

// The same on the page of another player; true when the message was one of these.
export function takeScreens(game, page, message) {
  if (message.k === 'mode-ui') {
    if (message.ui) game.world.controlScreens?.takeNet(message.ui);
    if (message.play) game.world.controlRules?.takeNet(message.play);
    return true;
  }
  if (message.k === 'mode-scene') {
    if (message.s && typeof message.s === 'object') page?.showSceneTo?.(Number.isInteger(message.p) ? message.p : null, sceneOf(message.s));
    return true;
  }
  if (message.k !== 'mode-say') return false;
  page?.announceTo(Number.isInteger(message.p) ? message.p : null, textOf(message.t), toneOf(message.c), textOf(message.d));
  return true;
}
