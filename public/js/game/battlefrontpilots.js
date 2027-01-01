// The figures mods choose for the pilots of a faction in space Battlefront, who are seen on foot in the hangars and
// aboard ships. Data/XML/BattlefrontPilotFiles.xml lists files with <Battlefront_Pilot> entries, and each entry names the
// factions it is for. A faction without one gets a soldier of its own (crewOf in hangar.js).
import { db } from '../gamedata.js';
import { loadALOOutline } from '../alo.js';
import { loadFactionEntries, parseFactionEntries } from './factionentries.js';

const warn = (...message) => console.warn('Battlefront pilots:', ...message);

const PILOTS = {
  list: 'BattlefrontPilotFiles.xml',
  tag: 'Battlefront_Pilot',
  label: 'pilot',
  warn,
  read: node => ({
    unit: node.val('Unit'),
    model: node.val('Land_Model_Name'),
    animations: node.val('Land_Model_Anim_Override_Name')
  })
};

export const parseBattlefrontPilots = (source, file) => parseFactionEntries(PILOTS, source, file);

// What a unit looks like on foot.
export const figureOfUnit = type => {
  const model = type.str('Land_Model_Name');
  return { type, model, anim: type.str('Land_Model_Anim_Override_Name') || model };
};

function unitOf({ name, unit }) {
  if (!unit) return null;
  const type = db.type(unit);
  if (!type) warn(name, 'names a unit that was not found:', unit);
  else if (!type.str('Land_Model_Name')) warn(name, 'names a unit without a <Land_Model_Name>, name one of its soldiers instead:', unit);
  else return type;
  return null;
}

async function modelOf({ name, model }) {
  if (!model) return '';
  if (await loadALOOutline(model).catch(() => null)) return model;
  warn(name, 'names a model that was not found:', model);
  return '';
}

// The parts of the figure an entry gives: a unit with all it has, a model, animations, or some of these together.
async function readFigure(entry) {
  const type = unitOf(entry),
    model = await modelOf(entry),
    figure = type ? figureOfUnit(type) : {};
  if (model) Object.assign(figure, { model, anim: model });
  if (entry.animations) figure.anim = entry.animations;
  if (!entry.unit && !entry.model && !entry.animations) warn(entry.name, 'has no <Unit> and no <Land_Model_Name>');
  return figure;
}

let figures = new Map();
export async function loadBattlefrontPilots() {
  const entries = await loadFactionEntries(PILOTS);
  figures = new Map(await Promise.all([...entries].map(async ([faction, entry]) => [faction, await readFigure(entry)])));
}

export const chosenFigure = factionName => figures.get(String(factionName || '').toUpperCase());
