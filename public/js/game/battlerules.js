// What the mods that are on change about how battles work, from <Battle_Rules> in Data/XML/ModScripts. The rules are plain
// data: they go with the battle's setup to the battle thread, and with a conquest to the other players. A battle without them is the
// original's.
import { shieldSideRules } from './shieldsides.js';

const USUAL_WRECKS = 20;
const USUAL_WRECK_CLASSES = ['FRIGATE', 'CAPITAL', 'SUPER'];

// <Wrecks Most="20" Classes="Frigate, Capital, Super" />: how many wrecks stay, and which ships leave one (wrecks.js).
function wreckRules(node) {
  const most = parseInt(node.attrs.Most, 10),
    classes = (node.attrs.Classes || '').toUpperCase().split(/[\s,]+/).filter(Boolean);
  return { most: most >= 0 ? most : USUAL_WRECKS, classes: classes.length ? classes : USUAL_WRECK_CLASSES };
}

const numberOf = (node, name, usual) => (Number.isFinite(parseFloat(node.attrs[name])) ? parseFloat(node.attrs[name]) : usual);

// <Lasting_Damage Auto_Resolve="0.5" />: ships keep their damage after a battle of a conquest (shiprecords.js).
// Hint is what the damage bar of a ship on the map says besides its damage, such as how it is repaired.
const lastingDamageRules = node => ({ autoResolve: numberOf(node, 'Auto_Resolve', 0), ...(node.attrs.Hint ? { hint: String(node.attrs.Hint) } : {}) });

// <Ship_Ranks Survive="50" Kill="30" Station="150"> with a <Rank Name Experience Fire_Rate Shield_Regen> for each step.
function shipRankRules(node) {
  const levels = node.all('Rank').map(rank => ({
    name: rank.attrs.Name || '',
    experience: numberOf(rank, 'Experience', 0),
    fireRate: numberOf(rank, 'Fire_Rate', 1),
    shieldRegen: numberOf(rank, 'Shield_Regen', 1)
  }));
  if (!levels.length) return null;
  levels.sort((a, b) => a.experience - b.experience);
  return { survive: numberOf(node, 'Survive', 0), kill: numberOf(node, 'Kill', 0), station: numberOf(node, 'Station', 0), levels };
}

// <Late_Fleets Window="30" Battle_Seconds="10" Auto_Resolve="5" />: fleets at most so many seconds of travel away join a
// battle under way, each of those seconds being so many of the battle (latefleets.js).
const lateFleetRules = node => ({
  window: Math.max(0, numberOf(node, 'Window', 30)),
  battleSeconds: Math.max(0, numberOf(node, 'Battle_Seconds', 10)),
  autoResolve: Math.max(0, numberOf(node, 'Auto_Resolve', 5))
});

const PILOT_RULES = 100;

// <Squadron_Piloting Mode="My_Mode"><Rules Fighter_Damage_Taken="0.4" /></Squadron_Piloting>: the commander can fly the
// own squadrons (squadronpiloting.js), with the cockpits, HUD and keys of that mode and these rules for the pilot.
// Loss_View: seconds the view stays where a craft was lost, before it goes to the next one.
export const LOSS_VIEW = 1.2;
function squadronPilotingRules(node) {
  const attrs = node.child('Rules')?.attrs || {},
    rules = Object.entries(attrs).slice(0, PILOT_RULES).map(([name, value]) => [name, parseFloat(value)]).filter(([, value]) => Number.isFinite(value));
  return { mode: String(node.attrs.Mode || '').toUpperCase(), rules: Object.fromEntries(rules), lossView: Math.min(60, Math.max(0, numberOf(node, 'Loss_View', LOSS_VIEW))) };
}

// <Craft_Hit_Size Least="16" Share="1.05" />: how near to the middle of a fighter or bomber a shot has to come to hit it, as
// a share of its size and in units at least (sim.js).
const craftHitRules = node => ({ least: Math.max(1, numberOf(node, 'Least', 10)), share: Math.max(0.1, numberOf(node, 'Share', 0.55)) });

const READERS = {
  Shield_Sides: ['shieldSides', shieldSideRules],
  // <Shield_Side_Outline />: the sides are drawn around the outline of the ship instead of as a ring (shieldsideview.js)
  Shield_Side_Outline: ['shieldSideOutline', () => true],
  Wrecks: ['wrecks', wreckRules],
  Lasting_Damage: ['lastingDamage', lastingDamageRules],
  Ship_Ranks: ['ranks', shipRankRules],
  // <Choose_Reinforcements />: a right click in the reinforcement menu picks the ship that comes (reservechoice.js)
  Choose_Reinforcements: ['chooseReinforcements', () => true],
  Late_Fleets: ['lateFleets', lateFleetRules],
  Squadron_Piloting: ['squadronPiloting', squadronPilotingRules],
  // <Computer_Pilots Levels="My_Pilots" />: every craft flies as in a mode with <Computer_Pilots> (battlepilots.js)
  Computer_Pilots: ['computerPilots', node => String(node.attrs.Levels || '').trim() || null],
  Craft_Hit_Size: ['craftHits', craftHitRules],
  // <Hull_Follows_Main_Gun />: on land a vehicle turns until its longest-ranged gun reaches (land.js)
  Hull_Follows_Main_Gun: ['hullFollowsMainGun', () => true]
};

// <Territory_Borders Reach="2.1" />: borders around the planets of each faction (territoryborders.js). A planet reaches so
// many times the usual distance between two neighbouring planets.
const territoryBorderRules = node => ({ reach: Math.min(10, Math.max(0.5, numberOf(node, 'Reach', 2.1))) });

// What <Map_Rules> can change about the galaxy map.
const MAP_READERS = { Territory_Borders: ['territoryBorders', territoryBorderRules] };

// Every rule of one <Battle_Rules> or <Map_Rules> block, with the setting that switches it on and off if it names one.
export const readBattleRules = node => readRules(node, READERS);
export const readMapRules = node => readRules(node, MAP_READERS);

function readRules(node, readers) {
  const rules = [];
  for (const [tag, [name, read]] of Object.entries(readers)) {
    const block = node?.child(tag);
    const value = block && read(block);
    if (value) rules.push({ name, value, setting: block.attrs.Setting || null });
  }
  return rules;
}

// The rules of all these mods together. The mod lowest in the list decides when two have the same rule.
export function combinedRules(entries) {
  const combined = {};
  for (const { rules, settings } of entries)
    for (const { name, value, setting } of rules) if (!setting || settings[setting] !== false) combined[name] = value;
  return Object.keys(combined).length ? combined : null;
}
